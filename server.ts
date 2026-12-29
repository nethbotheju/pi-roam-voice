// Voice mode on the server: the store, the speech server of its own, the Speech service kind (seeded in Global) and what people see of it, the voice
// room's bridge to the speech service, the routes (samples, the page's voice log, the token drop), and the preferences
// (the person's voice and pause), and the speech service tools' switches.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { serveBridge } from "./bridge.ts";
import {
	CuePreference,
	DictationPreference,
	PausePreference,
	SPEECH_SWITCHES,
	SpeechToolsKind,
	VoicePreference,
	WalkiePreference,
} from "./contract.ts";
import { serveOwnSpeech } from "./own-speech.ts";
import { voicePlugin } from "./plugin.ts";
import { serveRoutes } from "./routes.ts";
import { serveSpeech } from "./speech.ts";
import { serveStore } from "./store.ts";

/** The switches off, per speech service tools thing. */
const SpeechSwitches = voicePlugin.thingValue(SpeechToolsKind, "switches", switchesValue(SPEECH_SWITCHES));

export default defineFacet((host, self) => {
	serveToolSwitches(host, SpeechToolsKind, SPEECH_SWITCHES, SpeechSwitches);
	serveStore(host);
	serveOwnSpeech(host);
	serveSpeech(host);
	serveBridge(host);
	serveRoutes(host);
	self.contribute(Preferences, [
		VoicePreference,
		PausePreference,
		WalkiePreference,
		DictationPreference,
		CuePreference,
	]);
});
