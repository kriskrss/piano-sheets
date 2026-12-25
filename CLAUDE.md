# Piano Sheets

## Overview
Single-page web app of one-finger piano tunes, built for two instruments: Gigglescape and Casio CT-X700 (per commit message and in-page piano switcher). Dark Spotify-like UI (black canvas, green accent) with searchable tune cards. Everything — markup, styles, and tune data — lives in one HTML file.

## Tech Stack
- Single static `index.html` (~295 KB, mostly tune data), vanilla HTML/CSS/JS, no build step, no dependencies, no framework
- Inter/system font stack; CSS custom properties for the dark theme

## Architecture / Project Structure
- `index.html` — the whole app. Sticky header (brand, piano segmented switch Gigglescape/Casio, search), card grid (2→3→4 columns responsive), per-tune view/playback in the same file's `<script>`.
- `test-*.mjs` — dependency-free Node tests. `docs/` — source policy and UML diagrams.

## Key Files
`index.html` (the entire app).

## Entry Points
Open `index.html` in a browser (double-click / `file://` works; no server required).

## Build / Run / Test
```bash
open index.html        # macOS; or: python3 -m http.server 8000 and visit localhost:8000
node test-cadence.mjs  # rhythm/tempo/playback wiring
node test-tablet.mjs   # tablet breakpoints / safe-area / touch targets
node test-ui.mjs       # start key, tempo, Prev/Next order, highlights, audio resume
```
- Build: none. Lint: none configured.

## Rhythm, Playback & Tutorial
- Each note token may carry `:beats` (e.g. `G:2` hold, `C:0.5` quick; default 1) and each tune a `bpm`. This is the cadence — do not strip suffixes.
- Play button: WebAudio playback (`playTune`/`tokenBeats`/`buildSequence`) scheduled by beats at the tempo slider, highlighting notes in sync. `runPlayback` builds notes only ~2.5 s ahead and drives highlights from the audio clock; do not go back to scheduling a whole tune up front. Casio pitches parse directly; Gigglescape pitches use nearest-key tracking from `startKey`.
- Follow-along sounds each note for its full beat length, and the small number under each note shows its beats, so holds/quicks are taught, not just pitches.
- Tablet layout targets iPad Pro 11" and Galaxy Tab S10 in both orientations: ≥700px breakpoints, 3/4-column grids, centred ≤920–980px focus view, `env(safe-area-inset-*)`, 44px touch targets, `@media (hover:none)`.

## Keyboard strip, ties, Back
- The strip widens to fit each tune, lights the current key during Play and Follow along, and stays pinned while the sheet scrolls (screens ≥600px tall).
- A tie curve is drawn only when `~` reaches a note of the same pitch. 55 `~` marks in 9 tunes do not (Miraculous, Die With A Smile, Let It Go and others): kept in the data. Checked against the scores Dec 25, 2026 (50 of 55): none can be fixed alone, because the notes around them differ too.
- `NOTES_DIFFER` lists tunes found not to match their cited score; their Sheet music view says so. Remove an id only after its notes are corrected and checked.
- An open tune holds one browser history entry, so the system Back button returns to the list.

## Sheet music and lessons
- Letters / Sheet music switch on every tune (`setView`, `renderSheet`). `drawStaff` draws SVG from the same events as Play, so never store notation separately. No key signatures: accidentals are printed once per bar.
- `LESSONS` holds the two tutorials (reading notes; all five fingers). Exercises use the tune token format with `speed` for tempo and `fingers` (one number per struck note). Use only drills or public-domain tunes there.
- Lessons use `key` and `speed`, not `id` and `bpm`, because `test-cadence.mjs` counts those words to check the tune list.
- `test-ui.mjs` checks pitch, length and ties of the drawn notes for every tune, piano and hand mode.

## Configuration / Env
None.

## Dependencies
None (no CDN calls needed for core function; fully self-contained file).

## Data / API Notes
Tune/note data is embedded in `index.html`'s script. No API, no storage backend.

## Conventions & Gotchas
- Keep it one file — the single-file shape is the delivery mechanism (easy to share/open on the piano tablet). Do not split into modules without a reason.
- The piano switcher (Gigglescape vs Casio CT-X700) changes the tune presentation; preserve both modes when editing tune data.

## Status
Complete single-file app (branch `main`). No README — this file is the documentation. No roadmap in repo.

## Model choice
Workspace rules on which model does what are in `../CLAUDE.md` under "Model routing". Claude Code loads them automatically; in any other tool, read that section before starting. If the file is missing, this repo was cloned outside the workspace: ignore this section.
