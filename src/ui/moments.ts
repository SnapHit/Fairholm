// Moments: what an action or a turn brought, seen when it happens, and then still. Build brief "the
// first forty turns", section 8, the part headed "On the map". 340 to 348 in DECISIONS.md.
//
//   a building   the finished one goes up in its frame's place: walls from the ground, and the hammer
//   cargo        a lander lifts with it to the ship overhead; once the ship has gone, one comes down for it
//   somebody     comes ashore and walks up to the place, and its board counts them as they get there
//   the purse    coins go to the count at the top, which runs up to its new figure, and down, quicker
//   the ship     one light crossing the sky and climbing away to its mark, once, on the turn it leaves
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
//  1. **Nothing the player does waits for a picture.** A moment holds up no tap, no turn and no run. It
//     is drawn over a game that has already moved on. Only a sheet that opens by itself lets it be seen
//     first (`MomentsHost.ended`, and showWhatOpens in src/ui/app.ts).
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
  /** The last of what was playing is over, by itself or by a touch, a key or the next action. */
  ended(touched: boolean): void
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
  /** And every one passed over, with why, for the same. */
  passed: { kind: Brought['kind']; why: string }[] = []
  private map: MapMoments
  private acts: Act[] = []
  private layer: HTMLElement
  /** The figure the purse shows while it counts, or null when it shows the state's own. */
  private purse: number | null = null
  /** How much of the ship's mark is left in the top strip while its light crosses, or null. */
  private leaving: number | null = null
  /** Under the top strip and over the map: what the ship's light does to the map. */
  private under: HTMLElement

  constructor(private host: MomentsHost) {
    this.map = new MapMoments(host.scene)
    this.layer = h('div', { id: 'moments', 'aria-hidden': 'true' })
    this.under = h('div', { id: 'moments-under', 'aria-hidden': 'true' })
    host.root.append(this.under, this.layer)
    host.scene.moments = { tick: () => this.tick(), extras: () => this.map.extras(), dress: (mesh) => this.map.dress(mesh) }
    // the cloud's program, compiled now, while nothing is happening, and never in play
    this.map.warm()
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
    const pass = (b: Brought, why: string) => { this.passed.push({ kind: b.kind, why }); if (this.passed.length > 32) this.passed.shift(); return false }
    const shown = (b: Brought): boolean => {
      if (covered) return pass(b, 'a sheet is over the map')
      if (b.kind === 'light') return true
      if (b.tile === null) return false
      if (!this.inView(b.tile)) return pass(b, 'its place is not in view')
      const w = s.world.width
      if (!this.map.canShow(s, (b.tile % w) + 0.5, Math.floor(b.tile / w) + 0.5)) return pass(b, 'the map is too far out, or being moved')
      if (b.kind === 'built' || b.kind === 'purse') return true
      // a place with no water beside it has no shore to come from, and a lander lies where it can be seen
      if (b.kind === 'arrive') return this.map.coastal(s, b.tile) || pass(b, 'no sea beside the place')
      const at = this.map.offshore(s, b.tile)
      if (at === null) return pass(b, 'no open water off the place')
      return this.inViewAt(at[0], at[1]) || pass(b, 'the water off the place is not in view')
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
          const boxes = this.host.scene.settlementPictures.filter(p => p.id === b.settlement).map(p => p.box)
          const walks = Array.from({ length: n }, () => this.map.walk(s, b.tile, shore, boxes)).filter(x => x !== null)
          // no open way a walk long: they are counted at once, and their boots stay in the turn's phrase
          if (!walks.length) { this.passed.push({ kind: b.kind, why: 'no open way up to the place' }); break }
          const places = this.host.places()
          let waiting = b.people
          places.hold(b.tile, waiting)
          const cam = this.host.scene.cam
          walks.forEach((walk, i) => {
            // their first name goes with them on a small board, and is gone as they are counted
            const board = b.names[i] ? h('i', { class: 'walk-name' }, h('span', {}, b.names[i])) : null
            if (board) { board.style.opacity = '0'; this.layer.append(board) }
            let counted = false
            // each is counted on the place's board as they get there; whoever is not shown walking, with the last
            const count = () => { if (counted) return; counted = true; waiting -= i === walks.length - 1 ? waiting : 1; places.hold(b.tile, waiting) }
            add({
              draw: (k) => {
                walk.draw(k)
                if (board) {
                  const [wx, wz] = walk.where()
                  const [x, y] = cam.worldToScreen(wx, wz - M.walk.nameAt)
                  board.style.opacity = String(clamp(k / M.walk.inTo) * clamp((M.walk.outFrom - k) / 0.06))
                  board.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
                }
                if (k >= M.walk.outFrom) count()
              },
              end: () => { walk.end(); board?.remove(); count() },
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
    if (!this.acts.length) this.host.ended(false)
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
    if (!this.acts.length) this.host.ended(true)
  }

  // ---- the purse ----------------------------------------------------------------------------------

  /** After the top strip has been drawn again: a count under way shows where it had got to. */
  dressHud() {
    if (this.purse !== null) this.showPurse(this.purse)
    if (this.leaving !== null) this.standIn()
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

  /** The ship's mark, kept in the top strip while its light is still crossing: the strip is drawn
   *  from a state in which it has already gone. */
  private standIn(): HTMLElement | null {
    const clock = this.host.hud.querySelector('.clock')
    if (!clock) return null
    let el = clock.querySelector('.fig.ship') as HTMLElement | null
    if (!el) {
      el = h('span', { class: 'fig ship going' }, icon('ship', 'hud'))
      const turn = clock.querySelector('.fig')
      if (turn) turn.after(el); else clock.append(el)
    }
    el.style.opacity = String(this.leaving ?? 1)
    return el
  }

  /** One light crossing the sky (decision 346), the end of the opening. From low on the far side it
   *  comes over the map and climbs away to the ship's mark in the top strip, smaller and slower as
   *  it goes, as a thing does that is leaving; and as it reaches the mark both go out. The map goes
   *  a little darker under it for as long, and the light lies on the map where it passes. All of
   *  it is four things moved on the page: nothing of the map is drawn again for it. */
  private light(from: [number, number] | null): MapAct {
    const L = M.light
    const W = this.host.root.clientWidth, H = this.host.root.clientHeight
    this.leaving = 1
    const mark = this.centreOf(this.standIn()) ?? from ?? [W * 0.3, H * 0.1]
    // from the side of the screen the mark is not on, low over the map
    const a: [number, number] = [mark[0] < W / 2 ? W * (1 + L.outside) : -W * L.outside, H * L.fromY]
    const c: [number, number] = [mark[0] + (a[0] - mark[0]) * L.bend, a[1] + (mark[1] - a[1]) * L.lift]
    const at = (u: number): [number, number] => [(1 - u) * (1 - u) * a[0] + 2 * (1 - u) * u * c[0] + u * u * mark[0], (1 - u) * (1 - u) * a[1] + 2 * (1 - u) * u * c[1] + u * u * mark[1]]
    const len = Math.hypot(mark[0] - a[0], mark[1] - a[1]) || 1
    const veil = h('i', { class: 'veil' }), pool = h('i', { class: 'pool' })
    const tail = h('i', { class: 'sky-tail' }), head = h('i', { class: 'sky-light' })
    for (const el of [veil, pool, tail, head]) el.style.opacity = '0'
    tail.style.width = `${(len * L.tail).toFixed(0)}px`
    this.under.append(veil, pool)
    this.layer.append(tail, head)
    return {
      draw: (k) => {
        // quick across the near sky and slower as it climbs: it is going away from the eye
        const u = 1 - Math.pow(1 - k, L.slowing)
        const [x, y] = at(u)
        const [px, py] = at(Math.max(0, u - 0.01))
        const angle = Math.atan2(y - py, x - px)
        const bright = clamp(k / L.inTo) * (1 - smooth(clamp((k - L.passAt) / (1 - L.passAt))))
        const far = 1 - (1 - L.far) * smooth(u)
        head.style.opacity = bright.toFixed(3)
        head.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${far.toFixed(3)})`
        // the tail is as long as the light is fast: long over the map, and drawn in as it climbs
        tail.style.opacity = (bright * 0.9).toFixed(3)
        tail.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${angle.toFixed(4)}rad) scale(${(clamp(k / 0.12) * Math.pow(1 - k, L.slowing - 1) * far).toFixed(3)}, ${far.toFixed(3)})`
        // the map a little darker for as long, and the light lying on it under where it passes
        veil.style.opacity = (L.dark * smooth(clamp(k / 0.16)) * (1 - smooth(clamp((k - 0.8) / 0.2)))).toFixed(3)
        pool.style.opacity = (bright * (1 - 0.75 * u)).toFixed(3)
        pool.style.transform = `translate(${x.toFixed(1)}px, ${(y + L.poolUnder * H * (1 - u)).toFixed(1)}px) scale(${(0.6 + 0.4 * far).toFixed(3)})`
        // and the mark goes out as the light reaches it
        const left = 1 - smooth(clamp((k - L.passAt) / (1 - L.passAt) * 1.6))
        if (left !== this.leaving) { this.leaving = left; this.standIn() }
      },
      end: () => {
        for (const el of [veil, pool, tail, head]) el.remove()
        this.leaving = null
        this.host.hud.querySelector('.fig.ship.going')?.remove()
      },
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
