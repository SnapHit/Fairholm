// The moments: what an action or a turn brought that is seen as it happens, and when each part of it
// plays. docs/builds/first-forty-turns.md section 8, MOMENT-1 and MOMENT-8 in DECISIONS.md. These are
// the plain functions behind the pictures, which need no page: the pictures themselves, that a touch
// ends them and that the loop is left at rest are checked in a browser by scripts/moments.mjs.

import { describe, it, expect } from 'vitest'
import { applyAction } from '../src/sim/actions'
import { C } from '../src/sim/constants'
import { overhead, offered, wakeProblem } from '../src/sim/ship'
import { goldPassageCost } from '../src/sim/labour'
import { markState, brought, programme, carried, lengthOf, type Brought } from '../src/ui/moments-brought'
import { markTurn, turnBrought, turnPhrase } from '../src/ui/sound-moments'
import type { SoundName } from '../src/ui/sound-voices'
import uiSource from '../src/ui/moments.ts?raw'
import broughtSource from '../src/ui/moments-brought.ts?raw'
import mapSource from '../src/render/moments.ts?raw'
import actionsSource from '../src/sim/actions.ts?raw'
import turnSource from '../src/sim/turn.ts?raw'
import systemsSource from '../src/sim/systems.ts?raw'
import stateSource from '../src/sim/state.ts?raw'
import { arrived } from './helpers'
import type { GameState } from '../src/sim/state'

const M = C.feel.moments
const home = (s: GameState) => s.settlements.find(x => x.owner === 0)!
const kinds = (list: Brought[]) => list.map(b => b.kind)
const game = () => arrived('moments', { size: 'small', difficulty: 'generous' }, 3)
const all = () => true

describe('what was brought', () => {
  it('is nothing when nothing happened', () => {
    const s = game()
    expect(brought(markState(s), s, null)).toEqual([])
  })

  it('sees somebody come down from the ship, and not a child of the place', () => {
    const s = game()
    for (let i = 0; i < 6 && wakeProblem(s) !== null; i++) applyAction(s, { t: 'endTurn' })
    expect(wakeProblem(s)).toBeNull()
    const who = offered(s)[0]
    const waking = markState(s)
    applyAction(s, { t: 'wake', sleeper: who.id })
    // woken, they are still aboard: nobody walks yet
    expect(kinds(brought(waking, s, { t: 'wake', sleeper: who.id }))).not.toContain('arrive')
    const mark = markState(s)
    applyAction(s, { t: 'endTurn' })
    const came = brought(mark, s, null).find(b => b.kind === 'arrive')
    expect(came).toMatchObject({ kind: 'arrive', settlement: home(s).id, tile: home(s).tile, people: 1, names: [who.name!.split(' ')[0]] })
    // a child come of age is in the place already: no walk
    const before = markState(s)
    home(s).colonists.push({ id: s.nextId++, standing: 'free', speciality: null, job: { kind: 'idle' }, arrived: s.turn, trade: null })
    expect(kinds(brought(before, s, null))).not.toContain('arrive')
  })

  it('sees a passage paid for: the purse down, and somebody ashore', () => {
    const s = game()
    s.charters[0].gold = goldPassageCost(s) + 50
    const mark = markState(s)
    applyAction(s, { t: 'buyPassage' })
    const got = brought(mark, s, { t: 'buyPassage' })
    expect(kinds(got)).toEqual(['arrive', 'purse'])
    const purse = got.find(b => b.kind === 'purse')!
    expect(purse.kind === 'purse' && purse.to < purse.from && purse.tile === null).toBe(true)
  })

  it('sees cargo go up to the ship while it is overhead, and to a freight lander after', () => {
    const s = game()
    const st = home(s)
    st.stock.flax = 40
    expect(overhead(s)).not.toBeNull()
    let mark = markState(s)
    applyAction(s, { t: 'consign', settlement: st.id, good: 'flax', amount: 10 })
    expect(brought(mark, s, { t: 'consign', settlement: st.id, good: 'flax', amount: 10 })).toEqual([{ kind: 'cargo', settlement: st.id, tile: st.tile, up: true }])
    // paid as the turn ends: the purse, from the place it was sent from
    mark = markState(s)
    applyAction(s, { t: 'endTurn' })
    const paid = brought(mark, s, null).find(b => b.kind === 'purse')
    expect(paid).toMatchObject({ kind: 'purse', tile: st.tile })
    expect(paid && paid.kind === 'purse' && paid.to > paid.from).toBe(true)
    // the ship gone
    for (let i = 0; i < C.ship.stays + 2 && overhead(s); i++) {
      mark = markState(s)
      applyAction(s, { t: 'endTurn' })
      if (!overhead(s)) expect(kinds(brought(mark, s, null))).toContain('light')
    }
    expect(overhead(s)).toBeNull()
    st.stock.flax = 40
    mark = markState(s)
    applyAction(s, { t: 'consign', settlement: st.id, good: 'flax', amount: 10 })
    expect(brought(mark, s, { t: 'consign', settlement: st.id, good: 'flax', amount: 10 })).toEqual([{ kind: 'cargo', settlement: st.id, tile: st.tile, up: false }])
  })

  it('sees a building finished, from what stands and not from what was said', () => {
    const s = game()
    const st = home(s)
    const mark = markState(s)
    st.buildings.storage = 1
    s.dispatch.length = 0
    expect(brought(mark, s, null)).toEqual([{ kind: 'built', settlement: st.id, tile: st.tile }])
  })
})

describe('when each plays', () => {
  const st = { settlement: 0, tile: 5 }
  const built: Brought = { kind: 'built', ...st }
  const arrive: Brought = { kind: 'arrive', ...st, people: 1, names: ['Asha'] }
  const cargo: Brought = { kind: 'cargo', ...st, up: true }
  const paid: Brought = { kind: 'purse', from: 40, to: 90, tile: 5 }
  const spent: Brought = { kind: 'purse', from: 90, to: 30, tile: null }
  const light: Brought = { kind: 'light' }
  const end = (plan: ReturnType<typeof programme>) => plan.reduce((n, t) => Math.max(n, t.atMs + t.ms), 0)

  it('is all over within a second and a half, in order, however much a turn brought', () => {
    for (const list of [[built], [built, paid], [arrive, paid], [built, arrive, cargo, paid], [built, { ...arrive, people: 5 }, cargo, paid]] as Brought[][]) {
      const plan = programme(list, all)
      expect(end(plan)).toBeLessThanOrEqual(M.withinMs + 1)
      // in the order given, each begun no sooner than the one before
      for (let i = 1; i < plan.length; i++) expect(plan[i].atMs).toBeGreaterThanOrEqual(plan[i - 1].atMs)
      // and none pressed to less than its share
      for (const t of plan) expect(t.ms).toBeGreaterThanOrEqual(Math.floor(lengthOf(t.what, t.coins) * M.pressTo))
      // the purse always counts, however much else there was
      expect(plan.some(t => t.what.kind === 'purse')).toBe(list.some(b => b.kind === 'purse'))
    }
    expect(M.built.ms).toBeLessThanOrEqual(M.withinMs)
    // but for the ship's leaving, once, which may run to two and a half seconds
    expect(M.light.ms).toBeLessThanOrEqual(2500)
  })

  it('leaves out what cannot be seen, and still counts the purse, without coins', () => {
    const plan = programme([built, arrive, paid], () => false)
    expect(plan.map(t => t.what.kind)).toEqual(['purse'])
    expect(plan[0].coins).toBe(false)
    expect(plan[0].ms).toBe(M.purse.upMs)
    expect(programme([built, paid], all).find(t => t.what.kind === 'purse')!.coins).toBe(true)
  })

  it('runs the purse down quicker than up, with no coins', () => {
    const plan = programme([spent], all)
    expect(plan).toEqual([{ what: spent, atMs: 0, ms: M.purse.downMs, coins: false }])
    expect(M.purse.downMs).toBeLessThan(M.purse.upMs)
  })

  it('shows only the purse, quickly, in a run of turns that is going on', () => {
    const plan = programme([built, arrive, cargo, paid], all, true)
    expect(plan.map(t => t.what.kind)).toEqual(['purse'])
    expect(plan[0].ms).toBeLessThanOrEqual(M.purse.runMs)
    expect(plan[0].coins).toBe(false)
    // well inside the pause between two turns of a run, which is 800 ms
    expect(M.purse.runMs).toBeLessThan(500)
    expect(programme([built], all, true)).toEqual([])
  })

  it('plays the ship\'s leaving alone, with the purse', () => {
    const plan = programme([built, arrive, paid, light], all)
    expect(plan.map(t => t.what.kind)).toEqual(['light', 'purse'])
    expect(programme([light], all, true).map(t => t.what.kind)).toEqual(['light'])
  })

  it('carries the sounds of what is really played, and the turn\'s phrase leaves those out', () => {
    expect([...carried(programme([built, arrive, paid], all))].sort()).toEqual(['arrive', 'coins', 'finished'])
    // not seen, not carried: the phrase keeps them
    expect([...carried(programme([built, arrive], () => false))]).toEqual([])
    // a purse that grew by less than is heard carries nothing
    expect([...carried(programme([{ kind: 'purse', from: 40, to: 40 + C.feel.sound.coinsFrom - 1, tile: null }], all))]).toEqual([])
    const s = game()
    const mark = markTurn(s)
    s.charters[0].gold += 100
    home(s).colonists.push({ id: s.nextId++, standing: 'debtor', speciality: null, job: { kind: 'idle' }, arrived: s.turn })
    expect([...turnBrought(mark, s, [])].sort()).toEqual(['arrive', 'coins'])
    expect([...turnBrought(mark, s, [], new Set<SoundName>(['coins']))]).toEqual(['arrive'])
    expect(turnBrought(mark, s, [], new Set<SoundName>(['coins', 'arrive', 'finished'])).size).toBe(0)
    // and the phrase has that many fewer, so the two together are never a pile
    const three = new Set<SoundName>(['word', 'fall', 'oars'])
    expect(turnPhrase(three, 'player', 1e9).length).toBe(3)
    expect(turnPhrase(three, 'player', 1e9, 2).map(n => n.name)).toEqual(['turn'])
  })
})

describe('the flag', () => {
  it('is on, and the numbers are where a person tunes them', () => {
    expect(C.flags.moments).toBe(true)
    expect(M.withinMs).toBe(1500)
  })
})

// The rules at the head of src/ui/moments.ts that can be held without a page. That a touch ends a
// moment, that the loop is left at rest and that nothing plays under reduced motion want a browser,
// and are scripts/moments.mjs.
describe('the rules', () => {
  const sources: Record<string, string> = { 'src/ui/moments.ts': uiSource, 'src/ui/moments-brought.ts': broughtSource, 'src/render/moments.ts': mapSource }
  const files = Object.keys(sources)
  const code = (f: string) => sources[f].split('\n').filter((l: string) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/**')).join('\n')

  it('has no timer and no loop of its own: a moment is played by the renderer\'s loop', () => {
    for (const f of files) expect(code(f), f).not.toMatch(/setTimeout|setInterval|requestAnimationFrame/)
  })

  it('never writes to the state, and never moves the camera', () => {
    for (const f of files) {
      expect(code(f), f).not.toMatch(/applyAction|glideTo|centreOn|panPixels/)
      expect(code(f), f).not.toMatch(/Math\.random/)
    }
  })

  it('works out what was brought without the page, the renderer, or the dispatch\'s words', () => {
    const pure = code('src/ui/moments-brought.ts')
    expect(pure).not.toMatch(/from '\.\.\/render|document|window|\.dispatch\b|\.text\b/)
  })

  it('adds nothing to the simulation but its flag and its numbers', () => {
    for (const src of [actionsSource, turnSource, systemsSource, stateSource]) expect(src).not.toMatch(/moments/i)
  })

  it('lets nothing with weight fade: the landers are there or not', () => {
    // the lander's own fade is only ever written as nought or one
    expect(code('src/render/moments.ts')).toMatch(/fade\(hull, there \? 1 : 0\)/)
  })

  it('changes nothing in a run of turns but the purse, and holds the ship\'s light to two and a half seconds', () => {
    const built: Brought = { kind: 'built', settlement: 0, tile: 1 }
    expect(programme([built, { kind: 'cargo', settlement: 0, tile: 1, up: true }], all, true)).toEqual([])
    const plan = programme([{ kind: 'light' }, built], all)
    expect(plan.map(t => t.what.kind)).toEqual(['light'])
    expect(plan[0].ms).toBe(M.light.ms)
    expect(M.light.ms).toBeGreaterThan(M.withinMs)
  })
})
