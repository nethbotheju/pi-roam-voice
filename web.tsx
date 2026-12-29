// Voice mode on the page: the microphone beside Send in every session's composer and its line under the composer, the
// Voice section of the person's own settings, the Speech service's look and Settings part, the speech service tools'
// switches, and the texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, CloudIcon, Components, componentOf, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { AnswerFoot, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { SPEECH_SWITCHES, SpeechKind, SpeechToolsKind } from "./contract.ts";
import { DictateButton } from "./dictate-button.tsx";
import { MicIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";
import { SpeakAnswerFoot } from "./speak-answer.tsx";
import { SETTINGS_READ, SpeechSettings } from "./speech-settings.tsx";
import { VoiceButton, VoiceStatus } from "./voice-button.tsx";
import { VoiceSection } from "./voice-settings.tsx";

export default defineFacet((_host, self) => {
	// Every finished answer's foot gets the speak button (the built-in foot's pieces plus it).
	self.contribute(Components, [componentOf(AnswerFoot, SpeakAnswerFoot, { replaces: true })]);
	composerPart(self, { slot: "controls", part: voicePlugin.id("dictate"), component: DictateButton });
	composerPart(self, { slot: "controls", part: voicePlugin.id("mic"), component: VoiceButton });
	composerPart(self, { slot: "below", part: voicePlugin.id("status"), component: VoiceStatus });
	preferenceSection(self, {
		name: "voice",
		title: messages.message("section"),
		icon: MicIcon,
		component: VoiceSection,
	});
	thingPage(self, SpeechKind, {
		title: messages.message("speech"),
		icon: CloudIcon,
		views: [],
		// Configuration, not content: it shapes how voice mode works everywhere below Global (Settings lists it with
		// the configuration, shared through its place).
		configuration: true,
		settings: { component: SpeechSettings, read: SETTINGS_READ },
	});
	switchesPage(self, SpeechToolsKind, {
		title: messages.message("toolsTitle"),
		icon: CloudIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: SPEECH_SWITCHES,
		labels: {
			read: { label: messages.message("toolRead") },
			configure: { label: messages.message("toolConfigure"), line: messages.message("toolAdmin") },
			drop: { label: messages.message("toolDrop"), line: messages.message("toolAdmin") },
		},
	});
	self.contribute(Translations, messages.translations);
});
