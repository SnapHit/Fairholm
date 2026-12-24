// What plays the voices. Loaded on the player's first tap, never before (src/ui/sound.ts), so none
// of this or of src/ui/sound-voices.ts is in the first payload.
//
// The voices are worked out as samples (sound-voices.ts), a few takes of each, in the gaps after the
// first tap. A take is played through the Web Audio API a little faster or slower and a little
// louder or softer each time, through one room and one ceiling:
//
//   take -> its own gain -> bus -+-------------------> level -> ceiling -> out
//                                +-> send -> room --->
//
// The same graph is built on an OfflineAudioContext by scripts/sounds.mjs to measure what is heard.
// Nothing here draws, asks for a frame or touches the scene: the draw loop stays at rest. Nothing
// here throws.

import { C } from '../sim/constants'
import { SOUNDS, voice, room, type Rng, type SoundName } from './sound-voices'

// the facade reaches these through the one chunk this file is the door to
export { soundFor, markTurn, turnBrought, turnPhrase } from './sound-moments'

const S = C.feel.sound
const gainOf = (db: number) => Math.pow(10, db / 20)

/** The graph every sound goes through, on any context. Returns where to connect a sound, and the
 *  level to set. */
export function buildGraph(ctx: BaseAudioContext): { bus: GainNode; level: GainNode } {
  const bus = ctx.createGain()
  const send = ctx.createGain()
  send.gain.value = S.room.send
  const conv = ctx.createConvolver()
  // our own gains, so the room is as loud in one browser as in the next
  conv.normalize = false
  const [l, r] = room(ctx.sampleRate)
  const ir = ctx.createBuffer(2, l.length, ctx.sampleRate)
  ir.getChannelData(0).set(l)
  ir.getChannelData(1).set(r)
  conv.buffer = ir
  // the ceiling: nothing is changed below half of it, and above that the sum is bent over so it can
  // never pass it, however many sounds fall together
  const ceiling = ctx.createWaveShaper()
  const top = gainOf(S.ceilingDb), knee = top / 2
  const curve = new Float32Array(2049)
  for (let i = 0; i < curve.length; i++) {
    const x = (i - 1024) / 1024 * 2
    const a = Math.abs(x)
    curve[i] = Math.sign(x) * (a <= knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)))
  }
  ceiling.curve = curve
  // the curve is laid over -2 to 2, and the shaper reads -1 to 1
  const into = ctx.createGain()
  into.gain.value = 0.5
  const level = ctx.createGain()
  bus.connect(level)
  bus.connect(send)
  send.connect(conv)
  conv.connect(level)
  level.connect(into)
  into.connect(ceiling)
  ceiling.connect(ctx.destination)
  return { bus, level }
}

/** A take as a buffer the context can play. */
export function bufferOf(ctx: BaseAudioContext, samples: Float32Array): AudioBuffer {
  const b = ctx.createBuffer(1, samples.length, S.rate)
  b.getChannelData(0).set(samples)
  return b
}

/** Begin one take on a graph: `rate` is its speed and `db` its level over the sound's own trim. */
export function start(ctx: BaseAudioContext, bus: AudioNode, name: SoundName, take: AudioBuffer, when: number, rate: number, db: number): { src: AudioBufferSourceNode; gain: GainNode } {
  const src = ctx.createBufferSource()
  src.buffer = take
  src.playbackRate.value = rate
  const gain = ctx.createGain()
  gain.gain.value = gainOf(S.trim[name] + db)
  src.connect(gain)
  gain.connect(bus)
  src.start(when)
  return { src, gain }
}

interface Sounding { src: AudioBufferSourceNode; gain: GainNode; ends: number }

export class Engine {
  private bus: GainNode
  private level: GainNode
  private takes = new Map<SoundName, AudioBuffer[]>()
  private last = new Map<SoundName, number>()
  private began = new Map<SoundName, number>()
  private sounding: Sounding[] = []
  private rest: number | null = null
  private r: Rng = Math.random

  constructor(private ctx: AudioContext, private volume: () => number) {
    const g = buildGraph(ctx)
    this.bus = g.bus
    this.level = g.level
    this.prepare()
  }

  /** Work the takes out a few milliseconds at a time, the first of every sound before the second of
   *  any, what a first tap is likeliest to want first. */
  private prepare() {
    const first: SoundName[] = ['choose', 'hold', 'lander', 'turn', 'oars', 'walk']
    const names = [...first, ...SOUNDS.filter(n => !first.includes(n))]
    const jobs: SoundName[] = []
    for (let t = 0; t < S.takes; t++) jobs.push(...names)
    const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback
    const next = () => {
      try {
        const name = jobs.shift()
        if (!name) return
        if ((this.takes.get(name)?.length ?? 0) < S.takes) this.make(name)
        if (idle) idle(next, { timeout: 150 })
        else setTimeout(next, 40)
      } catch { /* silent */ }
    }
    setTimeout(next, 0)
  }

  private make(name: SoundName): AudioBuffer {
    const b = bufferOf(this.ctx, voice(name, this.r))
    const have = this.takes.get(name) ?? []
    have.push(b)
    this.takes.set(name, have)
    return b
  }

  /** A take of this sound that is not the one played last time. */
  private take(name: SoundName): AudioBuffer {
    const have = this.takes.get(name)
    if (!have || !have.length) { this.last.set(name, 0); return this.make(name) }
    let i = Math.floor(this.r() * have.length)
    if (have.length > 1 && i === this.last.get(name)) i = (i + 1 + Math.floor(this.r() * (have.length - 1))) % have.length
    this.last.set(name, i)
    return have[i]
  }

  /** Play a sound, `inMs` from now, `db` over its usual level. Asked for while the context is
   *  asleep, it wakes it, and is played only if that takes no longer than `lateMs`. */
  play(name: SoundName, inMs = 0, db = 0) {
    try {
      if (document.hidden) return
      const asked = performance.now()
      if (this.ctx.state === 'running') { this.begin(name, inMs, db); return }
      this.ctx.resume().then(() => {
        try { if (performance.now() - asked <= S.lateMs && !document.hidden) this.begin(name, inMs, db) } catch { /* silent */ }
      }).catch(() => { /* refused: the next tap tries again */ })
    } catch { /* silent */ }
  }

  private begin(name: SoundName, inMs: number, db: number) {
    const ctx = this.ctx
    const now = ctx.currentTime
    const when = now + Math.max(0, inMs) / 1000
    const before = this.began.get(name)
    if (before !== undefined && Math.abs(when - before) < S.sameAgainMs / 1000) return
    this.began.set(name, when)
    this.level.gain.value = Math.max(0, Math.min(1, this.volume())) / S.defaultVolume
    // what has ended is forgotten; one more than may be heard at once and the oldest is faded away
    this.sounding = this.sounding.filter(v => v.ends > now)
    while (this.sounding.length >= S.mostAtOnce) {
      const old = this.sounding.shift()!
      try {
        old.gain.gain.setValueAtTime(old.gain.gain.value, now)
        old.gain.gain.linearRampToValueAtTime(0, now + S.fadeOutMs / 1000)
        old.src.stop(now + S.fadeOutMs / 1000 + 0.01)
      } catch { /* already over */ }
    }
    const take = this.take(name)
    const rate = 1 + (this.r() * 2 - 1) * S.strayRate
    const v = start(ctx, this.bus, name, take, when, rate, db + (this.r() * 2 - 1) * S.strayDb)
    this.sounding.push({ ...v, ends: when + take.duration / rate })
    this.restLater()
  }

  /** With nothing played for a while the context is put to rest. */
  private restLater() {
    if (this.rest !== null) clearTimeout(this.rest)
    this.rest = window.setTimeout(() => {
      this.rest = null
      try { if (this.ctx.state === 'running') void this.ctx.suspend().catch(() => { /* silent */ }) } catch { /* silent */ }
    }, S.restAfterMs)
  }

  /** Everything stops, at once and without a click: the page is hidden, or the sounds switched off. */
  hush() {
    try {
      const now = this.ctx.currentTime
      for (const v of this.sounding) {
        try {
          v.gain.gain.setValueAtTime(v.gain.gain.value, now)
          v.gain.gain.linearRampToValueAtTime(0, now + S.fadeOutMs / 1000)
          v.src.stop(now + S.fadeOutMs / 1000 + 0.01)
        } catch { /* already over */ }
      }
      this.sounding = []
    } catch { /* silent */ }
  }
}
