// The speak button of every finished answer: the `AnswerFoot` token replaced (`web.tsx`), drawing the built-in
// foot's pieces (Copy, Quote, the time) plus a speaker that reads the answer aloud in the person's voice
// (`read-aloud.ts`). While it reads, the speaker is a pause: a tap pauses, another tap resumes; another answer's
// button stops it. The answer's words are sent as `answer.markdown`: the agent's Markdown, made speakable by the
// speech text chunker.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useHeld, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactElement, useSyncExternalStore } from "react";
import { resolved } from "./choice.ts";
import { VoicePreference, VoiceService } from "./contract.ts";
import { PauseIcon, SpeakIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { readingState, subscribeReading, toggleReading } from "./read-aloud.ts";
import styles from "./voice.module.css";

/** What the speak button reads of the speech service: its voices, to resolve the person's choice. */
const VOICES_READ = ["voices"] as const;

/** The service's one object. */
const NO_PARAMS = {};

/**
 * The foot under a finished answer (`AnswerFoot` token): the built-in pieces drawn where the built-in foot draws them
 * (Copy, Quote, the time) and the speak button after Copy and Quote.
 */
export function SpeakAnswerFoot({ arrived, copy, quoteButton, timeNode, answer }: AnswerFootProps) {
	return (
		<div className={styles.answerFoot} data-arrived={arrived ? "" : undefined} data-voice-answer-foot="">
			<div className={styles.answerActions}>
				{copy}
				{quoteButton}
				<SpeakButton answerKey={answer.key} markdown={answer.markdown} />
			</div>
			{timeNode}
		</div>
	);
}

/** An answer's speak button: a speaker while idle, a pause while the answer is read; a tap toggles. */
function SpeakButton({ answerKey, markdown }: { readonly answerKey: string; readonly markdown: string }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const service = useHeld(VoiceService, NO_PARAMS, VOICES_READ);
	const voices = service.kind === "ready" ? service.held.data.voices : null;
	const [choice] = usePreference(VoicePreference);
	const reading = useSyncExternalStore(subscribeReading, readingState);
	const status = reading.key === answerKey ? reading.status : "idle";
	const label = status === "playing" ? t("pauseReading") : status === "paused" ? t("resumeReading") : t("readAloud");
	const press = () => toggleReading(answerKey, markdown, resolved(voices, choice));
	return (
		<Tip disabled={narrow} label={label}>
			<IconButton aria-label={label} aria-pressed={status === "playing"} data-voice-speak={status} onClick={press}>
				{status === "playing" ? <PauseIcon /> : <SpeakIcon />}
			</IconButton>
		</Tip>
	);
}

/**
 * A control with `label` as its tooltip on a desktop (a pointer resting on it); none on a phone, where there is no
 * pointer to rest (the transcript's own ActionTip).
 */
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
