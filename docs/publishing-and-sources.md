# Publishing and sources

## Why this note exists

Piano Sheets is a personal learning app today. If it is ever published as a
real app, its music sources need to stand on their own, so the source policy
is recorded here while the app is still small.

## Current state

Most tunes were encoded from one tutorial provider's beginner arrangements,
and each tune links to that provider's tutorial video. Sheet references for
several tunes point to a single sheet-music store. That is fine for personal
use, and it is a single-provider reliance a published app should not keep.

## Standing rules

- Free, exact sources first: community scores (for example MuseScore),
  Singing Bell, piano-play-it, Pianote lead sheets, IMSLP for public-domain
  works, and free preview pages where they are legible in full.
- No purchased sheets. If a full arrangement is not available free, the tune
  stays truncated; that is accepted.
- Every tune's source is recorded in the project documentation, so the
  provenance of each arrangement can be audited later.
- Note durations are encoded only from notation that was actually read.
  Durations estimated from video frames are never encoded as exact.

## Migration decision (Nov 28, 2026)

- Migrate every tune that can be moved off the single provider to a free
  source that carries the actual melody. Completeness alone does not
  qualify a source if it is only an accompaniment pattern.
- For tunes where the free choice is a shortened beginner excerpt or a
  full-length version that is not beginner-labelled, take the harder
  full-length version. Difficulty is not a reason to keep a tune
  provider-backed.
- A tune stays provider-backed only when no free full-length melody
  version is readable at all. Provider-backed tunes are kept in a
  separate section of the app, and the list is reported by name.

## Ear-transcribed and letter-fitted additions

When no free, readable sheet score exists for a tune (for example contemporary Indian pop and Bollywood songs), two non-sheet pipelines are used:

- **Vocal-stem ear transcription**: Demucs vocal stem separation followed by `librosa` pYIN pitch and beat-grid tracking (`lover`, `banger`, `hasshass` chorus).
- **Letter-note + vocal-track alignment**: Free letter-note pages (`bestpianonotes.com`, `synthesizernotes.com`, `pianodaddy.com`, `sargambook.com`, `pixseries.com`) supply pitch sequences aligned to the vocal pitch track for durations and octave placement (`taubatauba`, `jugnu`, `hasshass` verses). Where the tracker drops a letter-certain note (`UNFITTED`), concrete durations are assigned deterministically in place from identical full-phrase pitch-class exemplars first (Tier 1) and then the section or tune modal single-note (`<= 1.0`-beat) pulse (Tier 2).
- **Standing honesty rule**: Ear-transcribed and letter-fitted tunes always carry `NEEDS_SOURCE_CHECK` and `RHYTHM_CHECK_PENDING` until cleared by the owner's ear pass — never force-padded or marked strict-validated on automated output alone.
- **YouTube `yt` fallback rule**: When no beginner piano tutorial exists on YouTube yet, `yt` carries the canonical official music video URL used as the transcription source, disclosed plainly in `tip:`.

## If the app is published

- Remove the reliance on any single provider: re-derive or replace
  arrangements that trace to one provider, and reconsider the per-tune
  tutorial links.
- Check the licence of every source used before release; contemporary
  commercial Indian songs require standard composition/publishing licensing
  alongside arrangement and source independence.
