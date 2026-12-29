// The cue sounds' notes and WAV bytes: shared by the page (which plays them) and the server's route (which serves
// them — the page's CSP allows media from its own origin only, never a data: URL). A cue is a few soft notes: a sine
// with a faint octave above it (a bell's shimmer), a quick attack and a smooth fall; triangle waves for the error.

/** The cues live voice mode plays. */
export type Cue = "ready" | "heard" | "again" | "error";

/** One note of a cue: when (seconds after the cue starts), its pitch, how long it rings, how loud and its wave. */
type Note = {
	readonly at: number;
	readonly hz: number;
	readonly length: number;
	readonly gain: number;
	readonly wave?: OscillatorType;
};

/** The notes of each cue: consonances and gentle falls, quiet and short — never an alarm. */
export const CUES: Record<Cue, readonly Note[]> = {
	// The microphone is open: two soft bell notes rising a fifth (D5 → A5).
	ready: [
		{ at: 0, hz: 587.33, length: 0.24, gain: 0.14 },
		{ at: 0.09, hz: 880.0, length: 0.42, gain: 0.11 },
	],
	// Your turn ended, the agent thinks: one soft low bell (C5), a breath of a sound — not a signal.
	heard: [{ at: 0, hz: 523.25, length: 0.3, gain: 0.11 }],
	// The agent finished and listens again: one soft high bell (A5 with its octave, faint).
	again: [{ at: 0, hz: 880.0, length: 0.24, gain: 0.085 }],
	// Something went wrong: two low notes falling (E4 → B3), a triangle's hollower tone.
	error: [
		{ at: 0, hz: 329.63, length: 0.2, gain: 0.11, wave: "triangle" },
		{ at: 0.11, hz: 246.94, length: 0.36, gain: 0.1, wave: "triangle" },
	],
};

/** Whether `name` is one of the cues. */
export function isCue(name: string): name is Cue {
	return Object.hasOwn(CUES, name);
}

const SAMPLE_RATE = 44100;

/** The cue's notes as samples: attack 12 ms, then an exponential fall to silence; the octave at 0.14 under a sine. */
function synth(notes: readonly Note[]): Float32Array {
	let total = 0;
	for (const note of notes) total = Math.max(total, note.at + note.length + 0.05);
	const samples = new Float32Array(Math.ceil(total * SAMPLE_RATE));
	const attack = Math.round(0.012 * SAMPLE_RATE);
	for (const note of notes) {
		const from = Math.round(note.at * SAMPLE_RATE);
		const count = Math.round(note.length * SAMPLE_RATE);
		const ramp = Math.min(attack, count);
		for (let i = 0; i < count; i++) {
			const t = i / SAMPLE_RATE;
			const level =
				i < ramp
					? note.gain * (i / ramp)
					: note.gain * (0.0001 / note.gain) ** ((i - ramp) / Math.max(1, count - ramp));
			const phase = 2 * Math.PI * note.hz * t;
			const wave =
				note.wave === "triangle"
					? (2 / Math.PI) * Math.asin(Math.sin(phase))
					: Math.sin(phase) + 0.14 * Math.sin(2 * phase);
			const at = from + i;
			if (at < samples.length) samples[at] = (samples[at] ?? 0) + level * wave;
		}
	}
	return samples;
}

/** Mono 16-bit WAV of the samples. */
function wav(samples: Float32Array): Uint8Array {
	const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
	const text = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
	};
	text(0, "RIFF");
	view.setUint32(4, 36 + samples.length * 2, true);
	text(8, "WAVE");
	text(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, SAMPLE_RATE, true);
	view.setUint32(28, SAMPLE_RATE * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, samples.length * 2, true);
	for (let i = 0; i < samples.length; i++) {
		const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
		view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
	}
	return new Uint8Array(view.buffer);
}

/** The cue's WAV bytes. */
export function cueWav(cue: Cue): Uint8Array {
	return wav(synth(CUES[cue]));
}
