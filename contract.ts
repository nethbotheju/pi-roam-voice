// Voice mode's names, as data every facet imports:
//
// - the Speech service (`badlogic.voice.speech`): where pi-speech runs, this machine or another one's address and token,
//   one in Pi, seeded in Global so every session reaches it; the token is kept in Secrets and never leaves the server.
//   Admins of Global (the owner) manage it.
// - the speech service tools (`badlogic.voice.tools`): the set a place's agents get the tools over the speech service
//   from. Voice mode itself never depends on it.
// - `VoiceService` (on the server): the service's voices for every person, and a single-use address of a
//   conversation's voice room for a person who may send to its agent.
// - `VoiceMode` (on a session's worker): a person's voice mode in one conversation, which turns the prompt section on
//   (short spoken answers), for whoever may send there.
// - the person's voice (voice, speed, language) and their pause before an utterance is sent: preferences, so
//   each person keeps one choice on every browser and in every conversation.
// - the routes: the voice room's socket, a voice's sample, the page's voice log, and the token drop.

import {
	admin,
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";

/** A speech service's address (`https://voice.example.com`). */
export const SpeechUrl = str({ min: 1, max: 500, pattern: "^https?://[^\\s/]+(/[^\\s]*)?$" });

/** A speech service's bearer token. */
export const SpeechToken = str({ min: 1, max: 4096 });

/** A voice's id (`supertonic-F1`). */
export const VoiceId = str({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });

/** A language: the service's ISO 639-1 code ("en", "de"), a BCP 47 tag accepted too ("pt-BR"). */
export const Language = str({ min: 2, max: 20, pattern: "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$" });

/** The speech server's voices and languages, with its defaults. */
export const Voices = obj({
	voices: arr(obj({ id: str(), name: str() })),
	languages: arr(obj({ id: str(), name: str() })),
	defaultVoice: str(),
	defaultLanguage: str(),
});
export type Voices = Static<typeof Voices>;

/**
 * Why the speech server can't be used: it doesn't answer (`detail`: why), it refuses the token, it is no pi-speech, it
 * is too old (`detail`: its version), or its models aren't there yet (`detail`: the percent downloaded, "" while none
 * is).
 */
export const ServiceFailure = obj({ kind: oneOf("unreachable", "token", "other", "old", "models"), detail: str() });
export type ServiceFailure = Static<typeof ServiceFailure>;

/**
 * A person's voice: one of the speech server's, the speed, and the language it speaks. `engine` is always `ENGINE`: it is
 * from versions whose speech service had several, and dropping it would change what is stored.
 */
export const VoiceChoice = obj({
	engine: VoiceId,
	voice: VoiceId,
	speed: num({ min: 0.5, max: 2 }),
	language: opt(Language),
});
export type VoiceChoice = Static<typeof VoiceChoice>;

/** The `engine` of every `VoiceChoice`. */
export const ENGINE = "supertonic";

/**
 * What the speech server that ships with the plugin is doing: `supported` where the plugin has one for this machine;
 * `done` of `total` bytes while its models download; `problem` why it failed (it tries again by itself).
 */
export const OwnProgress = obj({
	supported: bool(),
	phase: oneOf("off", "starting", "downloading", "ready", "failed"),
	done: num(),
	total: num(),
	problem: union([str(), nul()]),
});
export type OwnProgress = Static<typeof OwnProgress>;

/**
 * What stands between a person and voice mode: nothing (`ready`); nobody set this machine up yet (`unasked`: the voices'
 * licence to accept, then the download); it starts, downloads (`percent` of `total` bytes) or failed (`problem`; it tries
 * again by itself); or an address elsewhere is needed, missing or not usable (`elsewhere`).
 */
export const Setup = obj({
	state: oneOf("ready", "unasked", "starting", "downloading", "failed", "elsewhere"),
	percent: num(),
	total: num(),
	problem: union([str(), nul()]),
});
export type Setup = Static<typeof Setup>;

/** Version 1 of `SpeechKind`: an address and a token. */
const SpeechKindV1 = voicePlugin.thing("speech", {
	version: 1,
	// Agents never make one: they disable it at a place only as Admin, people as Editor.
	placeAtLeast: { people: editor, agents: admin },
	state: { url: str(), tokenSet: bool() },
	methods: {
		/** Sets the service's address. */
		setUrl: method(obj({ url: SpeechUrl })),
		/** Replaces the token (kept in Secrets). */
		setToken: method(obj({ token: SpeechToken })),
		/**
		 * A single-use address (5 minutes) that takes the token as a POST's body from a shell on the server's machine
		 * (`curl --data-binary @-`), so the token never passes through a transcript or a tool call.
		 */
		tokenDrop: method(obj({}), obj({ path: str(), expiresAt: EpochMs })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["url", "tokenSet"], atLeast: viewer },
		manage: {
			label: messages.message("tickManage"),
			gives: ["read", "setUrl", "setToken", "tokenDrop"],
			atLeast: admin,
		},
	},
	seed: { name: "Speech service", input: {} },
});

/** Version 2: it may run on this machine. */
const SpeechKindV2 = SpeechKindV1.evolve((e) =>
	e
		.addState("own", bool())
		.addState("ownProgress", OwnProgress)
		.addMethod("setOwn", obj({ own: bool() }), nul())
		.changeTick("read", { gives: ["url", "tokenSet", "own", "ownProgress"] })
		.changeTick("manage", { gives: ["read", "setUrl", "setToken", "tokenDrop", "setOwn"] }),
);

/**
 * The speech service: one in Pi, in Global, always pi-speech; where it runs: on this machine (`own`: the plugin's own,
 * the default where it has one for the machine), or on another one at an address, with whether its token is set (the
 * token stays in Secrets). `asked`: somebody chose this machine (`setOwn`); only then it starts and
 * downloads its models: once a person accepted the voices' licence (`VoiceService`'s `setUp`).
 */
export const SpeechKind = SpeechKindV2.evolve((e) =>
	e.addState("asked", bool()).changeTick("read", { gives: ["url", "tokenSet", "own", "ownProgress", "asked"] }),
);

/** The speech service's id. */
export type SpeechId = IdOf<typeof SpeechKind>;

/** The speech service's id as a schema. */
export const SpeechId = str<SpeechId>({ min: 1, max: 100 });

/**
 * The switches of the agents' tools over the speech service, in the order Settings shows them: each the last part of its
 * tool's name (`badlogic__voice__speech__read`).
 */
export const SPEECH_SWITCHES = ["read", "configure", "drop"] as const;

/**
 * The speech service tools: which of the tools over the speech service a place's agents have, a switch per tool, one set
 * in Pi with every tool on. What they may do with the service stays the service's: its Read and Manage.
 */
export const SpeechToolsKind = voicePlugin.thing("tools", toolSwitches(SPEECH_SWITCHES, "Speech service tools"));

/** The address a speech service starts with: none until its admin sets one. */
export const NO_URL = "";

/**
 * The speech service as people use it (on the server): its voices (null while it isn't set up or can't be used:
 * `failure` says why) and its version, how far it is set up (`setup`) and `setUp`, `refresh` asking it again, and `roomUrl`, a single-use address of
 * a conversation's voice room for the calling person, who may send to the conversation's agent.
 */
export const VoiceService = voicePlugin.remote("service", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** Voice mode is offered: the service is set up, and nothing but a passing silence keeps it from being used. */
		configured: bool(),
		voices: union([Voices, nul()]),
		failure: union([ServiceFailure, nul()]),
		version: union([str(), nul()]),
		setup: Setup,
		/** Whether the caller may set it up: Manage on the speech service, an Admin of Global. */
		manage: bool(),
		/** How many bytes this machine's models take on the disk (0: none; 0 too for who may not manage it). */
		stored: num(),
	},
	methods: {
		refresh: method(),
		/**
		 * Accepts the voices' licence for this Pi (kept with who did and when) and has this machine's speech server
		 * download its models and start; again: tries what failed again. For whoever may manage the speech service.
		 */
		setUp: method(),
		/**
		 * Stops this machine's speech server, deletes its models and forgets the acceptance: voice mode here is as
		 * before its setup. Refused while it starts or downloads. For whoever may set it up.
		 */
		removeModels: method(),
		roomUrl: method(obj({ session: SessionId, conversation: ConversationKey }), obj({ url: str() })),
	},
});

/**
 * A person's voice mode in one conversation (on the session's worker): `on` is the caller's; while anyone's is on, the
 * conversation's prompt asks for short spoken answers, in `language` when it isn't English. Send (whoever may send to
 * the agent) switches it; it lasts while the person's page holds it.
 */
export const VoiceMode = voicePlugin.remote("mode", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { on: bool() },
	methods: { set: method(obj({ on: bool(), language: opt(Language) })) },
	ticks: {
		read: { gives: ["on"] },
		send: { gives: ["on", "set"] },
	},
});

/** The person's voice; null: the speech service's default. */
export const VoicePreference = voicePlugin.preference<VoiceChoice | null>("voice", {
	version: 1,
	schema: union([VoiceChoice, nul()]),
	default: null,
});

/** The shortest, longest and default pause (seconds of silence) that ends an utterance. */
export const MIN_PAUSE = 0.5;
export const MAX_PAUSE = 2;
export const DEFAULT_PAUSE = 0.8;

/** The person's pause before what they said is sent. */
export const PausePreference = voicePlugin.preference<number>("pause", {
	version: 1,
	schema: num({ min: MIN_PAUSE, max: MAX_PAUSE }),
	default: DEFAULT_PAUSE,
});

/**
 * The person's walkie-talkie mode: voice mode's microphone stays on, but nothing is sent when pauses come; what they
 * say is gathered from the wake word ("walkie …") and sent as one message when they end with the end word ("… over").
 * Off: each utterance is sent as it always was.
 */
export const WalkieChoice = obj({
	on: bool(),
	wake: str({ min: 1, max: 40 }),
	end: str({ min: 1, max: 40 }),
});
export type WalkieChoice = Static<typeof WalkieChoice>;

/** Walkie-talkie mode's words and switch as they start. */
export const WALKIE_DEFAULT: WalkieChoice = { on: false, wake: "walkie", end: "over" };

/** The person's walkie-talkie mode and its words. */
export const WalkiePreference = voicePlugin.preference<WalkieChoice>("walkie", {
	version: 1,
	schema: WalkieChoice,
	default: WALKIE_DEFAULT,
});

/**
 * The person's dictation: the microphone beside Send records what they say into the text box (not sent, the prompt
 * unchanged). `read`: after a dictated message is sent, read the reply aloud and ask the agent for short spoken
 * answers (the voice prompt section), as voice mode does.
 */
export const DictationChoice = obj({ read: bool() });
export type DictationChoice = Static<typeof DictationChoice>;

/** Dictation's switch as it starts: the reply stays text. */
export const DICTATION_DEFAULT: DictationChoice = { read: false };

/** The person's dictation setting: whether its replies are read aloud. */
export const DictationPreference = voicePlugin.preference<DictationChoice>("dictation", {
	version: 1,
	schema: DictationChoice,
	default: DICTATION_DEFAULT,
});

/** The person's sound cues in live voice mode: soft chimes when the microphone opens, thinking starts, and listening resumes. */
export const CuePreference = voicePlugin.preference<boolean>("cues", {
	version: 1,
	schema: bool(),
	default: true,
});

/** `WS <ROOM_PATH>/<session>/<conversation>`: the person's voice room of a conversation (a single-use address). */
export const ROOM_PATH = voicePlugin.route("room");

/** `GET <SAMPLE_PATH>?voice&speed&language`: a short sample of a voice as audio/wav, for a signed-in person. */
export const SAMPLE_PATH = voicePlugin.route("sample");

/** `POST <LOG_PATH>` `{ client, events: [{ t, message }] }`: the page's voice diagnostics, into the server's log. */
export const LOG_PATH = voicePlugin.route("log");

/** `POST <TTS_PATH>`: text to read aloud, answered audio/wav, for a signed-in person (an answer's speak button). */
export const TTS_PATH = voicePlugin.route("tts");

/** `GET <CUE_PATH>/<cue>.wav`: voice mode's cue sounds as audio/wav (public: the page's audio elements carry no token). */
export const CUE_PATH = voicePlugin.route("cue");

/** `POST <TOKEN_PATH>/<nonce>`: the token drop's address (`SpeechKind.tokenDrop`), the token as the body. */
export const TOKEN_PATH = voicePlugin.route("token");

/** What a voice's sample says, by language (English for one without a sentence here). */
export const SAMPLE_TEXT: Readonly<Record<string, string>> = {
	de: "Hallo! So klinge ich, wenn ich dir meine Antworten vorlese.",
	en: "Hi. This is how I sound when I read my answers to you.",
};

/** The longest text one speech request synthesizes: the page sends a sentence or two at a time. */
export const MAX_SPEAK_TEXT = 2000;
