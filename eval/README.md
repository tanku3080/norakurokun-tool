# Reference-melody evaluation harness

Measures how well the karaoke reference-melody pipeline
(`extractReference` → guide notes) recovers a known melody, so P0
improvements can be judged by numbers instead of impressions.
Design agreed on issue #2 (GPT PL / Kuma member, 2026-12-09).

## Run

```sh
node eval/run.mjs           # baseline over the synthetic corpus
node --test eval/*.test.mjs # harness tests
```

`run.mjs` prints a per-case table and writes `eval/baseline-results.json`
(metrics only — no audio). Everything is deterministic apart from the
recorded runtimes; no network is needed.

## Pieces

- `synth.mjs` — deterministic synthetic corpus (seeded PRNG, 44.1 kHz
  vocal-like harmonic stacks). Cases: stepwise scale, short notes
  (60–150 ms), true octave leaps, harmonic-dominant timbre (octave trap),
  consonant noise bursts, rests (80–600 ms), shakuri glides, vibrato,
  a mixed phrase, and silence/noise. Ground truth notes are
  `{startMs, endMs, midi}` (voicing start/end); shakuri notes also carry
  `arrivalMs`, the first time the pitch reaches within 25 cents of target.
- `metrics.mjs` — one-to-one note matching (Hungarian algorithm) and
  note/frame metrics.
- `run.mjs` — runs the production pipeline
  (`monoResample` → `extractReference` → `buildPracticeChart 'easy'`)
  and reports three variants so losses can be attributed:
  `guideEasy` (what the app shows/scores), `display` (`displayNotes`
  only), `guideRaw` (guide merging without register normalization).

## Metric definitions

Matching: a reference/estimated pair is a candidate only if the notes
overlap in time and their onsets differ by ≤ 200 ms. Among candidates the
assignment first maximizes valid matches, then minimizes temporal cost
`|Δonset|/200 + |Δoffset|/200`. Explicit dummy vertices allow unmatched notes on both sides. Pitch-aware matching is available via `{pitchAware: true}` for diagnostics only.

- **pitchClassAccuracy** — matched notes with the correct pitch class /
  **all** reference notes. Missing notes stay in the denominator: a guide
  that drops hard notes must not score higher for it. The same rule
  applies to **absolutePitchAccuracy** (exact MIDI) and
  **octaveErrorRate** (pitch class right, octave wrong).
- **missingRate** — reference notes with no match / reference notes.
- **spuriousRate** — estimated notes with no match / estimated notes.
- **onsetMaeMs / onsetP90Ms, offsetMaeMs / offsetP90Ms** — timing error
  over matched pairs (MAE and nearest-rank P90).
- **Frame precision/recall/F1** — voiced/unvoiced agreement on the 10 ms
  grid (frame centers). Estimated frames flagged `unknown` are excluded
  from the denominators and reported as `unknownRate`: low confidence is
  not the same claim as silence.
- Rates with a zero denominator are `null`, never a fake 0 or 1.
- Aggregates are micro-averages (counts pooled across cases; timing
  errors pooled per matched pair).

## Evaluating on real songs (local only)

Real recordings, separated stems, and lyrics must never be committed or
attached to issues/PRs. Evaluate locally and share only aggregate
metrics:

1. Keep the vocal stem (or a recording) on your machine.
2. Write ground truth by hand as JSON, e.g. `local/gt.json`:
   `{"notes":[{"startMs":1200,"endMs":1800,"midi":69}, ...]}`
   (`startMs` = voicing start; for shakuri add `arrivalMs` if known).
3. Run the pipeline on the local file and score it with `metrics.mjs`:

```js
import { readFileSync } from 'node:fs';
import { evaluateNotes, evaluateFrames, referenceVoicedFromNotes } from './eval/metrics.mjs';
import { extractReference } from './karaoke/frames-v6.mjs';
import { buildPracticeChart } from './karaoke/pitch-class-v8.mjs';

// samples16k: mono Float32Array at 16 kHz (resample with
// monoResample from separator/metadata.mjs if your file is 44.1 kHz)
const reference = extractReference(samples16k);
const chart = buildPracticeChart(reference, durationSec, 'easy', true);
const est = chart.notes.map((n) => ({ startMs: n.start * 1000, endMs: n.end * 1000, midi: n.midi }));
const gt = JSON.parse(readFileSync('local/gt.json', 'utf8'));
console.log(evaluateNotes(gt.notes, est));
```

4. Report only the aggregate numbers (and, if useful, per-case metric
   rows) on the issue. Never the audio, stems, or lyrics.

## Baseline (2026-12-09, main 3f38050)

Aggregate over the 10 synthetic cases (63 reference notes), `guideEasy`:

| metric | value |
|---|---|
| pitchClassAccuracy | 0.794 |
| absolutePitchAccuracy | 0.651 |
| octaveErrorRate | 0.143 |
| missingRate | 0.206 |
| spuriousRate | 0.000 |
| onset MAE / P90 | 17 ms / 40 ms |
| offset MAE / P90 | 113 ms / 280 ms |
| frame F1 | 0.997 |

Attribution: `display` alone reaches pitchClassAccuracy 0.968 with no
missing notes, so most loss comes from guide merging (short notes) and
register normalization (true octave leaps flattened); the
harmonic-dominant case is detected one octave up on every note
(octaveErrorRate 1.000) while pitch class stays correct. Frame-level
voicing is nearly perfect on synthetic audio — note segmentation and
post-processing are where quality is lost. These numbers are the historical P0 starting line; re-run `node eval/run.mjs` after each change and compare against the recorded baseline commit (the runner follows the checked-out pipeline).

## CI

`eval/*.test.mjs` should run in CI alongside the karaoke tests
(`node --test eval/*.test.mjs`). The workflow runs these tests on evaluation and pipeline changes.
