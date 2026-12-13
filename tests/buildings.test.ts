import { describe, it, expect } from 'vitest'
import { BUILDING_LINES, type Settlement } from '../src/sim/state'
import { C } from '../src/sim/constants'
import { createGame, applyAction } from '../src/sim/actions'
import { policyTurn } from '../src/sim/policy'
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
})
