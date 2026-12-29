// The microphone, drawn here (Pi Roam's icon set has none): plain and struck through, in the text's colour, sized as
// the kit's icons (1.25em).

/** A microphone. */
export function MicIcon() {
	return <Mic muted={false} />;
}

/** A microphone struck through: muted. */
export function MicOffIcon() {
	return <Mic muted />;
}

function Mic({ muted }: { readonly muted: boolean }) {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25em"
			stroke="currentColor"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1.25em"
		>
			<rect height="11" rx="3" width="6" x="9" y="3" />
			<path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
			{muted ? <path d="M4 3l16 18" strokeLinecap="round" /> : null}
		</svg>
	);
}

/** A speaker with sound waves: read an answer aloud (the speak button of an answer's foot). */
export function SpeakIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1.25em"
		>
			<path d="M4 9v6h4l5 4V5L8 9H4z" />
			<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
		</svg>
	);
}

/** Sound waves, the heights of a voice: live voice mode (a spoken conversation, answers read aloud). */
export function LiveIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1.25em"
		>
			<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
		</svg>
	);
}

/** The sound waves struck through: voice mode's microphone is muted. */
export function LiveMutedIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1.25em"
		>
			<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
			<path d="M4 4l16 16" />
		</svg>
	);
}

/** A cross: drop what dictation recorded. */
export function CancelIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1.25em"
		>
			<path d="M6 6l12 12M18 6L6 18" />
		</svg>
	);
}

/** A check: put what dictation recorded into the text box. */
export function ConfirmIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1.25em"
		>
			<path d="M5 12.5l4.5 4.5L19 7" />
		</svg>
	);
}

/** Two bars: pause the reading. */
export function PauseIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1.25em"
		>
			<path d="M9 5v14M15 5v14" />
		</svg>
	);
}
