// The dictate button beside Send: a microphone that records what the person says into the text box. It is not voice
// mode: nothing is sent while it records and the prompt is not changed. While recording, the composer shows a cross
// (drop it), the sound's wave, and a check (put the words into the text box as a draft); a long pause after words
// finishes it too. With "Read replies aloud" on (Voice settings, off by default), the answer to a dictated message
// is read aloud and the voice prompt section is on while waiting for it.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { reportError, type Watchable } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ConversationView,
	useAction,
	useHeld,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type CSSProperties,
	type ReactElement,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { resolved } from "./choice.ts";
import { DictationPreference, PausePreference, VoiceMode, VoicePreference, VoiceService } from "./contract.ts";
import { CancelIcon, ConfirmIcon, MicIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { readAnswer, readingState, subscribeReading } from "./read-aloud.ts";
import { responses } from "./voice/answers.ts";
import {
	cancelDictation,
	dictationLevel,
	dictationState,
	finishDictation,
	startDictation,
	subscribeDictation,
} from "./voice/dictation.ts";
import { follow } from "./voice/engine.ts";
import styles from "./voice.module.css";
import { live, voiceModeRunning } from "./voice-button.tsx";

/** The dictate button: only in a session's conversation. */
export function DictateButton({ where, insert }: ComposerButtonProps) {
	if (where.session === undefined || where.conversation === undefined) return null;
	return <DictateControl conversation={where.conversation} insert={insert} session={where.session} />;
}

/** What the control reads of the speech service: how far it is set up, and its voices (for the voice of a reply). */
const SERVICE_READ = ["setup", "voices"] as const;

/** The service's one object. */
const NO_PARAMS = {};

/** A hold reading no member. */
const NO_READ = [] as const;

function DictateControl({
	session,
	conversation,
	insert,
}: {
	readonly session: NonNullable<ComposerButtonProps["where"]["session"]>;
	readonly conversation: NonNullable<ComposerButtonProps["where"]["conversation"]>;
	readonly insert: ComposerButtonProps["insert"];
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const state = useSyncExternalStore(subscribeDictation, dictationState);
	const reading = useSyncExternalStore(subscribeReading, readingState);
	// Voice mode (live) running here owns the microphone: dictation waits until it is off.
	useSyncExternalStore(live.subscribe, () => live.version);
	const service = useHeld(VoiceService, NO_PARAMS, SERVICE_READ);
	const serviceHeld = service.kind === "ready" ? service.held : undefined;
	const ready = serviceHeld?.data.setup.state === "ready";
	const params = useMemo(() => ({ session, conversation }), [session, conversation]);
	const feedHold = useHeld(AgentConversation, params, NO_READ);
	const feed = feedHold.kind === "ready" ? feedHold.held : undefined;
	const modeHold = useHeld(VoiceMode, params, NO_READ);
	const mode = modeHold.kind === "ready" ? modeHold.held.can.send : undefined;
	const [choice] = usePreference(VoicePreference);
	const [pause] = usePreference(PausePreference);
	const [dictation] = usePreference(DictationPreference);
	const voices = serviceHeld?.data.voices ?? null;
	const { overlap: ask } = useAction(serviceHeld);
	const { overlap: run } = useAction(feed);
	const { overlap: switchRun } = useAction(mode);
	/** Waiting for the reply to a dictated message ("Read replies aloud"): the answers present when it was sent. */
	const [awaiting, setAwaiting] = useState<{ readonly before: ReadonlySet<string> } | undefined>(undefined);
	/** The answer whose reading started for that reply; when another (or none) reads, the voice prompt section goes off. */
	const readingKey = useRef<string | undefined>(undefined);

	// The next finished answer (one that wasn't there when the dictation ended) is read aloud.
	useEffect(() => {
		if (awaiting === undefined) return;
		const view = feed?.can.read?.view as Watchable<ConversationView | null> | undefined;
		if (view === undefined) return;
		let done = false;
		const stop = follow(
			view,
			run,
			(value) => {
				if (done || value === null || value === undefined) return;
				for (const answer of responses(value)) {
					if (!answer.done || awaiting.before.has(answer.key)) continue;
					done = true;
					readingKey.current = answer.key;
					readAnswer(answer.key, answer.text, resolved(voices, choice));
					if (readingState().key !== answer.key) {
						// Nothing to say of it: the voice prompt section goes off at once.
						readingKey.current = undefined;
						if (mode !== undefined) void switchRun((ctx) => mode.set({ on: false }, ctx));
					}
					setAwaiting(undefined);
					return;
				}
			},
			(why) => console.warn(`[voice] dictation reply: ${why}`),
		);
		return stop;
	}, [awaiting, feed, run, voices, choice, mode, switchRun]);

	// Another answer is read (or the reading ended): the voice prompt section goes off again.
	useEffect(() => {
		if (readingKey.current === undefined || reading.key === readingKey.current) return;
		readingKey.current = undefined;
		if (mode !== undefined) void switchRun((ctx) => mode.set({ on: false }, ctx));
	}, [reading, mode, switchRun]);

	const start = (): void => {
		if (serviceHeld === undefined || voiceModeRunning(session, conversation)) return;
		startDictation({
			address: async () => {
				const result = await ask((ctx) => serviceHeld.plain.roomUrl({ session, conversation }, ctx));
				if (result.kind === "failed") throw new Error(result.error);
				return result.value.url;
			},
			silence: pause,
			onFinish: (text) => {
				insert(text);
				if (!dictation.read || mode === undefined) return;
				const language = resolved(voices, choice).language;
				void switchRun((ctx) => mode.set({ on: true, ...(language === undefined ? {} : { language }) }, ctx)).then(
					(done) => {
						if (done.kind === "failed") reportError("badlogic.voice: voice mode's switch", done.error);
					},
				);
				let before: string[] = [];
				try {
					const view = feed?.can.read?.view as Watchable<ConversationView | null> | undefined;
					const value = view?.value ?? null;
					if (value) before = responses(value).map((answer) => answer.key);
				} catch {
					// The conversation's reference ended: every finished answer is new then.
				}
				setAwaiting({ before: new Set(before) });
			},
		});
	};

	if (!ready) return null;
	// Voice mode (live) running here owns the microphone: its button is the composer's only voice button then.
	if (state.status === "recording") {
		return (
			<span className={styles.dictating} data-voice-dictate="recording">
				<IconButton aria-label={t("dictateCancel")} data-voice-dictate-cancel="" onClick={() => cancelDictation()}>
					<CancelIcon />
				</IconButton>
				<Waveform />
				<IconButton aria-label={t("dictateDone")} data-voice-dictate-done="" onClick={() => finishDictation()}>
					<ConfirmIcon />
				</IconButton>
			</span>
		);
	}
	if (voiceModeRunning(session, conversation)) return null;
	return (
		<Tip disabled={narrow} label={t("dictate")}>
			<IconButton aria-label={t("dictate")} data-voice-dictate="idle" onClick={start}>
				<MicIcon />
			</IconButton>
		</Tip>
	);
}

/** The sound's wave while dictating: bars whose heights follow the microphone's loudness, frame by frame. */
function Waveform() {
	const ref = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		let frame = requestAnimationFrame(function draw() {
			ref.current?.style.setProperty("--level", dictationLevel().toFixed(3));
			frame = requestAnimationFrame(draw);
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	return (
		<span aria-hidden="true" className={styles.wave} data-voice-wave="" ref={ref}>
			{[0.3, 0.5, 0.75, 0.95, 1, 0.8, 0.6, 0.45, 0.3].map((bar) => (
				<span className={styles.waveBar} key={bar} style={{ "--bar": bar } as CSSProperties} />
			))}
		</span>
	);
}

/** A button's tooltip on a desktop; none on a phone, where there is no pointer to rest. */
function Tip({
	label,
	disabled,
	children,
}: {
	readonly label: string;
	readonly disabled: boolean;
	readonly children: ReactElement;
}) {
	return (
		<Tooltip.Root disabled={disabled}>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
