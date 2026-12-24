// Moments: what an action or a turn brought, seen when it happens, and then still. Build brief "the
// first forty turns", section 8, the part headed "On the map". MOMENT-1 to MOMENT-9 in DECISIONS.md.
//
//   a building   the finished one goes up in its frame's place: walls from the ground, and the hammer
//   cargo        a lander lifts with it to the ship overhead; once the ship has gone, one comes down for it
//   somebody     comes ashore and walks up to the place, and its board counts them as they get there
//   the purse    coins go to the count at the top, which runs up to its new figure, and down, quicker
//   the ship     one light crossing the sky, once, on the turn it leaves
//
// The files:
//
//   moments.ts          this one: when each plays, that a touch ends them, the purse, the coins, the light
//   moments-brought.ts  what was brought and when each part plays, as plain functions of the state
//   ../render/moments.ts  the three that are drawn on the map
//
// How the game calls it, one line a place:
//
//   moments.finish()                at the head of every action, an undo, a new game: what was playing is over
//   const was = moments.mark()      before an action or a turn
//   moments.acted(was, action)      after an action
//   moments.turned(was, hurried)    after a turn; it answers with the sounds its pictures carry, for sound.turned
//   moments.dressHud()              after the top strip is drawn again, so a count under way is not lost
//   moments.shipLeft()              the light alone, for anything else that wants it
//
// The rules, in order of how easy they are to get wrong:
//
//  1. **Nothing waits for a picture.** A moment holds up no tap, no sheet, no turn and no run. It is
//     drawn over a game that has already moved on.
//  2. **Any touch ends it at once**, with everything where it belongs, and the touch does what it would
//     have done. So does a key, a wheel, the next action, an undo, a sheet coming up over the map,
//     and the page being hidden.
//  3. **Idle draws nothing.** A moment runs in the renderer's own loop (`Scene.moments`), and when the
//     last one ends the loop stops. There is no timer and no second loop here. `rest` says whether
//     anything is left, and scripts/moments.mjs checks that no frame is drawn after.
//  4. **Off the screen is off the mind.** The camera is never moved. What happened where the player
//     is not looking is the plain change of picture it always was, and its line in the dispatch. The
//     purse is at the top wherever they look, and always counts.
//  5. **Under reduced motion, with the flag off, and under automation** (unless a rig sets
//     `allowInRigs`) nothing plays, the pictures change plainly, and the sounds stay in the turn's phrase.
//  6. **Nothing is saved**, and nothing here writes to the state.

import { C } from '../sim/constants'
import type { Action } from '../sim/actions'
import type { GameState } from '../sim/state'
import type { Scene } from '../render/scene'
import type { Billboard } from '../render/billboards'
import { MapMoments, type MapAct } from '../render/moments'
import { markState, brought, programme, carried, lengthOf, type Mark, type Brought, type Timed } from './moments-brought'
import type { Sound, SoundName } from './sound'
import type { PlaceNames } from './places'
import { h, fmt } from './dom'
import { icon } from './icons'
import { fromClient } from './fit'

const M = C.feel.moments

/** What the moments need of the app. */
export interface MomentsHost {
  readonly state: GameState
  scene: Scene
  sound: Sound
  root: HTMLElement
  hud: HTMLElement
  places(): PlaceNames
  /** Whether a sheet or a screen is up over the map. */
  mapCovered(): boolean
  /** The part of the map free of the bars, in the interface's pixels. */
  freeArea(): { left: number; top: number; right: number; bottom: number }
}

/** What is noted before an action or a turn. */
export interface Before {
  mark: Mark
  /** Every settlement's pictures as they stood. */
  pictures: { id: number; bill: Billboard }[]
  /** Where the ship's mark stood in the top strip, while the ship was about to go. */
  shipAt: [number, number] | null
}

/** One thing playing: from `at` on the moments' clock, for `ms`. */
interface Act extends MapAct { at: number; ms: number; map: boolean }

const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp = (t: number) => Math.max(0, Math.min(1, t))

export class Moments {
  /** A rig that wants to see them sets this; otherwise automation changes the picture plainly. */
  allowInRigs = false
  /** The clock everything here is played by. A rig that films a moment a frame at a time gives its own. */
  clock: () => number = () => performance.now()
  /** Every moment begun, for the rigs to read. Kept short. */
  played: { kind: Brought['kind']; at: number; ms: number }[] = []
  private map: MapMoments
  private acts: Act[] = []
  private layer: HTMLElement
  /** The figure the purse shows while it counts, or null when it shows the state's own. */
  private purse: number | null = null

  constructor(private host: MomentsHost) {
    this.map = new MapMoments(host.scene)
    this.layer = h('div', { id: 'moments', 'aria-hidden': 'true' })
    host.root.append(this.layer)
    host.scene.moments = { tick: () => this.tick(), extras: () => this.map.extras(), dress: (mesh) => this.map.dress(mesh) }
    // any touch, key or wheel ends whatever is playing, before anything else hears it
    for (const ev of ['pointerdown', 'keydown', 'wheel'] as const) document.addEventListener(ev, () => this.finish(), { capture: true, passive: true })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.finish() })
  }

  private get live(): boolean {
    if (!C.flags.moments || document.hidden) return false
    if (typeof navigator !== 'undefined' && navigator.webdriver && !this.allowInRigs) return false
    return !(typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }

  /** Whether nothing is playing. */
  get rest(): boolean { return this.acts.length === 0 }

  /** Before an action or a turn: what `acted` and `turned` will need. Null when nothing would play. */
  mark(): Before | null {
    if (!this.live) return null
    const s = this.host.state
    let shipAt: [number, number] | null = null
    // only on the turn it may go: one rect read, and the mark is gone by the time it is wanted
    if (s.ship && s.ship.left === undefined && s.turn + 1 >= s.ship.until) shipAt = this.centreOf(this.host.hud.querySelector('.fig.ship'))
    return { mark: markState(s), pictures: this.host.scene.settlementPictures, shipAt }
  }

  /** After an action: what it brought, played now. */
  acted(was: Before | null, a: Action) {
    if (!was || !this.live) return
    this.play(was, brought(was.mark, this.host.state, a), false)
  }

  /** After a turn has ended: what it brought, in order. `hurried` is a turn that ended itself in a
   *  run that is going on. It answers with the sounds its pictures carry, which the turn's phrase
   *  then leaves out. */
  turned(was: Before | null, hurried: boolean): Set<SoundName> {
    if (!was || !this.live) return new Set()
    return this.play(was, brought(was.mark, this.host.state, null), hurried, true)
  }

  /** The ship's leaving, alone: one light crossing the sky. `from` is where it sets out, in the
   *  interface's pixels; the ship's mark in the top strip where none is given. */
  shipLeft(from: [number, number] | null = null) {
    if (!this.live) return
    this.begin([{ what: { kind: 'light' }, atMs: 0, ms: M.light.ms, coins: false }], null, from ?? this.centreOf(this.host.hud.querySelector('.fig.ship')))
  }

  private play(was: Before, list: Brought[], hurried: boolean, sounds = false): Set<SoundName> {
    if (!list.length) return new Set()
    const s = this.host.state
    const covered = this.host.mapCovered()
    const shown = (b: Brought): boolean => {
      if (b.kind === 'light') return !covered
      if (covered || b.tile === null || !this.inView(b.tile)) return false
      const w = s.world.width
      if (!this.map.canShow(s, (b.tile % w) + 0.5, Math.floor(b.tile / w) + 0.5)) return false
      if (b.kind === 'built' || b.kind === 'purse') return true
      // a place with no water beside it has no shore to come from, and a lander lies where it can be seen
      if (b.kind === 'arrive') return this.map.coastal(s, b.tile)
      const at = this.map.offshore(s, b.tile)
      return at !== null && this.inViewAt(at[0], at[1])
    }
    const played = this.begin(programme(list, shown, hurried), was, was.shipAt, sounds)
    return sounds ? carried(played) : new Set()
  }

  /** Put a programme on the clock, and start the loop that plays it. It answers with what of it is
   *  really played: a building that changed nothing to look at is not. */
  private begin(plan: Timed[], was: Before | null, shipAt: [number, number] | null, sounds = false): Timed[] {
    const s = this.host.state
    const now = this.clock()
    const sound = this.host.sound
    const out: Timed[] = []
    for (const t of plan) {
      const b = t.what
      // how far this one was pressed to fit, so its parts keep their places in it
      const press = t.ms / Math.max(1, this.natural(t))
      const before = this.acts.length
      const add = (act: MapAct | null, map: boolean, at = t.atMs, ms = t.ms) => { if (act) this.acts.push({ ...act, at: now + at, ms, map }) }
      switch (b.kind) {
        case 'built': {
          const before = (was?.pictures ?? []).filter(p => p.id === b.settlement).map(p => p.bill)
          const after = this.host.scene.settlementPictures.filter(p => p.id === b.settlement).map(p => p.bill)
          const act = this.map.raise(s, before, after)
          add(act, true)
          // the hammer belongs to the picture; where there is none it stays in the turn's phrase
          if (act && sounds) sound.play('finished', t.atMs + M.built.soundMs * press)
          break
        }
        case 'cargo': {
          const at = this.map.offshore(s, b.tile)
          if (!at) break
          add(b.up ? this.map.lift(at[0], at[1]) : this.map.land(at[0], at[1]), true)
          sound.play('lander', t.atMs + (b.up ? M.cargoUp.soundMs : M.freight.soundMs) * press)
          break
        }
        case 'arrive': {
          const shore = this.map.offshore(s, b.tile)
          const n = Math.min(b.people, M.walk.most)
          const walks = Array.from({ length: n }, () => this.map.walk(s, b.tile, shore)).filter((x): x is MapAct => x !== null)
          // no shore a walk away: they are counted at once, and their boots stay in the turn's phrase
          if (!walks.length) break
          const places = this.host.places()
          let waiting = b.people
          places.hold(b.tile, waiting)
          walks.forEach((walk, i) => {
            let counted = false
            // each is counted on the board as they get there; whoever is not shown walking, with the last
            const count = () => { if (counted) return; counted = true; waiting -= i === walks.length - 1 ? waiting : 1; places.hold(b.tile, waiting) }
            add({
              draw: (k) => { walk.draw(k); if (k >= M.walk.outFrom) count() },
              end: () => { walk.end(); count() },
            }, true, t.atMs + i * M.walk.behindMs * press, M.walk.ms * press)
          })
          sound.play('arrive', t.atMs + M.walk.soundMs)
          break
        }
        case 'purse': add(this.count(b, t, sounds), false); break
        case 'light': add(this.light(shipAt), false); break
      }
      if (this.acts.length === before) continue
      out.push(t)
      this.played.push({ kind: b.kind, at: now + t.atMs, ms: t.ms })
      if (this.played.length > 32) this.played.shift()
    }
    if (this.acts.length) this.host.scene.runLoop()
    return out
  }

  /** A moment's own length, before it was pressed. */
  private natural(t: Timed): number {
    const b = t.what
    return t.what.kind === 'purse' || t.what.kind === 'light' ? t.ms : lengthOf(b)
  }

  /** One frame: everything playing is drawn as far along as it is, and what has ended is put away.
   *  Called by the renderer's loop, which goes on for as long as this answers with something. */
  tick(): 'map' | 'page' | null {
    if (!this.acts.length) return null
    // a sheet come up over the map: the pictures under it are over, and the purse counts on
    if (this.host.mapCovered() && this.acts.some(a => a.map)) this.finish(true)
    const now = this.clock()
    let map = false
    for (const a of this.acts.slice()) {
      if (now < a.at) { map = map || a.map; continue }
      const k = clamp((now - a.at) / Math.max(1, a.ms))
      if (k < 1) { a.draw(k); map = map || a.map; continue }
      a.end()
      this.acts.splice(this.acts.indexOf(a), 1)
      // the frame that ends a picture on the map still draws it, so the map is left as it is
      map = map || a.map
    }
    return map ? 'map' : this.acts.length ? 'page' : null
  }

  /** End whatever is playing, at once, with everything where it belongs. `mapOnly` leaves the purse
   *  and the light, which a sheet does not cover. */
  finish(mapOnly = false) {
    if (!this.acts.length) return
    const ending = this.acts.filter(a => a.map || !mapOnly)
    this.acts = this.acts.filter(a => !ending.includes(a))
    for (const a of ending) a.end()
    this.host.scene.requestDraw()
  }

  // ---- the purse ----------------------------------------------------------------------------------

  /** After the top strip has been drawn again: a count under way shows where it had got to. */
  dressHud() {
    if (this.purse !== null) this.showPurse(this.purse)
  }

  private purseEl(): HTMLElement | null { return this.host.hud.querySelector('.purse .fig .u') }

  private showPurse(n: number) {
    const el = this.purseEl()
    const words = fmt(Math.round(n))
    if (el && el.textContent !== words) el.textContent = words
  }

  /** The middle of something on the page, in the interface's pixels from the root's corner. */
  private centreOf(el: Element | null): [number, number] | null {
    if (!el) return null
    const r = el.getBoundingClientRect(), o = this.host.root.getBoundingClientRect()
    if (!r.width) return null
    return [fromClient(r.left - o.left + r.width / 2), fromClient(r.top - o.top + r.height / 2)]
  }

  /** The count runs to its new figure: up as the coins reach it, down by itself and quicker. The
   *  figure is written only when it changes, and nothing is measured while it runs. */
  private count(b: Extract<Brought, { kind: 'purse' }>, t: Timed, sounds: boolean): MapAct {
    const P = M.purse
    const up = b.to > b.from
    const to = this.centreOf(this.host.hud.querySelector('.purse .fig .ic'))
    const w = this.host.state.world.width
    const from = t.coins && b.tile !== null ? this.host.scene.cam.worldToScreen((b.tile % w) + 0.5, Math.floor(b.tile / w) + 0.5) : null
    const flying = from !== null && to !== null
    // the share of the moment the coins take before the first lands and the count begins
    const lead = flying ? P.coinMs / (P.coinMs + P.upMs) : 0
    const coins: HTMLElement[] = []
    if (flying) for (let i = 0; i < P.coins; i++) {
      const el = h('i', { class: 'coin' }, icon('coin', 'hud'))
      el.style.opacity = '0'
      this.layer.append(el)
      coins.push(el)
    }
    // the purse is heard as the count begins; on an action it has its own sound already
    if (sounds && up && b.to - b.from >= C.feel.sound.coinsFrom) this.host.sound.play('coins', t.atMs + t.ms * lead)
    this.purse = b.from
    this.showPurse(b.from)
    const gap = P.coinGapMs / Math.max(1, t.ms)
    return {
      draw: (k) => {
        if (flying) coins.forEach((el, i) => {
          const q = clamp((k - i * gap) / lead)
          if (q <= 0 || q >= 1) { el.style.opacity = '0'; return }
          const e = smooth(q)
          // a shallow bow up the screen, each a little to one side of the last
          const side = (i - (P.coins - 1) / 2) * 5
          const x = from![0] + (to![0] - from![0]) * e + side * Math.sin(e * Math.PI)
          const y = from![1] + (to![1] - from![1]) * e - Math.sin(e * Math.PI) * P.bow * Math.hypot(to![0] - from![0], to![1] - from![1])
          el.style.opacity = String(clamp(q / 0.12) * clamp((1 - q) / 0.1))
          el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
        })
        // heavy at the start and settling onto the figure: most of the change comes early
        const c = clamp((k - lead) / (1 - lead))
        const v = b.from + (b.to - b.from) * (1 - Math.pow(1 - c, 2.2))
        if (Math.round(v) !== Math.round(this.purse ?? NaN)) { this.purse = v; this.showPurse(v) }
      },
      end: () => {
        for (const el of coins) el.remove()
        this.purse = null
        // the state's own figure, as the top strip would write it
        const el = this.purseEl()
        if (el) el.textContent = fmt(this.host.state.charters[0]?.gold ?? b.to)
      },
    }
  }

  // ---- the ship's leaving -------------------------------------------------------------------------

  /** One light crossing the sky (MOMENT-7): from the ship's mark in the top strip, which has just
   *  gone, across the whole of the map and out, drawing a fine tail that shortens as it goes away. */
  private light(from: [number, number] | null): MapAct {
    const L = M.light
    const W = this.host.root.clientWidth, H = this.host.root.clientHeight
    const a = from ?? [W * 0.3, H * 0.06]
    const b: [number, number] = [W * L.toX, H * L.toY]
    // the way bows toward the bottom of the screen, as a thing going round the world does
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const c: [number, number] = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * L.bow, (a[1] + b[1]) / 2 + (b[0] - a[0]) * L.bow]
    const at = (u: number): [number, number] => [(1 - u) * (1 - u) * a[0] + 2 * (1 - u) * u * c[0] + u * u * b[0], (1 - u) * (1 - u) * a[1] + 2 * (1 - u) * u * c[1] + u * u * b[1]]
    const el = h('i', { class: 'sky-light' }, h('b', {}))
    el.style.opacity = '0'
    this.layer.append(el)
    return {
      draw: (k) => {
        // slow away from its place, then even: a thing with a long way to go
        const u = k < 0.2 ? (k * k) / 0.4 / 0.9 : (k - 0.1) / 0.9
        const [x, y] = at(u)
        const [px, py] = at(Math.max(0, u - 0.02))
        const angle = Math.atan2(y - py, x - px)
        const bright = clamp(k / L.inTo) * (1 - smooth(clamp((k - L.outFrom) / (1 - L.outFrom))))
        // the tail is as long as it is fast, and it is going away, so it grows less as it goes
        const tail = len * L.tail * clamp(k / 0.25) * (1 - 0.6 * smooth(clamp((k - 0.3) / 0.7)))
        el.style.opacity = bright.toFixed(3)
        el.style.width = `${tail.toFixed(1)}px`
        // its head is the right hand end of it, which is what the turn is made about
        el.style.transform = `translate(${(x - tail).toFixed(1)}px, ${y.toFixed(1)}px) rotate(${angle.toFixed(4)}rad)`
        el.style.setProperty('--far', (1 - 0.5 * smooth(k)).toFixed(3))
      },
      end: () => el.remove(),
    }
  }

  /** Whether a place is in the part of the map free of the bars. */
  private inView(tile: number): boolean {
    const w = this.host.state.world.width
    return this.inViewAt((tile % w) + 0.5, Math.floor(tile / w) + 0.5)
  }

  private inViewAt(wx: number, wz: number): boolean {
    const [x, y] = this.host.scene.cam.worldToScreen(wx, wz)
    const f = this.host.freeArea()
    return x >= f.left + M.inViewPx && x <= f.right - M.inViewPx && y >= f.top + M.inViewPx && y <= f.bottom - M.inViewPx
  }
}
