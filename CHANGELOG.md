## [0.3.0]

Local fork of badlogic/pi-roam-voice (keeps the plugin's name so a Pi's voice data and settings stay). Two additions:

### Added

- **Read aloud on every answer:** a finished answer's foot has a speaker next to Copy and Quote. A tap reads the answer
  aloud in the person's voice (the same speech service and voice as voice mode); while it reads, the speaker is a
  pause: a tap pauses, another tap resumes; another answer's button stops it.
- **Walkie-talkie mode** (Voice settings, off by default): the microphone stays on, but pauses no longer send. Say the
  wake word ("walkie" by default) to begin; everything said is gathered (a line under the composer shows it); say the
  end word ("over" by default) and it is sent as one message. Both words can be changed. Speech without the wake word
  is not sent. Stopping the agent still works. What it gathers is put into the composer's text box as it goes, and
  the end word sends through the composer.
- **Dictation:** a microphone beside voice mode records into the text box. While it records the composer shows a cross
  (drop it), the sound's wave and a check (use it); a long pause after words finishes it too. What was said is put into
  the text box as a draft, not sent, and the prompt is not changed.
- **Read replies aloud** (Voice settings, off by default): with it, the answer to a dictated message is read aloud and
  the voice prompt section is on while waiting for it.
- **Voice mode's button** is a sound wave; the microphone is dictation.
- **Sound cues** (Voice settings, on by default): soft chimes when voice mode opens its microphone, when the agent
  starts thinking (one soft low note), when it listens again after answering, and a low tone on errors. No pulse
  repeats while it works: the quiet is the cue.

## [0.2.1]

### Fixed

- Installed from `https://github.com/badlogic/pi-roam-voice`, the plugin runs its speech server on this machine: the
  executable for the system comes with the download that starts once the voices' licence is accepted.

## [0.2.0]

### Added

- The plugin's own speech server, `pi-speech`, for Linux, macOS and Windows. The Pi runs it on its machine: no address, no
  token, no domain. After an install, the first tap on the microphone shows an admin what is downloaded (1.1 GB) and
  the voices' licence to accept; the download goes on in the background, and voice mode starts by itself once it is done.
  The Speech service's Settings have the same button. On a fast PC it starts to speak in 40 to 150 ms, and the text is there the moment you stop.
- **Remove downloaded models** in the Speech service's Settings frees the 1.1 GB; the next tap on a microphone sets voice
  mode up again.
- It can run on another machine instead: give its address and token. The Pi says when what answers there is no
  `pi-speech`, too old, or not ready.
- Agents that are Admin of Global can choose it (`badlogic__voice__speech__configure`'s `own`); a person accepts the
  licence.
- Speech service tools: the agents' tools over the speech service (`read`, `configure`, `drop`) come from a set, as Pi
  Roam's own do. A place switches single tools off, sets them differently or takes them out (Settings → Things → Agent
  tools).
- The MIT licence, and `THIRD-PARTY-NOTICES.md`: the licences of the voices (Supertonic 3, OpenRAIL-M, whose use
  restrictions bind whoever uses them), the recognizer (Parakeet, CC BY 4.0) and the libraries.

### Changed

- **Only `pi-speech` works.** An address of another speech service (sts-server) no longer does: choose On this machine, or
  run `pi-speech` there.
- Its voices are Supertonic's. A saved Kokoro or Pocket voice falls back to the default voice.
- Needs Pi Roam 1.12. The tools' names stay; in a closed place (Inherit things off) agents no longer have them until
  somebody lets the set in there.
- An agent disables the Speech service at a place only as Admin. People notice nothing.

## [0.1.0]

### Added

- Voice mode in every session's composer: speech to the agent, its answers read aloud, barge-in and "stop", a
  prompt section asking for spoken answers while it is on.
- The Speech service, seeded in Global, its token in Secrets (set in its Settings or dropped from a shell).
- Each person's voice, speed, language and pause in Your settings → Voice.
