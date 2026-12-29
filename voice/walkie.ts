// Walkie-talkie mode's words: what the room hears is gathered instead of sent. A message begins with the wake word
// ("walkie …"), more utterances and pauses add to it, and the end word ("… over") sends it all as one message. Speech
// without the wake word is not sent. A message can begin and end in the same utterance.

/** The words that begin and end a walkie-talkie message. */
export type WalkieWords = { readonly wake: string; readonly end: string };

/** What walkie-talkie mode holds between utterances. */
export type WalkieState = { readonly awake: boolean; readonly draft: string };

/** One step of its state machine: the state after a transcript, and the message to send now, if any. */
export type WalkieStep = { readonly state: WalkieState; readonly send: string | undefined };

/** Nothing gathered: the next message needs the wake word. */
export const WALKIE_IDLE: WalkieState = { awake: false, draft: "" };

/** A word, in any case, with inner apostrophes and hyphens kept (as the room's recognizer writes them). */
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/** The words of a text and where each is, for cutting the words off the text itself (its case and punctuation kept). */
function wordsOf(text: string): readonly { readonly from: number; readonly to: number; readonly word: string }[] {
	return [...text.matchAll(WORD)].map((match) => {
		const from = match.index ?? 0;
		return { from, to: from + match[0].length, word: match[0].toLowerCase() };
	});
}

/** How many letters a heard word may differ from a wanted one and still be it: the recognizer mishears short words. */
function allowedEdits(word: string): number {
	if (word.length >= 7) return 2;
	if (word.length >= 3) return 1;
	return 0;
}

/** Levenshtein distance of `a` and `b`, given up (returning `max + 1`) past `max`. */
function distance(a: string, b: string, max: number): number {
	const row = Array.from({ length: b.length + 1 }, (_, index) => index);
	for (let i = 1; i <= a.length; i++) {
		let diagonal = row[0] ?? 0;
		row[0] = i;
		let best = row[0] ?? 0;
		for (let j = 1; j <= b.length; j++) {
			const above = row[j] ?? 0;
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			row[j] = Math.min(above + 1, (row[j - 1] ?? 0) + 1, diagonal + cost);
			diagonal = above;
			best = Math.min(best, row[j] ?? 0);
		}
		if (best > max) return max + 1;
	}
	return row[b.length] ?? max + 1;
}

/**
 * Whether a heard word is a wanted one: as heard, or (for words of three letters or more) one letter off, the first
 * letter the same. Longer words may be two letters off; and a word of four letters or more heard shorter (or as long)
 * and beginning with its first two letters is it too, two letters off ("ova", "ovr" for "over"). "ever" or "other"
 * stay other words.
 */
function wordMatches(heard: string, wanted: string): boolean {
	if (heard === wanted) return true;
	const allowed = allowedEdits(wanted);
	if (allowed === 0 || heard.length === 0 || heard[0] !== wanted[0]) return false;
	const farthest = wanted.length >= 4 ? 2 : allowed;
	if (Math.abs(heard.length - wanted.length) > farthest) return false;
	const d = distance(heard, wanted, farthest);
	if (d <= allowed) return true;
	return wanted.length >= 4 && heard.length <= wanted.length && heard.startsWith(wanted.slice(0, 2)) && d <= 2;
}

function sameWords(heard: readonly string[], wanted: readonly string[]): boolean {
	return heard.length === wanted.length && wanted.every((word, index) => wordMatches(heard[index] ?? "", word));
}

const join = (draft: string, more: string): string => (more === "" ? draft : draft === "" ? more : `${draft} ${more}`);

/**
 * The text without the wake word it begins with, and without what separates the two; undefined when it doesn't begin
 * with it (or there is no wake word).
 */
export function cutWake(text: string, wake: string): string | undefined {
	const wanted = wordsOf(wake).map((each) => each.word);
	if (wanted.length === 0) return undefined;
	const heard = wordsOf(text);
	if (heard.length < wanted.length) return undefined;
	if (
		!sameWords(
			heard.slice(0, wanted.length).map((each) => each.word),
			wanted,
		)
	)
		return undefined;
	const last = heard[wanted.length - 1];
	if (last === undefined) return undefined;
	return text
		.slice(last.to)
		.replace(/^[^\p{L}\p{N}]+/u, "")
		.trim();
}

/**
 * The text without the end word it ends with, and without what separates the two; ended says whether it ended with it
 * (or there is no end word).
 */
export function cutEnd(text: string, end: string): { readonly rest: string; readonly ended: boolean } {
	const wanted = wordsOf(end).map((each) => each.word);
	if (wanted.length === 0) return { rest: text, ended: false };
	const heard = wordsOf(text);
	if (heard.length < wanted.length) return { rest: text, ended: false };
	const last = heard.slice(heard.length - wanted.length);
	if (
		!sameWords(
			last.map((each) => each.word),
			wanted,
		)
	)
		return { rest: text, ended: false };
	const first = last[0];
	if (first === undefined) return { rest: text, ended: false };
	return {
		rest: text
			.slice(0, first.from)
			.replace(/[^\p{L}\p{N}]+$/u, "")
			.trim(),
		ended: true,
	};
}

/**
 * One final transcript through walkie-talkie mode: ignored while asleep without the wake word; gathered while awake;
 * with the end word, everything gathered (and the words before the end word in this transcript) is the message to send.
 */
export function stepWalkie(state: WalkieState, text: string, words: WalkieWords): WalkieStep {
	const trimmed = text.trim();
	if (trimmed === "") return { state, send: undefined };
	let rest = trimmed;
	let awake = state.awake;
	if (!awake) {
		const woken = cutWake(rest, words.wake);
		if (woken === undefined) return { state, send: undefined };
		awake = true;
		rest = woken;
	}
	const end = cutEnd(rest, words.end);
	const joined = join(state.draft, end.rest);
	if (end.ended) return { state: WALKIE_IDLE, send: joined === "" ? undefined : joined };
	return { state: { awake: true, draft: joined }, send: undefined };
}
