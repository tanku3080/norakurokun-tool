// Evaluation metrics for reference-melody (guide) quality.
//
// Note matching is a one-to-one assignment solved with the Hungarian
// algorithm (no external dependencies). Candidate pairs must overlap in
// time and start within 200 ms of each other. Primary matching uses time
// only (issue #2); pitch never determines the primary assignment.
// Optional pitch-aware matching is a diagnostic, not the primary metric.
//
// Missing notes (reference notes with no match) ALWAYS stay in the
// denominator of accuracy rates: a guide that drops hard notes must not
// score higher for it. Rates with a zero denominator are null, never 0/1
// by accident.

const ONSET_WINDOW_MS = 200;

const pitchClassOf = (midi) => ((Math.round(midi) % 12) + 12) % 12;
const overlapMs = (a, b) => Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);

function pairCost(ref, est, pitchAware = false) {
  const dOn = Math.abs(est.startMs - ref.startMs);
  const dOff = Math.abs(est.endMs - ref.endMs);
  const pcMatch = pitchClassOf(ref.midi) === pitchClassOf(est.midi);
  const octaveDiff = pcMatch ? (Math.round(est.midi) - Math.round(ref.midi)) / 12 : 0;
  return dOn / ONSET_WINDOW_MS + dOff / ONSET_WINDOW_MS + (pitchAware ? (pcMatch ? 0 : 2) + (pcMatch && octaveDiff !== 0 ? 1 : 0) : 0);
}

function isCandidate(ref, est) {
  return overlapMs(ref, est) > 0 && Math.abs(est.startMs - ref.startMs) <= ONSET_WINDOW_MS;
}

// Hungarian algorithm (O(n^3), potentials form) for a square cost matrix.
// Returns ans[row] = column. All costs must be finite.
export function hungarian(cost) {
  const n = cost.length;
  if (n === 0) return [];
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0); // p[j] = row assigned to column j (1-based), 0 = none
  const way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(Infinity);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = -1;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const ans = new Array(n).fill(-1);
  for (let j = 1; j <= n; j++) if (p[j] > 0) ans[p[j] - 1] = j - 1;
  return ans;
}

// One-to-one matching between reference and estimated notes.
// Notes: {startMs, endMs, midi}. Returns matched pairs plus the
// unmatched reference notes (missing) and estimated notes (spurious).
export function matchNotes(referenceNotes, estimatedNotes, { pitchAware = false } = {}) {
  const nRef = referenceNotes.length;
  const nEst = estimatedNotes.length;
  const pairs = [];
  const matchedRef = new Set();
  const matchedEst = new Set();
  if (nRef > 0 && nEst > 0) {
    // Explicit unmatched vertices on BOTH sides, even for equal counts.
    // Maximize valid matches first, then minimize their temporal cost.
    const n = nRef + nEst;
    let maxCost = 0;
    for (const ref of referenceNotes) for (const est of estimatedNotes) {
      if (isCandidate(ref, est)) maxCost = Math.max(maxCost, pairCost(ref, est, pitchAware));
    }
    const dummyCost = (maxCost + 1) * (n + 1);
    const forbiddenCost = dummyCost * (2 * n + 1);
    const cost = [];
    for (let i = 0; i < n; i++) {
      const row = [];
      for (let j = 0; j < n; j++) {
        if (i >= nRef && j >= nEst) row.push(0);
        else if (i >= nRef || j >= nEst) row.push(dummyCost);
        else if (isCandidate(referenceNotes[i], estimatedNotes[j])) row.push(pairCost(referenceNotes[i], estimatedNotes[j], pitchAware));
        else row.push(forbiddenCost);
      }
      cost.push(row);
    }
    const assignment = hungarian(cost);
    for (let i = 0; i < nRef; i++) {
      const j = assignment[i];
      if (j < 0 || j >= nEst) continue;
      const ref = referenceNotes[i];
      const est = estimatedNotes[j];
      if (!isCandidate(ref, est)) continue;
      const pcMatch = pitchClassOf(ref.midi) === pitchClassOf(est.midi);
      pairs.push({
        ref,
        est,
        onsetErrMs: est.startMs - ref.startMs,
        offsetErrMs: est.endMs - ref.endMs,
        pitchClassMatch: pcMatch,
        exactMatch: Math.round(est.midi) === Math.round(ref.midi),
        octaveDiff: pcMatch ? (Math.round(est.midi) - Math.round(ref.midi)) / 12 : null,
        cost: pairCost(ref, est, pitchAware),
      });
      matchedRef.add(i);
      matchedEst.add(j);
    }
  }
  pairs.sort((a, b) => a.ref.startMs - b.ref.startMs);
  return {
    pairs,
    missing: referenceNotes.filter((_, i) => !matchedRef.has(i)),
    spurious: estimatedNotes.filter((_, j) => !matchedEst.has(j)),
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const p90 = (xs) => {
  if (!xs.length) return null;
  const sorted = xs.slice().sort((a, b) => a - b);
  return sorted[Math.ceil(0.9 * sorted.length) - 1];
};
const rate = (num, den) => (den > 0 ? num / den : null);

// Note-level metrics. Accuracy denominators are the reference count, so
// missing notes count against the score. onsetAbsErrors/offsetAbsErrors
// are returned for pooling in summarize(); strip them before serializing
// if a lean report is wanted.
export function evaluateNotes(referenceNotes, estimatedNotes, options = {}) {
  const { pairs, missing, spurious } = matchNotes(referenceNotes, estimatedNotes, options);
  const referenceCount = referenceNotes.length;
  const estimatedCount = estimatedNotes.length;
  const pitchClassMatchCount = pairs.filter((p) => p.pitchClassMatch).length;
  const exactMatchCount = pairs.filter((p) => p.exactMatch).length;
  const octaveErrorCount = pairs.filter((p) => p.pitchClassMatch && p.octaveDiff !== 0).length;
  const onsetAbsErrors = pairs.map((p) => Math.abs(p.onsetErrMs));
  const offsetAbsErrors = pairs.map((p) => Math.abs(p.offsetErrMs));
  return {
    referenceCount,
    estimatedCount,
    matchedCount: pairs.length,
    missingCount: missing.length,
    spuriousCount: spurious.length,
    pitchClassMatchCount,
    exactMatchCount,
    octaveErrorCount,
    missingRate: rate(missing.length, referenceCount),
    spuriousRate: spurious.length / Math.max(1, estimatedCount),
    pitchClassAccuracy: rate(pitchClassMatchCount, referenceCount),
    absolutePitchAccuracy: rate(exactMatchCount, referenceCount),
    octaveErrorRate: rate(octaveErrorCount, referenceCount),
    onsetMaeMs: mean(onsetAbsErrors),
    onsetP90Ms: p90(onsetAbsErrors),
    offsetMaeMs: mean(offsetAbsErrors),
    offsetP90Ms: p90(offsetAbsErrors),
    onsetAbsErrors,
    offsetAbsErrors,
  };
}

// Reference voiced/unvoiced grid derived from ground-truth notes.
// Frame i is judged at its center time (i*hopMs + hopMs/2), matching the
// pipeline's frame geometry.
export function referenceVoicedFromNotes(notes, frameCount, hopMs = 10) {
  const out = [];
  for (let i = 0; i < frameCount; i++) {
    const timeMs = i * hopMs + hopMs / 2;
    out.push({ timeMs, voiced: notes.some((n) => timeMs >= n.startMs && timeMs < n.endMs) });
  }
  return out;
}

// Frame-level voiced/unvoiced evaluation.
// referenceVoiced: [{timeMs, voiced}], estimatedFrames: [{timeMs, midi, unknown?}]
// where midi === null (or non-finite) means unvoiced. Estimated frames are
// aligned to reference frames by nearest timeMs (tolerance 6 ms); a
// reference frame with no estimated frame nearby counts as unvoiced.
// Frames flagged unknown are excluded from precision/recall denominators
// and reported via unknownRate instead of being silently treated as
// unvoiced: low confidence is not the same claim as silence.
export function evaluateFrames(referenceVoiced, estimatedFrames) {
  const est = estimatedFrames.slice().sort((a, b) => a.timeMs - b.timeMs);
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  let unknown = 0;
  let cursor = 0;
  for (const ref of referenceVoiced) {
    while (cursor + 1 < est.length && Math.abs(est[cursor + 1].timeMs - ref.timeMs) <= Math.abs(est[cursor].timeMs - ref.timeMs)) cursor++;
    const frame = est.length && Math.abs(est[cursor].timeMs - ref.timeMs) <= 6 ? est[cursor] : null;
    if (frame && frame.unknown === true) {
      unknown++;
      continue;
    }
    const estVoiced = Boolean(frame && Number.isFinite(frame.midi));
    if (ref.voiced && estVoiced) tp++;
    else if (!ref.voiced && estVoiced) fp++;
    else if (ref.voiced && !estVoiced) fn++;
    else tn++;
  }
  const precision = rate(tp, tp + fp);
  const recall = rate(tp, tp + fn);
  const f1 = precision === null || recall === null ? null : precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    total: referenceVoiced.length,
    tp,
    fp,
    fn,
    tn,
    unknown,
    unknownRate: rate(unknown, referenceVoiced.length),
    precision,
    recall,
    f1,
  };
}

// Micro-averaged aggregate across cases. results: [{notes, frames}] as
// returned by evaluateNotes/evaluateFrames. Timing stats pool the raw
// per-pair errors so cases contribute in proportion to matched notes.
export function summarize(results) {
  const sum = (pick) => results.reduce((a, r) => a + pick(r), 0);
  const referenceCount = sum((r) => r.notes.referenceCount);
  const estimatedCount = sum((r) => r.notes.estimatedCount);
  const matchedCount = sum((r) => r.notes.matchedCount);
  const missingCount = sum((r) => r.notes.missingCount);
  const spuriousCount = sum((r) => r.notes.spuriousCount);
  const pitchClassMatchCount = sum((r) => r.notes.pitchClassMatchCount);
  const exactMatchCount = sum((r) => r.notes.exactMatchCount);
  const octaveErrorCount = sum((r) => r.notes.octaveErrorCount);
  const onsetAbsErrors = results.flatMap((r) => r.notes.onsetAbsErrors || []);
  const offsetAbsErrors = results.flatMap((r) => r.notes.offsetAbsErrors || []);
  const tp = sum((r) => r.frames.tp);
  const fp = sum((r) => r.frames.fp);
  const fn = sum((r) => r.frames.fn);
  const tn = sum((r) => r.frames.tn);
  const unknown = sum((r) => r.frames.unknown);
  const frameTotal = sum((r) => r.frames.total);
  const precision = rate(tp, tp + fp);
  const recall = rate(tp, tp + fn);
  const f1 = precision === null || recall === null ? null : precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    caseCount: results.length,
    notes: {
      referenceCount,
      estimatedCount,
      matchedCount,
      missingCount,
      spuriousCount,
      pitchClassMatchCount,
      exactMatchCount,
      octaveErrorCount,
      missingRate: rate(missingCount, referenceCount),
      spuriousRate: spuriousCount / Math.max(1, estimatedCount),
      pitchClassAccuracy: rate(pitchClassMatchCount, referenceCount),
      absolutePitchAccuracy: rate(exactMatchCount, referenceCount),
      octaveErrorRate: rate(octaveErrorCount, referenceCount),
      onsetMaeMs: mean(onsetAbsErrors),
      onsetP90Ms: p90(onsetAbsErrors),
      offsetMaeMs: mean(offsetAbsErrors),
      offsetP90Ms: p90(offsetAbsErrors),
    },
    frames: {
      total: frameTotal,
      tp,
      fp,
      fn,
      tn,
      unknown,
      unknownRate: rate(unknown, frameTotal),
      precision,
      recall,
      f1,
    },
  };
}
