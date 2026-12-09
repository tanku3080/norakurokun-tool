// Deterministic synthetic vocal corpus for reference-melody evaluation.
//
// Every case is rendered from a seeded PRNG: no audio files, no network,
// byte-identical output on every machine. Signals are vocal-like harmonic
// stacks with gentle envelopes, optional vibrato / shakuri / consonant
// noise bursts / separation-residual noise, so the corpus can live in the
// repository and be shared freely (unlike real recordings).
//
// Ground truth: notes are {startMs, endMs, midi} where startMs is the
// voicing start and endMs the voicing end. Shakuri notes additionally
// carry arrivalMs: the first time the pitch comes within 25 cents of the
// target. Consonant bursts are NOT part of a note (they precede voicing).

export const SAMPLE_RATE = 44100;
export const DEFAULT_SEED = 20261209;

const VOCAL = [1, 0.55, 0.32, 0.2, 0.12, 0.07];
// Weak fundamental, strong even harmonics: the classic octave-up trap.
const HARMONIC_DOMINANT = [0.22, 1, 0.18, 0.45, 0.1, 0.2];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const smoothstep = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
const raisedCos = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));

// Pitch offset in cents from the note target at time tMs (inside the note).
function centsOffsetAt(spec, tMs) {
  const local = tMs - spec.startMs;
  let cents = spec.detuneCents || 0;
  if (spec.shakuri) {
    const x = Math.min(1, local / spec.shakuri.glideMs);
    cents += spec.shakuri.fromCents * (1 - smoothstep(x));
  }
  if (spec.vibrato) {
    const { rateHz, depthCents, delayMs = 150 } = spec.vibrato;
    const ramp = smoothstep((local - delayMs) / 200);
    if (ramp > 0) {
      cents += depthCents * ramp * Math.sin((2 * Math.PI * rateHz * (local - delayMs)) / 1000);
    }
  }
  return cents;
}

function arrivalMsOf(spec) {
  if (!spec.shakuri) return undefined;
  for (let t = spec.startMs; t <= spec.startMs + spec.shakuri.glideMs; t += 1) {
    if (Math.abs(centsOffsetAt(spec, t) - (spec.detuneCents || 0)) <= 25) return t;
  }
  return spec.startMs + spec.shakuri.glideMs;
}

// Instantaneous pitch (float midi) at tMs, or null when unvoiced.
// Legato boundaries glide over 12 ms between neighbouring note pitches.
function pitchAt(specs, tMs) {
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    if (tMs < s.startMs || tMs >= s.endMs) continue;
    let midi = s.midi + centsOffsetAt(s, tMs) / 100;
    const prev = specs[i - 1];
    if (prev && prev.endMs === s.startMs && tMs - s.startMs < 12) {
      const from = prev.midi + centsOffsetAt(prev, prev.endMs - 1) / 100;
      midi = from + (midi - from) * smoothstep((tMs - s.startMs) / 12);
    }
    return midi;
  }
  return null;
}

function envelopeAt(specs, tMs) {
  let env = 0;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    if (tMs < s.startMs || tMs >= s.endMs) continue;
    const prev = specs[i - 1];
    const next = specs[i + 1];
    const legatoIn = prev && prev.endMs === s.startMs;
    const legatoOut = next && next.startMs === s.endMs;
    const attack = (legatoIn ? 0.7 : 0) + (1 - (legatoIn ? 0.7 : 0)) * raisedCos((tMs - s.startMs) / 15);
    const release = (legatoOut ? 0.7 : 0) + (1 - (legatoOut ? 0.7 : 0)) * raisedCos((s.endMs - tMs) / 25);
    env = Math.max(env, Math.min(attack, release));
  }
  return env;
}

function renderCase(id, description, specs, { seed, durationMs, noiseAmp = 0.004, swells = [] }) {
  const rand = mulberry32((seed ^ hashString(id)) >>> 0);
  for (const s of specs) {
    s.detuneCents = (rand() * 2 - 1) * 3;
    s.ampJitter = 0.92 + rand() * 0.16;
  }
  const totalMs = durationMs ?? (specs.length ? specs[specs.length - 1].endMs + 300 : 3000);
  const n = Math.round((totalMs / 1000) * SAMPLE_RATE);
  const samples = new Float32Array(n);

  // Voiced harmonic stack with a phase-continuous fundamental.
  let phase = 0;
  let lpState = 0;
  for (let i = 0; i < n; i++) {
    const tMs = (i / SAMPLE_RATE) * 1000;
    const midi = pitchAt(specs, tMs);
    let v = 0;
    if (midi !== null) {
      const spec = specs.find((s) => tMs >= s.startMs && tMs < s.endMs);
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const stack = spec.harmonics || VOCAL;
      let sum = 0;
      for (let k = 0; k < stack.length; k++) sum += stack[k] * Math.sin((k + 1) * phase);
      v = sum * envelopeAt(specs, tMs) * 0.5 * (spec.ampJitter || 1);
    }
    // Consonant-like noise bursts just before voicing starts.
    for (const s of specs) {
      if (!s.consonantMs) continue;
      const a = s.startMs - s.consonantMs;
      if (tMs >= a && tMs < s.startMs) {
        const white = rand() * 2 - 1;
        lpState += 0.25 * (white - lpState);
        const band = white - lpState;
        v += band * 0.35 * Math.sin((Math.PI * (tMs - a)) / s.consonantMs);
      }
    }
    // Breath-like swells (used by the silence case to tempt false positives).
    for (const sw of swells) {
      if (tMs >= sw.startMs && tMs < sw.startMs + sw.durMs) {
        const white = rand() * 2 - 1;
        lpState += 0.08 * (white - lpState);
        v += lpState * sw.amp * Math.sin((Math.PI * (tMs - sw.startMs)) / sw.durMs);
      }
    }
    v += (rand() * 2 - 1) * noiseAmp; // separation-residual-like floor
    samples[i] = v;
  }

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak > 0.85) {
    const g = 0.85 / peak;
    for (let i = 0; i < n; i++) samples[i] *= g;
  }

  const notes = specs.map((s) => {
    const note = { startMs: s.startMs, endMs: s.endMs, midi: s.midi };
    const arrival = arrivalMsOf(s);
    if (arrival !== undefined) note.arrivalMs = arrival;
    return note;
  });
  return {
    id,
    description,
    sampleRate: SAMPLE_RATE,
    samples,
    groundTruth: { notes },
  };
}

// Build a note chain: each item {midi, durMs, gapAfterMs=0, ...extras}.
function chain(items, startAtMs = 200) {
  const specs = [];
  let t = startAtMs;
  for (const item of items) {
    const { durMs, gapAfterMs = 0, ...rest } = item;
    specs.push({ startMs: t, endMs: t + durMs, ...rest });
    t += durMs + gapAfterMs;
  }
  return specs;
}

export function makeCorpus(seed = DEFAULT_SEED) {
  const cases = [];

  // (a) Stepwise semitone scale, legato up and part-way down.
  const scale = [];
  for (let m = 60; m <= 72; m++) scale.push({ midi: m, durMs: 250 });
  for (let m = 71; m >= 67; m--) scale.push({ midi: m, durMs: 250 });
  cases.push(renderCase('stepwise-scale', 'Semitone scale C4-C5 and back, legato 250ms notes', chain(scale), { seed }));

  // (b) Short notes (60/90/120/150 ms) between longer notes, legato.
  cases.push(renderCase('short-notes', 'Short notes 60/90/120/150ms between 500ms notes', chain([
    { midi: 65, durMs: 500 },
    { midi: 67, durMs: 60 },
    { midi: 65, durMs: 500 },
    { midi: 69, durMs: 90 },
    { midi: 65, durMs: 500 },
    { midi: 70, durMs: 120 },
    { midi: 65, durMs: 500 },
    { midi: 72, durMs: 150 },
    { midi: 65, durMs: 500 },
  ]), { seed }));

  // (c) True octave leaps, sustained.
  cases.push(renderCase('octave-leaps', 'Sustained octave leaps up and down', chain([
    { midi: 62, durMs: 400, gapAfterMs: 100 },
    { midi: 74, durMs: 400, gapAfterMs: 100 },
    { midi: 62, durMs: 400, gapAfterMs: 100 },
    { midi: 69, durMs: 350, gapAfterMs: 100 },
    { midi: 57, durMs: 400, gapAfterMs: 100 },
    { midi: 69, durMs: 350 },
  ]), { seed }));

  // (d) Harmonic-dominant timbre: weak fundamental, strong 2nd harmonic.
  cases.push(renderCase('harmonic-dominant', 'Weak fundamental / strong 2nd harmonic (octave-error trap)', chain(
    [64, 67, 69, 67, 64, 62, 64].map((midi) => ({ midi, durMs: 350, gapAfterMs: 60, harmonics: HARMONIC_DOMINANT })),
  ), { seed }));

  // (e) Unvoiced consonant-like noise bursts before each note.
  cases.push(renderCase('consonant-onsets', '80ms noise burst before each note', chain(
    [62, 65, 69, 67, 64].map((midi) => ({ midi, durMs: 450, gapAfterMs: 250, consonantMs: 80 })),
  ), { seed }));

  // (f) Rests of 80 / 120 / 300 / 600 ms between notes.
  cases.push(renderCase('rests', 'Rests of 80/120/300/600ms between 400ms notes', chain([
    { midi: 67, durMs: 400, gapAfterMs: 80 },
    { midi: 69, durMs: 400, gapAfterMs: 120 },
    { midi: 71, durMs: 400, gapAfterMs: 300 },
    { midi: 69, durMs: 400, gapAfterMs: 600 },
    { midi: 67, durMs: 400 },
  ]), { seed }));

  // (g) Shakuri approaches (glide into the target pitch).
  cases.push(renderCase('shakuri', 'Pitch glides from -200/-300/+150 cents into target', chain([
    { midi: 67, durMs: 600, gapAfterMs: 150, shakuri: { fromCents: -200, glideMs: 220 } },
    { midi: 69, durMs: 600, gapAfterMs: 150, shakuri: { fromCents: -200, glideMs: 200 } },
    { midi: 65, durMs: 600, gapAfterMs: 150, shakuri: { fromCents: 150, glideMs: 180 } },
    { midi: 72, durMs: 700, shakuri: { fromCents: -300, glideMs: 250 } },
  ]), { seed }));

  // (h) Vibrato notes (5.5 Hz, ±50 cents) plus one plain note.
  const vib = { rateHz: 5.5, depthCents: 50, delayMs: 150 };
  cases.push(renderCase('vibrato', '5.5Hz ±50 cent vibrato on long notes', chain([
    { midi: 69, durMs: 900, gapAfterMs: 120, vibrato: vib },
    { midi: 67, durMs: 900, gapAfterMs: 120, vibrato: vib },
    { midi: 65, durMs: 700, gapAfterMs: 120 },
    { midi: 72, durMs: 900, vibrato: vib },
  ]), { seed }));

  // (i) Mixed phrase combining several phenomena.
  cases.push(renderCase('mixed-phrase', 'Consonant + shakuri + short note + octave leap + vibrato + rest', chain([
    { midi: 64, durMs: 500, consonantMs: 70, shakuri: { fromCents: -200, glideMs: 200 } },
    { midi: 66, durMs: 90 },
    { midi: 64, durMs: 400, gapAfterMs: 120 },
    { midi: 76, durMs: 450, gapAfterMs: 100 },
    { midi: 71, durMs: 800, vibrato: vib },
  ]), { seed }));

  // (j) Silence / noise only: no notes at all.
  cases.push(renderCase('silence-noise', 'Noise floor and breath swells, no voicing', [], {
    seed,
    durationMs: 3000,
    noiseAmp: 0.01,
    swells: [
      { startMs: 600, durMs: 500, amp: 0.25 },
      { startMs: 1800, durMs: 700, amp: 0.2 },
    ],
  }));

  return cases;
}
