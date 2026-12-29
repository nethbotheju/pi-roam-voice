// Sound cues for live voice mode: soft, short tones that say what the engine does without looking at it — the
// microphone opened (ready), your turn ended and the agent thinks (heard), the agent finished and listens again
// (again), and something went wrong (error). No repeating cue: a beep that keeps coming sounds like an alarm.
//
// Each cue is an audio element playing a WAV from the server's own route (GET <CUE_PATH>/<cue>.wav; the notes and the
// synthesis live in voice/cue-sound.ts). Not a data: URL — the page's CSP allows media from its own origin only — and
// not a Web Audio context: while the microphone is open such a context reports it is running and stays silent.

import { CUE_PATH } from "../contract.ts";
import type { Cue } from "./cue-sound.ts";

/** The cue's URL on the server. */
function cueUrl(cue: Cue): string {
	return `${CUE_PATH}/${cue}.wav`;
}

/** Nothing to prepare: the sounds are URLs of the server. Called in a tap, as the engine starts. */
export function unlockCues(): void {}

/** Whether the cues can play. */
export function cuesState(): string {
	return "url";
}

/** What the last played audio element did: pending, playing, or why the browser refused it. */
let outcome = "none";

/** The last audio element's outcome (for the log). */
export function cueOutcome(): string {
	return outcome;
}

/** The quiet thinking bed now playing (looping), if any. */
let bed: HTMLAudioElement | undefined;

/** Starts the quiet thinking bed (looping) while the agent thinks or works; nothing when already playing. */
export function startThinking(): void {
	if (bed !== undefined) return;
	try {
		const audio = new Audio(`${CUE_PATH}/thinking.mp3`);
		audio.loop = true;
		audio.preload = "auto";
		bed = audio;
		const played = audio.play();
		if (played !== undefined)
			void played.catch((error: unknown) => {
				if (bed === audio) bed = undefined;
				outcome = `thinking refused: ${error instanceof Error ? error.message : String(error)}`;
			});
	} catch (error) {
		outcome = `thinking failed: ${error instanceof Error ? error.message : String(error)}`;
	}
}

/** Stops the thinking bed. */
export function stopThinking(): void {
	const audio = bed;
	bed = undefined;
	if (audio === undefined) return;
	audio.pause();
	try {
		audio.currentTime = 0;
	} catch {
		// Nothing to do: it was never started.
	}
}

/** Plays `cue` through an audio element; says what happened, for the log. */
export function playCue(cue: Cue): string {
	try {
		const audio = new Audio(cueUrl(cue));
		audio.preload = "auto";
		const played = audio.play();
		outcome = "pending";
		if (played !== undefined) {
			void played.then(
				() => {
					outcome = "playing";
				},
				(error: unknown) => {
					outcome = `refused: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
				},
			);
		}
		return `played ${cue}`;
	} catch (error) {
		return `failed: ${error instanceof Error ? error.message : String(error)}`;
	}
}
