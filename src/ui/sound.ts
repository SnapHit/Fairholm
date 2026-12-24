// Sound: the small noises of things happening. Build brief "the first forty turns", section 8, and
// the feel brief's section 6 as amended on 24 December 2026. DECISIONS.md SOUND-1 to SOUND-9.
//
// Seventeen sounds, made in the browser, nothing downloaded: wood, iron, canvas, rope and water.
// They sit under the music and are never the same twice.
//
//   choose    choosing something            a wooden peg tapped
//   hold      a hold taking                 a rope taking the strain, and its block
//   walk      walking                       a few steps on earth and grit
//   oars      oars                          two strokes: rowlock, pull, drips
//   lander    the lander on the water       a bow wave, steam, hot metal ticking
//   found     founding                      a stake driven with three blows, canvas pulled taut
//   work      setting someone to work       a tool taken up: the handle, the iron head
//   build     something being built         a saw, pushed and drawn
//   finished  something finished            two hammer blows and a third that rings
//   cargo     cargo sent                    a rope through a block, a bale set down
//   coins     coins                         a small purse of them, set down
//   fall      a price falling               a wooden tally dropped, bouncing to rest
//   arrive    somebody arriving             boots up the jetty, a kit bag put down
//   word      somebody wanting a word       three raps at a door
//   find      a find                        a spade through earth onto old iron
//   turn      a turn ending                 one small wave on the shore
//   shot      a shot                        a musket, and its echo
//
// The files:
//
//   sound.ts          this one, the only part in the first payload: the switch, the first tap, and
//                     a door to the rest
//   sound-engine.ts   the graph, the takes, how many at once. Loaded on the first tap
//   sound-voices.ts   what each sound is, sample by sample
//   sound-moments.ts  which sound belongs to which moment, and a turn's sounds as one phrase
//
// How the game calls it, one line a moment:
//
//   sound.unlock()                on every pointerdown, as the music's is
//   sound.play('choose')          a moment the interface owns: a tap that chooses, a hold taking
//   sound.acted(action, state)    after any action is applied: the action's own sound, if it has one
//   sound.mark(state)             before a turn ends, and
//   sound.turned(mark, ...)       after it: what the turn brought, as one phrase
//
// Waiting for a later phase, made and measured but with nothing yet to call them:
//
//   find      nothing can be found until phase 3. Call `play('find')` where a find is made
//   arrive    plays in a turn's phrase when the player has more people than before it. When phase 4's settler
//             walks up from the shore, call `play('arrive')` as they set out and take 'arrive' out
//             of `turnBrought` in sound-moments.ts
//   coins     plays in a turn's phrase when the purse grows. When phase 4's freight lander comes
//             down and the count runs up, call `play('lander')` as it lands and `play('coins')` as
//             the count starts, and take 'coins' out of `turnBrought`
//   finished  the same, when the frame on the map becomes the building
//
// The rules, in order of how easy they are to get wrong:
//
//  1. Nothing before the first tap: no context, no chunk, no sound.
//  2. Nothing under automation (`navigator.webdriver`), unless a rig sets `allowInRigs`.
//  3. The first tap is never delayed: the context is made inside it, which a phone requires, and the
//     voices are fetched and worked out afterwards.
//  4. A context refused, suspended or interrupted by a call is asked again at the next tap. A sound
//     that cannot be played on time is dropped, never played late.
//  5. Silent while the page is hidden.
//  6. The music is another thing entirely (src/ui/audio.ts) and nothing here touches it.
//  7. Nothing here draws or asks for a frame. Nothing here throws.

import { C } from '../sim/constants'
import type { Action } from '../sim/actions'
import type { DerivedQueue, GameState } from '../sim/state'
import type { SoundName } from './sound-voices'
import type { TurnMark } from './sound-moments'
import type { Engine } from './sound-engine'

export type { SoundName, TurnMark }
export interface SoundSettings { on: boolean; volume: number }

/** What a game with no sound settings saved is given: on, at the default level. */
export function soundSettings(s: Partial<SoundSettings> | undefined): SoundSettings {
  return { on: s?.on !== false, volume: typeof s?.volume === 'number' ? Math.max(0, Math.min(1, s.volume)) : C.feel.sound.defaultVolume }
}

type Door = typeof import('./sound-engine')

export class Sound {
  /** A rig that wants to hear sets this; otherwise automation is silent. */
  allowInRigs = false
  /** Every sound begun, for the rigs to read. Kept short. */
  played: { name: SoundName; at: number }[] = []
  private ctx: AudioContext | null = null
  private door: Door | null = null
  private engine: Engine | null = null
  private loading = false
  private waiting: { name: SoundName; asked: number } | null = null
  private lastWave = 0

  constructor(private settings: () => Partial<SoundSettings> | undefined) {
    try {
      document.addEventListener('visibilitychange', () => {
        try {
          if (!document.hidden || !this.ctx) return
          this.engine?.hush()
          if (this.ctx.state === 'running') void this.ctx.suspend().catch(() => { /* silent */ })
        } catch { /* silent */ }
      })
    } catch { /* silent */ }
  }

  private get live(): boolean {
    try {
      if (!C.flags.sound) return false
      if (typeof navigator !== 'undefined' && navigator.webdriver && !this.allowInRigs) return false
      return soundSettings(this.settings()).on
    } catch { return false }
  }

  /** Called inside every tap. The first makes the context, which a phone allows only inside a
   *  gesture, and sends for the rest; later ones wake a context that was refused, put to rest or
   *  interrupted. It waits for nothing. */
  unlock() {
    try {
      if (!this.live || document.hidden) return
      if (!this.ctx) {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!Ctx) return
        // an iPhone's ring switch silences Web Audio and not the music; this puts them on one footing
        try { const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (session) session.type = 'playback' } catch { /* not everywhere */ }
        this.ctx = new Ctx({ latencyHint: 'interactive' })
      }
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => { /* asked again at the next tap */ })
      if (!this.door && !this.loading) {
        this.loading = true
        import('./sound-engine').then((door) => {
          try {
            this.door = door
            this.engine = new door.Engine(this.ctx!, () => soundSettings(this.settings()).volume)
            const w = this.waiting
            this.waiting = null
            if (w && performance.now() - w.asked <= C.feel.sound.lateMs) this.play(w.name)
          } catch { /* silent */ }
        }).catch(() => { this.loading = false })
      }
    } catch { /* silent */ }
  }

  /** Play a sound now, or `inMs` from now, `db` over its usual level. */
  play(name: SoundName, inMs = 0, db = 0) {
    try {
      if (!this.live || document.hidden) return
      if (!this.engine) { if (this.ctx || this.loading) this.waiting = { name, asked: performance.now() }; return }
      this.engine.play(name, inMs, db)
      this.played.push({ name, at: performance.now() + inMs })
      if (this.played.length > 64) this.played.shift()
    } catch { /* silent */ }
  }

  /** After an action is applied: its own sound, where it has one. */
  acted(a: Action, s: GameState) {
    try {
      // the switch being turned on is itself the tap that may make the context
      if (a.t === 'setSound') { if (a.sound.on === false) this.engine?.hush(); this.unlock() }
      if (a.t === 'endTurn' || !this.door) return
      const name = this.door.soundFor(a, s)
      if (name) this.play(name)
    } catch { /* silent */ }
  }

  /** Before a turn ends: what `turned` will need. Null until the voices are loaded. */
  mark(s: GameState): TurnMark | null {
    try { return this.door && this.live ? this.door.markTurn(s) : null } catch { return null }
  }

  /** After a turn has ended: what it brought, as one small phrase. `seen` is every key the queue
   *  held when the turn was let go, and `queue` what it holds now. */
  turned(mark: TurnMark | null, s: GameState, seen: Set<string>, queue: DerivedQueue, by: 'player' | 'runner') {
    try {
      if (!mark || !this.door || !this.live) return
      const fresh: { key: string; group: string }[] = []
      for (const g of [...queue.shown, ...queue.folded]) for (const it of g.items) if (!seen.has(it.key)) fresh.push({ key: it.key, group: g.group })
      const now = performance.now()
      const notes = this.door.turnPhrase(this.door.turnBrought(mark, s, fresh), by, now - this.lastWave)
      if (notes.some(n => n.db < 0 || n.name === 'turn')) this.lastWave = now
      for (const n of notes) this.play(n.name, n.atMs, n.db)
    } catch { /* silent */ }
  }
}
