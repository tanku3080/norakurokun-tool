import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hungarian, matchNotes, evaluateNotes, evaluateFrames, referenceVoicedFromNotes, summarize } from './metrics.mjs';

const N = (startMs, endMs, midi) => ({ startMs, endMs, midi });

test('hungarian finds the global optimum on a known matrix', () => {
  const cost = [
    [1, 2, 3],
    [2, 4, 6],
    [3, 6, 9],
  ];
  const ans = hungarian(cost);
  const total = ans.reduce((s, col, row) => s + cost[row][col], 0);
  assert.equal(total, 10); // rows -> cols [2,1,0]
  assert.deepEqual(ans.slice().sort(), [0, 1, 2]);
});

test('matching is optimal where ref-order greedy fails', () => {
  // Costs: R1-E1=1.4, R1-E2=3.5, R2-E1=0.1, R2-E2=5.0.
  // Greedy in ref order takes R1-E1 then R2-E2 (total 6.4);
  // the optimum is R1-E2 + R2-E1 (total 3.6).
  const refs = [N(0, 1000, 60), N(150, 1150, 60)];
  const ests = [N(140, 1140, 60), N(0, 300, 60)];
  const { pairs, missing, spurious } = matchNotes(refs, ests);
  assert.equal(pairs.length, 2);
  assert.equal(missing.length, 0);
  assert.equal(spurious.length, 0);
  const byRef = new Map(pairs.map((p) => [p.ref, p.est]));
  assert.equal(byRef.get(refs[0]), ests[1]);
  assert.equal(byRef.get(refs[1]), ests[0]);
});

test('non-candidates (no overlap or onset beyond 200ms) stay unmatched', () => {
  const refs = [N(0, 400, 60), N(1000, 1400, 62)];
  const ests = [N(250, 650, 60), N(2000, 2400, 62)];
  const { pairs, missing, spurious } = matchNotes(refs, ests);
  assert.equal(pairs.length, 0);
  assert.equal(missing.length, 2);
  assert.equal(spurious.length, 2);
});

test('missing notes stay in the accuracy denominator', () => {
  const refs = [N(0, 400, 60), N(500, 900, 62), N(1000, 1400, 64), N(1500, 1900, 65)];
  const ests = [N(0, 400, 60), N(500, 900, 62)]; // last two reference notes dropped
  const r = evaluateNotes(refs, ests);
  assert.equal(r.matchedCount, 2);
  assert.equal(r.missingRate, 0.5);
  assert.equal(r.pitchClassAccuracy, 0.5); // not 1.0: dropped notes count against the guide
  assert.equal(r.absolutePitchAccuracy, 0.5);
});

test('octave errors count for pitch class but not absolute pitch', () => {
  const refs = [N(0, 400, 60), N(500, 900, 62)];
  const ests = [N(0, 400, 72), N(500, 900, 50)]; // +12 and -12
  const r = evaluateNotes(refs, ests);
  assert.equal(r.pitchClassAccuracy, 1);
  assert.equal(r.absolutePitchAccuracy, 0);
  assert.equal(r.octaveErrorRate, 1);
  const { pairs } = matchNotes(refs, ests);
  assert.deepEqual(pairs.map((p) => p.octaveDiff), [1, -1]);
});

test('pitch-class mismatch still matches temporally but scores zero', () => {
  const r = evaluateNotes([N(0, 400, 60)], [N(10, 390, 61)]);
  assert.equal(r.matchedCount, 1);
  assert.equal(r.pitchClassAccuracy, 0);
  assert.equal(r.octaveErrorRate, 0);
  assert.equal(r.onsetMaeMs, 10);
  assert.equal(r.offsetMaeMs, 10);
});

test('timing stats: MAE and P90 over matched pairs', () => {
  const refs = [];
  const ests = [];
  for (let i = 0; i < 10; i++) {
    refs.push(N(i * 1000, i * 1000 + 500, 60));
    ests.push(N(i * 1000 + i * 10, i * 1000 + 500, 60)); // onset errors 0..90
  }
  const r = evaluateNotes(refs, ests);
  assert.equal(r.onsetMaeMs, 45);
  assert.equal(r.onsetP90Ms, 80); // nearest-rank: ceil(0.9*10)=9th of 0..90
  assert.equal(r.offsetMaeMs, 0);
});

test('empty inputs produce null rates, not NaN or fake zeros', () => {
  const r = evaluateNotes([], []);
  assert.equal(r.pitchClassAccuracy, null);
  assert.equal(r.missingRate, null);
  assert.equal(r.onsetMaeMs, null);
  assert.equal(r.spuriousRate, 0);
  const spuriousOnly = evaluateNotes([], [N(0, 100, 60)]);
  assert.equal(spuriousOnly.spuriousRate, 1);
});

test('frame F1 on a known pattern', () => {
  const ref = referenceVoicedFromNotes([N(0, 50, 60)], 10, 10); // voiced at centers 5..45
  const est = ref.map((f, i) => ({ timeMs: f.timeMs, midi: [0, 1, 2, 3, 6].includes(i) ? 60 : null }));
  // TP=4 (frames 0-3), FN=1 (frame 4), FP=1 (frame 6), TN=4
  const r = evaluateFrames(ref, est);
  assert.equal(r.tp, 4);
  assert.equal(r.fn, 1);
  assert.equal(r.fp, 1);
  assert.equal(r.tn, 4);
  assert.equal(r.precision, 0.8);
  assert.equal(r.recall, 0.8);
  assert.ok(Math.abs(r.f1 - 0.8) < 1e-9);
});

test('unknown frames are excluded from denominators and reported', () => {
  const ref = referenceVoicedFromNotes([N(0, 100, 60)], 10, 10); // all voiced
  const est = ref.map((f, i) => ({ timeMs: f.timeMs, midi: 60, unknown: i < 3 }));
  const r = evaluateFrames(ref, est);
  assert.equal(r.unknown, 3);
  assert.equal(r.unknownRate, 0.3);
  assert.equal(r.tp, 7);
  assert.equal(r.recall, 1); // unknown frames are not false negatives
  assert.equal(r.precision, 1);
});

test('summarize micro-averages counts and pools timing errors', () => {
  const a = { notes: evaluateNotes([N(0, 400, 60)], [N(20, 400, 60)]), frames: evaluateFrames(referenceVoicedFromNotes([N(0, 400, 60)], 40), []) };
  const b = { notes: evaluateNotes([N(0, 400, 60), N(500, 900, 62)], [N(0, 400, 72)]), frames: evaluateFrames([], []) };
  const s = summarize([a, b]);
  assert.equal(s.notes.referenceCount, 3);
  assert.equal(s.notes.matchedCount, 2);
  assert.equal(s.notes.missingCount, 1);
  assert.equal(s.notes.pitchClassAccuracy, 2 / 3);
  assert.equal(s.notes.absolutePitchAccuracy, 1 / 3);
  assert.equal(s.notes.octaveErrorRate, 1 / 3);
  assert.equal(s.notes.onsetMaeMs, 10); // pooled errors [20, 0]
  assert.equal(s.frames.recall, 0); // case a: 40 voiced ref frames, no estimates
});


test('primary matching uses timing, never pitch, to select correspondence', () => {
  const refs = [N(0, 100, 60), N(100, 200, 62)];
  const ests = [N(0, 120, 62), N(80, 200, 60)];
  const primary = evaluateNotes(refs, ests);
  assert.equal(primary.matchedCount, 2);
  assert.equal(primary.pitchClassAccuracy, 0);
  assert.equal(primary.onsetMaeMs, 10);
});
test('equal-size inputs allow explicit unmatched notes on both sides', () => {
  const refs = [N(0, 100, 60), N(300, 400, 62)];
  const ests = [N(0, 100, 60), N(600, 700, 62)];
  const result = matchNotes(refs, ests);
  assert.equal(result.pairs.length, 1);
  assert.deepEqual(result.missing, [refs[1]]);
  assert.deepEqual(result.spurious, [ests[1]]);
});
