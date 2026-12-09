import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCorpus, SAMPLE_RATE } from './synth.mjs';

const REQUIRED_IDS = [
  'stepwise-scale',
  'short-notes',
  'octave-leaps',
  'harmonic-dominant',
  'consonant-onsets',
  'rests',
  'shakuri',
  'vibrato',
  'mixed-phrase',
  'silence-noise',
];

const corpus = makeCorpus(); // shared: rendering takes ~1s per call

test('corpus covers every required case id', () => {
  const ids = corpus.map((c) => c.id);
  for (const id of REQUIRED_IDS) assert.ok(ids.includes(id), `missing case ${id}`);
});

test('generation is deterministic for a fixed seed', () => {
  const a = corpus;
  const b = makeCorpus();
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].samples.length, b[i].samples.length);
    assert.deepEqual(a[i].samples, b[i].samples);
    assert.deepEqual(a[i].groundTruth, b[i].groundTruth);
  }
  const other = makeCorpus(42);
  assert.notDeepEqual(other[0].samples, a[0].samples); // seed actually matters
});

test('ground truth is sorted, non-overlapping, and inside the signal', () => {
  for (const c of corpus) {
    const durationMs = (c.samples.length / SAMPLE_RATE) * 1000;
    const notes = c.groundTruth.notes;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      assert.ok(n.startMs >= 0 && n.endMs <= durationMs + 1, `${c.id}: note outside signal`);
      assert.ok(n.endMs > n.startMs, `${c.id}: empty note`);
      assert.ok(n.midi >= 35 && n.midi <= 84, `${c.id}: midi ${n.midi} outside detector range`);
      if (i > 0) assert.ok(n.startMs >= notes[i - 1].endMs, `${c.id}: overlapping notes`);
      if (n.arrivalMs !== undefined) {
        assert.ok(n.arrivalMs > n.startMs && n.arrivalMs <= n.endMs, `${c.id}: bad arrivalMs`);
      }
    }
    for (let i = 0; i < c.samples.length; i++) assert.ok(Number.isFinite(c.samples[i]));
  }
});

test('case contents match their stated purpose', () => {
  const byId = new Map(corpus.map((c) => [c.id, c]));

  const short = byId.get('short-notes').groundTruth.notes.map((n) => n.endMs - n.startMs);
  for (const d of [60, 90, 120, 150]) assert.ok(short.includes(d), `short-notes lacks ${d}ms note`);

  const rests = byId.get('rests').groundTruth.notes;
  const gaps = rests.slice(1).map((n, i) => n.startMs - rests[i].endMs);
  for (const g of [80, 120, 300]) assert.ok(gaps.includes(g), `rests lacks ${g}ms rest`);

  const leaps = byId.get('octave-leaps').groundTruth.notes;
  const intervals = leaps.slice(1).map((n, i) => n.midi - leaps[i].midi);
  assert.ok(intervals.includes(12) && intervals.includes(-12), 'octave-leaps needs +12 and -12');
  for (const n of leaps) assert.ok(n.endMs - n.startMs >= 200, 'leap targets must be sustained');

  const shakuri = byId.get('shakuri').groundTruth.notes;
  assert.ok(shakuri.every((n) => n.arrivalMs !== undefined), 'shakuri notes need arrivalMs');

  assert.equal(byId.get('silence-noise').groundTruth.notes.length, 0);
});

test('signals stay within a sane level and duration', () => {
  for (const c of corpus) {
    let peak = 0;
    for (const x of c.samples) peak = Math.max(peak, Math.abs(x));
    assert.ok(peak <= 0.86, `${c.id}: peak ${peak}`);
    const seconds = c.samples.length / SAMPLE_RATE;
    assert.ok(seconds >= 2 && seconds <= 7, `${c.id}: duration ${seconds}s`);
  }
});
