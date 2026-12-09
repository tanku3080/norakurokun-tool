// Baseline runner: evaluates the current production reference-melody
// pipeline against the synthetic corpus.
//
//   node eval/run.mjs
//
// Pipeline under test (same entry points the app uses):
//   44.1kHz corpus audio -> monoResample to 16kHz (separator/metadata.mjs)
//   -> extractReference (karaoke/frames-v6.mjs)
//   -> buildPracticeChart 'easy' (karaoke/pitch-class-v8.mjs)  [primary]
// Secondary variants (displayNotes, guideNotes without register
// normalization) are evaluated too and recorded in the JSON, so detector
// quality can be separated from display/guide post-processing.
//
// Writes eval/baseline-results.json (metrics only, no audio) and prints a
// per-case table plus the aggregate. Deterministic apart from runtimes.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { makeCorpus, DEFAULT_SEED } from './synth.mjs';
import { evaluateNotes, evaluateFrames, referenceVoicedFromNotes, summarize } from './metrics.mjs';
import { monoResample } from '../separator/metadata.mjs';
import { extractReference, displayNotes } from '../karaoke/frames-v6.mjs';
import { guideNotes } from '../karaoke/guide-v7.mjs';
import { buildPracticeChart } from '../karaoke/pitch-class-v8.mjs';

const toMsNotes = (notes) => notes.map((n) => ({ startMs: n.start * 1000, endMs: n.end * 1000, midi: n.midi }));
const lean = ({ onsetAbsErrors, offsetAbsErrors, ...rest }) => rest;

export function runBaseline(corpus = makeCorpus()) {
  const cases = [];
  for (const c of corpus) {
    const started = performance.now();
    const mono = monoResample({ left: c.samples, right: c.samples }, 16000);
    const duration = c.samples.length / c.sampleRate;
    const reference = extractReference(mono);
    const chart = buildPracticeChart(reference, duration, 'easy', true);
    const variants = {
      guideEasy: toMsNotes(chart.notes),
      display: toMsNotes(displayNotes(reference, duration)),
      guideRaw: toMsNotes(guideNotes(reference, duration, 'easy')),
    };
    const estimatedFrames = reference.cents.map((cents, i) => ({
      timeMs: i * 10 + 5,
      midi: cents === null ? null : cents / 100,
    }));
    const referenceVoiced = referenceVoicedFromNotes(c.groundTruth.notes, reference.cents.length, 10);
    const frames = evaluateFrames(referenceVoiced, estimatedFrames);
    const notes = {};
    for (const [name, est] of Object.entries(variants)) {
      notes[name] = evaluateNotes(c.groundTruth.notes, est);
    }
    cases.push({
      id: c.id,
      description: c.description,
      durationMs: Math.round(duration * 1000),
      runtimeMs: Math.round(performance.now() - started),
      notes,
      frames,
    });
  }
  const aggregate = {};
  for (const name of Object.keys(cases[0].notes)) {
    aggregate[name] = summarize(cases.map((c) => ({ notes: c.notes[name], frames: c.frames })));
  }
  return { cases, aggregate };
}

const fmt = (x, digits = 3) => (x === null || x === undefined ? '  -  ' : x.toFixed(digits));
const fmtMs = (x) => (x === null || x === undefined ? '   -' : String(Math.round(x)).padStart(4));

function printReport({ cases, aggregate }) {
  const head = ['case', 'ref', 'est', 'match', 'pcAcc', 'absAcc', 'octErr', 'miss', 'spur', 'onMAE', 'onP90', 'offMAE', 'frmF1', 'ms'];
  console.log('Baseline: extractReference -> buildPracticeChart(easy)  [guideEasy variant]');
  console.log(head.join('  '));
  for (const c of cases) {
    const n = c.notes.guideEasy;
    console.log([
      c.id.padEnd(18),
      String(n.referenceCount).padStart(3),
      String(n.estimatedCount).padStart(3),
      String(n.matchedCount).padStart(5),
      fmt(n.pitchClassAccuracy),
      fmt(n.absolutePitchAccuracy),
      fmt(n.octaveErrorRate),
      fmt(n.missingRate),
      fmt(n.spuriousRate),
      fmtMs(n.onsetMaeMs),
      fmtMs(n.onsetP90Ms),
      fmtMs(n.offsetMaeMs),
      fmt(c.frames.f1),
      String(c.runtimeMs).padStart(4),
    ].join('  '));
  }
  const a = aggregate.guideEasy;
  console.log([
    'AGGREGATE'.padEnd(18),
    String(a.notes.referenceCount).padStart(3),
    String(a.notes.estimatedCount).padStart(3),
    String(a.notes.matchedCount).padStart(5),
    fmt(a.notes.pitchClassAccuracy),
    fmt(a.notes.absolutePitchAccuracy),
    fmt(a.notes.octaveErrorRate),
    fmt(a.notes.missingRate),
    fmt(a.notes.spuriousRate),
    fmtMs(a.notes.onsetMaeMs),
    fmtMs(a.notes.onsetP90Ms),
    fmtMs(a.notes.offsetMaeMs),
    fmt(a.frames.f1),
    String(cases.reduce((s, c) => s + c.runtimeMs, 0)).padStart(4),
  ].join('  '));
  console.log('');
  console.log('Aggregate JSON (guideEasy):');
  console.log(JSON.stringify(a, null, 2));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const result = runBaseline();
  printReport(result);
  const out = {
    corpusSeed: DEFAULT_SEED,
    pipeline: 'monoResample(16k) -> extractReference(frames-v6) -> buildPracticeChart(pitch-class-v8, easy, octave=true)',
    variants: {
      guideEasy: 'buildPracticeChart notes (what the app displays and scores against)',
      display: 'displayNotes (frames-v6) without guide merging',
      guideRaw: 'guideNotes(easy) on the un-normalized reference (no register folding)',
    },
    aggregate: result.aggregate,
    cases: result.cases.map((c) => ({
      ...c,
      notes: Object.fromEntries(Object.entries(c.notes).map(([k, v]) => [k, lean(v)])),
    })),
  };
  const path = join(dirname(fileURLToPath(import.meta.url)), 'baseline-results.json');
  writeFileSync(path, JSON.stringify(out, null, 2) + '\n');
  console.log(`\nWrote ${path}`);
}
