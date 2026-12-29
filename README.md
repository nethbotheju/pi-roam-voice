# Voice mode

> **This is a fork of [badlogic/pi-roam-voice](https://github.com/badlogic/pi-roam-voice)** — Pi Roam's voice mode
> plugin, by badlogic (MIT). It keeps the original plugin's name (`badlogic.voice`), so a Pi's existing setup —
> the licence acceptance, the voice preferences, the downloaded models — carries over when this repository is
> installed in place of the original.
>
> On top of the original plugin, this fork adds:
>
> - **Read aloud on every answer:** a finished answer's foot has a speaker next to Copy and Quote. A tap reads the
>   answer aloud in the person's voice; while it reads the speaker is a pause — a tap pauses, another tap resumes.
> - **Walkie-talkie mode** (Voice settings, off by default): the microphone stays on, pauses don't send; say a wake
>   word ("walkie") to begin, speak, then say the end word ("over") — both editable — and it is sent as one message.
>   What it gathers appears in the composer's text box as you speak, and the end word sends through the composer.
> - **Dictation** (the microphone beside voice mode): records into the text box. A cross, a sound wave and a check
>   appear in the composer; the check (or a long pause) puts the words in the text box as a draft — not sent, the
>   prompt not changed — and the cross drops them.
> - **Read replies aloud** (Voice settings, off by default): with it, the answer to a dictated message is read
>   aloud, and the voice prompt section is on while waiting for it.
> - **Sound cues** (Voice settings, on by default): soft chimes when voice mode opens its microphone, starts
>   thinking, listens again, and a low tone on errors.
> - **Thinking music:** a quiet guitar loop (four seconds of silence, then four seconds of "Relaxing Guitar Loop" by
>   idoberg) plays softly while the agent thinks or works.
> - **Icons:** voice mode's button is a sound wave (struck through when muted); the microphone is dictation.
>
> Everything else below is the original plugin's documentation.

Talk to a session's agent by voice, as in p2: a microphone beside Send in every session's composer streams your
speech to a speech service, each finished utterance is sent as your message, and the agent's answers are read aloud
sentence by sentence as they stream. Talking over an answer stops it; saying "stop" also stops the agent's run. While
voice mode is on, the conversation's prompt asks for short spoken answers.

## For people

- **Turn it on:** tap the microphone beside Send in a session. The first time, the browser asks for the microphone.
  The microphone becomes an orb: listening (breathing), hearing you (green), the agent working (spinning amber),
  preparing speech (faint violet), speaking (violet). It pulses with the sound. Nothing shows under the composer while
  voice mode works; an error shows there in plain words until it is fixed.
- **Talk.** Each pause sends what you said as your message. Talk over an answer to stop it; say "stop" (or "be
  quiet", "never mind") to stop the agent too.
- **Tap the orb** while an answer is read to stop the reading; tap it again to turn voice mode off. The small
  microphone beside it mutes you while keeping voice mode on.
- **Your voice:** Your settings → Voice: the voice (a tap plays it), the language it speaks, the speed, and the pause before what you said is sent. These are your preferences:
  the same in every conversation and on every browser.
- **On a phone:** the tap that turns voice mode on also unlocks the audio (iOS Safari plays audio only after a tap).
  The screen stays on while voice mode runs, where the browser can keep it on. If the browser holds the audio back
  (after a locked screen, or after you come back to a conversation whose voice mode was on), the line says so and the
  next tap anywhere lets it play.
- Leaving a conversation suspends its voice mode; coming back starts it again until you turn it off. Closing the page
  ends it.

## Install

Needs Pi Roam 1.12 or newer. On the Plugins page: **Add plugin**, with this repository's address:

```text
https://github.com/badlogic/pi-roam-voice
```

Or from a terminal on the Pi's machine:

```sh
pi-roam plugin install https://github.com/badlogic/pi-roam-voice
```

That's all. Tap the microphone in a session, accept the voices' licence, and the Pi downloads what it needs and starts
listening.

The speech server's executable for the Pi's system (6 MB) is part of that download: a file CI built from `speech/` and
tried on a machine of its kind. It comes from this repository at a commit written in the source (`executables.ts`), and
it runs only when its length and sha256 are the ones written there.

The plugin has no runtime dependencies: Pi Roam, React and Elanor are the running Pi's.

## The speech server

Voice mode works with one speech server, `pi-speech`: speech to text with Silero VAD and Parakeet TDT 0.6B v3, text to
speech with Supertonic 3, on the CPU. The plugin runs its own (one executable per system). It runs on the Pi's
machine or on another one. The **Speech service** (`badlogic.voice.speech`) says where: Global's Settings (Settings →
What is here, under Configuration).

### On this machine

The default. **On a fresh install nothing runs and nothing is downloaded** until an Admin of Global accepts the voices'
licence (use restrictions included), once for the Pi:

- **At the microphone:** the first tap in any session says what is downloaded (1.1 GB, once), where it stays and what the
  licence asks. **Accept and download** starts it. It goes on with the sheet closed and shows under the composer and as a
  ring around the microphone; once done, voice mode starts listening there by itself. The browser asks for the microphone
  at the tap already. A tap while it downloads, by anyone, waits for it in their session too.
- **In the Settings:** **Accept and download 1.1 GB**, the same download.

Who isn't an Admin of Global reads who can do it. A failure is said, tried again by itself, and at once with **Try
again**. An agent can choose this machine (`badlogic__voice__speech__configure`, `own: true`), but not accept the licence.
Who accepted and when is kept in the plugin's `setups` table.

- **Remove downloaded models** in the Settings, for who may manage it (people, not agents): stops the server for everyone,
  deletes `badlogic.voice/models` and forgets the acceptance, so the next tap on a microphone asks again. Not while it
  downloads.
- Its models go into the Pi's cache folder (`badlogic.voice/models`), each file checked; a download that broke goes on
  where it stopped. The Settings show how far it is, then the server's version and voices.
- It listens on 127.0.0.1 only, on a free port, with a token made at each start. It starts and ends with the Pi, and is
  started again should it die.
- It holds the models in memory (1.0 to 1.3 GB) only while voice mode is in use, and 10 minutes after.
- What you say never leaves the machine the Pi runs on.
- Systems: Linux (any), macOS and Windows, x64 and arm64. Elsewhere the Settings offer another machine only.

### On another machine

For a Pi on a small machine: start the same `pi-speech` on a stronger one, as [speech/README.md](speech/README.md#on-another-machine)
says, choose **On another machine**, and give:

1. **Its address:** `https://voice.example.com`, or `http://` within a network you trust.
2. **Its token:** the `VOICE_TOKEN` it was started with, in New token. It is kept in Pi's Secrets; no page and no worker
   ever gets it back, and the field clears once it is stored.

The Pi asks what answers there before it uses it (`GET /health`: the name, the version, the API's number). Settings and
everyone's Voice section say when it doesn't answer, refuses the token, is still downloading its models, is too old, or is
no pi-speech at all: other speech services don't work.

The token can also be set from a shell on the Pi's machine without it appearing anywhere else (not in a form, a tool call
or a transcript): the Speech service makes a single-use address valid for 5 minutes (its `tokenDrop`; for an agent that
is Admin of Global, `badlogic__voice__speech__drop`), which takes the token as a POST's body:

```sh
sed -n 's/^VOICE_TOKEN=//p' .env | curl -fsS --data-binary @- "https://<your pi><path>"
```

### More

- A choice made before stays: an address set by an earlier version keeps being used, if a pi-speech answers there.
- A voice saved by a version that had other engines falls back to the default voice; speed and language stay.
- **The voices' licence binds who uses them.** Supertonic 3 is free, also commercially, under OpenRAIL-M: among its use
  restrictions are no medical advice, no imitating people without consent, and saying that a machine speaks where its
  speech is published. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) has it whole, with Parakeet's (CC BY 4.0, NVIDIA).
- Agents get `badlogic__voice__speech__read` (where it runs, what it is doing), and `__configure` and `__drop` with Admin
  of Global. They have these three tools from a set, **Speech service tools** (`badlogic.voice.tools`): one at Global with
  every tool on. Settings → Things → Agent tools → Speech service tools switches single ones off for a place and everything
  below it (Override here), or takes them out (Disable here). A closed place (Inherit things off) has none until somebody
  lets the set in or makes one there. Voice mode doesn't depend on it.

## Turning it on

Open a session, tap the microphone beside Send, and allow the microphone. Pick your voice in Your settings → Voice.

## Design

- **Its own speech server is a process of the Pi's server** (`own-process.ts`), never of a session's worker, held from the
  server's start. It runs a copy of its file from the cache folder, so an update of the plugin can replace the file while
  it runs (Windows refuses that), and gets only what a system needs of the Pi's environment. Its standard input ties it
  to the Pi: it ends when that closes, however the Pi ended.
- **The speech service is a thing in Global**, seeded (one in Pi), token in Secrets (as the game lab's speech service).
  Admins of Global (the owner) manage it; everyone may read its address and whether a token is set.
- **Who may use voice in a session:** whoever may send to its agent (Send on the session's agent thing, as
  `SessionAccess` answers it). The room's address is refused to anyone else, and an open room closes the moment Send
  is taken back.
- **One voice per person**, not per conversation: the voice and the pause are the person's preferences
  (`badlogic.voice.voice`, `badlogic.voice.pause`). Each person has a voice room of their own per conversation on the
  speech service (`p2-roam-<hash of session, conversation and person>`), where they are its owner: the room says the
  agent's answers in their voice, and their other tabs and devices join the same room, so a sentence is said once.
- **Browsers never reach the speech service.** `WS /x/badlogic.voice/room/<session>/<conversation>` (a single-use
  address from `VoiceService.roomUrl`) is bridged on the server to the service's `/room`. The server signs in with the
  token and sets the identity headers from the request's person, never from the page. Only the room's commands pass
  (`reset`, `vad`, `config`, `speak`, `cancel`), and audio passes both ways.
- **The prompt section** (`voice`): on while anyone's voice mode is on in a conversation. Each person's switch
  (`VoiceMode` on the session's worker, for those with Send) lives with their page's hold of it, so a page closed or a
  lost Send turns it off. It asks for short plain spoken sentences, an announcement before tools, and long work
  handed to a subagent (talking over the agent stops its run). It also asks for answers in the voice's language when
  that isn't English.
- **The pipeline** is p2's voice plugin (`voice/`: the engine, pibot's barge-in detector, playback, interruption by
  words, transcripts waiting for the link, Markdown to speech), ported by way of the game lab's copy. Added here: the
  audio unlocked in the starting tap, the wake lock taken again when the page comes back, and microphone errors in
  words.
- **Diagnostics:** the page's voice log goes to the server's log (`POST /x/badlogic.voice/log`, lines
  `[badlogic.voice <person> <client>] …`), since a phone's console is out of reach.

## Files

| File | What |
| --- | --- |
| `contract.ts` | the Speech service kind, the speech service tools, `VoiceService`, `VoiceMode`, the preferences, the routes |
| `store.ts` | the speech service's address and token handle, and whether it runs on this machine |
| `server-check.ts` | whether a pi-speech, new enough, answers at an address |
| `own-process.ts`, `own-speech.ts` | the plugin's own speech server: kept running, its download followed |
| `speech/` | the source of the plugin's own speech server, in Rust |
| `bin/` | that server for each system (`pi-speech-<system>-<arch>`), built from it: not in git, but on the `release` branch |
| `executables.ts`, `scripts/pin-executables.mjs` | which of those files a plugin without `bin/` fetches; run the script after each release that changed `speech/` |
| `scripts/package.mjs` | the package people install: the plugin, `bin/` and the notices |
| `THIRD-PARTY-NOTICES.md`, `licenses/` | the models' and libraries' licences |
| `speech.ts` | the kind's server, the service's voices, the token drop, `VoiceService` |
| `bridge.ts` | the voice room's socket, bridged to the service's `/room` |
| `routes.ts` | a voice's sample, the voice log, the token drop's address |
| `worker.ts` | `VoiceMode` on the session's worker, the `voice` prompt section and the agents' tools |
| `web.tsx` | the page's registrations |
| `voice-button.tsx` | the composer's microphone and orb, and the setup's state or an error under the composer |
| `voice-setup.tsx` | the first tap's sheet: the licence, the download, a failure |
| `voice-settings.tsx` | the Voice section of the person's settings |
| `licences.ts` | where the licences are read |
| `trouble.tsx` | why a setup failed, in a sentence, the system's words folded |
| `speech-settings.tsx`, `speech-failure.tsx`, `autosave-row.tsx` | the Speech service's Settings part, and why it can't be used |
| `choice.ts`, `page-fetch.ts` | a voice against the server's offer; samples and the voice log from the page |
| `voice/` | p2's voice pipeline, ported |

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
speech/scripts/cross.sh   # the speech server for every system into bin/ (needs Rust and zig)
npm run package -- /tmp/voice   # the plugin as it is installed
# the round trip through the bridge against a real pi-speech (the token read from the file, never printed):
BADLOGIC_VOICE_REAL_URL=http://127.0.0.1:8000 BADLOGIC_VOICE_REAL=<file with VOICE_TOKEN=...> node --import @earendil-works/pi-roam/v1/testing/register --test test/e2e.test.ts
```

The page's tests (`test/voice-button.test.tsx`) were written for a test helper that Pi Roam 1.12 no longer has
(`v1/testing/page`); until they are ported they don't run.

## License

[MIT](LICENSE). The voices, the recognizer and the libraries of its own speech server keep their licences:
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
