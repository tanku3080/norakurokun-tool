import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCorpus } from './synth.mjs';
import { runBaseline } from './run.mjs';

// Baseline characterization, recorded 2026-12-09 against main 3f38050:
//   stepwise-scale     pitchClassAccuracy 1.000 (onset MAE 11ms)
//   harmonic-dominant  pitchClassAccuracy 1.000, octaveErrorRate 1.000
//   silence-noise      0 estimated notes, 0 false-positive frames
// Thresholds below are set to catch a broken harness/pipeline, not to
// bless current quality: when P0 improvements land, tighten them.

const subset = makeCorpus().filter((c) => ['stepwise-scale', 'rests', 'harmonic-dominant', 'silence-noise'].includes(c.id));
const { cases, aggregate } = runBaseline(subset);
const byId = new Map(cases.map((c) => [c.id, c]));

test('all metrics are finite and rates lie in [0,1] or are null', () => {
  for (const c of cases) {
    for (const [variant, n] of Object.entries(c.notes)) {
      for (const key of ['missingRate', 'spuriousRate', 'pitchClassAccuracy', 'absolutePitchAccuracy', 'octaveErrorRate']) {
        assert.ok(n[key] === null || (Number.isFinite(n[key]) && n[key] >= 0 && n[key] <= 1), `${c.id}/${variant}.${key}=${n[key]}`);
      }
      for (const key of ['onsetMaeMs', 'onsetP90Ms', 'offsetMaeMs', 'offsetP90Ms']) {
        assert.ok(n[key] === null || (Number.isFinite(n[key]) && n[key] >= 0), `${c.id}/${variant}.${key}=${n[key]}`);
      }
    }
    for (const key of ['precision', 'recall', 'f1', 'unknownRate']) {
      const v = c.frames[key];
      assert.ok(v === null || (Number.isFinite(v) && v >= 0 && v <= 1), `${c.id}.frames.${key}=${v}`);
    }
  }
});

test('stepwise scale is recovered: harness and pipeline basically work', () => {
  const n = byId.get('stepwise-scale').notes.guideEasy;
  // True baseline is 1.000; 0.8 leaves room for detector jitter while
  // still failing loudly if matching, resampling, or the pipeline breaks.
  assert.ok(n.pitchClassAccuracy >= 0.8, `pitchClassAccuracy=${n.pitchClassAccuracy}`);
  assert.equal(n.missingCount, 0);
});

test('silence produces no guide notes and no voiced frames', () => {
  const c = byId.get('silence-noise');
  assert.equal(c.notes.guideEasy.estimatedCount, 0);
  assert.equal(c.frames.fp, 0);
  assert.equal(c.frames.f1, null); // no voiced reference frames: undefined, not 0 or 1
});

test('harmonic-dominant timbre: pitch class right, octave wrong (known baseline defect)', () => {
  const n = byId.get('harmonic-dominant').notes.guideEasy;
  assert.ok(n.pitchClassAccuracy >= 0.8, `pitchClassAccuracy=${n.pitchClassAccuracy}`);
  // Characterization of the current first-dip YIN: weak fundamentals are
  // detected one octave up. P0 candidate-F0 work should flip this;
  // when it does, update this assertion to demand a low octaveErrorRate.
  assert.ok(n.octaveErrorRate > 0.5, `octaveErrorRate=${n.octaveErrorRate}`);
});

test('baseline run is deterministic apart from runtime', () => {
  const again = runBaseline(subset);
  const strip = (r) => JSON.stringify(r.cases.map(({ runtimeMs, ...c }) => c));
  assert.equal(strip(again), strip({ cases }));
  assert.deepEqual(again.aggregate, aggregate);
});
