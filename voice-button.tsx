// Voice mode in a session's composer, beside Send: a microphone for whoever may send to the conversation's agent, while
// the speech server can be used, or can be set up on this machine (`voice-setup.tsx`: the first tap asks, then it
// downloads, then voice mode starts by itself). A tap turns voice mode on (the microphone's permission, the audio
// unlocked in that tap); on, it is an orb showing what voice mode does (listening, hearing you, the agent working,
// preparing speech, speaking) that pulses with the sound, beside a mute switch. A tap on the orb stops the speech while
// an answer is read, lets blocked audio play, else turns voice mode off. The state and an error are its label and
// title; under the composer only an error shows, while it lasts (`VoiceStatus`).
//
// The engine (`voice/engine.ts`, p2's) is one per conversation shown: leaving the conversation (another session, a
// subagent's tab) suspends its voice mode, coming back starts it again until a tap turns it off; closing the page ends
// it. Each utterance becomes the person's message (AgentConversation's Send, as the composer's), the agent's answers
// are read aloud in the person's voice (their preference), and the prompt asks for spoken answers while it runs
// (`VoiceMode`, on the session's worker).

import { Composer, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { type Context, reportError, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type Action, type Held, useAction, useHeld, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type CSSProperties,
	useEffect,
	useLayoutEffect,
	useMemo,
	useReducer,
	useRef,
	useSyncExternalStore,
} from "react";
import { resolved } from "./choice.ts";
import {
	CuePreference,
	PausePreference,
	VoiceMode,
	VoicePreference,
	VoiceService,
	type Voices,
	WalkiePreference,
} from "./contract.ts";
import { LiveIcon, LiveMutedIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { sendLog } from "./page-fetch.ts";
import { dictationState, subscribeDictation } from "./voice/dictation.ts";
import { microphoneError, type VoiceChat, VoiceEngine, type VoicePhase } from "./voice/engine.ts";
import styles from "./voice.module.css";
import { SetupSheet, tapOf, useSetupText } from "./voice-setup.tsx";

/**
 * The engines of the conversations shown in this page, by `session#conversation`, and a count of their changes: what
 * the line under the composer follows.
 */
export const live = {
	engines: new Map<string, VoiceEngine>(),
	listeners: new Set<() => void>(),
	version: 0,
	changed(): void {
		live.version++;
		for (const listener of live.listeners) listener();
	},
	subscribe(listener: () => void): () => void {
		live.listeners.add(listener);
		return () => {
			live.listeners.delete(listener);
		};
	},
};

/** What the line reads of the speech service. */
const STATUS_READ = ["setup"] as const;

/**
 * Under the composer: how far voice mode's setup is where it is waited for, and voice mode's error in its conversation,
 * while it lasts; nothing while voice mode works.
 */
export function VoiceStatus({ where }: ComposerButtonProps) {
	useSyncExternalStore(live.subscribe, () => live.version);
	const dictation = useSyncExternalStore(subscribeDictation, dictationState);
	const service = useHeld(VoiceService, NO_PARAMS, STATUS_READ);
	const setup = service.kind === "ready" ? service.held.data.setup : undefined;
	const setupText = useSetupText()(setup);
	if (where.session === undefined || where.conversation === undefined) return null;
	const key = `${where.session}#${where.conversation}`;
	const engine = live.engines.get(key);
	const refusal = engine?.running ? undefined : refused.get(key);
	if (engine !== undefined && !engine.running && (refusal !== undefined || (setupText && remembered.has(key)))) {
		const failed = refusal !== undefined || setup?.state === "failed";
		return (
			<span
				className={failed ? styles.failed : styles.going}
				data-voice-line={failed ? "error" : "setup"}
				role={failed ? "alert" : "status"}
			>
				{refusal ?? setupText}
			</span>
		);
	}
	// A dictation that ended badly (its microphone refused, the speech service gone): why, until the next one.
	if (dictation.error !== undefined) {
		return (
			<span aria-live="polite" className={styles.failed} data-voice-line="error" role="alert">
				{dictation.error}
			</span>
		);
	}
	// Only an error, while it lasts (a failure that turned voice mode off stays until the next start); the orb shows
	// the state.
	const error = engine?.error;
	if (engine === undefined || error === undefined || (!engine.running && engine.phase !== "error")) return null;
	return (
		<span aria-live="polite" className={styles.failed} data-voice-line="error" role="alert">
			{error}
		</span>
	);
}

/** Every engine made in this page, by conversation (several composers may show one). */
const all = new Map<string, Set<VoiceEngine>>();

/** Whether voice mode (live) runs in the conversation `session#conversation` in this page. */
export function voiceModeRunning(session: string, conversation: string): boolean {
	return [...(all.get(`${session}#${conversation}`) ?? [])].some((engine) => engine.running);
}

/** Whether another engine of conversation `key` runs: its microphone would hear the same answers. */
function othersRunning(key: string, engine: VoiceEngine): boolean {
	return [...(all.get(key) ?? [])].some((other) => other !== engine && other.running);
}

/** Stops the other engines of conversation `key`: one microphone and one playback per conversation. */
function stopOthers(key: string, engine: VoiceEngine): void {
	for (const other of all.get(key) ?? []) if (other !== engine) other.stop();
}

/** The composer's voice control: only in a session's conversation. */
export function VoiceButton({ where, insert }: ComposerButtonProps) {
	if (where.session === undefined || where.conversation === undefined) return null;
	return <VoiceControl conversation={where.conversation} insert={insert} session={where.session} />;
}

/** What the control reads of the speech service: how far it is set up, and its voices (the engine's choice). */
const SERVICE_READ = ["voices", "setup"] as const;

/** The conversation and the voice mode switch: nothing of their state is shown (the engine follows the view). */
const NO_READ = [] as const;

/** The service's one object. */
const NO_PARAMS = {};

/**
 * The conversations whose voice mode is on in this page (`session#conversation`): leaving one suspends it (the
 * microphone, the room and the audio let go), coming back starts it again. Only a tap turning it off forgets it;
 * closing the page forgets everything.
 */
const remembered = new Set<string>();

/** Why voice mode can't start or ended, by conversation: the microphone refused ahead, its models removed. */
const refused = new Map<string, string>();

/** As a page opened anew (tests). */
export function forgetAll(): void {
	remembered.clear();
	refused.clear();
}

/** The setup's sheet. */
const SETUP = "voice-setup";

/**
 * Has voice mode start in conversation `key` once it is ready. The browser asks for the microphone now, in the tap,
 * rather than minutes later out of nowhere; a refusal is said at once and takes the wait back.
 */
async function waitFor(key: string): Promise<void> {
	remembered.add(key);
	refused.delete(key);
	live.changed();
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		for (const track of stream.getTracks()) track.stop();
	} catch (error) {
		remembered.delete(key);
		refused.set(key, microphoneError(error));
		live.changed();
	}
}

function VoiceControl({
	session,
	conversation,
	insert,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly insert: ComposerButtonProps["insert"];
}) {
	// What this page remembers of its conversations (a wait for voice mode, a refused microphone) shows here too.
	useSyncExternalStore(live.subscribe, () => live.version);
	// While dictation records, the composer is its own (the cross, the wave, the check): voice mode's button steps aside.
	const dictating = useSyncExternalStore(subscribeDictation, dictationState).status === "recording";
	const { t } = useMessages(messages);
	const params = useMemo(() => ({ session, conversation }), [session, conversation]);
	const service = useHeld(VoiceService, NO_PARAMS, SERVICE_READ);
	const feedHold = useHeld(AgentConversation, params, NO_READ);
	const modeHold = useHeld(VoiceMode, params, NO_READ);
	const serviceHeld = service.kind === "ready" ? service.held : undefined;
	const feed = feedHold.kind === "ready" ? feedHold.held : undefined;
	const mode = modeHold.kind === "ready" ? modeHold.held.can.send : undefined;
	const setup = serviceHeld?.data.setup;
	const ready = setup?.state === "ready";
	const setupText = useSetupText()(setup);
	const sheet = useSheet();
	const [choice] = usePreference(VoicePreference);
	const [pause] = usePreference(PausePreference);
	const [walkie] = usePreference(WalkiePreference);
	const [cues] = usePreference(CuePreference);
	const voices = serviceHeld?.data.voices ?? null;
	const engine = useVoiceEngine({ session, conversation, feed, serviceHeld, voices, choice, mode, ready });
	const key = `${session}#${conversation}`;

	// The person's pause reaches the room (again after each welcome: the engine keeps it).
	useEffect(() => engine.setPause(pause), [engine, pause]);

	// The person's walkie-talkie mode and its words reach the engine.
	useEffect(() => engine.setWalkie(walkie.on, walkie), [engine, walkie]);

	// The person's sound cues reach the engine.
	useEffect(() => engine.setCues(cues), [engine, cues]);

	// Walkie-talkie mode gathers into the composer's text box (each new part inserted as it is heard); the end word
	// sends through the composer, as a press of Send does.
	const composer = Composer.useActions();
	const walkieInserted = useRef("");
	// biome-ignore lint/correctness/useExhaustiveDependencies: engine.walkieDraft and engine.walkieSubmit are the changes followed.
	useEffect(() => {
		const draft = engine.walkieDraft;
		if (draft !== undefined && draft !== walkieInserted.current) {
			if (draft.startsWith(walkieInserted.current)) {
				const delta = draft.slice(walkieInserted.current.length).trim();
				if (delta !== "") insert(delta);
			}
			walkieInserted.current = draft;
		}
		const submit = engine.takeWalkieSubmit();
		if (submit !== undefined) {
			const missing = submit.startsWith(walkieInserted.current)
				? submit.slice(walkieInserted.current.length).trim()
				: "";
			if (missing !== "") insert(missing);
			walkieInserted.current = "";
			composer.submit();
		} else if (draft === undefined) {
			walkieInserted.current = "";
		}
	}, [engine, engine.walkieDraft, engine.walkieSubmit, insert, composer]);

	// The orb follows the sound frame by frame, outside React.
	const orb = useRef<HTMLSpanElement>(null);
	const on = engine.running;
	useEffect(() => {
		if (!on) return;
		let frame = requestAnimationFrame(function draw() {
			const loud = engine.phase === "hearing" || engine.phase === "speaking" || engine.phase === "listening";
			orb.current?.style.setProperty("--level", (loud ? engine.level : 0).toFixed(3));
			frame = requestAnimationFrame(draw);
		});
		return () => cancelAnimationFrame(frame);
	}, [on, engine]);

	// While the audio is held back (no gesture yet: a voice mode started again on coming back, a locked screen), the
	// next touch anywhere lets it play.
	const blocked = engine.audioBlocked;
	useEffect(() => {
		if (!blocked) return;
		const touched = () => engine.unblock();
		addEventListener("pointerdown", touched, { capture: true });
		return () => removeEventListener("pointerdown", touched, { capture: true });
	}, [blocked, engine]);

	// Its models were removed while it listened: it ends here with a sentence, and starts nowhere by itself.
	const removed = on && setup?.state === "unasked";
	const removedText = t("removedWhileOn");
	useEffect(() => {
		if (!removed) return;
		remembered.clear();
		refused.set(key, removedText);
		engine.stop();
		live.changed();
	}, [removed, removedText, engine, key]);

	// It became ready with the sheet open: voice mode starts, the sheet has nothing more to say.
	const open = sheet.isOpen(SETUP);
	useEffect(() => {
		if (ready && open) sheet.close();
	}, [ready, open, sheet]);

	const waiting = remembered.has(key) && !on;
	const tap = on ? "toggle" : tapOf(setup?.state, waiting);
	if (dictating) return null;
	if (serviceHeld === undefined || tap === "none" || feed?.can.send === undefined) return null;
	const wait = () => {
		if (!remembered.has(key)) void waitFor(key);
	};
	const forget = () => {
		remembered.delete(key);
		live.changed();
	};
	const press = () => {
		if (tap === "toggle") return toggle();
		if (tap === "forget") return forget();
		refused.delete(key);
		if (tap !== "ask") wait();
		if (tap !== "wait-quietly") sheet.open(SETUP);
	};
	const toggle = () => {
		if (engine.running && engine.audioBlocked) return engine.unblock();
		// While an answer is read, a tap stops only that; another turns voice mode off.
		if (engine.reading) return engine.interrupt();
		if (engine.running) {
			remembered.delete(key);
			engine.stop();
		} else {
			remembered.add(key);
			refused.delete(key);
			stopOthers(key, engine);
			void engine.start();
		}
	};
	const phase = engine.phase;
	const state = engine.waiting > 0 ? t("waiting", engine.waiting) : t(phaseKey(phase));
	const error = engine.error;
	const title = error === undefined ? state : `${state}: ${error}`;
	const off = setupText ?? t("voiceOn");
	const label = !on
		? error === undefined
			? off
			: `${t("error")}: ${error}. ${t("voiceOn")}`
		: engine.audioBlocked
			? t("unblock")
			: engine.reading
				? `${title}. ${t("stopSpeaking")}`
				: `${title}. ${t("voiceOff")}`;
	return (
		<span className={styles.control} data-voice={on ? phase : ready ? "off" : setup?.state}>
			{/* Walkie-talkie mode's hint, in a small bubble above the orb: the wake word before, the end word while awake. */}
			{on && engine.walkieOn ? (
				<span className={styles.walkieHint} data-voice-walkie-hint="">
					{engine.walkieAwake
						? t("walkieSend", engine.walkieWords.end)
						: t("walkieStart", engine.walkieWords.wake)}
				</span>
			) : null}
			{on ? (
				<IconButton
					aria-label={engine.muted ? t("unmute") : t("mute")}
					aria-pressed={engine.muted}
					className={styles.mute}
					data-voice-mute={engine.muted ? "on" : "off"}
					density="default"
					hierarchy="tertiary"
					onClick={() => engine.setMuted(!engine.muted)}
				>
					{engine.muted ? <LiveMutedIcon /> : <LiveIcon />}
				</IconButton>
			) : null}
			<Tooltip.Root>
				<Tooltip.Trigger
					render={
						<IconButton
							aria-label={label}
							aria-pressed={on}
							className={styles.button}
							data-voice-button={on ? "on" : "off"}
							density="default"
							hierarchy="tertiary"
							onClick={press}
						/>
					}
				>
					{on ? <span className={styles.orb} data-phase={phase} ref={orb} /> : <LiveIcon />}
					{on || (setup?.state !== "downloading" && setup?.state !== "starting") ? null : (
						<span
							aria-hidden
							className={styles.ring}
							data-state={setup.state}
							style={{ "--percent": setup.percent } as CSSProperties}
						/>
					)}
					{error === undefined && phase !== "error" && (on || setup?.state !== "failed") ? null : (
						<span aria-hidden className={styles.dot} />
					)}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner side="top">
						<Tooltip.Popup>{on ? title : error === undefined ? off : title}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
			{open ? (
				<SetupSheet
					onClose={sheet.close}
					onForget={forget}
					onWait={wait}
					refused={refused.get(key)}
					waiting={waiting}
				/>
			) : null}
		</span>
	);
}

/** A phase's words: its message's key (each phase has one of its name). */
function phaseKey(phase: VoicePhase): VoicePhase {
	return phase;
}

type EngineInputs = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly feed: Held<typeof AgentConversation> | undefined;
	readonly serviceHeld: Held<typeof VoiceService, typeof SERVICE_READ> | undefined;
	readonly voices: Voices | null;
	readonly choice: Parameters<typeof resolved>[1];
	readonly mode: Held<typeof VoiceMode>["can"]["send"];
	/** The speech server can be used. */
	readonly ready: boolean;
};

/**
 * The conversation's engine, redrawing its caller at each of its changes: its room the person's (VoiceService's
 * `roomUrl`), its chat the conversation as the person (Read, Send, Stop), its voice the person's preference against the
 * service's voices, and its switch the worker's `VoiceMode` (set while it runs, again whenever that object is new).
 */
function useVoiceEngine({
	session,
	conversation,
	feed,
	serviceHeld,
	voices,
	choice,
	mode,
	ready,
}: EngineInputs): VoiceEngine {
	const [, changed] = useReducer((count: number) => count + 1, 0);
	// The conversation's calls (sends, stops, the view's watch) may be out together, a send while one is out included
	// (`overlap`, as the composer's); the room's address is the service's.
	const { overlap: run } = useAction(feed);
	const { overlap: ask } = useAction(serviceHeld);
	const { overlap: switchRun } = useAction(mode);
	// What the engine reads when it acts (after the commit): the latest of each.
	const now = useRef({ feed, serviceHeld, voices, choice, run, ask, mode, switchRun });
	useLayoutEffect(() => {
		now.current = { feed, serviceHeld, voices, choice, run, ask, mode, switchRun };
	});
	const engine = useMemo(
		() =>
			new VoiceEngine(
				{
					address: async () => {
						const service = now.current.serviceHeld;
						if (service === undefined) throw new Error("the speech service isn't reachable yet");
						const answer = await callValue(now.current.ask, (ctx) =>
							service.plain.roomUrl({ session, conversation }, ctx),
						);
						return answer.url;
					},
				},
				() => chatOf(now.current.feed, now.current.run),
				() => resolved(now.current.voices, now.current.choice),
				() => {
					changed();
					live.changed();
				},
				() => true,
				sendLog,
			),
		[session, conversation],
	);
	const key = `${session}#${conversation}`;
	useEffect(() => {
		live.engines.set(key, engine);
		const mine = all.get(key) ?? new Set<VoiceEngine>();
		mine.add(engine);
		all.set(key, mine);
		return () => {
			// Leaving the conversation suspends its voice mode; it stays remembered.
			engine.stop();
			if (live.engines.get(key) === engine) live.engines.delete(key);
			mine.delete(engine);
			if (mine.size === 0) all.delete(key);
			live.changed();
		};
	}, [engine, key]);
	// Back on a conversation whose voice mode was on, or ready after a wait for it: it starts (blocked audio waits for a
	// touch), once somebody sees the page. Started a turn later: a mount taken back at once (StrictMode's replay) never
	// starts a second microphone.
	useEffect(() => {
		if (!ready) return;
		const start = () => {
			if (document.hidden || !remembered.has(key) || engine.running || engine.phase === "error") return;
			// One microphone per conversation in the page: a second composer of it (another pane) starts none.
			if (!othersRunning(key, engine)) void engine.start();
		};
		const starting = setTimeout(start);
		document.addEventListener("visibilitychange", start);
		return () => {
			clearTimeout(starting);
			document.removeEventListener("visibilitychange", start);
		};
	}, [engine, key, ready]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the engine reads the new feed through `now`.
	useEffect(() => engine.rebind(), [engine, feed]);
	// The person's voice reaches the room.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the engine reads the voice through `now`.
	useEffect(() => engine.voiceChanged(), [engine, voices, choice]);
	// The worker's switch follows the engine: on while it runs (set again for a new object: a worker that started
	// again forgot it), off when it stops; its language, the voice's.
	const running = engine.running;
	const language = running ? resolved(voices, choice).language : undefined;
	useEffect(() => {
		if (mode === undefined) return;
		if (!running && !wasOn.has(mode)) return;
		if (running) wasOn.add(mode);
		else wasOn.delete(mode);
		void switchRun((ctx) => mode.set({ on: running, ...(language === undefined ? {} : { language }) }, ctx)).then(
			(done) => {
				if (done.kind === "failed") reportError("badlogic.voice: voice mode's switch", done.error);
			},
		);
	}, [mode, running, language, switchRun]);
	return engine;
}

/** The switches this page set on (by their object), so turning off is said only to one that was told on. */
const wasOn = new WeakSet<object>();

/**
 * The conversation as voice mode uses it: its view (Read), sending as the person (Send), stopping the agent (Stop),
 * each call through `run`.
 */
function chatOf(feed: Held<typeof AgentConversation> | undefined, run: Action["overlap"]): VoiceChat | undefined {
	const view = feed?.can.read?.view;
	const send = feed?.can.send?.submit;
	const stop = feed?.can.stop?.abort;
	if (view === undefined || send === undefined) return undefined;
	return {
		// The feed's `view` is Durable's conversation view, sent as `unknown()` (no schema).
		view: view as VoiceChat["view"],
		chatMode: false,
		agentName: "Pi",
		run,
		// What the person says while the agent works reaches it at its next step, as a press of Send does (a message
		// that interrupts stops the run first: `voice/transcripts.ts`).
		send: (text, requestId) => callValue(run, (ctx) => send({ parts: [text], whenBusy: "steer", requestId }, ctx)),
		stop: async () => {
			if (stop !== undefined) await callValue(run, (ctx) => stop(ctx));
			return { restored: [] };
		},
	};
}

/** `call`'s value through `run`; its refusal rejects with its words (the engine reports it, or tries again). */
async function callValue<T>(run: Action["overlap"], call: (ctx: Context) => Promise<T>): Promise<T> {
	const result = await run(call);
	if (result.kind === "failed") throw new Error(result.error);
	return result.value;
}
