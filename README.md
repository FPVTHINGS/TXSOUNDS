<p align="center">
  <img src="assets/icons/logo.png" width="72" height="72" alt="TXSounds logo">
</p>

<h1 align="center">TXSounds</h1>
<p align="center"><i>Radio audio export utility — created by <b>deleteme.txt</b></i></p>

<p align="center">
  <a href="https://fpvthings.github.io/TXSOUNDS/">▶ Live app (GitHub Pages)</a>
</p>

---

## What this is

RadioMaster/EdgeTX radios (TX15, TX16, etc.) will only play custom sound
files that are **uncompressed, signed 16-bit PCM `.wav`, at 32,000 Hz,
mono**, with a short lowercase filename. A file that doesn't meet all of
that — a renamed MP3, a stereo recording, a 44.1kHz export from your DAW —
either won't play at all, or will play wrong (speed, pitch, static).

**TXSounds** takes almost any audio file you have and turns it into a
radio-ready `.wav` that meets every one of those requirements, with a
waveform editor to trim it and a volume control to level-match it first.

It's a **static site with no backend** — upload, edit, and export all
happen locally in your own browser tab via the Web Audio API. Nothing you
upload is sent anywhere.

## Features

- Drag-and-drop (or click-to-browse) upload, multiple files at once
- Waveform view with draggable trim handles, plus exact numeric start/end
  fields
- Play/Pause preview of the current selection — with an optional
  **"preview as exported"** mode that renders, encodes, and plays back the
  *literal bytes* the export would produce (so you hear any clipping or
  bit-depth artifacts before committing)
- Volume control in dB, with a one-click **Normalize** (sets gain so the
  loudest peak sits at -1 dBFS) and a clipping warning
- Strict output-filename validation matching the radio's naming rule
  (lowercase, alphanumeric, ≤6 characters before `.wav`)
- Export a single file, or **Export All** as one bundled `.zip`
- Dark, high-contrast "ground control" themed UI

## Using it

1. **Upload** — drag & drop or click to browse. Click any item in the queue
   to load it into the editor.
2. **Trim** — drag the waveform handles, or type exact start/end seconds.
3. **Preview** — Play/Pause auditions the selection. Check **"Preview as
   exported"** to hear exactly what the exported file will sound like
   (32 kHz / 16-bit / mono / gain applied), not just the original audio.
4. **Volume** — adjust the dB slider, or click **Normalize** to auto-set it
   to a safe -1 dBFS peak.
5. **Filename** — type a name (lowercase letters/numbers, 6 characters or
   fewer). **Auto-fix** will clean it up for you. Export stays disabled
   until the name is valid.
6. **Export** — downloads a single radio-ready `.wav`. **Export All**
   bundles every valid, uniquely-named queued item into one `.zip`.

## How the audio processing works

No external DSP, codec, or zip libraries — everything is hand-rolled on top
of the standard Web Audio API:

- **Decoding** uses the browser's native `AudioContext.decodeAudioData`
  (covers `.wav`, `.mp3`, `.m4a`/AAC, `.ogg`, `.flac`, `.webm`, and more,
  depending on what codecs your browser ships).
- **Trimming** copies the selected sample range out of the decoded buffer.
- **Resampling to 32 kHz and mono down-mixing** both happen inside an
  `OfflineAudioContext` configured for 1 channel @ 32000 Hz — the Web Audio
  spec requires the browser to automatically resample and down-mix
  (stereo → mono by averaging L/R) whenever a source's channel count or
  sample rate differs from the destination's.
- **Volume / Normalize** are applied as a `GainNode` before rendering.
- **WAV encoding** is a small hand-written RIFF/PCM writer
  ([js/wav-encoder.js](js/wav-encoder.js)) — a genuine uncompressed 16-bit
  PCM file, never a renamed/transcoded one.
- **Zip bundling** is a small hand-written, dependency-free ZIP (stored,
  i.e. uncompressed entries) writer ([js/zip-writer.js](js/zip-writer.js)) —
  reasonable since PCM audio barely compresses anyway.

## Running it

It's a plain static site — no build step, no package manager, no server
required.

**Option A — use the hosted version**
👉 https://fpvthings.github.io/TXSOUNDS/

**Option B — run it from a local folder**
Open [index.html](index.html) directly in a modern browser (Chrome, Edge,
or Firefox recommended).

**Option C — local server (optional)**
If anything seems off opening the file directly (some browsers restrict
`file://` behavior), serve the folder instead:

```bash
cd TXSOUNDS
python3 -m http.server 8743
# then open http://localhost:8743
```

## Project structure

```
TXSOUNDS/
├── index.html
├── css/
│   └── styles.css           # theme (dark, neon-green accent, tactical/HUD look)
├── js/
│   ├── wav-encoder.js       # Float32 samples -> 16-bit PCM .wav bytes
│   ├── zip-writer.js        # dependency-free ZIP (stored) archive builder
│   ├── filename.js          # radio filename validation rules
│   ├── waveform.js          # canvas waveform + draggable trim handles
│   ├── audio-engine.js      # decode / trim / resample / gain pipeline
│   └── main.js              # app state + UI wiring
└── assets/
    ├── fonts/                # self-hosted IBM Plex Mono + Chakra Petch (OFL)
    └── icons/                # logo / favicon
```

## Limitations

- **Browser-dependent decoding.** Import relies on your browser's built-in
  `decodeAudioData`. Very uncommon or legacy codecs may fail to load — if
  that happens, convert the file to `.wav` or `.mp3` with another tool
  first and re-upload.
- **Output format is fixed.** 32 kHz / 16-bit / mono isn't configurable —
  it's intentionally locked to what the radios require.
- **Clipping is hard-clipped, not limited.** Pushing the volume too high
  (or normalizing audio that was already clipped before upload) will clip
  flat rather than being smoothed out. There's no soft limiter/compressor
  yet.
- **No projects/autosave.** Reloading the page clears the upload queue —
  export anything you want to keep before closing the tab.
- **Zip entries are stored, not compressed.** `Export All` archives are
  roughly the sum of the individual file sizes, by design.
- **Download behavior depends on your browser settings** — if your browser
  is set to "ask where to save each file," you'll get a save dialog per
  export.
- **Primarily tested in Chromium-based browsers.** Firefox and Safari
  should work (they implement the same Web Audio APIs) but have seen less
  testing here.
- **Nothing leaves your browser.** There's no backend — files are
  processed and downloaded locally; nothing is uploaded to a server.


Fonts are self-hosted IBM Plex Mono and Chakra Petch, both under the SIL
Open Font License (see [assets/fonts/LICENSE.txt](assets/fonts/LICENSE.txt)).
