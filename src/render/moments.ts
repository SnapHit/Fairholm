// Things seen happening on the map: a building going up in its frame's place, the lander that takes
// cargo up to the ship or comes down for it, and somebody walking up from the shore. Build brief "the
// first forty turns", section 8. MOMENT-1 to MOMENT-6 in DECISIONS.md.
//
// This file draws and knows nothing of time or of the game's rules. Each moment is handed to
// src/ui/moments.ts as a pair, `draw(k)` with k from nought to one and `end()`, and that file says
// when: which moments a turn brought, in what order, how long each is, and that a touch ends them.
// `end` always leaves the map exactly as the state has it, whether or not `draw` was ever called.
//
// What it costs, since this is for a phone:
//
// - **No shader program is compiled for a moment.** The pictures are the billboards' own program
//   (billboards.ts), and the steam is the lander's plume (units.ts) with a clock and a strength of
//   its own. The plume's program is otherwise let go whenever no lander is steaming, so one plume is
//   made here once, before the scene is warmed, and kept for good
// - **Nothing is rebuilt while one plays.** A building going up asks for the pictures to be laid once
//   as it begins, so that its old painting can stand among the others in their order, and from then
//   on a frame writes a handful of numbers into attributes that already exist
// - **A frame of a moment is the map's own draw and at most four small quads more**
//
// Every number comes from C.feel.moments.

import * as THREE from 'three'
import { C } from '../sim/constants'
import type { GameState } from '../sim/state'
import type { Scene } from './scene'
import type { Billboard } from './billboards'
import { buildGhost, buildPlume, waterBillboard, drawnSize } from './units'
import { buildBillboards } from './billboards'
import { ARRIVAL } from './look'

const M = C.feel.moments

/** One moment, as the part that draws it: `draw` with how far through it is, nought to one, and
 *  `end`, which leaves the map as the state has it. */
export interface MapAct { draw(k: number): void; end(): void }

const smooth = (t: number) => t * t * (3 - 2 * t)
const band = (t: number, a: number, b: number) => smooth(Math.max(0, Math.min(1, (t - a) / Math.max(1e-6, b - a))))
/** Fast away and slow to rest: a thing with weight being set down. */
const settle = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3)
/** Slow away and fast at the end: a thing with weight leaving. */
const gather = (t: number) => Math.pow(Math.max(0, Math.min(1, t)), 2.4)

/** A picture of a settlement that is changing: where it stands, what it was and what it is now. */
interface Raised {
  x: number
  z: number
  now: Billboard['piece']
  /** Going up over what stood there, or where nothing was: the one over the frame first. */
  how: 'rise' | 'appear'
  /** When in the moment it goes up, as shares. */
  from: number
  to: number
  /** Its place in the layer as last laid, or minus one. */
  at: number
  value: number
}

export class MapMoments {
  private raised: Raised[] = []
  /** The old paintings, standing among the others until the new ones cover them. */
  private ghosts: Billboard[] = []
  private ghostValue = 1
  private mesh: THREE.InstancedMesh | null = null
  /** The lander's steam: three plumes, off its stacks and off the water either end of its hull,
   *  kept for good. */
  private steam: THREE.InstancedMesh[] = []

  constructor(private scene: Scene) {
    for (let i = 0; i < 3; i++) {
      const mesh = buildPlume([[0, 0]], scene.light)
      const mat = mesh.material as THREE.ShaderMaterial
      // a clock and a strength of its own, so it rises when its moment says and not with the turn's steam
      mat.uniforms.uTime = { value: 0 }
      mat.uniforms.uSteam = { value: 0 }
      mesh.visible = false
      scene.scene.add(mesh)
      this.steam.push(mesh)
    }
  }

  // ---- what the scene asks ---------------------------------------------------------------------------

  /** The old paintings, for the layer every picture is sorted in. */
  extras(): Billboard[] { return this.ghosts }

  /** The pictures have been laid again: find the ones that are changing, and put them as they are. */
  dress(mesh: THREE.InstancedMesh | null) {
    this.mesh = mesh
    const bills = (mesh?.userData.bills ?? []) as Billboard[]
    for (const r of this.raised) r.at = bills.findIndex(b => b.piece === r.now && Math.abs(b.x - r.x) < 0.01 && Math.abs(b.z - r.z) < 0.01)
    this.write()
  }

  /** Write how much of each changing picture is there into the layer as it stands. */
  private write() {
    const mesh = this.mesh
    const attr = mesh?.geometry.getAttribute('aFade') as THREE.InstancedBufferAttribute | undefined
    if (!mesh || !attr) return
    const arr = attr.array as Float32Array
    const bills = mesh.userData.bills as Billboard[]
    for (const r of this.raised) if (r.at >= 0) arr[r.at * 2] = r.value
    for (const g of this.ghosts) { const i = bills.indexOf(g); if (i >= 0) arr[i * 2] = this.ghostValue }
    attr.needsUpdate = true
  }

  /** Whether a point of the map is where pictures are drawn and can be seen: out of the fog, at a
   *  zoom where a place is its buildings. */
  canShow(s: GameState, x: number, z: number): boolean {
    if (!this.scene.canDraw || !this.scene.drawnClose || this.scene.gestureActive) return false
    const t = s.world.tiles[Math.floor(z) * s.world.width + Math.floor(x)]
    return !!t && (!C.flags.fogOfWar || t.explored)
  }

  // ---- a building going up ------------------------------------------------------------------------------

  /** The finished building goes up in its frame's place (MOMENT-3). `before` and `after` are the
   *  pictures of one settlement as they stood and as they stand; the state has already changed and
   *  the layer already shows the new ones. The walls climb from the ground over the old painting,
   *  which stays behind them until the ridge is on and then goes; anything else new in the place
   *  goes up after it the same way. Null when nothing there changed. */
  raise(s: GameState, before: Billboard[], after: Billboard[]): MapAct | null {
    const same = (a: Billboard, b: Billboard) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.z - b.z) < 0.01
    const raised: Raised[] = []
    const ghosts: Billboard[] = []
    for (const b of after) {
      const was = before.find(a => same(a, b))
      if (was && was.piece === b.piece) continue
      raised.push({ x: b.x, z: b.z, now: b.piece, how: was ? 'rise' : 'appear', at: -1, value: 0, from: 0, to: 1 })
      // the old painting a hair behind the new, so the sort keeps it under
      if (was) ghosts.push({ ...was, z: was.z - 0.002, tag: undefined, fade: 1 })
    }
    if (!raised.length) return null
    const first = raised.find(r => r.how === 'rise') ?? raised[0]
    const B = M.built
    // what was being built goes up first, and anything else new in the place after it, one by one:
    // the first building finished is also the day the people move out of the lander
    const others = raised.filter(r => r !== first)
    first.from = B.riseFrom; first.to = B.riseTo
    others.forEach((r, i) => { r.from = B.othersFrom + (B.othersTo - B.othersLong - B.othersFrom) * (others.length > 1 ? i / (others.length - 1) : 0); r.to = r.from + B.othersLong })
    let begun = false
    const begin = () => {
      begun = true
      this.raised = raised
      this.ghosts = ghosts
      this.ghostValue = 1
      for (const r of raised) r.value = 1.001
      // once, so the old paintings stand among the others in their order
      this.scene.rebuild(s, 'dynamic')
    }
    return {
      draw: (k) => {
        if (!begun) begin()
        for (const r of raised) r.value = 1.001 + band(k, r.from, r.to) * 0.999
        this.ghostValue = 1 - band(k, B.goneFrom, B.goneTo)
        this.write()
      },
      end: () => {
        if (!begun) return
        for (const r of raised) r.value = 1
        this.ghostValue = 0
        this.write()
        if (this.raised === raised) { this.raised = []; this.ghosts = [] }
      },
    }
  }

  // ---- the lander that takes cargo ----------------------------------------------------------------------

  /** A lander on the water at a point, its shadow, and its steam: what both of the next two move. */
  private craft(x: number, z: number) {
    const sc = this.scene
    const sheet = sc.sheetManifests[1], sizes = sc.sheetManifests.map(m => m.size)
    const piece = sheet.pieces['lander'] ?? null
    // a freight lander is a smaller thing than the one that carried a settlement's people
    const make = () => piece ? buildBillboards([{ ...waterBillboard(piece, M.craft.scale, x, z, false, 1, new THREE.Color(1, 1, 1)), fade: 0 }], sc.light, sc.sheets, sizes) : null
    const shadow = make(), hull = make()
    if (shadow) { shadow.setColorAt(0, new THREE.Color(0, 0, 0)); shadow.instanceColor!.needsUpdate = true; shadow.renderOrder = -0.5; sc.scene.add(shadow) }
    if (hull) { hull.renderOrder = 0; sc.scene.add(hull) }
    const size = piece ? drawnSize(piece, M.craft.scale) : { width: 1, height: 0.5 }
    // where the steam comes off: the stacks, and the water at either end of the hot hull
    const from: [number, number][] = [
      [x + size.width * ARRIVAL.plume.stacks[0], z - size.height * ARRIVAL.plume.stacks[1]],
      [x - size.width * 0.3, z - size.height * 0.1], [x + size.width * 0.34, z - size.height * 0.1],
    ]
    this.steam.forEach((m, i) => m.scale.set(M.craft.cloud * (i === 1 ? -1 : 1), 1, M.craft.cloud))
    const fade = (m: THREE.InstancedMesh | null, v: number) => {
      const a = m?.geometry.getAttribute('aFade') as THREE.InstancedBufferAttribute | undefined
      if (a) { (a.array as Float32Array)[0] = v; a.needsUpdate = true }
    }
    /** Stand a picture `size` times as large about the point, moved by (dx, dz) tiles. */
    const place = (m: THREE.InstancedMesh | null, size: number, dx: number, dz: number, flat = 1) => {
      if (!m) return
      m.scale.set(size, 1, size * flat)
      m.position.set(x * (1 - size) + dx, 0, z * (1 - size * flat) + dz)
    }
    const sun = sc.light.uSunHoriz.value as THREE.Vector3
    return {
      /** `high` is how far off the water it is, nought to one. */
      set: (high: number, there: number, steam: number, clock: number, P: { grow: number; drift: number; shadowSlide: number; shadow: number }) => {
        place(hull, 1 + high * P.grow, 0, -high * P.drift)
        fade(hull, there)
        // the shadow lies on the water away from the sun, further off and fainter the higher it is
        place(shadow, 1 + high * P.grow * 0.35, -sun.x * high * P.shadowSlide, -sun.z * high * P.shadowSlide + 0.05, 0.55)
        fade(shadow, P.shadow * (1 - 0.7 * high) * Math.min(1, there * 3))
        this.steam.forEach((m, i) => {
          const u = (m.material as THREE.ShaderMaterial).uniforms
          m.visible = steam > 0.01
          // the steam stays on the water where it was made, and the stacks' goes a little way up with them
          m.position.set(from[i][0], 0, from[i][1] - (i === 0 ? high * P.drift * 0.4 : 0))
          u.uTime.value = clock + i * 1.3
          u.uSteam.value = steam * M.craft.steam * (i === 0 ? 1 : 0.8)
        })
      },
      shadowOnly: (v: number, high: number, P: { grow: number; shadowSlide: number; shadow: number }) => {
        place(shadow, 1 + high * P.grow * 0.35, -sun.x * high * P.shadowSlide, -sun.z * high * P.shadowSlide + 0.05, 0.55)
        fade(shadow, v * P.shadow * (1 - 0.7 * high))
      },
      drop: () => {
        for (const m of [shadow, hull]) if (m) { sc.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose() }
        for (const m of this.steam) m.visible = false
      },
    }
  }

  /** Cargo going up to the ship overhead (MOMENT-4): a lander stands off the shore, steams, and
   *  lifts toward the eye and out of the picture, its shadow sliding away from under it. */
  lift(x: number, z: number): MapAct {
    const P = M.cargoUp
    let c: ReturnType<MapMoments['craft']> | null = null
    return {
      draw: (k) => {
        if (!c) c = this.craft(x, z)
        const high = gather(band(k, P.liftFrom, P.goneTo))
        // it goes into its own steam, and when the steam thins there is only its shadow, leaving
        const there = band(k, 0, P.inTo) * (1 - band(k, P.goneFrom, P.goneTo))
        const steam = band(k, 0.03, P.liftFrom + 0.1) * (1 - band(k, P.goneTo - 0.05, 1))
        c.set(high, there, steam, k * P.ms / 1000 * 1.5, P)
        if (k > P.goneFrom) c.shadowOnly(1 - band(k, P.goneTo, 1), high, P)
      },
      end: () => { c?.drop(); c = null },
    }
  }

  /** A freight lander coming down for cargo, once the ship has gone (MOMENT-5): its shadow comes
   *  first, the lander down onto it, steam off the hot hull as it sits, and it thins away as the
   *  cargo is taken. */
  land(x: number, z: number): MapAct {
    const P = M.freight
    let c: ReturnType<MapMoments['craft']> | null = null
    return {
      draw: (k) => {
        if (!c) c = this.craft(x, z)
        const high = 1 - settle(band(k, P.downFrom, P.downTo))
        const away = 1 - band(k, P.awayFrom, 1)
        const there = band(k, P.downFrom, P.downFrom + (P.downTo - P.downFrom) * 0.4) * away
        // the hot hull meets the water, and the steam stands until the lander has been taken in hand
        const steam = band(k, P.downTo - 0.1, P.downTo + 0.06) * (1 - band(k, P.awayFrom + 0.04, 1))
        if (k < P.downFrom) c.shadowOnly(band(k, 0, P.shadowTo), 1, P)
        else c.set(high, there, steam, k * P.ms / 1000 * 1.5, P)
      },
      end: () => { c?.drop(); c = null },
    }
  }

  /** Where off a settlement's shore a lander lies: the middle of a tile of open water two or three
   *  tiles off, with water all round it and nothing afloat near it, the nearest such, the south
   *  first as the paintings' own water lies toward the viewer. The tiles only say roughly where the
   *  coast is, so the water is asked as it is drawn. Null for a place with no such water near it. */
  offshore(s: GameState, tile: number): [number, number] | null {
    const w = s.world.width, h = s.world.height
    const heightAt = this.scene.terrain?.heightAt
    if (!heightAt) return null
    const x0 = tile % w, z0 = Math.floor(tile / w)
    const wet = (x: number, z: number) => x >= 0 && z >= 0 && x < w && z < h && s.world.tiles[z * w + x].terrain === 'water' && heightAt(x + 0.5, z + 0.5) < 0
    let best: [number, number] | null = null, bestScore = Infinity
    for (let dz = -M.craft.off[1]; dz <= M.craft.off[1]; dz++) for (let dx = -M.craft.off[1]; dx <= M.craft.off[1]; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dz))
      if (d < M.craft.off[0]) continue
      const x = x0 + dx, z = z0 + dz
      let open = true
      for (let j = -1; j <= 1 && open; j++) for (let i = -1; i <= 1 && open; i++) open = wet(x + i, z + j)
      if (!open) continue
      if (C.flags.fogOfWar && !s.world.tiles[z * w + x].explored) continue
      if (s.units.some(u => Math.abs((u.tile % w) - x) <= 1 && Math.abs(Math.floor(u.tile / w) - z) <= 1)) continue
      const score = Math.hypot(dx, dz) - (dz > 0 ? 0.4 : 0)
      if (score < bestScore) { bestScore = score; best = [x + 0.5, z + 0.5] }
    }
    return best
  }

  /** Whether a place has the sea beside it. */
  coastal(s: GameState, tile: number): boolean {
    const w = s.world.width, h = s.world.height
    const x0 = tile % w, z0 = Math.floor(tile / w)
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = x0 + dx, z = z0 + dz
      if (x >= 0 && z >= 0 && x < w && z < h && s.world.tiles[z * w + x].terrain === 'water') return true
    }
    return false
  }

  // ---- somebody walking up from the shore -----------------------------------------------------------------

  /** Somebody new comes ashore and walks up to the place (MOMENT-6): from the water's side of it to
   *  its edge, at a walk, and in among the buildings. `shore` is where off the shore the lander
   *  lies, where one does. Null where the water is too near all round to walk up from, or too far:
   *  they are counted on the board at once. */
  walk(s: GameState, tile: number, shore: [number, number] | null): MapAct | null {
    const sc = this.scene
    if (!sc.terrain) return null
    const P = M.walk
    const w = s.world.width
    const cx = (tile % w) + 0.5, cz = Math.floor(tile / w) + 0.5
    const heightAt = sc.terrain.heightAt
    const dry = (x: number, z: number) => heightAt(x, z) > P.dry
    // The shore is seldom where the tiles say: the coast wanders inside them. So the ground itself
    // is asked: out from the place every way, to where the water begins. They come up the shore
    // that is a fair walk off, and of two as fair, the one on the side the lander lies
    const toward = shore ? Math.atan2(shore[1] - cz, shore[0] - cx) : Math.PI / 2
    let best: { a: number; r: number; score: number } | null = null
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      let r = P.to
      while (r < P.reach && dry(cx + Math.cos(a) * (r + 0.05), cz + Math.sin(a) * (r + 0.05))) r += 0.05
      // no water that way, or too near to be a walk
      if (r >= P.reach || r < P.least) continue
      const off = Math.abs(Math.atan2(Math.sin(a - toward), Math.cos(a - toward)))
      const score = Math.abs(r - P.from) + off * 0.12
      if (!best || score < best.score) best = { a, r, score }
    }
    if (!best) return null
    const ax = cx + Math.cos(best.a) * best.r, az = cz + Math.sin(best.a) * best.r
    const bx = cx + Math.cos(best.a) * P.to, bz = cz + Math.sin(best.a) * P.to
    const steps = Math.max(2, Math.round(Math.hypot(ax - bx, az - bz) * P.stepsATile))
    let mesh: THREE.InstancedMesh | null = null
    const fade = (v: number) => {
      const a = mesh?.geometry.getAttribute('aFade') as THREE.InstancedBufferAttribute | undefined
      if (a) { (a.array as Float32Array)[0] = v; a.needsUpdate = true }
    }
    return {
      draw: (k) => {
        if (!mesh) {
          const who = { kind: 'colonist' } as GameState['units'][number]
          mesh = buildGhost(who, ax, az, bx > ax, heightAt, sc.light, sc.sheetManifests[1], 1, sc.sheets, sc.sheetManifests.map(m => m.size))
          if (mesh) { mesh.renderOrder = -0.95; sc.scene.add(mesh) }
        }
        if (!mesh) return
        // an even pace with a short ease at either end, and the small rise and fall of a step
        const p = k < 0.12 ? (k * k) / 0.24 / 0.88 : k > 0.88 ? 1 - ((1 - k) * (1 - k)) / 0.24 / 0.88 : (k - 0.06) / 0.88
        const x = ax + (bx - ax) * p, z = az + (bz - az) * p
        mesh.position.set(x - ax, 0, z - az - Math.abs(Math.sin(p * steps * Math.PI)) * P.step)
        fade(band(k, 0, P.inTo) * (1 - band(k, P.outFrom, 1)))
      },
      end: () => {
        if (mesh) { sc.scene.remove(mesh); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh = null }
      },
    }
  }
}
