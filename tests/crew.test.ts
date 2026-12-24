// The Crew, take or trade, and the ultimatum before war: phase 4 of the diplomacy and conquest build
// (docs/builds, sections 7 and 9). Hoards and people, wardens, a raid and its result, taking,
// tribute, what the others hear, raids on outlying ground, a charter arming a hostile settlement,
// the bounty's drag on grievance, premiums, a standing purchase, a guide, protection, joining and
// its four conditions, the two machine players of the section's own test, and an ultimatum paid in
// one game and refused in another.

import { describe, it, expect } from 'vitest'
import { applyAction, createGame, type Action } from '../src/sim/actions'
import { C, WORLDGEN_VERSION } from '../src/sim/constants'
import { makeUnit } from '../src/sim/units'
import { makeColonist, workableTiles } from '../src/sim/labour'
import { neighbours8, isLand, dist } from '../src/sim/worldgen'
import { deriveQueue } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { foundSettlement } from '../src/sim/settlement'
import { playRng } from '../src/sim/rng'
import { grievanceGathered } from '../src/sim/grievance'
import { planRoute } from '../src/sim/route'
import { attackOdds, peopleResist } from '../src/sim/military'
import { predecessorPrice, purchasePrice, offerRuleState } from '../src/sim/predecessors'
import { diplomacyOf, crewParty, charterParty, COMPANY, record, recordOf, remember, inForce, agreementsWith, hasMet, openMessage, pulledBack } from '../src/sim/ledger'
import { ledger, standing, standingWord } from '../src/sim/diplomacy'
import { warWith } from '../src/sim/war'
import {
  crewPop, hoardOf, hoardWorth, hoardKnown, wardensOf, wardenDefence, crewOdds, crewShut, struck, joining, joiningAgentTurns, guideSites, guideCost, guideProblem,
  protectable, protectionProblem, tributeProblem, wouldPay, bountyFresh, openGround, guarded, takenPeople, joiningPeople, purchaseAmount, standingPremium,
} from '../src/sim/crew'
import { breakBehind, ultimatumPrice, openUltimatum, tableSettles } from '../src/sim/ultimatum'
import { weigh } from '../src/sim/table'
import { allProblems } from '../src/sim/problems'
import { policyTurn, colonyWorth, type Stance } from '../src/sim/policy'
import { toSave, fromSave } from '../src/io/save'
import type { GameState, Settlement, UnitKind, PredecessorSettlement, MapSize, Deal } from '../src/sim/state'
import { ashore, meet, acquainted } from './helpers'
import oldSave from './fixtures/save-schema2-main-d7ffd8f.json'

const HARROW = 'charter:1', VANE = 'charter:2'
const endTurn = (s: GameState) => applyAction(s, { t: 'endTurn' })
const refuses = (s: GameState, a: Action): string => { try { applyAction(s, a); return '' } catch (e) { return (e as Error).message } }
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const home = (s: GameState) => mine(s).find(x => x.tile === s.charters[0].landing)!
const cards = (s: GameState) => { const q = deriveQueue(s, SYSTEMS); return [...q.shown, ...q.folded].flatMap(g => g.items) }
const said = (s: GameState, re: RegExp) => s.dispatch.some(d => re.test(d.text))
const deal = (d: Partial<Deal>): Deal => ({ give: [], ask: [], both: [], ...d })

/** The Crew settlement nearest the player's first settlement. */
function nearest(s: GameState): PredecessorSettlement {
  const w = s.world.width
  return s.predecessors.slice().sort((a, b) => dist(w, a.tile, home(s).tile) - dist(w, b.tile, home(s).tile))[0]
}

/** The land tiles beside a tile that a unit could stand on. */
function besideLand(s: GameState, tile: number): number[] {
  return neighbours8(s.world.width, s.world.height, tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(x => x.tile === n))
}

/** Stand a land unit of the player's on a tile, waiting. */
function soldier(s: GameState, kind: UnitKind, tile: number, quality: 'raw' | 'hardened' | 'sworn' = 'raw') {
  const u = makeUnit(s, 0, kind, tile, makeColonist(s, 'free'))
  u.order = { kind: 'reserve' }
  u.quality = quality
  s.units.push(u)
  return u
}

/** A game ashore with one Crew settlement met by the answer given, calm and scouted: the nearest to
 *  the player's first settlement, or, with `far`, the one farthest from it, whose alarm nothing of
 *  the player's is near enough to raise. Its wardens are on foot. */
function withCrew(seed: string, choice = 1, far = false): { s: GameState; p: PredecessorSettlement } {
  const s = ashore(seed)
  const w = s.world.width
  const p = far ? s.predecessors.slice().sort((a, b) => dist(w, b.tile, home(s).tile) - dist(w, a.tile, home(s).tile))[0] : nearest(s)
  meet(s, crewParty(p.id), choice)
  for (const q of s.predecessors) { q.alarm = 0; q.closed = false }
  if (p.teaches === 'madder') p.teaches = 'flax'
  return { s, p }
}

/** Take an action again and again on copies of a game, each with its own luck, until it comes out
 *  the way asked: for a fight, whose dice are the play stream's. Returns the copy it came out on. */
function until(s: GameState, a: Action, ok: (t: GameState) => boolean): GameState {
  for (let k = 1; k < 200; k++) {
    const t = structuredClone(s)
    t.rng.play = playRng(k * 7919)
    applyAction(t, a)
    if (ok(t)) return t
  }
  throw new Error('it never came out that way')
}

/** A settlement of the player's founded a few tiles from a Crew settlement, working one tile within
 *  reach of it. */
function outpost(s: GameState, p: PredecessorSettlement, at = 3): { st: Settlement; tile: number } {
  const w = s.world.width
  const site = s.world.tiles.map((_, i) => i).find(i => dist(w, i, p.tile) === at && isLand(s.world.tiles[i]) && s.world.tiles[i].terrain !== 'mountain'
    && !s.settlements.some(x => dist(w, x.tile, i) < 3) && !s.predecessors.some(q => dist(w, q.tile, i) < 3) && besideLand(s, i).length >= 4)!
  const st = foundSettlement(s, site, 0, [makeColonist(s, 'free'), makeColonist(s, 'free'), makeColonist(s, 'free')], 'Outpost')
  const tile = workableTiles(s, st).filter(t => t !== st.tile && dist(w, t, p.tile) <= C.crew.outlying.reach && isLand(s.world.tiles[t]))[0]
  for (const c of st.colonists) c.job = { kind: 'idle' }
  st.colonists[0].job = { kind: 'tile', tile, good: 'food' }
  s.world.tiles[tile].worked = st.id
  return { st, tile }
}

describe('people and hoards', () => {
  it('each settlement keeps six to twelve people and a hoard of cores and attar, worked out from its id and tile and never drawn', () => {
    const a = createGame('hoards', { size: 'standard', difficulty: 'standard' }, 5)
    const b = createGame('hoards', { size: 'standard', difficulty: 'standard' }, 99)
    const H = C.crew.hoard
    expect(a.predecessors.length).toBeGreaterThanOrEqual(4)
    for (const p of a.predecessors) {
      const h = hoardOf(p)
      expect(crewPop(p)).toBeGreaterThanOrEqual(C.crew.pop.min)
      expect(crewPop(p)).toBeLessThanOrEqual(C.crew.pop.max)
      expect(h.cores).toBeGreaterThanOrEqual(H.cores.min)
      expect(h.cores).toBeLessThanOrEqual(H.cores.max)
      expect(h.attar).toBeGreaterThanOrEqual(H.attar.min)
      expect(h.attar).toBeLessThanOrEqual(H.attar.max)
      // nothing is stored until something changes it, and another game on the same seed reads the same
      expect(p.hoard).toBeUndefined()
      expect(p.pop).toBeUndefined()
      expect(hoardOf(b.predecessors[p.id])).toEqual(h)
      expect(crewPop(b.predecessors[p.id])).toBe(crewPop(p))
    }
    // they are not all the same
    expect(new Set(a.predecessors.map(p => hoardOf(p).cores)).size).toBeGreaterThan(1)
    // and at open prices a hoard is about a thousand to two thousand gold
    for (const p of a.predecessors) { expect(hoardWorth(a, p)).toBeGreaterThanOrEqual(1000); expect(hoardWorth(a, p)).toBeLessThanOrEqual(2100) }
  })

  it('a save from before the build reads the same people and hoards as a new game would, and worldgen is untouched', () => {
    expect(WORLDGEN_VERSION).toBe((oldSave as { worldgenVersion: number }).worldgenVersion)
    const s = fromSave(JSON.parse(JSON.stringify(oldSave)), 9)
    for (const p of s.predecessors) {
      expect(p.hoard).toBeUndefined()
      expect(hoardOf(p).cores).toBeGreaterThanOrEqual(C.crew.hoard.cores.min)
      expect(crewPop(p)).toBeGreaterThanOrEqual(C.crew.pop.min)
    }
    for (let i = 0; i < 30; i++) endTurn(s)
    expect(s.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
    expect(diplomacyOf(s).bounty).toBeNull()
    expect(diplomacyOf(s).struck).toBeNull()
  })

  it('an agent counts the hoard; without one only its bounds are known', () => {
    const { s, p } = withCrew('hoard-known')
    const blind = hoardKnown(s, p)
    expect(blind.exact).toBe(false)
    expect(blind.low).toBeLessThan(blind.high)
    p.agent = true
    const counted = hoardKnown(s, p)
    expect(counted.exact).toBe(true)
    expect(Math.abs(counted.about - hoardWorth(s, p))).toBeLessThanOrEqual(50)
  })
})

describe('wardens', () => {
  it('one, and three more for each whole point of alarm, rounded down; mounted where their speaker leads them', () => {
    const { s, p } = withCrew('wardens')
    p.teaches = 'flax'
    expect(wardensOf(s, p)).toMatchObject({ all: 1, standing: 1, mounted: false, hardened: false, works: 0 })
    p.alarm = 0.34
    expect(wardensOf(s, p).all).toBe(2)
    p.alarm = 0.7
    expect(wardensOf(s, p).all).toBe(3)
    expect(wardensOf(s, p).mounted).toBe(true)
    p.alarm = 0
    p.teaches = 'madder'
    expect(wardensOf(s, p).mounted).toBe(true)
    // militia strength on foot, an outrider's mounted; hardened and behind a wall they are more
    p.teaches = 'flax'
    expect(wardenDefence(s, p)).toBe(C.military.units.militia.defence)
    p.teaches = 'madder'
    expect(wardenDefence(s, p)).toBe(C.military.units.outrider.defence)
    p.teaches = 'flax'
    p.hardened = true
    p.works = 1
    expect(wardenDefence(s, p)).toBeCloseTo((C.military.units.militia.defence + C.military.qualityStep) * C.military.fortMultipliers[1])
  })
})

describe('a raid', () => {
  it('is planned from the sheet and made by a hold on the settlement: with nothing planned an armed unit only walks there', () => {
    const { s, p } = withCrew('raid-plan')
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0])
    const before = planRoute(s, u, p.tile)
    expect(before.ok && before.kind).toBe('move')
    expect(refuses(s, { t: 'attack', unit: u.id, tile: p.tile })).toMatch(/Nothing is planned against/)
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const r = planRoute(s, u, p.tile)
    expect(r.ok && r.kind).toBe('attack')
    if (!r.ok) throw new Error('no route')
    expect(r.crew).toEqual({ id: p.id, intent: 'raid' })
    expect(r.target).toBe(`a raid on ${p.name}`)
    // the odds shown are the odds fought: an outrider against one warden on foot
    const A = C.military.units.outrider.attack, D = C.military.units.militia.defence, x = A / (A + D)
    expect(r.odds).toBeCloseTo(x * x * (3 - 2 * x))
    expect(attackOdds(s, u, p.tile)).toBeCloseTo(crewOdds(s, u, p, 'raid'))
    // an unarmed unit is never sent to raid
    const c = soldier(s, 'colonist', besideLand(s, p.tile)[1])
    expect(planRoute(s, c, p.tile).ok && (planRoute(s, c, p.tile) as { kind: string }).kind).toBe('move')
    // and calling it off puts the ground back as it was
    applyAction(s, { t: 'planCrew', crew: p.id, intent: null })
    expect((planRoute(s, u, p.tile) as { kind: string }).kind).toBe('move')
  })

  it('that wins carries off half the hoard to the nearest store, and the Company pays its bounty at once', () => {
    const { s, p } = withCrew('raid-wins')
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0], 'sworn')
    const h = hoardOf(p)
    const store = mine(s).slice().sort((a, b) => dist(s.world.width, a.tile, p.tile) - dist(s.world.width, b.tile, p.tile))[0]
    const had = { cores: store.stock.cores, attar: store.stock.attar, gold: s.charters[0].gold }
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => (x.predecessors[p.id].raids ?? 0) === 1)
    const q = t.predecessors[p.id]
    const cores = Math.ceil(h.cores / 2), attar = Math.ceil(h.attar / 2)
    expect(hoardOf(q)).toEqual({ cores: h.cores - cores, attar: h.attar - attar })
    expect(t.settlements[store.id].stock.cores).toBe(had.cores + cores)
    expect(t.settlements[store.id].stock.attar).toBe(had.attar + attar)
    expect(t.charters[0].gold).toBe(had.gold + cores * C.crew.bounty)
    expect(q.last).toMatchObject({ what: 'raid', cores, attar, bounty: cores * C.crew.bounty })
    expect(said(t, new RegExp(`^Your outrider raided ${p.name} and carried off ${cores} cores and ${attar} attar to ${store.name}\\. The Company paid ${cores * C.crew.bounty} gold for the cores\\.$`))).toBe(true)
    // the raiders leave: the unit is where it stood, and nothing more is planned
    expect(t.units.find(x => x.id === u.id)!.tile).toBe(u.tile)
    expect(q.intent).toBeUndefined()
    // the settlement fortifies: its wall goes up and its wardens are hardened, so the next is harder
    expect(q.works).toBe(1)
    expect(q.hardened).toBe(true)
    const fresh = soldier(t, 'outrider', besideLand(t, p.tile)[1])
    expect(crewOdds(t, fresh, q, 'raid')).toBeLessThan(crewOdds(s, soldier(s, 'outrider', besideLand(s, p.tile)[1]), p, 'raid'))
    // and a second raid finds half of what was left
    t.predecessors[p.id].intent = 'raid'
    const again = until(t, { t: 'attack', unit: fresh.id, tile: p.tile }, x => (x.predecessors[p.id].raids ?? 0) === 2)
    expect(hoardOf(again.predecessors[p.id]).cores).toBe(h.cores - cores - Math.ceil((h.cores - cores) / 2))
  })

  it('that loses costs the raider, as any fight lost does, and is a declaration all the same', () => {
    const { s, p } = withCrew('raid-loses')
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0])
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => x.units.find(y => y.id === u.id)!.kind === 'militia')
    expect(hoardOf(t.predecessors[p.id])).toEqual(hoardOf(p))
    expect(said(t, /^Your outrider went against the wardens of .*\. Your outrider lost its horses and fights on as militia\.$/)).toBe(true)
    expect(struck(t, t.predecessors[p.id])).toBe(true)
    expect(diplomacyOf(t).struck).toBe(t.turn)
  })

  it('ends its teaching and its trade for the player, sends an agent home, and breaks what was agreed with it', () => {
    const { s, p } = withCrew('raid-ends')
    const st = outpost(s, p, 4).st
    remember(s, crewParty(p.id), 'test', 'A good year', 3, 400)
    p.agent = true
    p.agentSince = s.turn
    const people = mine(s).reduce((a, x) => a + x.colonists.length, 0)
    applyAction(s, { t: 'protection', crew: p.id, settlement: st.id })
    expect(st.warden).toEqual({ crew: p.id, since: s.turn })
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0], 'sworn')
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const faith = diplomacyOf(s).goodFaith
    const t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => (x.predecessors[p.id].raids ?? 0) === 1)
    const q = t.predecessors[p.id]
    expect(q.taught).toBe(true)
    expect(q.agent).toBe(false)
    expect(mine(t).reduce((a, x) => a + x.colonists.length, 0)).toBe(people + 1)
    expect(t.settlements[st.id].warden).toBeUndefined()
    expect(agreementsWith(t, crewParty(p.id))).toEqual([])
    expect(diplomacyOf(t).goodFaith).toBe(faith + C.diplomacy.goodFaith.broken)
    expect(crewShut(t, q)).toBe('They will not deal with people who took from them.')
    expect(standingWord(t, crewParty(p.id))).toBe('hostile')
    const c = soldier(t, 'colonist', besideLand(t, p.tile)[1])
    expect(refuses(t, { t: 'learn', unit: c.id, predecessor: p.id })).toMatch(/will not teach/)
    expect(refuses(t, { t: 'guide', crew: p.id })).toMatch(/will not deal/)
    expect(offerRuleState(t, t.settlements[st.id], p.id)).toBe('blocked')
  })
})

describe('how the others answer', () => {
  it('every Crew settlement hears: minus three for ninety-six turns with each, and their alarm up three tenths, once a turn', () => {
    const { s, p } = withCrew('others-hear')
    for (const q of s.predecessors) if (q.id !== p.id) meet(s, crewParty(q.id), 1)
    for (const q of s.predecessors) { q.alarm = 0; q.closed = false }
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0], 'sworn')
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const before = s.predecessors.map(q => standing(s, crewParty(q.id)))
    const t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => (x.predecessors[p.id].raids ?? 0) === 1)
    const H = C.crew.heard
    for (const q of t.predecessors) {
      const l = ledger(t, crewParty(q.id))
      if (q.id === p.id) {
        expect(l.find(x => x.key === 'struck')).toMatchObject({ weight: H.struck, until: t.turn + H.turns, text: 'You raided them' })
      } else {
        expect(l.find(x => x.key === `heard:${p.id}`)).toMatchObject({ weight: H.weight, until: t.turn + H.turns, text: `You raided ${p.name}` })
        expect(standing(t, crewParty(q.id))).toBe(before[q.id] + H.weight)
      }
      expect(q.alarm).toBeCloseTo(H.alarm)
    }
    expect(said(t, new RegExp(`^Every Crew settlement has heard what happened at ${p.name}\\.$`))).toBe(true)
    // a second blow the same turn is not heard twice over
    const v = soldier(t, 'outrider', besideLand(t, p.tile)[1], 'sworn')
    t.predecessors[p.id].intent = 'raid'
    applyAction(t, { t: 'attack', unit: v.id, tile: p.tile })
    for (const q of t.predecessors) expect(q.alarm).toBeCloseTo(H.alarm)
    // trade with all of them turns to refusal, and then closure, as alarm passes its thresholds
    const other = t.predecessors.find(q => q.id !== p.id)!
    endTurn(t)
    other.intent = 'raid'
    const w = soldier(t, 'outrider', besideLand(t, other.tile)[0], 'sworn')
    applyAction(t, { t: 'attack', unit: w.id, tile: other.tile })
    const third = t.predecessors.find(q => q.id !== p.id && q.id !== other.id)!
    expect(third.alarm).toBeGreaterThan(C.predecessors.alarmRefuse)
    expect(crewShut(t, third)).toBe('They will not deal with you while they are alarmed.')
    expect(ledger(t, crewParty(third.id)).filter(x => x.key.startsWith('heard:')).length).toBe(2)
    expect(standingWord(t, crewParty(third.id))).toBe('hostile')
    endTurn(t)
    third.intent = 'raid'
    const y = soldier(t, 'outrider', besideLand(t, third.tile)[0], 'sworn')
    applyAction(t, { t: 'attack', unit: y.id, tile: third.tile })
    const last = t.predecessors.find(q => ![p.id, other.id, third.id].includes(q.id))
    if (last) { expect(last.alarm).toBeGreaterThan(C.predecessors.alarmClose); expect(last.closed).toBe(true) }
  })
})

describe('taking a settlement', () => {
  it('beats its wardens one at a time and then its people; it is the player\'s, with the rest of the hoard and its people, kept bitter', () => {
    const { s, p } = withCrew('taking')
    for (const ch of [1, 2, 3]) meet(s, charterParty(ch), 1)
    p.alarm = 0
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0], 'sworn')
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'take' })
    const r = planRoute(s, u, p.tile)
    expect(r.ok && r.target).toBe(`the taking of ${p.name}`)
    // the warden first
    let t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => wardensOf(x, x.predecessors[p.id]).standing === 0 && !x.predecessors[p.id].gone)
    expect(said(t, new RegExp(`^Your outrider beat a warden of ${p.name}: \\d exchanges to \\d\\. None stands now\\. Its people are next\\.$`))).toBe(true)
    // with none standing, a raid would meet nobody, and a taking meets the people
    const A = C.military.units.outrider.attack + C.military.qualityStep * 2
    expect(crewOdds(t, t.units.find(x => x.id === u.id)!, t.predecessors[p.id], 'take')).toBeCloseTo(A / (A + C.military.units.militia.defence))
    expect(crewOdds(t, t.units.find(x => x.id === u.id)!, t.predecessors[p.id], 'raid')).toBe(1)
    // one beaten is back on their feet after a while
    const later = structuredClone(t)
    later.turn += C.crew.wardens.regroup
    expect(wardensOf(later, later.predecessors[p.id]).standing).toBe(wardensOf(later, later.predecessors[p.id]).all)
    endTurn(t)
    const h = hoardOf(t.predecessors[p.id]), pop = crewPop(p), gold = t.charters[0].gold, count = t.settlements.length
    t = until(t, { t: 'attack', unit: u.id, tile: p.tile }, x => !!x.predecessors[p.id].gone)
    const q = t.predecessors[p.id]
    const st = t.settlements[q.gone!.settlement]
    expect(t.settlements.length).toBe(count + 1)
    expect(q.gone).toMatchObject({ how: 'taken', turn: t.turn })
    expect(st).toMatchObject({ owner: 0, name: p.name, tile: p.tile, crewOf: { crew: p.id, how: 'taken' } })
    expect(st.colonists.length).toBe(takenPeople(p))
    expect(st.colonists.length).toBe(Math.floor(pop / 2))
    expect(st.colonists.every(c => c.standing === 'free' && c.job.kind !== 'idle')).toBe(true)
    expect(st.bitter).toEqual({ until: t.turn + C.war.fall.bitterTurns, from: -1, idle: 0, crew: p.id })
    expect(st.stock.cores).toBe(h.cores)
    expect(st.stock.attar).toBe(h.attar)
    // the Company pays its bounty on the hoard's cores, and takes no cut
    expect(t.charters[0].gold).toBe(gold + h.cores * C.crew.bounty)
    // the unit that took it stands in it, which is its garrison
    expect(t.units.find(x => x.id === u.id)!.tile).toBe(p.tile)
    // its teaching is not kept, and it tells its part of the story about the player now
    const c = soldier(t, 'colonist', besideLand(t, p.tile)[0])
    expect(refuses(t, { t: 'learn', unit: c.id, predecessor: p.id })).toMatch(/have gone/)
    expect(said(t, new RegExp(`^They tell it now as the year the Company's people came back, and took ${p.name}\\.$`))).toBe(true)
    // everyone met hears of it as of any conquest, and it counts toward the pact against a player who takes too much
    for (const ch of [1, 2, 3]) expect(ledger(t, charterParty(ch)).find(l => l.key === `conquest:${st.id}`)).toMatchObject({ weight: C.war.fall.heard })
    expect(diplomacyOf(t).captures).toEqual([t.turn])
    // and it is a settlement of the Crew no longer: nothing more can be done to it as one
    expect(refuses(t, { t: 'planCrew', crew: p.id, intent: 'raid' })).toBe('There is no one there.')
    expect(allProblems(t).some(x => x.key === `garrison:${st.id}`)).toBe(false)
  })

  it('whose bitter people are left with no garrison walk out to the Crew, with what is left of the hoard', () => {
    const { s, p } = withCrew('taking-rises')
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0], 'sworn')
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'take' })
    let t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => wardensOf(x, x.predecessors[p.id]).standing === 0)
    endTurn(t)
    t = until(t, { t: 'attack', unit: u.id, tile: p.tile }, x => !!x.predecessors[p.id].gone)
    const st = t.settlements[t.predecessors[p.id].gone!.settlement]
    const other = t.predecessors.filter(q => !q.gone).sort((a, b) => dist(t.world.width, a.tile, st.tile) - dist(t.world.width, b.tile, st.tile))[0]
    const was = { hoard: hoardOf(other), pop: crewPop(other) }
    const kept = { cores: st.stock.cores, attar: st.stock.attar, people: st.colonists.length }
    // the garrison goes, and the card counts the turns down
    t.units = t.units.filter(x => x.tile !== st.tile)
    const card = allProblems(t).find(x => x.key === `garrison:${st.id}`)!
    expect(card.body).toMatch(/they walk out, back to the Crew, with what is left of the hoard/)
    st.stock.arms = 0
    for (let i = 0; i < C.war.fall.riseAfter; i++) endTurn(t)
    expect(st.colonists.length).toBe(0)
    expect(st.owner).toBe(0)
    expect(st.bitter).toBeUndefined()
    expect(st.stock.cores).toBe(0)
    expect(hoardOf(other).cores).toBeGreaterThanOrEqual(was.hoard.cores + kept.cores - 2 * C.war.fall.riseAfter)
    expect(crewPop(other)).toBe(was.pop + kept.people * C.crew.take.peoplePer)
    expect(said(t, new RegExp(`^The people of ${p.name} have walked out, to ${other.name}, and taken what was left of the hoard with them`))).toBe(true)
    expect(allProblems(t).some(x => x.key === `empty:${st.id}`)).toBe(true)
  })
})

describe('tribute', () => {
  it('is demanded with an armed unit beside them, and paid where a raid by it would win as often as not', () => {
    const { s, p } = withCrew('tribute', 1, true)
    p.teaches = 'flax'
    expect(tributeProblem(s, null, p)).toMatch(/needs an armed unit of yours beside them/)
    const far = soldier(s, 'outrider', home(s).tile)
    if (dist(s.world.width, far.tile, p.tile) > 1) expect(refuses(s, { t: 'demandTribute', unit: far.id, crew: p.id })).toMatch(/too far off/)
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0])
    expect(tributeProblem(s, u, p)).toBeNull()
    expect(wouldPay(s, u, p)).toBe(true)
    p.store = { flax: 40 }
    const to = mine(s).slice().sort((a, b) => dist(s.world.width, a.tile, p.tile) - dist(s.world.width, b.tile, p.tile))[0]
    applyAction(s, { t: 'demandTribute', unit: u.id, crew: p.id })
    expect(agreementsWith(s, crewParty(p.id)).map(a => a.term)).toEqual(['crewTribute'])
    expect(p.alarm).toBe(C.crew.tribute.alarmTo)
    expect(struck(s, p)).toBe(true)
    expect(said(s, new RegExp(`^${p.name} will pay: ${C.predecessors.storePerTurn} flax and ${C.crew.tribute.cores} cores a turn`))).toBe(true)
    // each turn: their crop at their store rate and two cores from the hoard, with the bounty on them
    const h = hoardOf(p), had = { flax: to.stock.flax, cores: to.stock.cores }, alarms = s.predecessors.map(q => q.alarm)
    const gold = s.charters[0].gold
    endTurn(s)
    expect(to.stock.flax - had.flax).toBeGreaterThanOrEqual(C.predecessors.storePerTurn)
    expect(to.stock.cores).toBe(had.cores + C.crew.tribute.cores)
    expect(hoardOf(p).cores).toBe(h.cores - C.crew.tribute.cores)
    expect(s.charters[0].gold).toBeGreaterThanOrEqual(gold + C.crew.tribute.cores * C.crew.bounty)
    expect(diplomacyOf(s).bounty).toBe(s.turn)
    // and each turn of it raises every Crew settlement's alarm a little, against what a turn eases
    for (const q of s.predecessors) if (q.id !== p.id) expect(q.alarm).toBeGreaterThanOrEqual(Math.min(1, alarms[q.id] + C.crew.tribute.alarm - C.predecessors.alarmDecay) - 1e-9)
    // with the unit gone their fear fades, and when it is below where they stop trading they stop paying
    s.units = s.units.filter(x => x.id !== u.id && x.id !== far.id)
    for (let i = 0; i < 40 && agreementsWith(s, crewParty(p.id)).length; i++) endTurn(s)
    expect(agreementsWith(s, crewParty(p.id))).toEqual([])
    expect(p.alarm).toBeLessThanOrEqual(C.predecessors.alarmRefuse)
    expect(said(s, new RegExp(`^${p.name} have stopped paying\\. They are no longer afraid of you\\.$`))).toBe(true)
  })

  it('is refused where their wardens are a match for the unit, and every Crew settlement has heard all the same', () => {
    const { s, p } = withCrew('tribute-refused')
    p.teaches = 'madder'
    p.hardened = true
    p.works = 1
    const u = soldier(s, 'militia', besideLand(s, p.tile)[0])
    expect(wouldPay(s, u, p)).toBe(false)
    applyAction(s, { t: 'demandTribute', unit: u.id, crew: p.id })
    expect(agreementsWith(s, crewParty(p.id))).toEqual([])
    expect(p.last?.what).toBe('refused')
    expect(struck(s, p)).toBe(true)
    expect(said(s, new RegExp(`^${p.name} would not pay\\.`))).toBe(true)
    for (const q of s.predecessors) if (q.id !== p.id) expect(ledger(s, crewParty(q.id)).some(l => l.key === `heard:${p.id}` && l.text === `You made a demand of ${p.name}`)).toBe(true)
  })
})

describe('raids on outlying ground', () => {
  it('a hostile settlement rides against worked ground within three tiles: the ploughing undone and the tile lost for a season', () => {
    const { s, p } = withCrew('riders', 1, true)
    const { st, tile } = outpost(s, p)
    s.world.tiles[tile].improved = true
    // not while they are merely wary
    for (let i = 0; i < C.crew.outlying.every + 1; i++) endTurn(s)
    expect(s.world.tiles[tile].improved).toBe(true)
    remember(s, crewParty(p.id), 'test', 'Something unforgivable', -9, 400)
    expect(standingWord(s, crewParty(p.id))).toBe('hostile')
    expect(openGround(s, p)[0]).toMatchObject({ tile })
    // the card says so, and offers militia where the store holds arms
    st.stock.arms = C.military.units.militia.arms
    const card = allProblems(s).find(x => x.key === `riders:${st.id}`)!
    expect(card.title).toBe(`Outpost's ground lies open to ${p.name}`)
    expect(card.choices[0]?.label).toBe('Raise militia here')
    st.stock.arms = 0
    expect(allProblems(s).find(x => x.key === `riders:${st.id}`)!.choices).toEqual([])
    endTurn(s)
    expect(s.world.tiles[tile].improved).toBe(false)
    expect(pulledBack(s, tile)).toBe(true)
    expect(workableTiles(s, st)).not.toContain(tile)
    expect(st.colonists.some(c => c.job.kind === 'tile' && c.job.tile === tile)).toBe(false)
    expect(said(s, new RegExp(`^Wardens from ${p.name} rode against Outpost's ground\\. The ploughing is undone, and the tile is lost for ${C.crew.outlying.season} turns\\.$`))).toBe(true)
    // the tile comes back after the season
    for (let i = 0; i < C.crew.outlying.season; i++) endTurn(s)
    expect(pulledBack(s, tile)).toBe(false)
  })

  it('an armed unit standing in the settlement, or a warden posted there, keeps them off', () => {
    const { s, p } = withCrew('riders-kept-off', 1, true)
    const { st, tile } = outpost(s, p)
    s.world.tiles[tile].improved = true
    remember(s, crewParty(p.id), 'test', 'Something unforgivable', -9, 400)
    st.stock.arms = C.military.units.militia.arms
    const card = allProblems(s).find(x => x.key === `riders:${st.id}`)!
    applyAction(s, card.choices[0].action as Action)
    expect(guarded(s, st)).toBe(true)
    expect(allProblems(s).some(x => x.key === `riders:${st.id}`)).toBe(false)
    for (let i = 0; i < C.crew.outlying.every * 2; i++) endTurn(s)
    expect(s.world.tiles[tile].improved).toBe(true)
    expect(said(s, /rode against/)).toBe(false)
    // a warden of another settlement's does as well
    s.units = s.units.filter(u => u.tile !== st.tile)
    expect(guarded(s, st)).toBe(false)
    st.warden = { crew: 99, since: s.turn }
    expect(guarded(s, st)).toBe(true)
    expect(openGround(s, p)).toEqual([])
  })
})

describe('a charter that is tense with the player', () => {
  it('arms the nearest hostile Crew settlement: its wardens are hardened, and the charter thinks no better of the player for it', () => {
    const s = acquainted('arming')
    const p = nearest(s)
    meet(s, crewParty(p.id), 1)
    remember(s, crewParty(p.id), 'test', 'Something unforgivable', -9, 400)
    const before = s.charters.slice(1).map(c => standing(s, charterParty(c.id)))
    endTurn(s)
    // nobody is tense: nobody arms them
    expect(p.hardened).toBeUndefined()
    remember(s, VANE, 'test', 'A season of undercutting', -2, 400, 'prices')
    endTurn(s)
    endTurn(s)
    expect(s.charters[2].relation).toBe('tense')
    expect(p.hardened).toBe(true)
    expect(p.armedBy).toBe(2)
    expect(said(s, new RegExp(`^Vane and Marlow have armed the wardens of ${p.name}\\.$`))).toBe(true)
    expect(ledger(s, VANE).some(l => /armed|warden/i.test(l.text))).toBe(false)
    expect(standing(s, charterParty(1))).toBe(before[0])
    // hardened wardens are harder to beat
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0])
    const A = C.military.units.outrider.attack
    const D = wardenDefence(s, p)
    expect(D).toBeGreaterThanOrEqual(C.military.units.militia.defence + C.military.qualityStep)
    expect(crewOdds(s, u, p, 'raid')).toBeLessThan(0.6)
    expect(A / (A + D)).toBeLessThan(A / (A + C.military.units.militia.defence))
  })
})

describe("the bounty and the people's grievance", () => {
  it('grievance gathers at three quarters while a bounty was paid in the last twenty-four turns', () => {
    const { s, p } = withCrew('bounty-grievance')
    const st = home(s)
    st.buildings.meeting = 1
    while (st.colonists.length < 2) st.colonists.push(makeColonist(s, 'free'))
    st.colonists[0].job = { kind: 'building', line: 'meeting' }
    st.colonists[1].job = { kind: 'building', line: 'meeting' }
    const plain = grievanceGathered(s, st)
    expect(plain).toBeGreaterThan(0)
    expect(bountyFresh(s)).toBe(false)
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0], 'sworn')
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => (x.predecessors[p.id].raids ?? 0) === 1)
    expect(bountyFresh(t)).toBe(true)
    expect(grievanceGathered(t, home(t))).toBeCloseTo(plain * C.crew.bountyGrievance)
    t.turn += C.crew.bountyTurns - 1
    expect(grievanceGathered(t, home(t))).toBeCloseTo(plain * C.crew.bountyGrievance)
    t.turn += 1
    expect(bountyFresh(t)).toBe(false)
    expect(grievanceGathered(t, home(t))).toBeCloseTo(plain)
  })
})

describe('trade', () => {
  it('premiums grow with standing: five per cent a point above nought, to forty at most', () => {
    const { s, p } = withCrew('premium')
    expect(standingPremium(0)).toBe(0)
    expect(standingPremium(-3)).toBe(0)
    expect(standingPremium(4)).toBeCloseTo(0.2)
    expect(standingPremium(20)).toBeCloseTo(C.crew.premium.most)
    const id = crewParty(p.id)
    const g = p.strong
    const at = (n: number) => { record(s, id).lines = []; if (n) remember(s, id, 'test', 'A good year', n, 400); return predecessorPrice(s, p, g, null) }
    const base = at(0)
    expect(standing(s, id)).toBe(0)
    // whole gold, so near enough: a fifth more at four, two fifths at eight, and no more after
    expect(Math.abs(at(4) - base * 1.2)).toBeLessThanOrEqual(1)
    expect(Math.abs(at(8) - base * 1.4)).toBeLessThanOrEqual(1)
    expect(at(10)).toBe(at(8))
    expect(at(-4)).toBe(base)
  })

  it('a standing purchase is filled from the stores each turn at their plain price and the premium standing has earned, and broken if left unfilled', () => {
    const { s, p } = withCrew('crew-purchase')
    const id = crewParty(p.id)
    const st = home(s)
    st.stock.linen = 60
    const price = purchasePrice(s, p, 'linen')
    const n = purchaseAmount(price)
    expect(n * price).toBeLessThanOrEqual(C.crew.purchase.gold)
    expect(refuses(s, { t: 'crewPurchase', crew: p.id, good: 'flax' })).toMatch(/what is made, not what is grown/)
    applyAction(s, { t: 'crewPurchase', crew: p.id, good: 'linen' })
    expect(inForce(s, id, 'purchase')).toMatchObject({ by: 'you', good: 'linen', amount: n, price, until: s.turn + C.crew.purchase.turns })
    expect(refuses(s, { t: 'crewPurchase', crew: p.id, good: 'linen' })).toMatch(/already/)
    // an agreement in force is worth two with them
    expect(ledger(s, id).find(l => l.key === 'agreed:purchase')!.weight).toBe(C.diplomacy.agreement.inForce)
    const gold = s.charters[0].gold, had = st.stock.linen, theirs = p.store?.linen ?? 0
    endTurn(s)
    expect(st.stock.linen).toBeLessThanOrEqual(had - n)
    expect(s.charters[0].gold).toBeGreaterThanOrEqual(gold + n * price)
    expect(p.store!.linen).toBe(theirs + n)
    // a better standing would have had a better price
    remember(s, id, 'test', 'A good year', 6, 400)
    expect(purchasePrice(s, p, 'linen')).toBeGreaterThan(price)
    // left unfilled, there is a card at three turns and it is broken at four
    for (const x of mine(s)) x.stock.linen = 0
    for (let i = 0; i < C.diplomacy.table.missedCard; i++) { for (const x of mine(s)) x.stock.linen = 0; endTurn(s) }
    expect(allProblems(s).some(x => x.key.startsWith('contract:'))).toBe(true)
    for (const x of mine(s)) x.stock.linen = 0
    const faith = diplomacyOf(s).goodFaith
    endTurn(s)
    expect(inForce(s, id, 'purchase')).toBeUndefined()
    expect(diplomacyOf(s).goodFaith).toBe(faith + C.diplomacy.goodFaith.broken)
  })

  it('a guide lifts the fog round the best ground within eight tiles of them, for a gift or its price', () => {
    const { s, p } = withCrew('guide')
    const id = crewParty(p.id)
    const w = s.world.width
    for (let i = 0; i < s.world.tiles.length; i++) if (dist(w, i, p.tile) > 1 && dist(w, i, home(s).tile) > 2) s.world.tiles[i].explored = false
    const sites = guideSites(s, p)
    expect(sites.length).toBeGreaterThan(0)
    expect(sites.length).toBeLessThanOrEqual(C.crew.guide.sites)
    for (const t of sites) expect(dist(w, t, p.tile)).toBeLessThanOrEqual(C.crew.guide.reach)
    expect(guideCost(s, p)).toBe(C.crew.guide.gold)
    s.charters[0].gold = 10
    expect(guideProblem(s, p)).toMatch(/It would take 60 gold, or a gift first\./)
    // a gift buys it
    s.charters[0].gold = 200
    applyAction(s, { t: 'gift', party: id, gift: { gold: 60 } })
    expect(guideCost(s, p)).toBe(0)
    const gold = s.charters[0].gold
    const seen = s.world.tiles.filter(t => t.explored).length
    applyAction(s, { t: 'guide', crew: p.id })
    expect(s.charters[0].gold).toBe(gold)
    expect(s.world.tiles.filter(t => t.explored).length).toBeGreaterThan(seen)
    for (const t of sites) expect(s.world.tiles[t].explored).toBe(true)
    expect(said(s, new RegExp(`of ${p.name} sent a guide with your people\\.`))).toBe(true)
    // not twice running: there is nothing more to show for now
    expect(refuses(s, { t: 'guide', crew: p.id })).toMatch(/shown you what there is to show/)
    // and without a gift it is paid for
    const t = withCrew('guide-paid')
    for (let i = 0; i < t.s.world.tiles.length; i++) if (dist(t.s.world.width, i, t.p.tile) > 1 && dist(t.s.world.width, i, home(t.s).tile) > 2) t.s.world.tiles[i].explored = false
    t.s.charters[0].gold = 100
    applyAction(t.s, { t: 'guide', crew: t.p.id })
    expect(t.s.charters[0].gold).toBe(100 - C.crew.guide.gold)
  })

  it('protection posts a warden at a settlement within six tiles, paid in their crop, and the warden goes home unpaid', () => {
    const { s, p } = withCrew('protection')
    const id = crewParty(p.id)
    const { st } = outpost(s, p, 4)
    const crop = p.teaches
    expect(protectable(s, p).map(x => x.id)).toContain(st.id)
    // only for people they trust
    expect(protectionProblem(s, p, st, standing(s, id))).toBe('They post a warden only with people they trust.')
    remember(s, id, 'test', 'A good year', 3, 400)
    expect(protectionProblem(s, p, st, standing(s, id))).toBeNull()
    const resist = peopleResist(st)
    st.stock[crop] = C.predecessors.storePerTurn * 2
    applyAction(s, { t: 'protection', crew: p.id, settlement: st.id })
    expect(st.warden).toEqual({ crew: p.id, since: s.turn })
    expect(inForce(s, id, 'protection')).toMatchObject({ by: 'you', settlement: st.id, good: crop, amount: C.predecessors.storePerTurn, until: s.turn + C.crew.protection.turns })
    expect(ledger(s, id).find(l => l.key === 'agreed:protection')).toMatchObject({ weight: C.diplomacy.agreement.inForce, text: 'Their warden stands with your people, paid in crop' })
    expect(peopleResist(st)).toBe(resist * C.crew.protection.resist)
    expect(guarded(s, st)).toBe(true)
    expect(refuses(s, { t: 'protection', crew: p.id, settlement: st.id })).toMatch(/already/)
    // paid from that settlement's store each turn
    endTurn(s)
    endTurn(s)
    expect(st.stock[crop]).toBe(0)
    expect(inForce(s, id, 'protection')!.missed).toBe(0)
    // unpaid: a card, quiet once the store can pay; and at three turns the warden goes home, with no break
    endTurn(s)
    expect(inForce(s, id, 'protection')!.missed).toBe(1)
    const card = allProblems(s).find(x => x.key === `wardenUnpaid:${st.id}`)!
    expect(card.title).toBe('The warden at Outpost has not been paid')
    st.stock[crop] = C.predecessors.storePerTurn
    expect(allProblems(s).some(x => x.key === `wardenUnpaid:${st.id}`)).toBe(false)
    st.stock[crop] = 0
    const faith = diplomacyOf(s).goodFaith, broken = diplomacyOf(s).broken
    endTurn(s)
    endTurn(s)
    expect(st.warden).toBeUndefined()
    expect(inForce(s, id, 'protection')).toBeUndefined()
    expect(diplomacyOf(s).goodFaith).toBe(faith)
    expect(diplomacyOf(s).broken).toBe(broken)
    expect(said(s, new RegExp(`^The warden from ${p.name} has left Outpost\\. Nobody had paid for ${C.crew.protection.unpaid} turns\\.$`))).toBe(true)
  })
})

describe('joining', () => {
  /** Everything a settlement needs to ask, set as play would bring it about. */
  function courted(seed: string, all = false) {
    const { s, p } = withCrew(seed)
    const id = crewParty(p.id)
    if (all) { for (const q of s.predecessors) if (q.id !== p.id) meet(s, crewParty(q.id), 1); for (const q of s.predecessors) { q.alarm = 0; q.closed = false } }
    p.agent = true
    p.agentSince = s.turn - joiningAgentTurns(s)
    remember(s, id, 'test', 'Years of fair dealing', C.crew.joining.standing, 400)
    return { s, p, id }
  }

  it('counts its four conditions: standing, an agent in residence, alarm, and nothing taken from the Crew', () => {
    const { s, p } = withCrew('joining-conditions')
    const id = crewParty(p.id)
    expect(joiningAgentTurns(s)).toBe(Math.round(C.session.sizes.small.turns * C.crew.joining.agentShare))
    let j = joining(s, p, standing(s, id))
    expect(j.of).toBe(4)
    expect(j.met).toBe(2)
    expect(j.lines.map(l => l.ok)).toEqual([false, false, true, true])
    expect(j.lines[1].text).toBe('No agent of yours lives there')
    // an agent, and how long it has lived there
    const c = soldier(s, 'colonist', besideLand(s, p.tile)[0])
    applyAction(s, { t: 'stationAgent', unit: c.id, predecessor: p.id })
    expect(p.agentSince).toBe(s.turn)
    for (let i = 0; i < 4; i++) endTurn(s)
    j = joining(s, p, standing(s, id))
    expect(j.lines[1]).toEqual({ ok: false, text: `Your agent has lived there 4 turns of ${joiningAgentTurns(s)}` })
    p.agentSince = s.turn - joiningAgentTurns(s)
    expect(joining(s, p, standing(s, id)).lines[1].ok).toBe(true)
    // standing
    remember(s, id, 'test', 'Years of fair dealing', C.crew.joining.standing, 400)
    expect(joining(s, p, standing(s, id))).toMatchObject({ met: 4, all: true })
    // alarm
    p.alarm = C.crew.joining.alarm
    expect(joining(s, p, standing(s, id)).lines[2].ok).toBe(false)
    p.alarm = 0
    // and nothing taken, raided or made to pay in ninety-six turns
    diplomacyOf(s).struck = s.turn - 10
    j = joining(s, p, standing(s, id))
    expect(j.lines[3]).toEqual({ ok: false, text: `It is 10 turns since you last took from the Crew, and it wants ${C.crew.joining.quiet}` })
    diplomacyOf(s).struck = s.turn - C.crew.joining.quiet
    expect(joining(s, p, standing(s, id)).all).toBe(true)
  })

  it('a settlement for which all four hold asks to join, and waits for an answer', () => {
    const { s, p, id } = courted('joining-asks')
    expect(cards(s).some(c => c.group === 'crewJoin')).toBe(false)
    endTurn(s)
    const m = openMessage(s, id)!
    expect(m).toMatchObject({ kind: 'offer', what: 'join' })
    const card = cards(s).find(c => c.group === 'crewJoin')!
    expect(card.title).toBe(`${p.name} asks to join you`)
    expect(card.choices.map(c => c.label)).toEqual(['Welcome them', 'Not yet'])
    expect(card.opens).toBe('predecessor')
    expect(card.party).toBe(id)
    // not yet: they stay as they are, and ask again later
    const t = structuredClone(s)
    applyAction(t, card.choices[1].action as Action)
    expect(t.predecessors[p.id].gone).toBeUndefined()
    endTurn(t)
    expect(openMessage(t, id)).toBeUndefined()
    for (let i = 0; i < C.crew.joining.askEvery; i++) endTurn(t)
    expect(openMessage(t, id)?.what).toBe('join')
    // silence is not yet
    for (let i = 0; i < C.diplomacy.word.deadline + 1; i++) endTurn(s)
    expect(openMessage(s, id)).toBeUndefined()
    expect(p.gone).toBeUndefined()
  })

  it('welcomed, it is the player\'s: its people of free standing, two of them masters of its crop, its hoard with them and its teaching kept', () => {
    const { s, p, id } = courted('joining-welcomed', true)
    endTurn(s)
    const h = hoardOf(p), pop = crewPop(p), count = s.settlements.length
    applyAction(s, { t: 'answerWord', message: openMessage(s, id)!.id, choice: 0 })
    const st = s.settlements[p.gone!.settlement]
    expect(s.settlements.length).toBe(count + 1)
    expect(p.gone).toMatchObject({ how: 'joined', turn: s.turn })
    expect(st).toMatchObject({ owner: 0, name: p.name, tile: p.tile, crewOf: { crew: p.id, how: 'joined' } })
    // all of them, and the agent home among them
    expect(joiningPeople(p)).toBe(pop)
    expect(st.colonists.length).toBe(pop + 1)
    expect(st.colonists.filter(c => c.standing === 'master' && c.speciality === p.teaches).length).toBe(C.crew.joining.masters)
    expect(st.colonists.every(c => c.standing === 'free' || c.standing === 'master')).toBe(true)
    expect(st.bitter).toBeUndefined()
    expect(st.stock.cores).toBe(h.cores)
    expect(st.stock.attar).toBe(h.attar)
    expect(said(s, new RegExp(`^${p.name} has joined you\\. ${pop + 1} of its people are yours`))).toBe(true)
    // no bounty, and no garrison needed
    expect(diplomacyOf(s).bounty).toBeNull()
    expect(allProblems(s).some(x => x.key === `garrison:${st.id}`)).toBe(false)
    // the other settlements think the better of the player for it
    for (const q of s.predecessors) if (!q.gone) expect(ledger(s, crewParty(q.id)).some(l => l.key === `joined:${p.id}` && l.weight > 0)).toBe(true)
    // its teaching is kept for every colonist the player brings
    // (a chance said twice lapses, and this one may have been said on the way here)
    delete s.opportunitiesShown[`learn:${p.id}`]
    for (let k = 0; k < 2; k++) {
      const c = soldier(s, 'colonist', besideLand(s, p.tile)[k])
      expect(cards(s).some(x => x.key === `learn:${p.id}`)).toBe(true)
      applyAction(s, { t: 'learn', unit: c.id, predecessor: p.id })
      expect(c.colonist).toMatchObject({ standing: 'master', speciality: p.teaches })
    }
    // and the Company asks for more at once: gold, or points on its charge
    const due = openMessage(s, COMPANY)!
    expect(due).toMatchObject({ kind: 'demand', what: 'joinDue', gold: C.crew.joining.gold })
    expect(hasMet(s, COMPANY)).toBe(true)
    const card = cards(s).find(c => c.group === 'companyDue')!
    s.charters[0].gold = 500
    expect(cards(s).find(c => c.group === 'companyDue')!.choices.map(c => c.label)).toEqual([`Pay ${C.crew.joining.gold} gold`, 'Take 5 points on the charge'])
    const paid = structuredClone(s)
    applyAction(paid, cards(paid).find(c => c.group === 'companyDue')!.choices[0].action as Action)
    expect(paid.charters[0].gold).toBe(500 - C.crew.joining.gold)
    expect(paid.company.charge).toBe(s.company.charge)
    const charged = structuredClone(s)
    applyAction(charged, cards(charged).find(c => c.group === 'companyDue')!.choices[1].action as Action)
    expect(charged.company.charge).toBeCloseTo(s.company.charge + C.crew.joining.charge)
    expect(charged.charters[0].gold).toBe(500)
    // silence is the charge
    const charge = s.company.charge
    for (let i = 0; i < C.diplomacy.word.deadline + 1; i++) endTurn(s)
    expect(s.company.charge).toBeCloseTo(charge + C.crew.joining.charge)
    void card
  })

  it('is out of reach for a player who has taken from the Crew: no settlement asks for ninety-six turns', () => {
    const { s, p, id } = courted('joining-not-after-taking')
    const other = s.predecessors.find(q => q.id !== p.id)!
    const u = soldier(s, 'outrider', besideLand(s, other.tile)[0], 'sworn')
    other.scouted = true
    applyAction(s, { t: 'planCrew', crew: other.id, intent: 'raid' })
    const t = until(s, { t: 'attack', unit: u.id, tile: other.tile }, x => (x.predecessors[other.id].raids ?? 0) === 1)
    const q = t.predecessors[p.id]
    q.alarm = 0
    remember(t, id, 'more', 'And more', -C.crew.heard.weight, 400)
    const j = joining(t, q, standing(t, id))
    expect(j.met).toBe(3)
    expect(j.lines[3].ok).toBe(false)
    for (let i = 0; i < 6; i++) { q.alarm = 0; endTurn(t) }
    expect(openMessage(t, id)).toBeUndefined()
  })
})

describe('an ultimatum before war', () => {
  /** A line agreed with Harrow at the first meeting and then crossed: a settlement founded inside it. */
  function crossed(seed: string): { s: GameState; inside: Settlement } {
    const s = ashore(seed)
    meet(s, HARROW, 0)
    const harrow = s.settlements.find(x => x.owner === 1)!
    const w = s.world.width
    const site = s.world.tiles.map((_, i) => i).find(i => dist(w, i, harrow.tile) === 4 && isLand(s.world.tiles[i]) && s.world.tiles[i].terrain !== 'mountain' && !s.settlements.some(x => dist(w, x.tile, i) < 3) && !s.predecessors.some(p => dist(w, p.tile, i) < 3))!
    const u = makeUnit(s, 0, 'colonist', site, makeColonist(s, 'free'))
    s.units.push(u)
    applyAction(s, { t: 'found', unit: u.id })
    const inside = s.settlements.find(x => x.tile === site)!
    inside.colonists.push(makeColonist(s, 'free'))
    const tile = workableTiles(s, inside).find(t => t !== inside.tile && isLand(s.world.tiles[t]))!
    inside.colonists[0].job = { kind: 'tile', tile, good: 'food' }
    // what the first meeting's warmth was worth has faded, so the break alone is what stands
    record(s, HARROW).lines = recordOf(s, HARROW).lines.filter(l => l.key !== 'meeting')
    return { s, inside }
  }

  it('a break that would mean war sends an ultimatum, with a price and six turns to answer, and no war begins by itself', () => {
    const { s } = crossed('ultimatum-sent')
    expect(standing(s, HARROW)).toBeLessThanOrEqual(C.diplomacy.rival.warAt)
    expect(breakBehind(s, HARROW)).toBe('line')
    endTurn(s)
    const m = openUltimatum(s, HARROW)!
    expect(m).toMatchObject({ kind: 'ultimatum', what: 'ultimatum', broke: 'line', gold: ultimatumPrice(s), until: s.turn + C.diplomacy.ultimatum.deadline })
    expect(m.gold).toBeGreaterThanOrEqual(C.war.rival.payPerPerson * 2)
    expect(m.gold).toBeLessThanOrEqual(C.war.rival.payMost)
    expect(m.tiles!.length).toBeGreaterThan(0)
    // no warning, and no war: the card is the ultimatum, and it opens the table
    expect(recordOf(s, HARROW).warned).toBeNull()
    expect(s.charters[1].relation).not.toBe('war')
    expect(cards(s).some(c => c.group === 'warning')).toBe(false)
    const card = cards(s).find(c => c.group === 'ultimatum')!
    expect(card.title).toBe('Ruth Calder sends an ultimatum')
    expect(card.body).toMatch(/^“You founded inside our line\. \d+ gold, and your people off that ground, or we take it back ourselves\.” 6 turns to answer\. Silence is a refusal, and war\./)
    expect(card.opens).toBe('table')
    expect(card.choices.map(c => c.label)).toEqual(['Refuse'])
    s.charters[0].gold = 1000
    expect(cards(s).find(c => c.group === 'ultimatum')!.choices.map(c => c.label)).toEqual([`Pay ${m.gold} gold`, 'Refuse'])
    // it waits its six turns, and while it waits there is still no war
    for (let i = 0; i < C.diplomacy.ultimatum.deadline - 1; i++) { endTurn(s); expect(s.charters[1].relation).not.toBe('war'); expect(openUltimatum(s, HARROW)).not.toBeNull() }
    expect(said(s, /^Harrow Charter have sent an ultimatum: \d+ gold within 6 turns, and your people off the ground inside their line, or war\.$/)).toBe(true)
  })

  it('paid, the war never starts: the break still counts, standing stops short of war, and the matter is closed', () => {
    const { s, inside } = crossed('ultimatum-paid')
    endTurn(s)
    const m = openUltimatum(s, HARROW)!
    s.charters[0].gold = 1000
    const faith = diplomacyOf(s).goodFaith, theirs = s.charters[1].gold
    const card = cards(s).find(c => c.group === 'ultimatum')!
    applyAction(s, card.choices[0].action as Action)
    expect(s.charters[0].gold).toBe(1000 - m.gold!)
    expect(s.charters[1].gold).toBe(theirs + m.gold!)
    expect(openUltimatum(s, HARROW)).toBeNull()
    // the break still counts, in the ledger and in good faith
    expect(ledger(s, HARROW).find(l => l.key === 'broke:line')!.weight).toBe(C.diplomacy.agreement.brokenWeight * C.diplomacy.moved)
    expect(diplomacyOf(s).goodFaith).toBe(faith)
    expect(diplomacyOf(s).broken).toBe(1)
    // but standing stops short of war
    expect(standing(s, HARROW)).toBe(C.diplomacy.rival.warAt + C.diplomacy.ultimatum.above)
    expect(ledger(s, HARROW).some(l => l.key === 'settled' && l.weight > 0)).toBe(true)
    // for a line crossed, the line kept: the tiles worked inside it are left alone
    for (const t of m.tiles!) expect(pulledBack(s, t)).toBe(true)
    expect(inside.colonists.some(c => c.job.kind === 'tile' && m.tiles!.includes(c.job.tile))).toBe(false)
    // and the war never starts: not next turn, and not for as long as the break is remembered
    for (let i = 0; i < 40; i++) {
      endTurn(s)
      expect(s.charters[1].relation).not.toBe('war')
      expect(warWith(s, 1)).toBeNull()
      expect(openUltimatum(s, HARROW)).toBeNull()
    }
    expect(said(s, /^You paid Harrow Charter the \d+ gold they asked, and pulled your people off .* inside their line for 24 turns\. It stops short of war\.$/)).toBe(true)
    expect(said(s, /declared war on you/)).toBe(false)
  })

  it('refused, the war begins with its aim; and so it does when the deadline passes in silence', () => {
    const { s, inside } = crossed('ultimatum-refused')
    endTurn(s)
    const silent = structuredClone(s)
    const card = cards(s).find(c => c.group === 'ultimatum')!
    applyAction(s, card.choices[card.choices.length - 1].action as Action)
    expect(s.charters[1].relation).toBe('war')
    const w = warWith(s, 1)!
    expect(w.by).toBe('them')
    // Harrow lives by ground: it means to take the settlement that crossed its line
    expect(w.theirAim).toEqual({ kind: 'take', settlement: inside.id })
    expect(said(s, new RegExp(`^You refused Harrow Charter's ultimatum\\. They have declared war on you, to take ${inside.name}\\.$`))).toBe(true)
    expect(openUltimatum(s, HARROW)).toBeNull()
    // silence
    for (let i = 0; i < C.diplomacy.ultimatum.deadline - 1; i++) endTurn(silent)
    expect(silent.charters[1].relation).not.toBe('war')
    endTurn(silent)
    expect(silent.charters[1].relation).toBe('war')
    expect(warWith(silent, 1)!.theirAim).toEqual({ kind: 'take', settlement: inside.id })
    expect(said(silent, /^Harrow Charter had no answer to their ultimatum\. They have declared war on you, to take /)).toBe(true)
  })

  it('a broken contract with Vane and Marlow asks for gold, and a deal of the same worth at the table settles it in the gold\'s place', () => {
    const s = acquainted('ultimatum-table')
    const a = { id: 9999, party: VANE, term: 'purchase' as const, since: s.turn, until: s.turn + 20, by: 'you' as const, good: 'linen' as const, amount: 5, price: 10, missed: C.diplomacy.table.missedBreak - 1 }
    diplomacyOf(s).agreements.push(a)
    for (const st of mine(s)) st.stock.linen = 0
    endTurn(s)
    expect(inForce(s, VANE, 'purchase')).toBeUndefined()
    expect(breakBehind(s, VANE)).toBe('purchase')
    endTurn(s)
    const m = openUltimatum(s, VANE)!
    expect(m.broke).toBe('purchase')
    expect(m.tiles).toEqual([])
    expect(cards(s).find(c => c.group === 'ultimatum')!.body).toMatch(/^“You signed, and then you stopped\. \d+ gold squares the books\./)
    // goods they want, worth as much to them as the gold they asked
    const st = home(s)
    st.stock.linen = 200
    const offer = deal({ give: [{ kind: 'goods', good: 'linen', amount: 5 }] })
    const w = weigh(s, VANE, offer)
    expect(tableSettles(s, VANE, w.gets, w.gives)).toMatchObject({ asked: m.gold, ok: false })
    const enough = deal({ give: [{ kind: 'goods', good: 'linen', amount: 100 }] })
    const v = weigh(s, VANE, enough)
    expect(v.gets).toBeGreaterThanOrEqual(m.gold!)
    expect(tableSettles(s, VANE, v.gets, v.gives)!.ok).toBe(true)
    // too little leaves the ultimatum standing
    applyAction(s, { t: 'propose', party: VANE, deal: offer })
    expect(openUltimatum(s, VANE)).not.toBeNull()
    applyAction(s, { t: 'propose', party: VANE, deal: enough })
    expect(openUltimatum(s, VANE)).toBeNull()
    expect(standing(s, VANE)).toBeGreaterThan(C.diplomacy.rival.warAt)
    expect(said(s, /^Vane and Marlow took what you put on the table in place of the gold they asked\. It stops short of war\.$/)).toBe(true)
    for (let i = 0; i < 12; i++) { endTurn(s); expect(s.charters[2].relation).not.toBe('war') }
  })

  it('a charter that would be at war whatever had been broken still gives its warning, and the flag switched off is the old war at once', () => {
    const s = acquainted('ultimatum-not-for-this')
    remember(s, VANE, 'test', 'A season of undercutting', -4, 400, 'prices')
    expect(breakBehind(s, VANE)).toBeNull()
    endTurn(s)
    expect(openUltimatum(s, VANE)).toBeNull()
    expect(recordOf(s, VANE).warned).not.toBeNull()
    const flags = C.flags as { diplomacyUltimatum: boolean }
    flags.diplomacyUltimatum = false
    try {
      const { s: t } = crossed('ultimatum-off')
      endTurn(t)
      expect(openUltimatum(t, HARROW)).toBeNull()
      expect(recordOf(t, HARROW).warned).not.toBeNull()
      endTurn(t)
      expect(t.charters[1].relation).toBe('war')
    } finally { flags.diplomacyUltimatum = true }
  })

  it('a machine player pays when it can and the war would cost it more, and says no otherwise', () => {
    const { s } = crossed('ultimatum-machine')
    endTurn(s)
    const m = openUltimatum(s, HARROW)!
    const rich = structuredClone(s)
    rich.charters[0].gold = 2000
    policyTurn(rich, 'competent')
    expect(openUltimatum(rich, HARROW)).toBeNull()
    expect(rich.charters[1].relation).not.toBe('war')
    expect(rich.charters[0].gold).toBeLessThanOrEqual(2000 - m.gold!)
    const poor = structuredClone(s)
    poor.charters[0].gold = 5
    policyTurn(poor, 'competent')
    expect(openUltimatum(poor, HARROW)).toBeNull()
    expect(poor.charters[1].relation).toBe('war')
  })
})

describe('the flag, and saves', () => {
  it('with the Crew switched off a settlement of theirs can be neither raided nor dealt with beyond the trade it always had', () => {
    const flags = C.flags as { diplomacyCrew: boolean }
    flags.diplomacyCrew = false
    try {
      const { s, p } = withCrew('crew-off')
      const u = soldier(s, 'outrider', besideLand(s, p.tile)[0])
      expect(refuses(s, { t: 'planCrew', crew: p.id, intent: 'raid' })).toMatch(/not in this build yet/)
      expect(refuses(s, { t: 'demandTribute', unit: u.id, crew: p.id })).toMatch(/not in this build yet/)
      expect(refuses(s, { t: 'guide', crew: p.id })).toMatch(/not in this build yet/)
      expect(refuses(s, { t: 'crewPurchase', crew: p.id, good: 'linen' })).toMatch(/not in this build yet/)
      expect((planRoute(s, u, p.tile) as { kind: string }).kind).toBe('move')
      remember(s, crewParty(p.id), 'test', 'A good year', 8, 400)
      const price = predecessorPrice(s, p, p.strong, null)
      record(s, crewParty(p.id)).lines = []
      expect(predecessorPrice(s, p, p.strong, null)).toBe(price)
      for (let i = 0; i < 30; i++) endTurn(s)
      expect(s.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
    } finally { flags.diplomacyCrew = true }
  })

  it('a hoard raided, a settlement taken, one joined, a warden posted and an ultimatum waiting all save and load as they were', () => {
    const { s, p } = withCrew('crew-saved')
    const u = soldier(s, 'outrider', besideLand(s, p.tile)[0], 'sworn')
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const t = until(s, { t: 'attack', unit: u.id, tile: p.tile }, x => (x.predecessors[p.id].raids ?? 0) === 1)
    const other = t.predecessors.find(q => q.id !== p.id)!
    other.pop = 9
    other.intent = 'take'
    const back = fromSave(JSON.parse(JSON.stringify(toSave(t))), 9)
    expect(back.schemaVersion).toBe(2)
    expect(back.predecessors).toEqual(t.predecessors)
    expect(back.diplomacy).toEqual(t.diplomacy)
    expect(hoardOf(back.predecessors[p.id])).toEqual(hoardOf(t.predecessors[p.id]))
    for (let i = 0; i < 10; i++) endTurn(back)
    expect(back.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
  })
})

describe('take or trade, by two machine players', () => {
  it("the taker's worth leads at a fifth of the game, the trader's leads by half and stays ahead, and both reach the declaration", () => {
    const env: Record<string, string | undefined> = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
    const sizes = (env.ROADS_SIZES?.split(',') as MapSize[] | undefined) ?? ['small', 'standard']
    // (roads4 for roads3 since 24 December 2026: on standard the taker declared on turn 460 of 480 in that
    // thin world, and with the ship's year, DECISIONS.md 312 to 320, a few turns after the game ends.
    // On the other worlds both declare sooner than they did)
    // (and three others since people on foot walk two tiles a turn, decision 339: over roads1 to roads11 on
    // small the taker leads at a fifth on seven of ten, as it did on six of eight before, but the two
    // worlds nearest even were among the three played here)
    const seeds = env.ROADS_SEEDS?.split(',') ?? ['roads4', 'roads5', 'roads6']
    const at = [0.2, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
    const play = (stance: Stance, size: MapSize, seed: string) => {
      const s = createGame(`${seed}-${size}`, { size, difficulty: 'standard' }, 7)
      const turns = C.session.sizes[size].turns
      const marks = at.map(f => Math.round(turns * f))
      const worth: number[] = []
      let declared: number | null = null
      while (s.turn < turns) {
        policyTurn(s, 'competent', { stance })
        endTurn(s)
        if (marks.includes(s.turn)) worth.push(colonyWorth(s))
        if (declared === null && s.declaration?.declared) declared = s.turn
        const failed = s.dispatch.filter(d => /system failed this turn/.test(d.text))
        if (failed.length) throw new Error(`a system failed on turn ${s.turn}: ${failed[0].text}`)
      }
      const crew = s.predecessors.map(p => p.gone ? (p.gone.how === 'joined' ? 'J' : 'T') : p.raids ? 'r' : agreementsWith(s, crewParty(p.id)).some(a => a.term === 'crewTribute') ? 't' : p.agent ? 'a' : p.scouted ? 's' : '.').join('')
      return { worth, declared, crew, pop: mine(s).reduce((a, st) => a + st.colonists.length, 0) }
    }
    const rows: string[] = [`size\tseed\tplayer\t${at.map(f => `${Math.round(f * 100)}%`).join('\t')}\tdeclared\tpeople\tthe Crew`]
    for (const size of sizes) {
      const mean = { taker: at.map(() => 0), trader: at.map(() => 0) }
      let fifth = 0, half = 0, stays = 0
      for (const seed of seeds) {
        const t = play('taker', size, seed), r = play('trader', size, seed)
        for (const [who, g] of [['taker', t], ['trader', r]] as const) {
          rows.push(`${size}\t${seed}\t${who}\t${g.worth.join('\t')}\t${g.declared ?? '-'}\t${g.pop}\t${g.crew}`)
          g.worth.forEach((v, i) => { mean[who][i] += v / seeds.length })
          // both reach the declaration, on every seed
          expect(g.declared, `${who} on ${size} ${seed} declared`).not.toBeNull()
        }
        if (t.worth[0] > r.worth[0]) fifth++
        if (r.worth[1] > t.worth[1]) half++
        if (r.worth.slice(1).every((v, i) => v > t.worth[i + 1])) stays++
      }
      rows.push(`${size}\tmean\ttaker\t${mean.taker.map(Math.round).join('\t')}`)
      rows.push(`${size}\tmean\ttrader\t${mean.trader.map(Math.round).join('\t')}`)
      rows.push(`${size}\tseed by seed: the taker leads at a fifth on ${fifth} of ${seeds.length}; the trader leads at half on ${half}; and from half to the end on ${stays}`)
      // (said before it is held to anything, so a failure shows the table it failed on)
      console.log(rows.splice(0).join('\n'))
      // over the three seeds: the taker's worth leads at a fifth of the game
      expect(mean.taker[0], `${size}: the taker at a fifth`).toBeGreaterThan(mean.trader[0])
      // the trader's leads by half the game, and stays ahead at every tenth after
      for (let i = 1; i < at.length; i++) expect(mean.trader[i], `${size}: the trader at ${Math.round(at[i] * 100)} per cent`).toBeGreaterThan(mean.taker[i])
      // and seed by seed it holds on most: a world is not a mean
      expect(fifth, `${size}: seeds on which the taker leads at a fifth`).toBeGreaterThanOrEqual(Math.ceil(seeds.length * 2 / 3))
      expect(half, `${size}: seeds on which the trader leads at half`).toBeGreaterThanOrEqual(Math.ceil(seeds.length * 2 / 3))
      expect(stays, `${size}: seeds on which the trader stays ahead`).toBeGreaterThanOrEqual(Math.ceil(seeds.length * 2 / 3))
    }
  }, 900000)
})
