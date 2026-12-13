// Settlements on the map: painted buildings, and whose they are.
//
// Every settlement is drawn from paintings, in every era: the settlers' own for the player's and the
// other charters', the Crew's four for theirs. Build brief "diplomacy and conquest", section 5. The
// composition is in sprites.ts and the drawing in billboards.ts, which the scene shares with every
// other picture on the map so that they sort together. The kit of roofs and boxes this file used to
// build for the later eras, and the ochre boxes that stood for the Crew, are gone (DECISIONS.md 265).
//
// What is still built here is what says whose a place is, because owner colour is never a tint on a
// drawing (units.ts, top comment): a ring on the ground round the place, and a banner standing in
// front of it, drawn over the buildings so no roof hides it. A settlement of another charter differs
// from the player's by those two and by nothing else. A settlement of the Crew carries the ring in
// their own colour and flies no banner. Below the zoom where pictures are culled a settlement is one
// mark in owner colour, art brief section 10.

import * as THREE from 'three'
import type { GameState, Settlement, PredecessorSettlement } from '../sim/state'
import { crewPop } from '../sim/crew'
import { hexRgb, BUILD, SPRITE } from './look'
import { surfaceMaterial, type LightUniforms } from './shading'
import type { Occluder } from './shadow'
import { layOut, layOutCrew } from './sprites'
import type { Billboard } from './billboards'

interface Mark { x: number; z: number; sx: number; sy: number; sz: number; c: [number, number, number] }

export interface SettlementBuild {
  group: THREE.Group
  /** What says whose a settlement is when you can see it: the ring and the banner. The buildings are
   *  not here; they are the billboards below, which the scene draws in one layer with every other
   *  picture on the map so that they can be sorted together. */
  close: THREE.Group
  /** What a settlement is when you cannot: one mark in owner colour, art brief section 10. */
  far: THREE.Group
  billboards: Billboard[]
  occluders: Occluder[]
}

/** What the player knows of the other charters' places, for the fog: whether a settlement is drawn
 *  at all (once seen, it is), whether its tile is in sight now (if not, it is drawn as it was last
 *  seen), and whether a predecessor settlement has been found. Everything is known when nothing is
 *  passed, which is the fog off. */
export interface SettlementVisibility {
  known(st: Settlement): boolean
  inSight(tile: number): boolean
  predecessor(p: PredecessorSettlement): boolean
}

/** A unit square lying on the ground, its corner at the origin, facing up. */
function groundQuad(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  g.computeVertexNormals()
  return g
}

/** A flag lying on the ground in a unit square, its hoist along the left edge and a notch cut into
 *  its fly, facing up. */
function flagShape(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0.1, 0.72, 0, 0.5, 1, 0, 0.9, 0, 0, 1], 3))
  g.setIndex([0, 2, 1, 0, 4, 2, 4, 3, 2])
  g.computeVertexNormals()
  return g
}

/** `sheet` is the index the buildings' sheet is handed to buildBillboards at. */
export function buildSettlements(s: GameState, heightAt: (x: number, z: number) => number, light: LightUniforms, sheet: number, season: number, vis: SettlementVisibility | null = null): SettlementBuild {
  void season
  const w = s.world.width
  const group = new THREE.Group()
  const close = new THREE.Group()
  const far = new THREE.Group()
  group.add(close, far)
  // both tiers are built, and the zoom picks between them by visibility. Rebuilding on a zoom change
  // would put a build in the middle of a gesture, which is the one thing the renderer never does
  const marks: Mark[] = []
  const rings: { x: number; z: number; c: [number, number, number] }[] = []
  const banners: { x: number; z: number; c: [number, number, number] }[] = []
  const billboards: Billboard[] = []
  const occluders: Occluder[] = []

  const onLand = (x: number, z: number) => {
    const t = s.world.tiles[Math.floor(z) * w + Math.floor(x)]
    return !!t && t.terrain !== 'water'
  }
  /** What a painting casts: one group to a settlement, so its buildings shade together and not one
   *  on top of another. */
  const shade = (b: Billboard, group: number) => {
    occluders.push({ x: b.x, z: b.z, height: b.height * SPRITE.occluderHeightShare, radius: b.width * SPRITE.occluderWidthShare, group })
  }

  for (const real of s.settlements) {
    if (vis && !vis.known(real)) continue
    // another charter's settlement out of sight is drawn as it was last seen, art brief section 10a:
    // the people and the buildings it had then, not the ones it has now
    const remembered = vis && real.owner !== 0 && real.seen && !vis.inSight(real.tile)
    const st: Settlement = remembered ? { ...real, abstractPop: real.seen!.pop, buildings: real.seen!.buildings } : real
    const cx = (st.tile % w) + 0.5, cz = Math.floor(st.tile / w) + 0.5
    const pop = st.owner === 0 ? st.colonists.length : st.abstractPop
    for (const b of layOut(st, pop, cx, cz, heightAt, onLand, sheet, s.charters[st.owner]?.landing === st.tile)) {
      b.tag = { kind: 'settlement', id: st.id }
      billboards.push(b)
      shade(b, st.id + 1)
    }
    // whose it is: the ring under it and the banner before it, in the owner's colour. At overview
    // zoom the mark is the settlement
    const oc = hexRgb(s.charters[st.owner]?.colour ?? '#ffffff')
    // the ring lies on the ground, and only on the ground: the part of it that would lie on the
    // water is left out where the mesh is built, and the banner says whose a harbour town is
    rings.push({ x: cx, z: cz, c: oc })
    banners.push({ x: cx + BUILD.banner.at[0], z: cz + BUILD.banner.at[1], c: oc })
    marks.push({ x: cx, z: cz, sx: BUILD.mark.size, sy: BUILD.mark.height, sz: BUILD.mark.size, c: oc })
  }

  // the Crew's settlements, from their own four paintings: their ring, and no banner
  const crewColour = hexRgb(BUILD.predecessorRing)
  for (const p of s.predecessors) {
    // one that was taken, or joined, is a settlement of the player's now, and drawn as one
    if (p.gone) continue
    if (vis && !vis.predecessor(p)) continue
    const cx = (p.tile % w) + 0.5, cz = Math.floor(p.tile / w) + 0.5
    for (const b of layOutCrew(p, crewPop(p), cx, cz, heightAt, onLand, sheet)) {
      billboards.push(b)
      shade(b, -(p.id + 1))
    }
    rings.push({ x: cx, z: cz, c: crewColour })
    marks.push({ x: cx, z: cz, sx: BUILD.mark.crewSize, sy: BUILD.mark.height, sz: BUILD.mark.crewSize, c: crewColour })
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color()

  // ---- the rings: on the ground, under every picture ------------------------------------------------
  if (rings.length) {
    const r = BUILD.ring
    // one mesh of every ring, a segment at a time, and only the segments that lie over dry ground:
    // a town on the shore keeps the part of its ring that is on the land, and nothing of it is
    // drawn out over the water, where an arc read as a stray mark (DECISIONS.md 274)
    const position: number[] = [], normal: number[] = [], colour: number[] = [], index: number[] = []
    const n = r.segments
    const mid = (r.inner + r.outer) / 2
    for (const ring of rings) {
      // over the highest ground it crosses, so a slope does not swallow half of it
      let top = Math.max(0, heightAt(ring.x, ring.z))
      const dry: boolean[] = []
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2
        top = Math.max(top, heightAt(ring.x + Math.cos(a) * r.outer, ring.z + Math.sin(a) * r.outer))
        dry.push(heightAt(ring.x + Math.cos(a) * mid, ring.z + Math.sin(a) * mid) > SPRITE.dryAbove && onLand(ring.x + Math.cos(a) * mid, ring.z + Math.sin(a) * mid))
      }
      const y = top + r.lift
      for (let k = 0; k < n; k++) {
        if (!dry[k] || !dry[(k + 1) % n]) continue
        const at = position.length / 3
        for (const j of [k, k + 1]) {
          const a = (j / n) * Math.PI * 2
          for (const rad of [r.inner, r.outer]) {
            position.push(ring.x + Math.cos(a) * rad, y, ring.z + Math.sin(a) * rad)
            normal.push(0, 1, 0)
            colour.push(ring.c[0] * r.strength, ring.c[1] * r.strength, ring.c[2] * r.strength)
          }
        }
        index.push(at, at + 2, at + 1, at + 1, at + 2, at + 3)
      }
    }
    if (index.length) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
      geo.setIndex(index)
      // lit where it lies, and never by the offset a standing thing reads its light at (units.ts)
      const mat = surfaceMaterial(light, 1, true, 0xffffff, r.opacity)
      mat.depthWrite = false
      mat.side = THREE.DoubleSide
      mat.uniforms.uSunLift = { value: 0 }
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false
      mesh.renderOrder = -2
      close.add(mesh)
    }
  }

  // ---- the banners: over the pictures, so they are drawn after them and do not test depth -------------
  if (banners.length) {
    const b = BUILD.banner
    const layer = (geo: THREE.BufferGeometry, order: number, each: (i: number) => void) => {
      const mat = surfaceMaterial(light, 1, false, 0xffffff, 0.999)
      mat.depthTest = false
      mat.depthWrite = false
      mat.side = THREE.DoubleSide
      mat.uniforms.uSunLift = { value: 0 }
      const mesh = new THREE.InstancedMesh(geo, mat, banners.length)
      for (let i = 0; i < banners.length; i++) { each(i); mesh.setMatrixAt(i, m); mesh.setColorAt(i, col) }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.frustumCulled = false
      mesh.renderOrder = order
      close.add(mesh)
    }
    const pole = hexRgb(b.poleColour), edge = hexRgb(b.edgeColour)
    const y = (i: number) => Math.max(0, heightAt(banners[i].x, banners[i].z)) + SPRITE.lift
    q.identity()
    // the pole, from its foot up the screen
    layer(groundQuad(), -0.98, (i) => {
      pv.set(banners[i].x - b.poleWidth / 2, y(i), banners[i].z - b.pole)
      sc.set(b.poleWidth, 1, b.pole)
      m.compose(pv, q, sc); col.setRGB(pole[0], pole[1], pole[2])
    })
    // the flag's dark edge, then the flag in the owner's colour, flying from the pole's head
    layer(flagShape(), -0.97, (i) => {
      pv.set(banners[i].x - b.edge, y(i), banners[i].z - b.pole - b.edge)
      sc.set(b.flag[0] + b.edge * 2.4, 1, b.flag[1] + b.edge * 2)
      m.compose(pv, q, sc); col.setRGB(edge[0], edge[1], edge[2])
    })
    layer(flagShape(), -0.96, (i) => {
      pv.set(banners[i].x, y(i), banners[i].z - b.pole)
      sc.set(b.flag[0], 1, b.flag[1])
      m.compose(pv, q, sc); col.setRGB(banners[i].c[0], banners[i].c[1], banners[i].c[2])
    })
  }

  // ---- the marks, for the overview ----------------------------------------------------------------------
  if (marks.length) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), surfaceMaterial(light, 1), marks.length)
    marks.forEach((r, i) => {
      pv.set(r.x, Math.max(0, heightAt(r.x, r.z)) + r.sy / 2, r.z)
      q.identity(); sc.set(r.sx, r.sy, r.sz)
      mesh.setMatrixAt(i, m.compose(pv, q, sc))
      mesh.setColorAt(i, col.setRGB(r.c[0], r.c[1], r.c[2]))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.frustumCulled = false
    far.add(mesh)
  }

  return { group, close, far, billboards, occluders }
}
