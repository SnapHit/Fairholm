import { describe, it, expect } from 'vitest'
import { BUILDING_LINES, type Settlement } from '../src/sim/state'
import { C } from '../src/sim/constants'
import { createGame, applyAction } from '../src/sim/actions'
import { policyTurn } from '../src/sim/policy'
import { completeBuilding } from '../src/sim/settlement'
import { BUILDINGS_ATLAS, BUILDING_PICTURES } from '../src/render/buildings-atlas'
import { LINE_PIECES, linePiece, piecesFor, pieceCount, wharfPiece, dwellingFor, layOut, FRAME_PIECE, LANDER_PIECE } from '../src/render/sprites'

// The paintings of buildings, build brief "diplomacy and conquest" section 5: every building line
// has its own painting at every tier, on the map's sheet and as a picture for the street, and a
// settlement is composed from them the same way every time.

function home(): { st: Settlement; s: ReturnType<typeof createGame> } {
  const s = createGame('paintings', { size: 'small', shape: 'continent', difficulty: 'standard', firstGame: false }, 1)
  for (let k = 0; k < 40 && !s.settlements.some(x => x.owner === 0); k++) { policyTurn(s, 'competent'); applyAction(s, { t: 'endTurn' }) }
  const st = s.settlements.find(x => x.owner === 0)!
  st.conditions['built'] = s.turn
  return { st, s }
}

describe('the paintings of buildings', () => {
  it('has a painting for every line at every tier, on the map and for the street', () => {
    for (const line of BUILDING_LINES) {
      for (let tier = 1; tier <= C.buildings.lines[line].tiers; tier++) {
        const name = linePiece(line, tier)
        expect(BUILDINGS_ATLAS.pieces[name], `${line} tier ${tier} on the map's sheet`).toBeTruthy()
        expect(BUILDING_PICTURES[name], `${line} tier ${tier} for the street`).toBeTruthy()
      }
      expect(LINE_PIECES[line].length).toBe(3)
    }
    for (const name of [FRAME_PIECE, LANDER_PIECE]) { expect(BUILDINGS_ATLAS.pieces[name]).toBeTruthy(); expect(BUILDING_PICTURES[name]).toBeTruthy() }
    for (const name of ['cabin', 'bunkhouse', 'house', 'townhouse', 'crew-hall', 'crew-house', 'crew-frames', 'crew-wall']) expect(BUILDINGS_ATLAS.pieces[name], name).toBeTruthy()
  })

  it('draws the tiers the table gives', () => {
    expect(linePiece('carpenter', 2)).toBe('sawmill')
    expect(linePiece('smelter', 3)).toBe('ironworks')
    expect(linePiece('linenWorks', 2)).toBe('linen')
    expect(linePiece('linenWorks', 3)).toBe('mill')
    expect(linePiece('storage', 3)).toBe('warehouse')
    expect(linePiece('wharf', 3)).toBe('shipyard')
    expect(linePiece('works', 3)).toBe('palisade')
  })

  it('gives a dwelling by size and era', () => {
    expect(dwellingFor(2, 0)).toBe('cabin')
    expect(dwellingFor(9, 0)).toBe('bunkhouse')
    expect(dwellingFor(9, 1)).toBe('house')
    expect(dwellingFor(3, 2)).toBe('townhouse')
  })

  it('shows a dwelling first, the palisade once there are works, at most four, and the wharf apart', () => {
    const { st } = home()
    st.buildings.works = 0
    const early = piecesFor(st, 2)
    expect(early[0]).toBe('cabin')
    expect(early).not.toContain('palisade')
    Object.assign(st.buildings, { works: 1, smelter: 3, linenWorks: 3, carpenter: 2, wharf: 2 })
    const late = piecesFor(st, 14).slice(0, pieceCount(14))
    expect(late.length).toBe(4)
    expect(late[0]).toBe('townhouse')
    expect(late[1]).toBe('palisade')
    expect(late).toContain('ironworks')
    expect(late).not.toContain('wharf')
    expect(wharfPiece(st, 14)).toBe('wharf')
    st.buildings.wharf = 3
    expect(wharfPiece(st, 14)).toBe('shipyard')
  })

  it('lays a settlement out the same way every time, and moves nothing when something is built', () => {
    const { st } = home()
    const flat = () => 0.2, land = () => true
    Object.assign(st.buildings, { works: 0, wharf: 0, smelter: 1 })
    st.building = null
    const a = layOut(st, 8, 10.5, 10.5, flat, land, 0)
    const b = layOut(st, 8, 10.5, 10.5, flat, land, 0)
    expect(b.map(p => [p.piece.x, p.x, p.z])).toEqual(a.map(p => [p.piece.x, p.x, p.z]))
    const dwelling = a.find(p => p.piece === BUILDINGS_ATLAS.pieces.bunkhouse)!
    st.buildings.works = 1
    const c = layOut(st, 8, 10.5, 10.5, flat, land, 0)
    const again = c.find(p => p.piece === BUILDINGS_ATLAS.pieces.bunkhouse)!
    expect([again.x, again.z]).toEqual([dwelling.x, dwelling.z])
    expect(c.some(p => p.piece === BUILDINGS_ATLAS.pieces.palisade)).toBe(true)
  })

  // 341: what is going up has its place before it stands, so the finished one goes up in it
  it('stands the frame where the finished building will stand, and moves nothing when it is finished', () => {
    const { st } = home()
    const flat = () => 0.2, land = () => true
    Object.assign(st.buildings, { works: 0, wharf: 0, storage: 1, smelter: 0 })
    st.building = { id: { line: 'smelter', tier: 1 }, frame: 0, tooling: 0 } as Settlement['building']
    const during = layOut(st, 8, 10.5, 10.5, flat, land, 0)
    const frame = during.find(p => p.piece === BUILDINGS_ATLAS.pieces[FRAME_PIECE])!
    expect(frame).toBeTruthy()
    st.buildings.smelter = 1
    st.building = null
    const after = layOut(st, 8, 10.5, 10.5, flat, land, 0)
    const smelter = after.find(p => p.piece === BUILDINGS_ATLAS.pieces.smelter)!
    expect([smelter.x, smelter.z]).toEqual([frame.x, frame.z])
    // and everything else is where it was
    for (const b of after) if (b !== smelter) expect(during.some(d => d.piece === b.piece && d.x === b.x && d.z === b.z)).toBe(true)
    expect(after.length).toBe(during.length)
  })

  it('keeps the old painting, in the new one\'s place, while a building is raised a tier', () => {
    const { st } = home()
    const flat = () => 0.2, land = () => true
    Object.assign(st.buildings, { works: 0, wharf: 0, storage: 1, smelter: 0, carpenter: 1 })
    st.building = { id: { line: 'carpenter', tier: 2 }, frame: 0, tooling: 0 } as Settlement['building']
    const during = layOut(st, 8, 10.5, 10.5, flat, land, 0)
    const shop = during.find(p => p.piece === BUILDINGS_ATLAS.pieces.carpenter)!
    expect(shop).toBeTruthy()
    expect(during.some(p => p.piece === BUILDINGS_ATLAS.pieces[FRAME_PIECE])).toBe(false)
    st.buildings.carpenter = 2
    st.building = null
    const mill = layOut(st, 8, 10.5, 10.5, flat, land, 0).find(p => p.piece === BUILDINGS_ATLAS.pieces.sawmill)!
    expect([mill.x, mill.z]).toEqual([shop.x, shop.z])
  })

  // the first building of a first settlement on hemp or flax was never drawn, nor its frame: the workshop
  // the ground had given it came before a granary in the order, and three are drawn for five people
  it('always draws what is going up and what was finished last, and what the ground gave after what was built', () => {
    const { st } = home()
    const flat = () => 0.2, land = () => true
    for (const line of BUILDING_LINES) st.buildings[line] = line === 'carpenter' || line === 'meeting' || line === 'ropeWorks' ? 1 : 0
    st.given = 'ropeWorks'
    st.orders.purpose = 'hemp'
    delete st.conditions['built']
    st.building = { id: { line: 'storage', tier: 1 }, frame: 0, tooling: 0 } as Settlement['building']
    expect(piecesFor(st, 5, true)).toEqual([LANDER_PIECE, FRAME_PIECE])
    const at = (list: ReturnType<typeof layOut>, name: string) => { const b = list.find(p => p.piece === BUILDINGS_ATLAS.pieces[name]); return b ? [b.x, b.z] : null }
    const frame = at(layOut(st, 5, 10.5, 10.5, flat, land, 0, true), FRAME_PIECE)
    completeBuilding({ settlements: [st], turn: 4 } as never, st, { line: 'storage', tier: 1 }, { log: () => {} } as never)
    expect(at(layOut(st, 5, 10.5, 10.5, flat, land, 0, true), 'granary')).toEqual(frame)
    // and one with more made things standing than there are places still shows what it is putting up
    Object.assign(st.buildings, { linenWorks: 1, dyeWorks: 1, still: 1 })
    for (const pop of [1, 3, 8]) {
      st.building = { id: { line: 'school', tier: 1 }, frame: 0, tooling: 0 } as Settlement['building']
      const going = at(layOut(st, pop, 10.5, 10.5, flat, land, 0), FRAME_PIECE)
      expect(going, `${pop} people`).not.toBeNull()
      st.building = null
      st.buildings.school = 1; st.lastBuilt = 'school'
      expect(at(layOut(st, pop, 10.5, 10.5, flat, land, 0), 'school'), `${pop} people`).toEqual(going)
      st.buildings.school = 0; st.lastBuilt = 'storage'
    }
  })

  it('stands a palisade going up as its frame, where the palisade will stand', () => {
    const { st } = home()
    const flat = () => 0.2, land = () => true
    for (const line of BUILDING_LINES) st.buildings[line] = line === 'carpenter' || line === 'meeting' ? 1 : 0
    st.building = { id: { line: 'works', tier: 1 }, frame: 0, tooling: 0 } as Settlement['building']
    const going = layOut(st, 4, 10.5, 10.5, flat, land, 0).find(p => p.piece === BUILDINGS_ATLAS.pieces[FRAME_PIECE])!
    expect(going).toBeTruthy()
    st.building = null
    st.buildings.works = 1
    const wall = layOut(st, 4, 10.5, 10.5, flat, land, 0).find(p => p.piece === BUILDINGS_ATLAS.pieces.palisade)!
    expect([wall.x, wall.z]).toEqual([going.x, going.z])
  })

  it('draws a first settlement as its lander and its first frame, each where it stays', () => {
    const { st, s } = home()
    const flat = () => 0.2, land = () => true
    delete st.conditions['built']
    for (const line of BUILDING_LINES) st.buildings[line] = line === 'carpenter' || line === 'meeting' ? 1 : 0
    st.orders.purpose = 'ask'
    st.building = { id: { line: 'storage', tier: 1 }, frame: 0, tooling: 0 } as Settlement['building']
    const landing = s.charters[0].landing === st.tile
    expect(landing).toBe(true)
    expect(piecesFor(st, 5, true)).toEqual([LANDER_PIECE, FRAME_PIECE])
    const during = layOut(st, 5, 10.5, 10.5, flat, land, 0, true)
    expect(during.length).toBe(2)
    st.buildings.storage = 1
    st.building = null
    st.conditions['built'] = 3
    const after = layOut(st, 5, 10.5, 10.5, flat, land, 0, true)
    for (const [was, now] of [[LANDER_PIECE, LANDER_PIECE], [FRAME_PIECE, 'granary']]) {
      const a = during.find(p => p.piece === BUILDINGS_ATLAS.pieces[was])!, b = after.find(p => p.piece === BUILDINGS_ATLAS.pieces[now])!
      expect([b.x, b.z]).toEqual([a.x, a.z])
    }
  })
})
