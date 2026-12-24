// Things seen happening on the map: a building going up in its frame's place, the lander that takes
// cargo up to the ship or comes down for it, and somebody walking up from the shore. Build brief "the
// first forty turns", section 8. 340 to 345 in DECISIONS.md.
//
// This file draws and knows nothing of time or of the game's rules. Each moment is handed to
// src/ui/moments.ts as a pair, `draw(k)` with k from nought to one and `end()`, and that file says
// when: which moments a turn brought, in what order, how long each is, and that a touch ends them.
// `end` always leaves the map exactly as the state has it, whether or not `draw` was ever called.
//
// What it costs, since this is for a phone:
//
// - **No shader program is compiled while one plays.** The pictures are the billboards' own program
//   (billboards.ts). The lander's cloud of steam is the one program this file adds: the first
//   lander's plume is a thin line of puffs off a stack, and a hull meeting the water wants a cloud
//   with a lit side and a shaded one. Its mesh is made here once, when this file arrives after
//   the first frame, compiled then, at rest, and kept for good: never in play
// - **Nothing is rebuilt while one plays.** A building going up asks for the pictures to be laid once
//   as it begins, so that its old painting can stand among the others in their order, and from then
//   on a frame writes a handful of numbers into attributes that already exist
// - **A frame of a moment is the map's own draw and at most three small draw calls more**: the
//   lander, its shadow and its cloud, which is some thirty soft quads in one call
//
// Every number comes from C.feel.moments.

import * as THREE from 'three'
import { C } from '../sim/constants'
import type { GameState } from '../sim/state'
import type { Scene } from './scene'
import type { Billboard } from './billboards'
import { waterBillboard, drawnSize } from './units'
import { buildBillboards, quadGeometry } from './billboards'
import { UNIT_SPRITE, LIGHT, hexRgb } from './look'

const M = C.feel.moments

/** One moment, as the part that draws it: `draw` with how far through it is, nought to one, and
 *  `end`, which leaves the map as the state has it. */
export interface MapAct { draw(k: number): void; end(): void }

// The cloud: soft round puffs that billow out from the hull every way, quick at first and then
// slowly, growing as they go and drifting a little on the wind, each lit on the sun's side and
// shaded on the other so that the whole has a body. One draw call.
const CLOUD_VS = /* glsl */ `
attribute vec4 aSeed;
uniform float uGrow;
uniform vec2 uReach;
uniform vec2 uWind;
uniform float uSize;
varying vec2 vLocal;
varying float vThere;
void main() {
  // each puff sets out a little after the last, so the cloud builds and is never all there at once
  float g = clamp((uGrow - aSeed.z) / (1.0 - aSeed.z), 0.0, 1.0);
  float out1 = 1.0 - pow(1.0 - g, 3.0);
  vec2 c = vec2(cos(aSeed.x), sin(aSeed.x)) * uReach * aSeed.y * out1 + uWind * g;
  float size = uSize * aSeed.w * mix(0.3, 1.0, sqrt(g));
  vLocal = uv - 0.5;
  vThere = smoothstep(0.0, 0.1, g) * (1.0 - 0.3 * g);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(c.x + vLocal.x * size, 0.0, c.y - vLocal.y * size, 1.0);
}
`
const CLOUD_FS = /* glsl */ `
precision highp float;
uniform float uThick;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec2 uSun;
varying vec2 vLocal;
varying float vThere;
void main() {
  float d = length(vLocal) * 2.0;
  float a = smoothstep(1.0, 0.3, d) * vThere * uThick;
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(uShade, uLit, smoothstep(-0.75, 0.45, dot(vLocal * 2.0, uSun))), a);
}
`

const clamp01 = (t: number) => Math.max(0, Math.min(1, t))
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
  /** The lander's cloud of steam, kept for good. */
  private cloud: THREE.Mesh

  constructor(private scene: Scene) {
    const S = M.craft.steam
    const geo = new THREE.InstancedBufferGeometry().copy(quadGeometry() as THREE.InstancedBufferGeometry)
    geo.instanceCount = S.puffs
    const seed = new Float32Array(S.puffs * 4)
    const frac = (v: number) => v - Math.floor(v)
    for (let i = 0; i < S.puffs; i++) {
      // laid out evenly over a disc by the golden angle, the near ones first so the far lie over them
      seed[i * 4] = i * 2.39996
      seed[i * 4 + 1] = Math.sqrt((i + 0.5) / S.puffs)
      seed[i * 4 + 2] = frac(i * 0.381966) * S.stagger
      seed[i * 4 + 3] = 0.62 + 0.38 * frac(i * 0.618034)
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4))
    const material = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS,
      uniforms: {
        uGrow: { value: 0 }, uThick: { value: 0 }, uSize: { value: S.puff },
        uReach: { value: new THREE.Vector2(S.reach[0], S.reach[1]) }, uWind: { value: new THREE.Vector2(S.wind[0], S.wind[1]) },
        uLit: { value: new THREE.Color(...hexRgb(S.lit)) }, uShade: { value: new THREE.Color(...hexRgb(S.shade)) }, uSun: { value: new THREE.Vector2(-0.6, 0.6) },
      },
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    })
    this.cloud = new THREE.Mesh(geo, material)
    this.cloud.frustumCulled = false
    this.cloud.renderOrder = 1
    this.cloud.visible = false
    scene.scene.add(this.cloud)
  }

  // ---- what the scene asks ---------------------------------------------------------------------------

  /** Compile what this file adds, at rest: the scene was warmed before this was sent for. */
  warm() {
    if (this.scene.canDraw) this.scene.renderer.compile(this.scene.scene, this.scene.cam.camera)
  }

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

  /** The finished building goes up in its frame's place (decision 342). `before` and `after` are the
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

  /** A lander at a point on the water, its shadow, and its steam: what both of the next two move.
   *  The lander is never see-through (decision 343): it is there or it is not, and it comes and goes
   *  behind its own steam or past the top of the picture. */
  private craft(x: number, z: number) {
    const sc = this.scene
    const sheet = sc.sheetManifests[1], sizes = sc.sheetManifests.map(m => m.size)
    const piece = sheet.pieces['lander'] ?? null
    // a freight lander is a smaller thing than the one that carried a settlement's people
    const make = () => piece ? buildBillboards([{ ...waterBillboard(piece, M.craft.scale, x, z, false, 1, new THREE.Color(1, 1, 1)), fade: 0, bob: 0 }], sc.light, sc.sheets, sizes) : null
    const shadow = make(), hull = make()
    if (shadow) { shadow.setColorAt(0, new THREE.Color(0, 0, 0)); shadow.instanceColor!.needsUpdate = true; shadow.renderOrder = -0.5; sc.scene.add(shadow) }
    if (hull) { hull.renderOrder = 0; sc.scene.add(hull) }
    const size = piece ? drawnSize(piece, M.craft.scale) : { width: 1, height: 0.5 }
    // the cloud billows from the middle of the hull, where it meets the water
    const cz = z - size.height * 0.1
    this.cloud.position.set(x + size.width * 0.06, 0.06, cz)
    const cu = (this.cloud.material as THREE.ShaderMaterial).uniforms
    const sunAt = sc.light.uSunHoriz.value as THREE.Vector3
    ;(cu.uSun.value as THREE.Vector2).set(sunAt.x, -sunAt.z)
    const fade = (m: THREE.InstancedMesh | null, v: number) => {
      const a = m?.geometry.getAttribute('aFade') as THREE.InstancedBufferAttribute | undefined
      if (a && (a.array as Float32Array)[0] !== v) { (a.array as Float32Array)[0] = v; a.needsUpdate = true }
    }
    /** Stand a picture `size` times as large about the point, moved by (dx, dz) tiles. */
    const place = (m: THREE.InstancedMesh | null, size: number, dx: number, dz: number, flat = 1) => {
      if (!m) return
      m.scale.set(size, 1, size * flat)
      m.position.set(x * (1 - size) + dx, 0, z * (1 - size * flat) + dz)
    }
    const sun = sc.light.uSunHoriz.value as THREE.Vector3
    // how far up the screen takes it clean out of the top of the picture, in tiles
    const out = (sc.cam.worldToScreen(x, z)[1] + size.height * (1 + M.craft.grow) * sc.cam.view.zoom) / sc.cam.view.zoom + 0.3
    return {
      /** The lander `high` off the water, nought on it and one gone past the top of the picture;
       *  `there` is whether it is drawn at all. Its shadow slides off from under it and goes faint. */
      hull: (high: number, there: boolean) => {
        // on the water it lies in its steam, and off it, over it
        if (hull) hull.renderOrder = high > 0.01 ? 2 : 0
        place(hull, 1 + Math.min(1, high * 2.5) * M.craft.grow, 0, -high * out)
        fade(hull, there ? 1 : 0)
        const far = Math.min(1, high * 1.4)
        place(shadow, 1 + far * 0.3, -sun.x * far * M.craft.shadowSlide, -sun.z * far * M.craft.shadowSlide + 0.05, 0.55)
        fade(shadow, there || high > 0 ? M.craft.shadow * (1 - 0.4 * far) * (1 - band(high, 0.6, 1)) : 0)
      },
      /** The shadow alone, before the lander is in the picture: `v` of it there, `far` from its place. */
      shadow: (v: number, far: number) => {
        place(shadow, 1 + far * 0.3, -sun.x * far * M.craft.shadowSlide, -sun.z * far * M.craft.shadowSlide + 0.05, 0.55)
        fade(shadow, v * M.craft.shadow * (1 - 0.4 * far))
      },
      /** The cloud: how thick, how far it has billowed out, nought to one, and how far toward the
       *  eye of the hull's middle it lies, in tiles: over the hull, or down at its waterline. */
      steam: (thick: number, grown: number, low: number) => {
        this.cloud.visible = thick > 0.01
        this.cloud.position.z = cz + low
        cu.uGrow.value = grown
        cu.uThick.value = thick * M.craft.steam.thick
      },
      drop: () => {
        for (const m of [shadow, hull]) if (m) { sc.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose() }
        this.cloud.visible = false
      },
    }
  }

  /** Cargo going up to the ship overhead (decision 343): steam breaks on the water off the shore and a
   *  lander is in it; the steam builds to a cloud round it; it lifts out of the cloud, faster and
   *  faster, up the screen and out past the top, its shadow sliding off and going faint; and the
   *  cloud stays a moment on the water and thins. */
  lift(x: number, z: number): MapAct {
    const P = M.cargoUp
    let c: ReturnType<MapMoments['craft']> | null = null
    return {
      draw: (k) => {
        if (!c) c = this.craft(x, z)
        const high = gather(band(k, P.liftFrom, P.outBy))
        // it is on the water from the moment the first steam hides where it came from
        c.hull(high, k >= P.thereFrom && k < P.outBy)
        // the first puff is over where the lander comes to be, and the cloud then settles round its waterline
        c.steam(band(k, 0, P.cloudBy) * (1 - band(k, P.thinFrom, 1)), Math.sqrt(Math.min(1, k / P.grownBy)), P.steamLow * band(k, P.thereFrom, P.liftFrom))
      },
      end: () => { c?.drop(); c = null },
    }
  }

  /** A freight lander coming down for cargo, once the ship has gone (decision 344): its shadow first,
   *  sliding in over the water; the lander from above the top of the picture, down onto its shadow,
   *  slower and slower; a burst of steam as the hot hull meets the water; and it goes behind that
   *  steam, which thins over empty water. */
  land(x: number, z: number): MapAct {
    const P = M.freight
    let c: ReturnType<MapMoments['craft']> | null = null
    return {
      draw: (k) => {
        if (!c) c = this.craft(x, z)
        const high = 1 - settle(band(k, P.downFrom, P.downTo))
        if (k < P.downFrom) c.shadow(band(k, 0, P.downFrom), 1)
        else c.hull(high, k < P.goneAt)
        // nothing until the hull is nearly on the water; then all at once, and slowly away
        const from = P.downTo - 0.05
        c.steam(band(k, from, from + 0.06) * (1 - band(k, P.thinFrom, 1)), clamp01((k - from) / (P.grownBy - from)), P.steamLow * (1 - band(k, P.downTo + 0.1, P.goneAt)))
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

  /** Somebody new comes ashore and walks up to the place (decision 345): a tile and more over open
   *  ground, from the water's edge where there is one a fair walk off, to the edge of the place,
   *  and in among the buildings. Never across the front of a building or under the place's name:
   *  `boxes` are the place's pictures as they lie on the ground. `shore` is where off the shore the
   *  lander lies, where one does. `where` says where they are, for the name that goes with them.
   *  Null where no open way a walk long leads to the place: they are counted on the board at once. */
  walk(s: GameState, tile: number, shore: [number, number] | null, boxes: [number, number, number, number][]): (MapAct & { where(): [number, number] }) | null {
    const sc = this.scene
    if (!sc.terrain) return null
    const P = M.walk
    const w = s.world.width, h = s.world.height
    const cx = (tile % w) + 0.5, cz = Math.floor(tile / w) + 0.5
    const heightAt = sc.terrain.heightAt
    const dry = (x: number, z: number) => x >= 0 && z >= 0 && x < w && z < h && heightAt(x, z) > P.dry
    const wooded = (x: number, z: number) => s.world.tiles[Math.floor(z) * w + Math.floor(x)]?.forest != null && Math.hypot(x - cx, z - cz) > 0.75
    // the place's name hangs under it, and nobody walks behind a board
    const covered = (x: number, z: number) => boxes.some(b => x > b[0] && x < b[2] && z > b[1] && z < b[3])
      || (Math.abs(x - cx) < 0.7 && z > cz + 0.3 && z < cz + 0.85)
    // The shore is seldom where the tiles say: the coast wanders inside them. So the ground itself
    // is asked, out from the place every way: how far it is dry, whether the water ends it, and
    // what stands in the way
    const toward = shore ? Math.atan2(shore[1] - cz, shore[0] - cx) : Math.PI / 2
    let best: { a: number; r: number; end: number; score: number } | null = null
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2
      const ux = Math.cos(a), uz = Math.sin(a)
      let r = P.to
      while (r < P.far && dry(cx + ux * (r + 0.05), cz + uz * (r + 0.05))) r += 0.05
      const fromWater = r < P.far
      // they stop where the place begins: at the first of its buildings on the way in, or its name
      let end = P.to
      for (let q = r; q > P.to; q -= 0.05) if (covered(cx + ux * q, cz + uz * q)) { end = q + P.clear; break }
      const long = r - end
      if (long < P.least) continue
      let trees = 0
      for (let q = end; q <= r; q += 0.1) if (wooded(cx + ux * q, cz + uz * q)) trees++
      const off = Math.abs(Math.atan2(Math.sin(a - toward), Math.cos(a - toward)))
      // out of the water before anything, then a long open way, then the lander's side
      const score = trees * 0.5 + (fromWater ? 0 : 1.2) + Math.max(0, P.from - long) * 1.5 + off * 0.1
      if (!best || score < best.score) best = { a, r, end, score }
    }
    if (!best) return null
    const ax = cx + Math.cos(best.a) * best.r, az = cz + Math.sin(best.a) * best.r
    const bx = cx + Math.cos(best.a) * best.end, bz = cz + Math.sin(best.a) * best.end
    const steps = Math.max(2, Math.round(Math.hypot(ax - bx, az - bz) * P.stepsATile))
    let mesh: THREE.InstancedMesh | null = null
    let at: [number, number] = [ax, az]
    const fade = (v: number) => {
      const a = mesh?.geometry.getAttribute('aFade') as THREE.InstancedBufferAttribute | undefined
      if (a && (a.array as Float32Array)[0] !== v) { (a.array as Float32Array)[0] = v; a.needsUpdate = true }
    }
    return {
      where: () => at,
      draw: (k) => {
        if (!mesh) {
          const sheet = sc.sheetManifests[1]
          const piece = sheet.pieces['colonist']
          if (!piece) return
          // a little larger than those who stand about the map: this one is being looked at
          const { width, height } = drawnSize(piece, P.figure)
          mesh = buildBillboards([{
            sheet: 1, piece, x: ax, z: az, y: heightAt(ax, az), width, height, lift: UNIT_SPRITE.lift, tint: new THREE.Color(1, 1, 1),
            exposure: UNIT_SPRITE.exposure, sunSide: UNIT_SPRITE.sunSide, probeHeight: Math.min(height, LIGHT.propShadowHeightMax),
            flip: false, desaturate: 0, tilt: 0, cut: 0, bob: 0, fade: 0,
          }], sc.light, sc.sheets, sc.sheetManifests.map(m => m.size))
          if (mesh) { mesh.renderOrder = -0.95; sc.scene.add(mesh) }
        }
        if (!mesh) return
        // an even pace with a short ease at either end, and the small rise and fall of a step
        const p = k < 0.1 ? (k * k) / 0.2 / 0.9 : k > 0.9 ? 1 - ((1 - k) * (1 - k)) / 0.2 / 0.9 : (k - 0.05) / 0.9
        at = [ax + (bx - ax) * p, az + (bz - az) * p]
        mesh.position.set(at[0] - ax, 0, at[1] - az - Math.abs(Math.sin(p * steps * Math.PI)) * P.step)
        // they come up out of the water's edge and go in among the buildings: a few steps each, whole between
        fade(band(k, 0, P.inTo) * (1 - band(k, P.outFrom, 1)))
      },
      end: () => {
        if (mesh) { sc.scene.remove(mesh); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh = null }
      },
    }
  }
}
