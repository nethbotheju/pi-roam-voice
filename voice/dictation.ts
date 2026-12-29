// Dictation: what the microphone hears, gathered into the composer's text box. Not voice mode: nothing is sent while
// it records, the prompt is not changed and no answer is read aloud. The person taps the microphone beside Send, the
// composer shows a cross, the sound's wave and a check; a check puts what was said into the text box as a draft (to
// edit and send), the cross drops it, and a long pause after words ends it too. One dictation at a time.

import { Pcm16kResampler } from "./barge-in.ts";
import { microphoneError } from "./engine.ts";
import type { RoomEvent } from "./protocol.ts";

/** What dictation is doing: idle (nothing), or recording into the conversation of the page. */
export type DictationState = {
	readonly status: "idle" | "recording";
	/** The utterance in progress, decoded so far. */
	readonly interim: string;
	/** What was heard, finished utterances. */
	readonly text: string;
	/** Why the last dictation ended badly; cleared when the next starts. */
	readonly error: string | undefined;
};

const IDLE: DictationState = { status: "idle", interim: "", text: "", error: undefined };

let state: DictationState = IDLE;
let level = 0;
let current: Dictation | undefined;
const listeners = new Set<() => void>();

function publish(next: DictationState): void {
	state = next;
	for (const listener of listeners) listener();
}

/** Follows dictation (for `useSyncExternalStore`). */
export function subscribeDictation(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** Dictation now: idle, or recording and what it has. */
export function dictationState(): DictationState {
	return state;
}

/** The microphone's loudness 0..1 while dictating (0 idle), for the wave (read frame by frame, not through React). */
export function dictationLevel(): number {
	return level;
}

/** What a dictation takes. */
export type DictationOptions = {
	/** The conversation's voice room: a single-use address, asked for at the start. */
	readonly address: () => Promise<string>;
	/** The silence (seconds) that ends an utterance in the room (the person's pause). */
	readonly silence?: number;
	/** After this long without speech once words were heard, dictation finishes by itself (3 s by default). */
	readonly finishAfterMs?: number;
	/** What was heard, as dictation finishes with words (the check, the long pause): put into the composer. */
	readonly onFinish: (text: string) => void;
};

/** The wait after the last words before dictation finishes by itself. */
const FINISH_AFTER_MS = 3000;

/** Starts dictating into a conversation; a dictation already recording elsewhere is dropped. */
export function startDictation(options: DictationOptions): void {
	current?.cancel();
	const next = new Dictation(options);
	current = next;
	level = 0;
	publish({ status: "recording", interim: "", text: "", error: undefined });
	void next.start();
}

/** Ends dictation now: what was heard goes to `onFinish` (when there are words). */
export function finishDictation(): void {
	current?.finish();
}

/** Drops what dictation heard: nothing goes into the composer. */
export function cancelDictation(): void {
	current?.cancel();
}

/** Dictation is the microphone of the composer, one at a time: it begins after the permission, listens in the room and
 * gathers the room's final transcripts. */
class Dictation {
	readonly #options: DictationOptions;
	#stream: MediaStream | undefined;
	#context: AudioContext | undefined;
	#source: MediaStreamAudioSourceNode | undefined;
	#processor: ScriptProcessorNode | undefined;
	#socket: WebSocket | undefined;
	readonly #resampler = new Pcm16kResampler();
	#text = "";
	#interim = "";
	#ended = false;
	#finishTimer: ReturnType<typeof setTimeout> | undefined;
	/** Utterances the room started (speech_start) and hasn't finished (final) yet. */
	#open = 0;
	/** The check was pressed: the last finals are waited for before the words go into the text box. */
	#finishing = false;
	#waitTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(options: DictationOptions) {
		this.#options = options;
	}

	async start(): Promise<void> {
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
				video: false,
			});
			if (this.#ended) {
				for (const track of stream.getTracks()) track.stop();
				return;
			}
			this.#stream = stream;
			const context = new AudioContext();
			this.#context = context;
			void context.resume().catch(() => {});
			const source = context.createMediaStreamSource(stream);
			this.#source = source;
			const processor = context.createScriptProcessor(1024, 1, 1);
			this.#processor = processor;
			processor.onaudioprocess = (event) => {
				this.#frame(event.inputBuffer.getChannelData(0), event.inputBuffer.sampleRate);
			};
			source.connect(processor);
			processor.connect(context.destination);
			const address = await this.#options.address();
			if (this.#ended) return;
			const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}${address}`);
			socket.binaryType = "arraybuffer";
			this.#socket = socket;
			socket.onopen = () => {
				const silence = this.#options.silence;
				if (silence !== undefined) socket.send(JSON.stringify({ type: "vad", silence }));
			};
			socket.onmessage = (event) => {
				if (this.#socket !== socket) return;
				// Others' audio (the room's speech) has nothing to do here.
				if (event.data instanceof ArrayBuffer) return;
				try {
					this.#onEvent(JSON.parse(String(event.data)) as RoomEvent);
				} catch (error) {
					console.error("[voice] bad room event", error);
				}
			};
			socket.onclose = (event) => {
				if (this.#socket !== socket || this.#ended) return;
				const why = event.reason === "" ? "" : `: ${event.reason}`;
				if (event.code === 1000 || event.code === 1005) this.#finishNow();
				else this.#fail(`The speech service disconnected${why}`);
			};
			socket.onerror = () => {
				if (this.#socket === socket && !this.#ended) this.#fail("The speech service didn't answer");
			};
		} catch (error) {
			this.#fail(microphoneError(error));
		}
	}

	/** Ends now, keeping what was heard (the check, or the long pause). */
	finish(): void {
		if (this.#ended || this.#finishing) return;
		this.#finishing = true;
		this.#clearFinish();
		// Tell the room to end what is being said after a short silence, so the last utterance still comes as its final.
		const socket = this.#socket;
		if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "vad", silence: 0.3 }));
		if (this.#open === 0) {
			this.#finishNow();
			return;
		}
		// A final of the utterance in progress is still being decoded: give it a moment (the microphone still streams
		// meanwhile, or the room could not end it).
		this.#waitTimer = setTimeout(() => this.#finishNow(), 1500);
	}

	/** Ends now, dropping what was heard (the cross). */
	cancel(): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#teardown();
		if (current === this) current = undefined;
		publish(IDLE);
	}

	#frame(input: Float32Array, sampleRate: number): void {
		let sum = 0;
		for (const sample of input) sum += sample * sample;
		level = Math.min(1, Math.sqrt(sum / input.length) * 8);
		const socket = this.#socket;
		if (this.#ended || socket?.readyState !== WebSocket.OPEN) return;
		socket.send(this.#resampler.push(input, sampleRate) as Int16Array<ArrayBuffer>);
	}

	#onEvent(event: RoomEvent): void {
		if (event.type === "speech_start") {
			this.#open++;
			this.#clearFinish();
		} else if (event.type === "interim") {
			this.#clearFinish();
			this.#interim = event.text;
			this.#publish();
		} else if (event.type === "final") {
			this.#open = Math.max(0, this.#open - 1);
			const text = event.text.trim();
			this.#interim = "";
			if (text !== "") this.#text = this.#text === "" ? text : `${this.#text} ${text}`;
			this.#publish();
			if (this.#finishing) {
				if (this.#open === 0) this.#finishNow();
			} else {
				this.#armFinish();
			}
		} else if (event.type === "error") {
			this.#fail(event.message);
		}
	}

	#publish(): void {
		publish({ status: "recording", interim: this.#interim, text: this.#text, error: undefined });
	}

	/** After words: a long enough quiet finishes dictation by itself. */
	#armFinish(): void {
		this.#clearFinish();
		this.#finishTimer = setTimeout(() => this.#finishNow(), this.#options.finishAfterMs ?? FINISH_AFTER_MS);
	}

	#clearFinish(): void {
		clearTimeout(this.#finishTimer);
		this.#finishTimer = undefined;
	}

	#finishNow(): void {
		if (this.#ended) return;
		this.#ended = true;
		const text = [this.#text, this.#interim.trim()]
			.filter((part) => part !== "")
			.join(" ")
			.trim();
		this.#teardown();
		if (current === this) current = undefined;
		publish(IDLE);
		if (text !== "") this.#options.onFinish(text);
	}

	#fail(message: string): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#teardown();
		if (current === this) current = undefined;
		publish({ status: "idle", interim: "", text: "", error: message });
	}

	#teardown(): void {
		this.#clearFinish();
		clearTimeout(this.#waitTimer);
		this.#waitTimer = undefined;
		this.#socket?.close();
		this.#socket = undefined;
		this.#processor?.disconnect();
		this.#processor = undefined;
		this.#source?.disconnect();
		this.#source = undefined;
		void this.#context?.close().catch(() => {});
		this.#context = undefined;
		for (const track of this.#stream?.getTracks() ?? []) track.stop();
		this.#stream = undefined;
		level = 0;
	}
}
