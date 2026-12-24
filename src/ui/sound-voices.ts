// The voices: what each sound is, worked out sample by sample. Build brief "the first forty turns",
// section 8. SOUND-2 in DECISIONS.md says why they are computed here rather than patched together
// from oscillator and filter nodes.
//
// Nothing in this file touches the page or the Web Audio API. A voice is a function of a random
// stream that returns one channel of samples at `C.feel.sound.rate`; src/ui/sound-engine.ts plays
// them, and tests/sound.test.ts and scripts/sounds.mjs measure them.
//
// Every voice models the thing that makes the noise, because a filtered beep reads as a beep:
//
//  - struck wood is a few inharmonic partials that die in hundredths of a second, behind a knock of
//    noise. Which partials answer loudest changes with where the blow lands, so they change each time
//  - iron is the same with the partials of a free bar (1, 2.76, 5.4, 8.9), ringing ten times longer
//  - a rope creaks by sticking and slipping: a run of small jolts, never evenly spaced, each setting
//    the fibres ringing
//  - canvas is a slap of broad noise that flaps as it settles
//  - water is noise through a band that moves, with bubbles: short tones that rise as they burst
//  - coins are small bright discs, a few thousandths of a second apart, never in step
//
// A phone's speaker gives almost nothing below about 300 Hz, so every voice carries what it is
// between 400 Hz and 5 kHz, and none leans on the band from 2 to 4 kHz where a small speaker turns
// harsh. scripts/sounds.mjs measures both.
//
// The figures in the voices are each instrument's shape, as a shader's are a picture's. What a
// person tunes at the table (how loud, how many at once, how far apart, how much each strays) is in
// `C.feel.sound`.

import { C } from '../sim/constants'

export type Rng = () => number

/** The sounds the game has. The order is the order of the owner's sheet (scripts/sounds.mjs). */
export const SOUNDS = ['choose', 'hold', 'walk', 'oars', 'lander', 'found', 'work', 'build', 'finished', 'cargo', 'coins', 'fall', 'arrive', 'word', 'find', 'turn', 'shot'] as const
export type SoundName = (typeof SOUNDS)[number]

/** What each is, in the player's words and then the maker's, for the sheet and the header. */
export const SOUND_NOTES: Record<SoundName, [string, string]> = {
  choose: ['Choosing something', 'a wooden peg tapped'],
  hold: ['A hold taking', 'a rope taking the strain, and its block'],
  walk: ['Walking', 'a few steps on earth and grit'],
  oars: ['Oars', 'two strokes: the oar in its rowlock, the pull, the drips'],
  lander: ['The lander on the water', 'a bow wave, steam, hot metal ticking'],
  found: ['Founding', 'a stake driven with three blows, canvas pulled taut'],
  work: ['Setting someone to work', 'a tool taken up: the handle, the iron head'],
  build: ['Something being built', 'a saw, pushed and drawn'],
  finished: ['Something finished', 'two hammer blows and a third that rings'],
  cargo: ['Cargo sent', 'a rope through a block, a bale set down'],
  coins: ['Coins', 'a small purse of them, set down'],
  fall: ['A price falling', 'a wooden tally dropped, bouncing to rest'],
  arrive: ['Somebody arriving', 'boots up the jetty, a kit bag put down'],
  word: ['Somebody wanting a word', 'three raps at a door'],
  find: ['A find', 'a spade through earth onto old iron'],
  turn: ['A turn ending', 'one small wave on the shore'],
  shot: ['A shot', 'a musket, and its echo off the hills'],
}

const SR = C.feel.sound.rate

/** A small seeded stream, for the room (which never changes) and for the measurements. Play uses
 *  Math.random, which the interface may and the simulation may not. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---- the tools ------------------------------------------------------------------------------------

const TAU = Math.PI * 2
const idx = (sec: number) => Math.max(0, Math.round(sec * SR))
/** A number near `x`: within `by` of it, as a fraction. */
const near = (r: Rng, x: number, by: number) => x * (1 + (r() * 2 - 1) * by)
const between = (r: Rng, lo: number, hi: number) => lo + (hi - lo) * r()

/** One partial of a struck thing: a sine that starts at nothing and dies away with time constant
 *  `tau` seconds. Worked as a two-pole resonator's answer to a tap, two multiplies a sample. */
function ring(o: Float32Array, at: number, f: number, tau: number, amp: number) {
  if (f <= 0 || f >= SR * 0.46 || tau <= 0) return
  const w = TAU * f / SR
  const r = Math.exp(-1 / (tau * SR))
  const k1 = 2 * r * Math.cos(w), k2 = r * r
  let y1 = 0, y2 = 0
  const i0 = idx(at)
  const n = Math.min(o.length - i0, Math.ceil(tau * SR * 9))
  if (n <= 1) return
  // the tap that starts it, scaled so the first swing reaches `amp`
  let y = amp * Math.sin(w)
  for (let i = 1; i < n; i++) {
    o[i0 + i] += y
    y2 = y1; y1 = y
    y = k1 * y1 - k2 * y2
  }
}

/** A struck body: partials at `f` times each ratio, each with its own decay and weight. The weights
 *  stray by `C.feel.sound.strayPartial` a blow, as they do when the blow lands somewhere new. */
function body(o: Float32Array, r: Rng, at: number, f: number, partials: readonly (readonly [number, number, number])[], amp: number) {
  for (const [ratio, tau, weight] of partials) ring(o, at, f * near(r, ratio, 0.004), tau, amp * weight * near(r, 1, C.feel.sound.strayPartial))
}

type Curve = number | ((k: number) => number)
const at01 = (c: Curve, k: number) => typeof c === 'number' ? c : c(k)

/** Noise through a band that may move. `env` and `f` are given the time through the burst, 0 to 1.
 *  The filter is a state variable one in its trapezoidal form, which stays steady however fast the
 *  band moves; its coefficients are worked out every 16 samples. */
function noise(o: Float32Array, r: Rng, at: number, dur: number, env: Curve, f: Curve, q: number, mode: 'bp' | 'lp' | 'hp', amp: number) {
  const i0 = idx(at)
  const n = Math.min(o.length - i0, idx(dur))
  const tail = Math.min(o.length - i0 - n, idx(0.03))
  let ic1 = 0, ic2 = 0, a1 = 0, a2 = 0, a3 = 0
  const k = 1 / q
  for (let i = 0; i < n + tail; i++) {
    const t = i / n
    if ((i & 15) === 0) {
      const g = Math.tan(Math.PI * Math.min(SR * 0.45, Math.max(20, at01(f, Math.min(1, t)))) / SR)
      a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2
    }
    const x = i < n ? (r() * 2 - 1) * at01(env, t) : 0
    const v3 = x - ic2
    const v1 = a1 * ic1 + a2 * v3
    const v2 = ic2 + a2 * ic1 + a3 * v3
    ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2
    o[i0 + i] += amp * (mode === 'bp' ? v1 * k : mode === 'lp' ? v2 : x - k * v1 - v2)
  }
}

/** Grit: sparse sharp grains through a band, `rate` of them a second. Earth under a boot, a spade. */
function grit(o: Float32Array, r: Rng, at: number, dur: number, rate: number, env: Curve, f: number, q: number, amp: number) {
  const chance = rate / SR
  noise(o, () => (r() < chance ? (r() < 0.5 ? 1 : 0.5 + r() * 0.5) : 0.5), at, dur, env, f, q, 'bp', amp * 8)
}

/** A bubble bursting, or a drip: a short tone that rises by `rise` of itself as it dies. */
function bubble(o: Float32Array, at: number, f: number, rise: number, tau: number, amp: number) {
  const i0 = idx(at)
  const n = Math.min(o.length - i0, Math.ceil(tau * SR * 7))
  let ph = 0
  for (let i = 0; i < n; i++) {
    const t = i / SR
    ph += TAU * f * (1 + rise * (t / (tau * 3))) / SR
    // a soft start, so a bubble is a blip and not a tick
    const a = Math.min(1, i / (SR * 0.0015)) * Math.exp(-t / tau)
    o[i0 + i] += amp * a * Math.sin(ph)
  }
}

/** A rope, or dry timber, creaking: it sticks, slips, sticks. Each slip is a small jolt that sets
 *  the resonances ringing; the slips come at `rate0` a second moving to `rate1`, never evenly. */
function creak(o: Float32Array, r: Rng, at: number, dur: number, rate0: number, rate1: number, res: readonly (readonly [number, number, number])[], amp: number) {
  let t = 0
  while (t < dur) {
    const k = t / dur
    // loudest in the middle of the pull, and every slip its own size
    const a = amp * Math.sin(Math.PI * Math.min(1, k * 0.9 + 0.08)) ** 0.7 * between(r, 0.35, 1)
    for (const [f, tau, w] of res) ring(o, at + t, near(r, f, 0.03), tau, a * w)
    t += near(r, 1 / (rate0 + (rate1 - rate0) * k), 0.3)
  }
}

/** A blow of wood on wood, or a boot on a board: the body, and the knock of noise in front of it. */
function knock(o: Float32Array, r: Rng, at: number, f: number, partials: readonly (readonly [number, number, number])[], amp: number, knockF: number, knockMs: number, knockAmp: number) {
  body(o, r, at, f, partials, amp)
  noise(o, r, at, knockMs / 1000, k => (1 - k) ** 2, knockF, 0.9, 'bp', amp * knockAmp)
}

// Partials as [ratio to the lowest, seconds to die by 1/e, weight].
// Wood: a bar's bending modes pulled about by grain and by how it is held; it dies fast, the upper
// partials fastest.
const WOOD = [[1, 0.030, 1], [2.58, 0.016, 0.55], [4.3, 0.009, 0.3], [6.4, 0.005, 0.16]] as const
/** A hollow thing: a door, a plank over water, a stake in the ground. Longer, lower, rounder. */
const HOLLOW = [[1, 0.045, 1], [1.72, 0.030, 0.6], [2.9, 0.016, 0.34], [4.6, 0.008, 0.14]] as const
/** Iron: a free bar. Rings long, and the upper partials are kept low, because they sit where a
 *  phone's speaker is harsh. */
const IRON = [[1, 0.30, 1], [2.76, 0.17, 0.42], [5.4, 0.07, 0.16], [8.93, 0.03, 0.06]] as const
/** A thin dry stick: two partials close together, gone almost at once. */
const STICK = [[1, 0.016, 1], [1.38, 0.012, 0.7], [2.9, 0.006, 0.3]] as const
/** Planks over water: slow to speak and slow to stop, with a boom the others have not. */
const PLANK = [[1, 0.07, 1], [2.25, 0.035, 0.45], [3.6, 0.014, 0.15]] as const
/** Rope fibre and its block, and a hawser, which is thicker, slower and lower. */
const ROPE = [[640, 0.004, 1], [1480, 0.003, 0.7], [2350, 0.002, 0.35]] as const
const HAWSER = [[470, 0.006, 1], [1080, 0.004, 0.75], [1900, 0.0025, 0.3]] as const

// ---- the voices -----------------------------------------------------------------------------------

type Voice = (r: Rng) => Float32Array
const blank = (sec: number) => new Float32Array(idx(sec))

const VOICES: Record<SoundName, Voice> = {
  // a wooden peg tapped: the lightest thing here, because it is heard most
  choose: (r) => {
    const o = blank(0.14)
    knock(o, r, 0.002, near(r, 960, 0.07), [[1, 0.014, 1], [2.58, 0.008, 0.5], [4.3, 0.004, 0.25]], 0.8, 2400, 3, 0.55)
    return o
  },

  // a rope taking the strain: a short creak that quickens, then the block coming up against its stop
  hold: (r) => {
    const o = blank(0.42)
    const len = near(r, 0.21, 0.12)
    creak(o, r, 0.004, len, near(r, 60, 0.15), near(r, 115, 0.15), ROPE, 1)
    knock(o, r, 0.004 + len + 0.012, near(r, 520, 0.06), [[1, 0.022, 1], [1.72, 0.014, 0.5]], 0.5, 1100, 8, 0.4)
    return o
  },

  // a few steps on earth and grit, going away: heel, then the sole rolling down onto the grit
  walk: (r) => {
    const steps = r() < 0.5 ? 3 : 4
    const o = blank(0.3 + steps * 0.27)
    let t = 0.004
    for (let i = 0; i < steps; i++) {
      const a = 0.9 * (1 - i * 0.16) * near(r, 1, 0.12)
      const left = i % 2 === 0
      noise(o, r, t, 0.022, k => (1 - k) ** 2, near(r, left ? 620 : 700, 0.08), 1.1, 'bp', a)
      body(o, r, t, near(r, left ? 430 : 470, 0.05), [[1, 0.014, 1], [2.3, 0.008, 0.4]], a * 0.35)
      const roll = near(r, 0.05, 0.2)
      grit(o, r, t + roll, near(r, 0.075, 0.2), near(r, 1400, 0.3), k => Math.sin(Math.PI * Math.min(1, k * 1.15)) ** 1.5, near(r, left ? 1150 : 1300, 0.1), 1.6, a * 0.3)
      noise(o, r, t + roll, 0.07, k => Math.sin(Math.PI * k), near(r, 900, 0.1), 1.1, 'bp', a * 0.3)
      t += near(r, 0.25, 0.08)
    }
    return o
  },

  // two strokes of a pair of oars: the loom knocks in the rowlock, the blade pulls, and it drips
  oars: (r) => {
    const o = blank(1.55)
    let t = 0.004
    for (let s = 0; s < 2; s++) {
      const a = (s === 0 ? 1 : 0.82) * near(r, 1, 0.08)
      knock(o, r, t, near(r, 540, 0.05), HOLLOW, a * 0.55, 1300, 7, 0.4)
      ring(o, t + 0.004, near(r, 1320, 0.05), 0.05, a * 0.07)
      const pull = near(r, 0.36, 0.1)
      const lo = near(r, 520, 0.1), hi = near(r, 1500, 0.1)
      noise(o, r, t + 0.05, pull, k => Math.sin(Math.PI * k ** 0.7) ** 1.3, k => lo + (hi - lo) * k * k, 1.6, 'bp', a * 0.75)
      noise(o, r, t + 0.05, pull, k => Math.sin(Math.PI * k ** 0.7) ** 2, 2600, 0.6, 'bp', a * 0.12)
      // the blade comes out and sheds its water
      const drips = 4 + Math.floor(r() * 3)
      for (let d = 0; d < drips; d++) bubble(o, t + 0.05 + pull * between(r, 0.8, 1.25) + d * between(r, 0.012, 0.03), between(r, 850, 2300), between(r, 0.15, 0.4), between(r, 0.006, 0.014), a * between(r, 0.1, 0.24))
      t += near(r, 0.66, 0.05)
    }
    return o
  },

  // the lander under way: the wave at its bow swelling and falling back, steam off the hot hull,
  // and the metal ticking as it cools
  lander: (r) => {
    const o = blank(1.5)
    const lo = near(r, 480, 0.08), hi = near(r, 1150, 0.08)
    const swell = (k: number) => Math.sin(Math.PI * k ** 0.6) ** 1.4
    noise(o, r, 0.004, 1.25, swell, k => lo + (hi - lo) * Math.sin(Math.PI * k ** 0.6), 1.1, 'bp', 0.8)
    // steam: higher, breathing a little faster than the wave
    const breath = near(r, 5.2, 0.15)
    noise(o, r, 0.06, 1.15, k => swell(k) * (0.62 + 0.38 * Math.sin(TAU * breath * k * 1.15 + 1)), near(r, 2900, 0.06), 0.7, 'bp', 0.09)
    noise(o, r, 0.06, 1.15, k => swell(k) * 0.6, near(r, 1750, 0.06), 0.9, 'bp', 0.2)
    const bubbles = 6 + Math.floor(r() * 4)
    for (let b = 0; b < bubbles; b++) bubble(o, between(r, 0.15, 1.05), between(r, 700, 1900), between(r, 0.2, 0.5), between(r, 0.008, 0.02), between(r, 0.05, 0.13))
    const ticks = 2 + Math.floor(r() * 2)
    for (let i = 0; i < ticks; i++) body(o, r, between(r, 0.2, 1.1), between(r, 2100, 2900), [[1, 0.012, 1], [2.76, 0.006, 0.25]], between(r, 0.04, 0.08))
    return o
  },

  // a stake driven with three blows, each a little higher as it goes home, then canvas pulled taut
  // over it with a flap and a creak of its line
  found: (r) => {
    const o = blank(1.6)
    let f = near(r, 455, 0.05)
    let t = 0.004
    for (let i = 0; i < 3; i++) {
      const a = [0.8, 0.9, 1][i] * near(r, 1, 0.07)
      knock(o, r, t, f, HOLLOW, a * 0.85, 1100, 9, 0.5)
      // the mallet's own head, shorter and higher than the stake
      body(o, r, t, near(r, 830, 0.03), WOOD, a * 0.28)
      f *= near(r, 1.12, 0.01)
      t += near(r, 0.27, 0.06)
    }
    t += 0.03
    const flap = near(r, 27, 0.15)
    noise(o, r, t, 0.3, k => (k < 0.03 ? k / 0.03 : Math.exp(-(k - 0.03) * 7)) * (0.72 + 0.28 * Math.cos(TAU * flap * k * 0.3)), k => near(r, 1, 0.01) * (1500 - 600 * k), 0.55, 'bp', 1.1)
    noise(o, r, t, 0.05, k => (1 - k) ** 2, 760, 1, 'bp', 0.5)
    creak(o, r, t + 0.07, 0.14, 80, 55, ROPE, 0.25)
    return o
  },

  // a tool taken up: the handle knocks, and the iron head answers
  work: (r) => {
    const o = blank(0.8)
    knock(o, r, 0.003, near(r, 520, 0.06), HOLLOW, 0.75, 1300, 7, 0.4)
    // a moment later the head, as it swings clear and touches something
    const t = near(r, 0.105, 0.12)
    const f = near(r, 1480, 0.05)
    noise(o, r, t, 0.003, k => 1 - k, 3200, 1, 'bp', 0.12)
    body(o, r, t, f, [[1, 0.13, 1], [2.76, 0.07, 0.28], [5.4, 0.025, 0.08]], 0.4)
    // the head is never quite one note: a second, close by, that beats against it
    ring(o, t, f * near(r, 1.012, 0.002), 0.12, 0.14)
    return o
  },

  // a saw: the push bites and the draw is lighter. Teeth are a rasp, so the noise is chopped at the
  // rate the teeth pass, and the board sings at its own pitches underneath
  build: (r) => {
    const o = blank(0.78)
    let t = 0.004
    for (let s = 0; s < 2; s++) {
      const push = s === 0
      const len = near(r, push ? 0.25 : 0.21, 0.08)
      const teeth = near(r, push ? 150 : 118, 0.08)
      const a = (push ? 1 : 0.62) * near(r, 1, 0.08)
      const env = (k: number) => Math.sin(Math.PI * k ** 0.8) ** 1.2 * (0.45 + 0.55 * Math.abs(Math.sin(Math.PI * teeth * len * k * (0.85 + 0.3 * k))))
      for (const [f, q, w] of [[690, 5, 1], [1480, 4, 0.8], [2550, 3, 0.3]] as const) noise(o, r, t, len, env, near(r, f, 0.04) * (push ? 1 : 0.92), q, 'bp', a * w * 0.6)
      t += len + near(r, 0.07, 0.2)
    }
    return o
  },

  // two blows of a hammer and a third that is let ring: the work is done
  finished: (r) => {
    const o = blank(1.5)
    const wood = near(r, 610, 0.05)
    const iron = near(r, 930, 0.04)
    let t = 0.004
    for (let i = 0; i < 3; i++) {
      const last = i === 2
      const a = (last ? 1 : 0.62 + i * 0.1) * near(r, 1, 0.06)
      knock(o, r, t, wood * (1 + i * 0.03), WOOD, a * 0.7, 1500, 6, 0.45)
      if (last) {
        body(o, r, t, iron, IRON, a * 0.4)
        ring(o, t, iron * near(r, 1.008, 0.002), 0.26, a * 0.14)
      } else body(o, r, t, iron * 1.9, [[1, 0.02, 1], [2.76, 0.01, 0.3]], a * 0.16)
      t += near(r, i === 0 ? 0.19 : 0.23, 0.06)
    }
    return o
  },

  // a rope run through a block, slow and heavy, and the bale set down in its canvas
  cargo: (r) => {
    const o = blank(0.95)
    const len = near(r, 0.4, 0.1)
    creak(o, r, 0.004, len, near(r, 34, 0.15), near(r, 58, 0.15), HAWSER, 0.42)
    const t = 0.004 + len + 0.03
    noise(o, r, t, 0.11, k => (k < 0.04 ? k / 0.04 : (1 - k) ** 2.2), k => 1250 - 500 * k, 0.6, 'bp', 0.85)
    noise(o, r, t, 0.14, k => (1 - k) ** 2, 520, 1.2, 'lp', 0.5)
    body(o, r, t, near(r, 410, 0.05), HOLLOW, 0.5)
    return o
  },

  // a small purse set down: the leather lands, and the coins inside settle against each other, a
  // few thousandths of a second apart and never in step
  coins: (r) => {
    const o = blank(0.75)
    noise(o, r, 0.003, 0.05, k => (1 - k) ** 2, near(r, 640, 0.1), 1, 'bp', 0.5)
    const n = 6 + Math.floor(r() * 3)
    let t = 0.008
    for (let i = 0; i < n; i++) {
      const f = between(r, 3300, 5600)
      const a = between(r, 0.1, 0.2) * (1 - i / (n * 1.6))
      const tau = between(r, 0.02, 0.05)
      ring(o, t, f, tau, a)
      ring(o, t, f * between(r, 1.52, 1.62), tau * 0.6, a * 0.5)
      ring(o, t, f * between(r, 0.45, 0.52), tau * 0.5, a * 0.45)
      t += between(r, 0.012, 0.05) * (1 + i * 0.18)
    }
    // the last one rocks to rest: quick small touches that close up
    const f = between(r, 3600, 4800)
    let gap = between(r, 0.03, 0.04), a = 0.09
    t += 0.03
    for (let i = 0; i < 6; i++) { ring(o, t, f * near(r, 1, 0.01), 0.012, a); ring(o, t, f * 0.49, 0.008, a * 0.5); t += gap; gap *= 0.72; a *= 0.75 }
    return o
  },

  // a wooden tally dropped on the counter: it bounces, each bounce sooner, lower and quieter
  fall: (r) => {
    const o = blank(0.95)
    let f = near(r, 1320, 0.05)
    let gap = near(r, 0.2, 0.08), a = 0.9, t = 0.004
    const down = near(r, 0.9, 0.015)
    for (let i = 0; i < 6; i++) {
      knock(o, r, t, f, STICK, a, 2400, 3, 0.3)
      t += gap
      gap *= near(r, 0.66, 0.05); a *= 0.66; f *= down
    }
    return o
  },

  // somebody coming up the jetty: three steps on planks over water, each nearer, and a kit bag put
  // down with its buckle
  arrive: (r) => {
    const o = blank(1.4)
    let t = 0.004
    for (let i = 0; i < 4; i++) {
      const a = (0.4 + i * 0.2) * near(r, 1, 0.08)
      const f = near(r, i % 2 ? 470 : 425, 0.04)
      // heel, then the sole, on a board that booms
      knock(o, r, t, f, PLANK, a * 0.8, 700, 16, 0.5)
      knock(o, r, t + near(r, 0.075, 0.15), f * 1.31, PLANK, a * 0.4, 1000, 12, 0.5)
      t += near(r, 0.2, 0.06)
    }
    noise(o, r, t, 0.13, k => (k < 0.05 ? k / 0.05 : (1 - k) ** 2), k => 1000 - 350 * k, 0.6, 'bp', 0.8)
    noise(o, r, t + 0.02, 0.16, k => Math.sin(Math.PI * k) * (1 - k), 1900, 0.6, 'bp', 0.2)
    body(o, r, t + near(r, 0.07, 0.2), near(r, 2500, 0.08), [[1, 0.02, 1], [2.76, 0.008, 0.25]], 0.09)
    return o
  },

  // three raps at a door, the way a knuckle does it: two quick, and one after
  word: (r) => {
    const o = blank(0.85)
    const f = near(r, 610, 0.05)
    const times = [0, near(r, 0.15, 0.06), near(r, 0.42, 0.06)]
    times.forEach((t, i) => {
      const a = [0.85, 0.72, 1][i] * near(r, 1, 0.06)
      knock(o, r, 0.004 + t, f * near(r, 1, 0.012), HOLLOW, a * 0.8, 2000, 3, 0.4)
      // the panel behind the rap, which a tally has not
      ring(o, 0.004 + t, f * 0.71, 0.06, a * 0.35)
    })
    return o
  },

  // a spade through earth, and it lands on old iron, which rings long and a little out of true.
  // Then the loosened earth trickles
  find: (r) => {
    const o = blank(1.6)
    grit(o, r, 0.004, 0.2, 2200, k => k ** 1.6, near(r, 1500, 0.08), 0.8, 0.5)
    noise(o, r, 0.004, 0.2, k => k ** 2, k => 800 + 900 * k, 0.8, 'bp', 0.25)
    const t = 0.2
    const f = near(r, 560, 0.04)
    noise(o, r, t, 0.012, k => (1 - k) ** 2, 1800, 0.8, 'bp', 0.5)
    for (const [ratio, tau, w] of [[1, 0.36, 1], [2.76, 0.22, 0.36], [5.4, 0.08, 0.1]] as const) {
      const a = 0.5 * w * near(r, 1, C.feel.sound.strayPartial)
      ring(o, t, f * ratio, tau, a)
      // age: each partial has a twin a hair away, begun against it, so the note is not struck but
      // blooms out of the earth and then pulses slowly as the pair drift in and out of step
      ring(o, t, f * ratio * near(r, 1.0075, 0.001), tau, -a * 0.92)
    }
    const fall = 4 + Math.floor(r() * 3)
    for (let i = 0; i < fall; i++) noise(o, r, t + between(r, 0.12, 0.6), 0.012, k => (1 - k) ** 2, between(r, 1300, 2600), 2.5, 'bp', between(r, 0.08, 0.18))
    return o
  },

  // one small wave: it gathers, folds over, and draws back through the shingle
  turn: (r) => {
    const o = blank(1.25)
    const rise = near(r, 0.34, 0.15)
    const lo = near(r, 470, 0.1), hi = near(r, 1250, 0.1)
    noise(o, r, 0.004, rise + 0.16, k => (k < 0.68 ? (k / 0.68) ** 2.2 : ((1 - k) / 0.32) ** 1.5), k => lo + (hi - lo) * k ** 1.5, 1.2, 'bp', 0.8)
    const back = near(r, 0.6, 0.12)
    noise(o, r, 0.004 + rise, back, k => (k < 0.08 ? k / 0.08 : Math.exp(-(k - 0.08) * 4.2)) * (1 - k), k => 2300 - 900 * k, 0.6, 'bp', 0.3)
    grit(o, r, 0.004 + rise + 0.05, back * 0.7, near(r, 700, 0.3), k => (1 - k) ** 1.5, near(r, 2000, 0.1), 1.2, 0.1)
    const bubbles = 3 + Math.floor(r() * 3)
    for (let b = 0; b < bubbles; b++) bubble(o, 0.004 + rise + between(r, 0, 0.3), between(r, 800, 1900), between(r, 0.2, 0.45), between(r, 0.006, 0.014), between(r, 0.05, 0.1))
    return o
  },

  // a musket: the crack, the push of air behind it, and the report coming back off the hills twice
  shot: (r) => {
    const o = blank(1.2)
    const one = (t: number, a: number, dull: number) => {
      noise(o, r, t, 0.006, k => 1 - k, 1900 * dull, 0.5, 'bp', a * 0.9)
      noise(o, r, t, 0.09 / dull, k => (1 - k) ** 2.4, k => near(r, 1, 0.01) * (980 - 380 * k) * dull, 0.7, 'bp', a)
      noise(o, r, t, 0.2, k => (1 - k) ** 2, 420, 0.9, 'lp', a * 0.7)
    }
    one(0.003, 1, 1)
    one(0.003 + near(r, 0.21, 0.12), 0.2, 0.72)
    one(0.003 + near(r, 0.39, 0.12), 0.1, 0.58)
    return o
  },
}

/** Take out what no speaker here will give and no ear will miss, bring the ends to nothing, and set
 *  the loudest moment to one, so that `C.feel.sound.trim` alone says how loud a voice is. */
function finish(o: Float32Array): Float32Array {
  // two gentle high passes at `floorHz`: a knock's thump below it costs headroom and is never heard
  const c = Math.exp(-TAU * C.feel.sound.floorHz / SR)
  for (let pass = 0; pass < 2; pass++) {
    let x1 = 0, y1 = 0
    for (let i = 0; i < o.length; i++) { const x = o[i]; y1 = c * (y1 + x - x1); x1 = x; o[i] = y1 }
  }
  const head = idx(0.0008), tail = idx(0.012)
  for (let i = 0; i < head && i < o.length; i++) o[i] *= i / head
  for (let i = 0; i < tail && i < o.length; i++) o[o.length - 1 - i] *= i / tail
  let peak = 0
  for (let i = 0; i < o.length; i++) { const a = Math.abs(o[i]); if (a > peak) peak = a }
  if (peak > 0) for (let i = 0; i < o.length; i++) o[i] /= peak
  // cut the silence off the end, leaving a little
  let end = o.length - 1
  while (end > 0 && Math.abs(o[end]) < 0.0005) end--
  const keep = Math.min(o.length, end + idx(0.01))
  const out = o.slice(0, keep)
  for (let i = 0; i < tail && i < out.length; i++) out[out.length - 1 - i] *= Math.min(1, i / tail)
  return out
}

/** One take of a sound: mono samples at `C.feel.sound.rate`, between -1 and 1, loudest at 1,
 *  starting and ending at nothing. No two takes are the same. */
export function voice(name: SoundName, r: Rng): Float32Array {
  return finish(VOICES[name](r))
}

/** The room every sound stands in: the same one, so they belong to one place. A few early returns
 *  off near walls and then a short, dull tail, as under a shed roof open to a harbour. Two channels
 *  that differ, so it has some width on headphones and folds to one on a phone. */
export function room(rate: number): [Float32Array, Float32Array] {
  const R = C.feel.sound.room
  const n = Math.round(rate * R.seconds)
  const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)]
  out.forEach((ch, side) => {
    const r = seeded(R.seed + side)
    for (const [ms, gain] of R.early) {
      const i = Math.round(rate * (ms * (side ? 1.07 : 1)) / 1000)
      if (i < n) ch[i] += gain * (r() < 0.5 ? -1 : 1)
    }
    // the tail: noise dying by 60 dB in `rt60`, growing duller as it goes
    const k = Math.log(1000) / (R.rt60 * rate)
    let lp = 0
    const start = Math.round(rate * R.tailFromMs / 1000)
    const tail = new Float32Array(n)
    let energy = 0
    for (let i = start; i < n; i++) {
      const t = (i - start) / rate
      const cut = Math.exp(-TAU * (R.tailHz * Math.exp(-t * 2.2) + 700) / rate)
      lp = lp * cut + (r() * 2 - 1) * (1 - cut)
      tail[i] = lp * Math.exp(-k * (i - start)) * Math.min(1, (i - start) / (rate * 0.004))
      energy += tail[i] * tail[i]
    }
    // scaled so a steady sound comes back from the tail `R.tail` times as strong as it went in,
    // whatever the context's rate
    const scale = R.tail / Math.sqrt(energy || 1)
    for (let i = start; i < n; i++) ch[i] += tail[i] * scale
    const fade = Math.round(rate * 0.03)
    for (let i = 0; i < fade; i++) ch[n - 1 - i] *= i / fade
  })
  return out
}
