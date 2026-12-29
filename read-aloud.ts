// Reading an answer aloud from its speak button: the answer's Markdown as sentences (`SpeechChunker`), sent to the
// speech service through the plugin's TTS route (`POST <TTS_PATH>`, each at most MAX_SPEAK_TEXT characters) and
// played in order through one AudioContext of the page. One answer is read at a time: another answer's button stops
// the first; a tap on the reading answer's button pauses it, another tap resumes it.

import { reportError, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import type { ResolvedVoice } from "./choice.ts";
import { MAX_SPEAK_TEXT, TTS_PATH } from "./contract.ts";
import { speechChunks } from "./voice/speech-text.ts";

/** Whether an answer is being read: its key, and whether it plays or is paused. */
export type ReadingState = { readonly key: string | undefined; readonly status: "idle" | "playing" | "paused" };

const IDLE: ReadingState = { key: undefined, status: "idle" };

let state: ReadingState = IDLE;
const listeners = new Set<() => void>();

function publish(next: ReadingState): void {
	state = next;
	for (const listener of listeners) listener();
}

/** Follows what is read aloud (for `useSyncExternalStore`). */
export function subscribeReading(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** What is read aloud now. */
export function readingState(): ReadingState {
	return state;
}

/** The headers that sign a request in as the page's person (as the sample's, page-fetch.ts). */
function signedIn(): Record<string, string> {
	const token = localStorage.getItem(SIGN_IN_STORAGE) ?? "";
	return token === "" ? {} : { Authorization: `Bearer ${token}` };
}

/** The reading under way (playing or paused), if any. */
let current: Reading | undefined;

/** A tap on the answer `key`'s speak button: reads it, pauses or resumes it; another answer's reading stops. */
export function toggleReading(key: string, markdown: string, voice: ResolvedVoice): void {
	const reading = current;
	if (reading !== undefined && reading.key === key) {
		if (state.status === "playing") reading.pause();
		else if (state.status === "paused") reading.resume();
		return;
	}
	readAnswer(key, markdown, voice);
}

/** Reads the answer `key` from its start (its speak button; the reply to a dictated message with "Read replies aloud"): another answer's reading stops. */
export function readAnswer(key: string, markdown: string, voice: ResolvedVoice): void {
	current?.stop();
	const chunks = speechChunks(markdown, MAX_SPEAK_TEXT);
	if (chunks.length === 0) return;
	const next = new Reading(key, chunks, voice);
	current = next;
	publish({ key, status: "playing" });
	void next.run();
}

/** Stops reading any answer. */
export function stopReading(): void {
	current?.stop();
}

/** One answer being read: its chunks, one after the other, through the page's AudioContext. */
class Reading {
	readonly key: string;
	readonly #context: AudioContext;
	readonly #chunks: readonly string[];
	readonly #voice: ResolvedVoice;
	#source: AudioBufferSourceNode | undefined;
	#cancelled = false;

	constructor(key: string, chunks: readonly string[], voice: ResolvedVoice) {
		this.key = key;
		this.#chunks = chunks;
		this.#voice = voice;
		// Made in the tap that called us, so the browser lets it play.
		this.#context = new AudioContext();
		void this.#context.resume().catch(() => {});
	}

	/** Plays the chunks in order and ends the reading; a cancelled one ends at once. */
	async run(): Promise<void> {
		try {
			for (const chunk of this.#chunks) {
				if (this.#cancelled) return;
				const reply = await fetch(TTS_PATH, {
					method: "POST",
					headers: { ...signedIn(), "Content-Type": "application/json" },
					body: JSON.stringify({
						text: chunk,
						...(this.#voice.voice === "" ? {} : { voice: this.#voice.voice }),
						speed: this.#voice.speed,
						...(this.#voice.language === undefined ? {} : { language: this.#voice.language }),
					}),
				});
				if (!reply.ok) throw new Error(`HTTP ${reply.status}`);
				const buffer = await this.#context.decodeAudioData(await reply.arrayBuffer());
				if (this.#cancelled) return;
				await this.#play(buffer);
			}
			this.#end();
		} catch (error) {
			if (!this.#cancelled) reportError("badlogic.voice: reading an answer aloud", error);
			this.#end();
		}
	}

	/** Pauses: the AudioContext stops, and the chunk playing goes on from where it was on `resume`. */
	pause(): void {
		if (this.#cancelled) return;
		publish({ key: this.key, status: "paused" });
		void this.#context.suspend().catch(() => {});
	}

	/** Resumes a paused reading. */
	resume(): void {
		if (this.#cancelled) return;
		publish({ key: this.key, status: "playing" });
		void this.#context.resume().catch(() => {});
	}

	/** Stops reading: the chunk playing ends, what is left is not asked for. */
	stop(): void {
		if (this.#cancelled) return;
		this.#cancelled = true;
		try {
			this.#source?.stop();
		} catch {}
		void this.#context.close().catch(() => {});
		if (current === this) current = undefined;
		if (state.key === this.key) publish(IDLE);
	}

	/** Plays one decoded chunk and settles once it ended (or was stopped). */
	#play(buffer: AudioBuffer): Promise<void> {
		return new Promise((resolve) => {
			const source = this.#context.createBufferSource();
			source.buffer = buffer;
			source.connect(this.#context.destination);
			source.onended = () => {
				if (this.#source === source) this.#source = undefined;
				resolve();
			};
			this.#source = source;
			source.start();
		});
	}

	/** The last chunk ended: the reading is over. */
	#end(): void {
		if (this.#cancelled) return;
		this.#cancelled = true;
		void this.#context.close().catch(() => {});
		if (current === this) current = undefined;
		if (state.key === this.key) publish(IDLE);
	}
}
