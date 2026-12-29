// Voice mode's HTTP routes on the server:
//
//   GET  <SAMPLE_PATH>?voice&speed&language  a short sample of a voice as audio/wav, for a signed-in person
//                                                   (the Voice section of their settings), kept per voice and text
//   POST <TTS_PATH>  { text, voice?, speed, language? }  a text read aloud as audio/wav, for a signed-in person
//                                                   (the speak button of an answer)
//   POST <LOG_PATH>  { client, events: [{ t, message }] }  the page's voice diagnostics, one `[badlogic.voice …]`
//                                                   line each in the server's log (a phone's console is out of reach)
//   POST <TOKEN_PATH>/<nonce>  the token as the body: a token drop (`SpeechKind.tokenDrop`), single use, 5 minutes;
//                                                   public: the nonce is the capability

import {
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	num,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse } from "@earendil-works/pi-roam/v1/server";
import {
	CUE_PATH,
	Language,
	LOG_PATH,
	MAX_SPEAK_TEXT,
	SAMPLE_PATH,
	SAMPLE_TEXT,
	SpeechToken,
	TOKEN_PATH,
	TTS_PATH,
	VoiceId,
} from "./contract.ts";
import { voicePlugin } from "./plugin.ts";
import { ServiceState, type SpeechAddress, storeToken, takeDrop, usableSpeech, withToken } from "./speech.ts";
import { cueWav, isCue } from "./voice/cue-sound.ts";
import { THINKING_MUSIC_MP3_BASE64 } from "./voice/thinking-music.ts";

/** The voice and speed of a sample. */
const SampleVoice = obj({ voice: VoiceId, speed: num({ min: 0.5, max: 2 }) });

/** How many samples are kept (a few voices tried in a row play again at once). */
const KEPT_SAMPLES = 24;

/** The most events and characters per event a log batch takes. */
const MAX_LOG_EVENTS = 100;
const MAX_LOG_MESSAGE = 500;

/** Serves the routes on `host`. */
export function serveRoutes(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, voicePlugin.id("routes"), (self) => {
		const kept = new Map<string, Uint8Array>();
		self.contribute(Http, {
			routes: {
				[`GET ${SAMPLE_PATH}`]: { handler: (request, ctx) => sample(request, ctx, kept) },
				[`POST ${TTS_PATH}`]: { handler: (request, ctx) => tts(request, ctx) },
				[`GET ${CUE_PATH}/:cue`]: { handler: (request) => cue(request), public: true },
				[`POST ${LOG_PATH}`]: { handler: (request, ctx) => log(request, ctx) },
				[`POST ${TOKEN_PATH}/:nonce`]: { handler: (request, ctx) => drop(request, ctx), public: true },
			},
		});
	});
}

/** A voice's sample for a signed-in person. */
async function sample(request: HttpRequest, ctx: Ctx, kept: Map<string, Uint8Array>): Promise<HttpResponse> {
	if ((ctx.principal as PiRoamPrincipal | undefined)?.kind !== "person") return { kind: "error", status: 403 };
	const choice = {
		voice: request.query.get("voice") ?? "",
		speed: Number(request.query.get("speed") ?? "1"),
	};
	const language = request.query.get("language") ?? "en";
	if (checkValue(SampleVoice, choice) !== undefined || checkValue(Language, language) !== undefined)
		return { kind: "error", status: 400 };
	const speech = await usableSpeech(ctx);
	if (speech === undefined) return { kind: "error", status: 503, message: "No speech service" };
	const text = SAMPLE_TEXT[language.split("-")[0] ?? "en"] ?? SAMPLE_TEXT.en!;
	const key = JSON.stringify([speech.url, choice.voice, choice.speed, language, text]);
	let audio = kept.get(key);
	if (audio === undefined) {
		const answer = await withToken(speech, ctx, (token) => synthesize(speech, token, choice, language, text));
		if (answer === undefined) return { kind: "error", status: 502 };
		audio = answer;
		kept.set(key, audio);
		for (const old of kept.keys()) {
			if (kept.size <= KEPT_SAMPLES) break;
			kept.delete(old);
		}
	} else {
		// Played again: the most recently played now.
		kept.delete(key);
		kept.set(key, audio);
	}
	return wav(audio);
}

/** The cue sounds, made once each: voice mode's audio elements play them (`CUE_PATH/<cue>.wav`). */
const cueSounds = new Map<string, Uint8Array>();

/** The thinking bed's music (an MP3: nine seconds of guitar, a fade, six seconds of silence), decoded once. */
let thinkingMusic: Uint8Array | undefined;

function thinkingMusicBytes(): Uint8Array {
	thinkingMusic ??= new Uint8Array(Buffer.from(THINKING_MUSIC_MP3_BASE64, "base64"));
	return thinkingMusic;
}

/** A cue sound as audio/wav (public: an audio element carries no sign-in): a cue, or the thinking bed (audio/mpeg). */
async function cue(request: HttpRequest): Promise<HttpResponse> {
	const name = request.params.cue ?? "";
	const base = name.endsWith(".wav") || name.endsWith(".mp3") ? name.slice(0, -4) : name;
	if (base === "thinking") return audio(thinkingMusicBytes(), "audio/mpeg");
	if (!isCue(base)) return { kind: "error", status: 404 };
	let bytes = cueSounds.get(base);
	if (bytes === undefined) {
		bytes = cueWav(base);
		cueSounds.set(base, bytes);
	}
	return wav(bytes);
}

/** An audio response of `bytes` in `mime`. */
function audio(bytes: Uint8Array, mime: string): HttpResponse {
	return {
		kind: "bytes",
		mime,
		size: bytes.byteLength,
		inline: true,
		read: async (offset, length) => bytes.slice(offset, offset + length),
	};
}

/** An audio/wav response of `bytes`. */
function wav(bytes: Uint8Array): HttpResponse {
	return audio(bytes, "audio/wav");
}

/** What a person asks to read aloud (the speak button of an answer): its text, in the person's voice. */
const SpeakRequest = obj({
	text: str({ min: 1, max: MAX_SPEAK_TEXT }),
	voice: opt(VoiceId),
	speed: num({ min: 0.5, max: 2 }),
	language: opt(Language),
});

/** Reads a text aloud for a signed-in person: the service's `POST /speak` as audio/wav. */
async function tts(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	if ((ctx.principal as PiRoamPrincipal | undefined)?.kind !== "person") return { kind: "error", status: 403 };
	const body = (await request.json(MAX_SPEAK_TEXT * 4 + 512)) as unknown;
	if (checkValue(SpeakRequest, body) !== undefined) return { kind: "error", status: 400 };
	const ask = body as {
		readonly text: string;
		readonly voice?: string;
		readonly speed: number;
		readonly language?: string;
	};
	const speech = await usableSpeech(ctx);
	if (speech === undefined) return { kind: "error", status: 503, message: "No speech service" };
	const audio = await withToken(speech, ctx, (token) =>
		synthesize(speech, token, { voice: ask.voice, speed: ask.speed }, ask.language, ask.text),
	);
	if (audio === undefined) return { kind: "error", status: 502 };
	return wav(audio);
}

/** The service's `POST /speak` of `text`: the WAV's bytes, none when it refuses. */
export async function synthesize(
	speech: Pick<SpeechAddress, "url">,
	token: string,
	choice: { readonly voice?: string; readonly speed: number },
	language: string | undefined,
	text: string,
): Promise<Uint8Array | undefined> {
	const reply = await fetch(`${speech.url}/speak`, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: JSON.stringify({
			text,
			...(choice.voice ? { voice: choice.voice } : {}),
			speed: choice.speed,
			...(language === undefined ? {} : { language }),
		}),
		signal: AbortSignal.timeout(30_000),
	});
	return reply.ok ? new Uint8Array(await reply.arrayBuffer()) : undefined;
}

/** The page's voice log: each event a line of the server's log, named by the person and the page's client id. */
async function log(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const principal = ctx.principal as PiRoamPrincipal | undefined;
	if (principal?.kind !== "person") return { kind: "error", status: 403 };
	const body = (await request.json(MAX_LOG_EVENTS * (4 * MAX_LOG_MESSAGE + 64) + 1024)) as {
		client?: unknown;
		events?: { t?: unknown; message?: unknown }[];
	} | null;
	const client = typeof body?.client === "string" ? body.client.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16) : "";
	if (!Array.isArray(body?.events) || body.events.length > MAX_LOG_EVENTS)
		return { kind: "error", status: 400, message: "Expected { client, events: [{ t, message }] }" };
	const who = principal.person.slice(0, 8);
	for (const { t, message } of body.events) {
		if (typeof t !== "number" || typeof message !== "string") continue;
		const at = Number.isFinite(t) ? new Date(t).toISOString().slice(11, 23) : "?";
		console.log(
			`[badlogic.voice ${who} ${client}] ${at} ${message.slice(0, MAX_LOG_MESSAGE).replace(/\p{Cc}/gu, " ")}`,
		);
	}
	return { kind: "json", value: null, status: 200 };
}

/** A token drop: the body is the token, put in Secrets for the drop's speech service; the drop is used up. */
async function drop(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const speech = takeDrop(request.params.nonce ?? "");
	if (speech === undefined) return { kind: "error", status: 404, message: "Unknown or expired token drop" };
	const chunks: Uint8Array[] = [];
	for await (const chunk of request.body(8 * 1024)) chunks.push(chunk);
	const token = Buffer.concat(chunks).toString("utf8").trim();
	for (const chunk of chunks) chunk.fill(0);
	if (checkValue(SpeechToken, token) !== undefined || /\s/.test(token))
		return { kind: "error", status: 400, message: "Expected the token as the body" };
	await storeToken(speech, token, ctx);
	await (await ctx.get(ServiceState, {})).refresh(ctx);
	return { kind: "json", value: { stored: true }, status: 200 };
}
