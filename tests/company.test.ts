// The Company and the declaration, phase 5 of the diplomacy and conquest build (docs/builds, section
// 10): the assessor's demand and its two counter-offers, the Company's cut and its bounty reported
// with his face, pledged ships coming the day the charter is torn up and the pick by chance as the
// fallback, the wardens of settlements that joined fielded as the player's units, and a bitter
// settlement with no garrison opening its gates to a wave.

import { describe, it, expect, afterEach } from 'vitest'
import { applyAction, type Action } from '../src/sim/actions'
import { C } from '../src/sim/constants'
import { makeUnit, isArmed, maxMoves, unitAttack, unitDefence } from '../src/sim/units'
import { makeColonist } from '../src/sim/labour'
import { makeContext } from '../src/sim/turn'
import { neighbours8, isLand, dist } from '../src/sim/worldgen'
import { deriveQueue, unitLabel } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { foundSettlement } from '../src/sim/settlement'
import { playRng } from '../src/sim/rng'
import { sellPrice } from '../src/sim/market'
import { fight, spawnHostile } from '../src/sim/military'
import { diplomacyOf, charterParty, crewParty, COMPANY, inForce, agree, remember, openMessage, hasMet } from '../src/sim/ledger'
import { ledger } from '../src/sim/diplomacy'
import { warWith, settlementFalls, companyCutOf } from '../src/sim/war'
import { aimChoices } from '../src/sim/conquest'
import { hoardOf, wardensOf, joiningAgentTurns } from '../src/sim/crew'
import {
  companyOn, points, demandLeft, demandTime, firstDemand, goodsForDemand, goodsWords, riseInGoods, counterProblem, demandWords, demandChoices, countersMissing,
  pledgers, pledgeStops, wardensToField, gatesAt, gatesAtRisk, bitterAndOpen, faceOf,
} from '../src/sim/company'
import { allProblems } from '../src/sim/problems'
import { policyTurn } from '../src/sim/policy'
import { toSave, fromSave, type SaveState } from '../src/io/save'
import type { GameState, Settlement, UnitKind, PredecessorSettlement, Wave } from '../src/sim/state'
import { ashore, meet, acquainted } from './helpers'

const HARROW = charterParty(1), VANE = charterParty(2), SABLE = charterParty(3)
const endTurn = (s: GameState) => applyAction(s, { t: 'endTurn' })
const refuses = (s: GameState, a: Action): string => { try { applyAction(s, a); return '' } catch (e) { return (e as Error).message } }
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const home = (s: GameState) => mine(s).find(x => x.tile === s.charters[0].landing)!
const theirs = (s: GameState, id: number) => s.settlements.filter(x => x.owner === id)
const cards = (s: GameState) => { const q = deriveQueue(s, SYSTEMS); return [...q.shown, ...q.folded].flatMap(g => g.items) }
const said = (s: GameState, re: RegExp) => s.dispatch.find(d => re.test(d.text))
const wardens = (s: GameState) => s.units.filter(u => u.owner === 0 && (u.kind === 'warden' || u.kind === 'mountedWarden'))

const FLAGS = C.flags as { diplomacyCompany: boolean }
afterEach(() => { FLAGS.diplomacyCompany = true })

function besideLand(s: GameState, tile: number): number[] {
  return neighbours8(s.world.width, s.world.height, tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(x => x.tile === n))
}

function soldier(s: GameState, owner: number, kind: UnitKind, tile: number) {
  const u = makeUnit(s, owner, kind, tile, owner === 0 ? makeColonist(s, 'free') : null)
  u.order = owner === 0 ? { kind: 'reserve' } : null
  s.units.push(u)
  return u
}

/** A demand from the Company, open this turn, with the purse and the first settlement's store set. */
function demanded(seed: string, gold = 500, stock: Partial<Record<'linen' | 'dye' | 'timber' | 'arms' | 'cordage', number>> = { linen: 60, dye: 20 }): GameState {
  const s = ashore(seed)
  s.charters[0].gold = gold
  for (const st of mine(s)) for (const g of Object.keys(st.stock) as (keyof typeof st.stock)[]) st.stock[g] = 0
  for (const [g, n] of Object.entries(stock)) home(s).stock[g as 'linen'] = n ?? 0
  s.company.demand = { turnOffered: s.turn, rise: 0.03, good: 'linen' }
  return s
}

/** The charter torn up by the game's own action, with resolve where it must be. */
function declareNow(s: GameState) {
  for (const st of mine(s)) st.resolve = 1
  applyAction(s, { t: 'declare' })
  return s.declaration!
}

/** A wave of one unit that comes ashore on a tile when the turn ends. */
function waveOnto(s: GameState, tile: number): Wave {
  const d = s.declaration!
  const wave: Wave = { id: d.nextWaveId++, units: [{ kind: 'regulars', quality: 'raw' }], target: tile, at: tile, turnsToLand: 1, landed: false, excluded: [] }
  d.waves.push(wave)
  return wave
}

/** A second settlement for a charter, a few tiles from its first, with so many people. */
function second(s: GameState, id: number, pop = 6): Settlement {
  const w = s.world.width
  const first = theirs(s, id)[0]
  for (let r = 3; r < 9; r++) for (let i = 0; i < s.world.tiles.length; i++) {
    const t = s.world.tiles[i]
    if (dist(w, i, first.tile) !== r || !isLand(t) || t.terrain === 'mountain') continue
    if (s.settlements.some(x => dist(w, x.tile, i) < 3) || s.predecessors.some(p => dist(w, p.tile, i) < 3)) continue
    const st = foundSettlement(s, i, id, [], `Second of ${id}`)
    st.abstractPop = pop
    st.seen = { turn: s.turn, pop, buildings: { ...st.buildings } }
    return st
  }
  throw new Error('no ground for a second settlement')
}

/** A settlement taken from a charter and kept: bitter, with the unit that took it standing in it. */
function kept(seed: string, id = 3) {
  const s = acquainted(seed)
  const st = second(s, id)
  applyAction(s, { t: 'declareWar', party: charterParty(id), aim: aimChoices(s, id).find(a => a.kind === 'take' && a.settlement === st.id) ?? { kind: 'take', settlement: st.id } })
  const u = soldier(s, 0, 'militia', besideLand(s, st.tile)[0])
  settlementFalls(s, st, 0, makeContext(s), u)
  s.charters[0].gold = 5000
  applyAction(s, { t: 'fall', settlement: st.id, choice: 'keep' })
  return { s, st, u }
}

/** A settlement of the Crew that has joined the player, by the game's own word and answer. */
function joined(seed: string, teaches?: PredecessorSettlement['teaches'], alarm = 0) {
  const s = ashore(seed)
  const w = s.world.width
  const p = s.predecessors.slice().sort((a, b) => dist(w, a.tile, home(s).tile) - dist(w, b.tile, home(s).tile))[0]
  const id = crewParty(p.id)
  meet(s, id, 1)
  for (const q of s.predecessors) { q.alarm = 0; q.closed = false }
  if (teaches) p.teaches = teaches
  else if (p.teaches === 'madder') p.teaches = 'flax'
  p.agent = true
  p.agentSince = s.turn - joiningAgentTurns(s)
  remember(s, id, 'test', 'Years of fair dealing', C.crew.joining.standing + 4, 400)
  endTurn(s)
  p.alarm = alarm
  const had = wardensOf(s, p)
  applyAction(s, { t: 'answerWord', message: openMessage(s, id)!.id, choice: 0 })
  const st = s.settlements[p.gone!.settlement]
  // the Company's due for them, paid, so nothing else is waiting
  s.charters[0].gold = 1000
  const due = openMessage(s, COMPANY)
  if (due) applyAction(s, { t: 'answerWord', message: due.id, choice: 0 })
  return { s, p, st, had }
}

describe("the assessor's demand", () => {
  it('is his card: his face, his words, and Accept, Pay part in goods, Buy time and Refuse, each with what it does', () => {
    const s = demanded('assessor-card')
    expect(companyOn()).toBe(true)
    expect(firstDemand(s)).toBe(true)
    const card = cards(s).find(c => c.key === 'demand')!
    expect(card.party).toBe(COMPANY)
    expect(card.group).toBe('demand')
    expect(card.opens).toBe('demand')
    expect(card.title).toBe('The Company demands 3 points more on its charge')
    expect(demandWords(s)).toBe("I'm the Company's assessor for this coast. Your charge is going up 3 points. I can take part of it in goods, or give you time, at a price.")
    expect(card.body).toBe(`“${demandWords(s)}” ${C.market.demandDeadline} more turns to answer. Silence is acceptance.`)
    expect(card.choices.map(c => c.label)).toEqual(['Accept', 'Pay part in goods', 'Buy time', 'Refuse'])
    expect(card.choices.every(c => !!c.hint)).toBe(true)
    expect(card.choices[0].hint).toBe('The charge rises from 5 to 8 per cent, for good.')
    expect(card.choices[1].hint).toMatch(/^He takes .* from The Landing: 200 gold's worth at the Company's price\. The charge rises to 6\.5 per cent, not 8\.$/)
    expect(card.choices[2].hint).toBe('60 gold, and the demand waits 12 turns more. Nothing else changes yet.')
    expect(card.choices[3].hint).toMatch(/^The Company strikes linen from your charter/)
    // the Company is met at this demand, and the line that says so carries his face
    endTurn(s)
    expect(hasMet(s, COMPANY)).toBe(true)
    expect(said(s, /^The Company's assessor for this coast has made himself known/)!.party).toBe(COMPANY)
    // a later demand is in other words: he has introduced himself already
    applyAction(s, { t: 'answerDemand', accept: true })
    endTurn(s)
    s.company.demand = { turnOffered: s.turn, rise: 0.03, good: 'linen' }
    expect(firstDemand(s)).toBe(false)
    expect(demandWords(s)).toBe('The Company has looked at your account again. Your charge is going up 3 points. I can take part of it in goods, or give you time, at a price.')
  })

  it('never offers a counter that cannot be made: no goods where the stores do not hold them, no time the purse cannot pay for', () => {
    const s = demanded('assessor-none', 40, { linen: 3 })
    expect(goodsForDemand(s)).toBeNull()
    expect(demandChoices(s).map(c => c.label)).toEqual(['Accept', 'Refuse'])
    expect(countersMissing(s)).toEqual(["Your stores do not hold 200 gold's worth of goods he would take.", 'It would take 60 gold.'])
    expect(refuses(s, { t: 'answerDemand', accept: true, counter: 'goods' })).toMatch(/do not hold 200 gold's worth/)
    expect(refuses(s, { t: 'answerDemand', accept: true, counter: 'time' })).toBe('It would take 60 gold.')
    expect(s.company.demand).not.toBeNull()
    // what a colony cannot spare is never taken, nor what is promised to someone else
    const t = demanded('assessor-keeps', 40, { arms: 400 })
    t.settlements[home(t).id].stock.tooling = 400
    t.settlements[home(t).id].stock.horses = 400
    expect(goodsForDemand(t)).toBeNull()
    const u = demanded('assessor-promised', 40, { linen: 400 })
    expect(goodsForDemand(u)).not.toBeNull()
    meet(u, VANE, 1)
    agree(u, VANE, 'purchase', 24, { by: 'you', good: 'linen', amount: 5, price: 9, missed: 0 })
    expect(goodsForDemand(u)).toBeNull()
  })

  it("part paid in goods: 200 gold's worth leaves the stores at the Company's price, and half the rise is taken off", () => {
    const s = demanded('assessor-goods')
    const parts = goodsForDemand(s)!
    const worth = parts.reduce((a, p) => a + p.worth, 0)
    expect(worth).toBeGreaterThanOrEqual(C.company.goods.worth)
    // no more of the last good than reaches the sum
    const last = parts[parts.length - 1]
    expect(worth - sellPrice(s, last.good)).toBeLessThan(C.company.goods.worth)
    // the good the demand is about goes first
    expect(parts[0].good).toBe('linen')
    for (const p of parts) expect(p.worth).toBe(p.amount * sellPrice(s, p.good))
    expect(riseInGoods(0.03)).toBe(0.015)
    const had = { linen: home(s).stock.linen, dye: home(s).stock.dye, gold: s.charters[0].gold, charge: s.company.charge, accepted: s.company.demandsAccepted }
    const words = goodsWords(s, parts)
    applyAction(s, { t: 'answerDemand', accept: true, counter: 'goods' })
    expect(s.company.demand).toBeNull()
    expect(s.company.charge).toBeCloseTo(had.charge + 0.015)
    expect(points(s.company.charge)).toBe('6.5')
    expect(s.charters[0].gold).toBe(had.gold)
    expect(home(s).stock.linen).toBe(had.linen - parts.filter(p => p.good === 'linen').reduce((a, p) => a + p.amount, 0))
    expect(home(s).stock.dye).toBe(had.dye - parts.filter(p => p.good === 'dye').reduce((a, p) => a + p.amount, 0))
    // it is an acceptance: the Company counts it, remembers it, and sets its next demand by it
    expect(s.company.demandsAccepted).toBe(had.accepted + 1)
    expect(ledger(s, COMPANY).find(l => l.key === 'demand')!.text).toBe('Accepted its higher charge')
    expect(s.company.nextDemandTurn).toBeGreaterThan(s.turn)
    const line = said(s, /^You paid part of the Company's demand in goods/)!
    expect(line.text).toBe(`You paid part of the Company's demand in goods: the assessor took ${words}. Its charge on consignments is now 6.5 per cent, not 8.`)
    expect(line.party).toBe(COMPANY)
  })

  it('time bought: the deadline moves twelve turns for sixty gold, once, and silence at the end of it is still acceptance', () => {
    const s = demanded('assessor-time', 100, {})
    expect(demandChoices(s).map(c => c.label)).toEqual(['Accept', 'Buy time', 'Refuse'])
    const left = demandLeft(s)
    expect(left).toBe(C.market.demandDeadline)
    applyAction(s, { t: 'answerDemand', accept: true, counter: 'time' })
    expect(s.charters[0].gold).toBe(40)
    expect(s.company.demand).toMatchObject({ extended: 12 })
    expect(demandLeft(s)).toBe(left + 12)
    expect(s.company.charge).toBe(0.05)
    expect(said(s, /^You paid the assessor 60 gold for time\. The demand waits 12 turns more\.$/)!.party).toBe(COMPANY)
    expect(demandTime(s)).toBe('16 more turns to answer')
    // once a demand: it is not offered again, and is refused if asked for
    s.charters[0].gold = 500
    expect(demandChoices(s).map(c => c.label)).toEqual(['Accept', 'Refuse'])
    expect(refuses(s, { t: 'answerDemand', accept: true, counter: 'time' })).toBe('He has given you time once already.')
    expect(demandWords(s)).toMatch(/^You have had your time\./)
    // the demand is still open through every turn that was bought, and silence then accepts
    for (let i = 0; i < left + 12; i++) { endTurn(s); expect(s.company.demand).not.toBeNull() }
    expect(demandLeft(s)).toBe(0)
    expect(demandTime(s)).toBe('This is the last turn to answer')
    endTurn(s)
    expect(s.company.demand).toBeNull()
    expect(s.company.charge).toBeCloseTo(0.08)
    expect(said(s, /^The Company took your silence as acceptance\.$/)).toBeDefined()
  })

  it('accept and refuse stay as they were, and with the flag off there is nothing else', () => {
    const s = demanded('assessor-plain')
    const t = structuredClone(s)
    applyAction(s, { t: 'answerDemand', accept: true })
    expect(s.company.charge).toBeCloseTo(0.08)
    applyAction(t, { t: 'answerDemand', accept: false })
    expect(t.company.charge).toBe(0.05)
    expect(t.company.embargoed).toEqual(['linen'])
    FLAGS.diplomacyCompany = false
    const off = demanded('assessor-off')
    expect(companyOn()).toBe(false)
    const card = cards(off).find(c => c.key === 'demand')!
    expect(card.party).toBeUndefined()
    expect(card.choices.map(c => c.label)).toEqual(['Accept', 'Refuse, lose linen'])
    expect(card.body).toMatch(/^Accept and the charge rises to 8 per cent for good\./)
    expect(refuses(off, { t: 'answerDemand', accept: true, counter: 'goods' })).toMatch(/yes or no in this build/)
    expect(refuses(off, { t: 'answerDemand', accept: true, counter: 'time' })).toMatch(/yes or no in this build/)
    applyAction(off, { t: 'answerDemand', accept: true })
    expect(off.company.charge).toBeCloseTo(0.08)
    expect(off.dispatch.some(d => d.party !== undefined)).toBe(false)
  })

  it('a machine that would accept pays part in goods while the game is young, and plainly accepts later', () => {
    const s = demanded('assessor-machine', 500, { linen: 80, dye: 30 })
    policyTurn(s, 'competent')
    expect(s.company.demand).toBeNull()
    expect(s.company.charge).toBeCloseTo(0.065)
    const late = demanded('assessor-machine', 500, { linen: 80, dye: 30 })
    late.turn = Math.ceil(C.session.sizes.small.turns * C.autopilot.company.goodsUntil) + 1
    late.company.demand!.turnOffered = late.turn
    policyTurn(late, 'competent')
    expect(late.company.charge).toBeCloseTo(0.08)
    // where the charge has gone as high as it will bear, it buys time, waits it out, and refuses
    const high = demanded('assessor-machine-high', 500, {})
    high.company.charge = C.autopilot.policies.competent.acceptChargeTo
    policyTurn(high, 'competent')
    expect(high.company.demand).toMatchObject({ extended: 12 })
    expect(high.charters[0].gold).toBeLessThanOrEqual(440)
    for (let i = 0; i < 40 && high.company.demand; i++) { policyTurn(high, 'competent'); if (high.company.demand) endTurn(high) }
    expect(high.company.demand).toBeNull()
    expect(high.company.embargoed).toContain('linen')
    expect(high.company.charge).toBe(C.autopilot.policies.competent.acceptChargeTo)
  })
})

describe("the Company's cut and its bounty, reported", () => {
  it("the cut of a conquest is a line with the assessor's face, and so is what is kept back from a payment", () => {
    const s = acquainted('cut-face')
    const st = second(s, 3)
    applyAction(s, { t: 'declareWar', party: SABLE, aim: { kind: 'take', settlement: st.id } })
    settlementFalls(s, st, 0, makeContext(s), soldier(s, 0, 'militia', besideLand(s, st.tile)[0]))
    const cut = companyCutOf(s, st)
    expect(cut).toBeGreaterThan(10)
    s.charters[0].gold = 10
    applyAction(s, { t: 'fall', settlement: st.id, choice: 'keep' })
    const line = said(s, /^The Company took its cut of /)!
    expect(line.text).toBe(`The Company took its cut of ${st.name}: ${cut} gold, a quarter of what its store is worth. The purse had 10; the other ${cut - 10} comes out of your next payment.`)
    expect(line).toMatchObject({ kind: 'company', party: COMPANY, settlement: st.id })
    expect(faceOf(s, line.party)).toBe(COMPANY)
    s.company.payments.push({ due: s.turn + 1, gold: cut + 100, word: 0 })
    endTurn(s)
    expect(said(s, /^The Company kept \d+ gold of your payment against its cut of what you took\.$/)).toMatchObject({ kind: 'company', party: COMPANY })
    expect(diplomacyOf(s).owed).toBe(0)
  })

  it("the bounty on cores raided from the Crew is a line of its own with his face, beside the raid's", () => {
    const s = ashore('bounty-face')
    const w = s.world.width
    const p = s.predecessors.slice().sort((a, b) => dist(w, a.tile, home(s).tile) - dist(w, b.tile, home(s).tile))[0]
    meet(s, crewParty(p.id), 1)
    for (const q of s.predecessors) { q.alarm = 0; q.closed = false }
    if (p.teaches === 'madder') p.teaches = 'flax'
    const u = soldier(s, 0, 'outrider', besideLand(s, p.tile)[0])
    u.quality = 'sworn'
    const cores = Math.ceil(hoardOf(p).cores / 2)
    applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    let t: GameState | null = null
    for (let k = 1; k < 200 && !t; k++) {
      const x = structuredClone(s)
      x.rng.play = playRng(k * 7919)
      applyAction(x, { t: 'attack', unit: u.id, tile: p.tile })
      if ((x.predecessors[p.id].raids ?? 0) === 1) t = x
    }
    expect(t).not.toBeNull()
    const gold = cores * C.crew.bounty
    const line = said(t!, /^The Company paid its bounty on /)!
    expect(line.text).toBe(`The Company paid its bounty on ${cores} cores from ${p.name}: ${gold} gold.`)
    expect(line).toMatchObject({ kind: 'company', party: COMPANY, tile: p.tile })
    expect(line.why).toMatch(/^8 gold a core, about half the open price, paid at once\. For 24 turns after a bounty your own people's grievance gathers at three quarters/)
    // the raid's own line still says it, as the brief has it
    expect(said(t!, new RegExp(`The Company paid ${gold} gold for the cores\\.$`))).toBeDefined()
    // one bounty, one line; and none of it once the charter is torn up
    expect(t!.dispatch.filter(d => /^The Company paid its bounty/.test(d.text)).length).toBe(1)
    // tribute's bounty is reported once, when the first of it is paid, and not every turn after
    const v = structuredClone(s)
    v.predecessors[p.id].alarm = 0
    applyAction(v, { t: 'planCrew', crew: p.id, intent: null })
    applyAction(v, { t: 'demandTribute', unit: u.id, crew: p.id })
    for (let i = 0; i < 4; i++) endTurn(v)
    const told = v.dispatch.filter(d => /^The Company pays its bounty on the cores/.test(d.text))
    expect(told.length).toBe(1)
    expect(told[0]).toMatchObject({ party: COMPANY, text: `The Company pays its bounty on the cores ${p.name} hands over: ${C.crew.tribute.cores * C.crew.bounty} gold a turn, for as long as they pay.` })
    // with the flag off the bounty is still paid, and nothing more is said of it
    FLAGS.diplomacyCompany = false
    let off: GameState | null = null
    for (let k = 1; k < 200 && !off; k++) {
      const x = structuredClone(s)
      x.rng.play = playRng(k * 7919)
      applyAction(x, { t: 'attack', unit: u.id, tile: p.tile })
      if ((x.predecessors[p.id].raids ?? 0) === 1) off = x
    }
    expect(off!.charters[0].gold).toBe(s.charters[0].gold + gold)
    expect(off!.dispatch.some(d => /^The Company paid its bounty/.test(d.text))).toBe(false)
  })
})

describe('at the declaration: pledged ships', () => {
  it('a charter that pledged sends its ships the day the charter is torn up: four tenths of the fleet never sails', () => {
    const s = acquainted('pledge-comes')
    agree(s, SABLE, 'pledge', 0, { by: 'them', open: true })
    expect(pledgers(s).map(c => c.id)).toEqual([3])
    s.company.fleetStrength = 20
    const d = declareNow(s)
    expect(d.pledged).toEqual([{ charter: 3, units: 8 }])
    expect(s.company.fleetPool!.length).toBe(12)
    expect(d.intervened).toBe(3)
    // kept, and so over: it is in force no longer
    expect(inForce(s, SABLE, 'pledge')).toBeUndefined()
    const line = said(s, /^Ines Varga kept the pledge\./)!
    expect(line.text).toBe(`Ines Varga kept the pledge. The Sable Company's ships have put out between you and the Company, and 2 lie off ${home(s).name}. 8 of the recall fleet will never sail: 12 still to come.`)
    expect(line).toMatchObject({ kind: 'war', party: SABLE })
    // its ships lie off the Landing: theirs, on the water, and they neither raid nor leave
    const ships = s.units.filter(u => u.owner === 3 && u.pledged !== undefined)
    expect(ships.length).toBe(C.company.pledge.ships)
    for (const u of ships) {
      expect(u.kind).toBe('cutter')
      expect(s.world.tiles[u.tile].terrain).toBe('water')
      expect(dist(s.world.width, u.tile, home(s).tile)).toBeLessThanOrEqual(2)
    }
    const at = ships.map(u => u.tile)
    const lighter = s.units.find(u => u.owner === 0 && u.kind === 'lighter')
    if (lighter) lighter.cargo = { linen: 20 }
    for (let i = 0; i < 5; i++) endTurn(s)
    expect(s.units.filter(u => u.owner === 3 && u.pledged !== undefined).map(u => u.tile)).toEqual(at)
    expect(s.dispatch.some(d => /Sable Company.* met your/.test(d.text))).toBe(false)
    // wartime grievance buys nobody else's: the pledge was the intervention
    s.declaration!.interventionProgress = C.military.interventionGrievance * 2
    endTurn(s)
    expect(s.declaration!.intervened).toBe(3)
    expect(s.dispatch.some(d => /have put their ships between you and the Company/.test(d.text))).toBe(false)
    // the war over, they go home
    s.declaration!.won = true
    endTurn(s)
    expect(s.units.some(u => u.pledged !== undefined)).toBe(false)
    expect(said(s, /^The Sable Company's ships have gone home\. The pledge was kept to the end\.$/)).toMatchObject({ party: SABLE })
  })

  it('each further pledge kept counts half the one before, and a charter at war keeps none', () => {
    expect(pledgeStops(20, 0)).toBe(8)
    expect(pledgeStops(20, 1)).toBe(4)
    expect(pledgeStops(20, 2)).toBe(2)
    const s = acquainted('pledge-two')
    agree(s, HARROW, 'pledge', 0, { by: 'them', open: true })
    agree(s, VANE, 'pledge', 0, { by: 'them', open: true })
    agree(s, SABLE, 'pledge', 0, { by: 'them', open: true })
    s.charters[3].relation = 'war'
    expect(pledgers(s).map(c => c.id)).toEqual([1, 2])
    s.company.fleetStrength = 20
    const d = declareNow(s)
    expect(d.pledged).toEqual([{ charter: 1, units: 8 }, { charter: 2, units: 4 }])
    expect(s.company.fleetPool!.length).toBe(8)
    expect(s.units.filter(u => u.pledged !== undefined).length).toBe(4)
    // a charter whose ships lie off the Landing and then goes to war with the player takes them home
    s.charters[1].relation = 'war'
    endTurn(s)
    expect(s.units.filter(u => u.owner === 1 && u.pledged !== undefined).length).toBe(0)
    expect(s.units.filter(u => u.owner === 2 && u.pledged !== undefined).length).toBe(2)
  })

  it('the fallback: with nobody pledged, wartime grievance buys the ships of a charter at peace, picked by chance', () => {
    const s = acquainted('pledge-fallback')
    s.company.fleetStrength = 20
    const d = declareNow(s)
    expect(d.pledged).toBeUndefined()
    expect(d.intervened).toBeNull()
    expect(s.company.fleetPool!.length).toBe(20)
    expect(s.units.some(u => u.pledged !== undefined)).toBe(false)
    // only a charter at peace comes: one that is tense does not
    for (const id of [HARROW, VANE, SABLE]) remember(s, id, 'staged', 'Set for the test', -5, 400)
    for (const k of [1, 2, 3]) s.charters[k].relation = 'tense'
    const none = structuredClone(s)
    none.declaration!.interventionProgress = C.military.interventionGrievance
    endTurn(none)
    expect(none.declaration!.intervened).toBeNull()
    const one = structuredClone(s)
    one.charters[2].relation = 'peace'
    remember(one, VANE, 'staged', 'Set for the test', 4, 400)
    one.declaration!.interventionProgress = C.military.interventionGrievance
    const before = one.company.fleetPool!.length
    endTurn(one)
    expect(one.declaration!.intervened).toBe(2)
    expect(one.company.fleetPool!.length).toBe(before - Math.floor(before * 0.4))
    expect(said(one, /^Vane and Marlow have put their ships between you and the Company\. 8 units will never sail\.$/)).toMatchObject({ party: VANE })
    // with the flag off a pledge waits for wartime grievance, as phases 2 to 4 had it
    FLAGS.diplomacyCompany = false
    const off = acquainted('pledge-off')
    agree(off, SABLE, 'pledge', 0, { by: 'them', open: true })
    off.company.fleetStrength = 20
    declareNow(off)
    expect(off.declaration!.intervened).toBeNull()
    expect(off.company.fleetPool!.length).toBe(20)
    off.declaration!.interventionProgress = C.military.interventionGrievance
    off.declaration!.waves.push({ id: 99, units: [], target: home(off).tile, at: home(off).tile, turnsToLand: 0, landed: true, excluded: [] })
    for (let i = 0; i < 3 && off.declaration!.intervened === null; i++) endTurn(off)
    expect(off.declaration!.intervened).toBe(3)
    expect(off.units.some(u => u.pledged !== undefined)).toBe(false)
  })

  it('a pledge in a game saved after declaring by an earlier build is kept on the next turn', () => {
    const s = acquainted('pledge-save')
    agree(s, SABLE, 'pledge', 0, { by: 'them', open: true })
    FLAGS.diplomacyCompany = false
    s.company.fleetStrength = 20
    declareNow(s)
    FLAGS.diplomacyCompany = true
    const back = fromSave(JSON.parse(JSON.stringify(toSave(s))) as SaveState, 9)
    expect(back.declaration!.pledged).toBeUndefined()
    endTurn(back)
    expect(back.declaration!.pledged).toEqual([{ charter: 3, units: 8 }])
    expect(back.declaration!.intervened).toBe(3)
  })
})

describe('at the declaration: the wardens of settlements that joined', () => {
  it('a settlement that joined keeps its wardens as they stood, and fields them as the player\'s units when the charter is torn up', () => {
    const { s, p, st, had } = joined('wardens-field')
    expect(had).toMatchObject({ all: 1, mounted: false })
    expect(st.crewOf).toMatchObject({ crew: p.id, how: 'joined', wardens: 1, mounted: false, hardened: false })
    expect(wardensToField(s)).toEqual([{ st, n: 1, mounted: false }])
    // not before the declaration
    endTurn(s)
    expect(wardens(s).length).toBe(0)
    declareNow(s)
    const [u] = wardens(s)
    expect(wardens(s).length).toBe(1)
    expect(u).toMatchObject({ owner: 0, kind: 'warden', tile: st.tile, home: st.id, colonist: null, quality: 'raw', order: { kind: 'garrison', settlement: st.id } })
    expect(st.crewOf!.fielded).toBe(s.turn)
    expect(wardensToField(s)).toEqual([])
    const names = C.diplomacy.speakers
    const line = said(s, /has sent the wardens to stand with you/)!
    expect(line.text).toBe(`${names[p.id % names.length]} of ${st.name} has sent the wardens to stand with you. One warden stands in ${st.name}, yours to move.`)
    expect(line).toMatchObject({ kind: 'war', party: crewParty(p.id), settlement: st.id })
    // a warden is an armed unit of militia strength, and is named for what it is
    expect(isArmed(u.kind)).toBe(true)
    expect(unitLabel(u.kind)).toBe('A warden')
    expect(maxMoves(u)).toBe(C.military.units.militia.moves)
    expect(unitAttack(u, 'open')).toBe(C.military.units.militia.attack)
    expect(unitDefence(u, true)).toBe(C.military.units.militia.defence)
    // it is the player's to move by the ordinary action, and is fielded once only
    const to = besideLand(s, st.tile)[0]
    u.moves = maxMoves(u)
    applyAction(s, { t: 'moveUnit', unit: u.id, path: [to] })
    expect(u.tile).toBe(to)
    endTurn(s)
    endTurn(s)
    expect(wardens(s).length).toBe(1)
    expect(s.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
  })

  it('where the speaker leads the wardens they ride, of an outrider\'s strength; armed by a charter, they are hardened', () => {
    const { s, st } = joined('wardens-mounted', 'madder')
    expect(st.crewOf).toMatchObject({ wardens: 1, mounted: true })
    st.crewOf!.hardened = true
    declareNow(s)
    const [u] = wardens(s)
    expect(u).toMatchObject({ kind: 'mountedWarden', quality: 'hardened', home: st.id })
    expect(unitLabel(u.kind)).toBe('A mounted warden')
    expect(maxMoves(u)).toBe(C.military.units.outrider.moves)
    expect(unitAttack(u, 'open')).toBe(C.military.units.outrider.attack + C.military.qualityStep)
    expect(said(s, /One mounted warden stands in /)).toBeDefined()
    // beaten, a mounted warden fights on on foot; beaten on foot, a warden goes home
    const tile = besideLand(s, st.tile)[0]
    u.tile = tile
    u.order = { kind: 'reserve' }
    const from = besideLand(s, tile).find(t => t !== st.tile)!
    const charge = (k: number) => { s.units = s.units.filter(x => x.owner !== -1); const foe = spawnHostile(s, -1, 'horse', from, 'hardened'); s.rng.play = playRng(k * 31); fight(s, foe, tile, makeContext(s)) }
    for (let k = 1; k < 400 && u.kind === 'mountedWarden'; k++) charge(k)
    expect(u.kind).toBe('warden')
    expect(said(s, /The mounted warden lost their horse and fights on on foot\.$/)).toBeDefined()
    for (let k = 1; k < 400 && s.units.includes(u); k++) charge(k)
    expect(s.units.includes(u)).toBe(false)
    expect(said(s, new RegExp(`The warden was beaten, and has gone home to ${st.name}\\.$`))).toBeDefined()
  })

  it('more than one where its alarm had them, one that joins after the declaration fields them at once, and a taken settlement fields none', () => {
    const { s, st } = joined('wardens-many', undefined, 0.15)
    // its alarm was low, as joining asks: one warden. A game in which it stood higher is set by hand
    st.crewOf!.wardens = 3
    delete st.crewOf!.mounted
    expect(wardensToField(s)).toEqual([{ st, n: 3, mounted: true }])
    // a settlement that was taken has no wardens to send
    const other = mine(s).find(x => x.id !== st.id)!
    other.crewOf = { crew: 99, how: 'taken' }
    declareNow(s)
    expect(wardens(s).filter(u => u.home === st.id).length).toBe(3)
    expect(wardens(s).every(u => u.kind === 'mountedWarden')).toBe(true)
    expect(said(s, /3 mounted wardens stand in /)).toBeDefined()
    expect(wardens(s).some(u => u.home === other.id)).toBe(false)
    // a save from the phase before carries no count: it fields the one every settlement has
    delete other.crewOf
    const late = mine(s).find(x => x.id !== st.id && x.tile !== s.charters[0].landing) ?? home(s)
    late.crewOf = { crew: s.predecessors[0].id, how: 'joined' }
    endTurn(s)
    expect(wardens(s).filter(u => u.home === late.id).length).toBe(C.crew.wardens.base)
    // with the flag off nobody is fielded
    FLAGS.diplomacyCompany = false
    const { s: off } = joined('wardens-off')
    declareNow(off)
    endTurn(off)
    expect(wardens(off).length).toBe(0)
  })

  it('wardens standing in a settlement are its garrison', () => {
    const { s, st } = joined('wardens-garrison')
    declareNow(s)
    st.bitter = { until: s.turn + 48, from: 3, idle: 0 }
    expect(bitterAndOpen(s, st)).toBe(false)
    s.units = s.units.filter(u => u.home !== st.id)
    expect(bitterAndOpen(s, st)).toBe(true)
  })
})

describe('at the declaration: bitter gates', () => {
  it('a kept settlement with no garrison opens its gates to a wave that lands within six tiles: taken without a fight, and its old charter\'s again', () => {
    const { s, st, u } = kept('gates-open')
    expect(st.bitter).toMatchObject({ from: 3 })
    st.buildings.works = 1
    st.stock.linen = 40
    declareNow(s)
    // garrisoned, nothing is at risk
    expect(gatesAtRisk(s)).toEqual([])
    s.units = s.units.filter(x => x !== u)
    expect(gatesAtRisk(s)).toEqual([st])
    const shore = besideLand(s, st.tile)[0]
    expect(gatesAt(s, shore)).toEqual([st])
    // the card that says there is no garrison says what a wave would do, and counts it down
    const wave = waveOnto(s, shore)
    const card = allProblems(s).find(x => x.key === `garrison:${st.id}`)!
    expect(card.title).toBe(`${st.name} would open its gates`)
    expect(card.body).toMatch(new RegExp(`A wave lands in 1 turn\\. If it comes ashore within 6 tiles while ${st.name} stands like this, the gates open and the Company takes it without a fight\\.`))
    const fights = s.dispatch.length
    endTurn(s)
    expect(wave.landed).toBe(true)
    expect(st.owner).toBe(3)
    expect(st.bitter).toBeUndefined()
    expect(st.colonists.length).toBe(0)
    expect(st.abstractPop).toBeGreaterThan(0)
    expect(st.buildings.works).toBe(0)
    const line = said(s, /opened its gates to the Company's wave/)!
    expect(line.text).toBe(`${st.name} opened its gates to the Company's wave. The Company took it without a fight, threw down its works and has given it back to The Sable Company.`)
    expect(line).toMatchObject({ kind: 'loss', party: COMPANY })
    // without a fight: nothing was fought at it
    expect(s.dispatch.slice(fights).some(d => new RegExp(`attacked .* at ${st.name}`).test(d.text))).toBe(false)
    // and the war with its old charter is the worse for it
    expect(warWith(s, 3)?.events.some(e => /opened its gates to the Company/.test(e.text)) ?? true).toBe(true)
    expect(gatesAtRisk(s)).toEqual([])
  })

  it('a garrison keeps them shut, and so does distance', () => {
    const { s, st, u } = kept('gates-shut')
    declareNow(s)
    expect(u.tile).toBe(st.tile)
    waveOnto(s, besideLand(s, st.tile)[0])
    const t = structuredClone(s)
    endTurn(s)
    expect(s.settlements[st.id].owner).toBe(0)
    expect(said(s, /opened its gates/)).toBeUndefined()
    // no garrison, and a wave more than six tiles off: they stay shut that turn
    const w = t.world.width
    t.units = t.units.filter(x => x.id !== u.id)
    t.declaration!.waves = []
    const far = t.world.tiles.map((_, i) => i).find(i => isLand(t.world.tiles[i]) && t.world.tiles[i].terrain !== 'mountain' && dist(w, i, st.tile) === C.company.gates.reach + 1 && !t.settlements.some(x => x.tile === i))!
    expect(gatesAt(t, far)).toEqual([])
    waveOnto(t, far)
    endTurn(t)
    expect(t.settlements[st.id].owner).toBe(0)
    expect(said(t, /opened its gates/)).toBeUndefined()
    // and before the charter is torn up there is no wave to open them to
    const { s: v, st: x, u: g } = kept('gates-peace')
    v.units = v.units.filter(y => y !== g)
    expect(gatesAtRisk(v)).toEqual([])
    expect(allProblems(v).find(y => y.key === `garrison:${x.id}`)!.title).toBe(`${x.name} has no garrison`)
  })

  it('one that was the Crew\'s has no charter to go back to: its people walk out, and the Company has the empty place', () => {
    const { s, st, u } = kept('gates-crew')
    const p = s.predecessors[0]
    st.bitter = { until: s.turn + 48, from: -1, idle: 0, crew: p.id }
    st.stock.cores = 20
    declareNow(s)
    s.units = s.units.filter(x => x !== u)
    waveOnto(s, besideLand(s, st.tile)[0])
    const people = st.colonists.length
    expect(people).toBeGreaterThan(0)
    endTurn(s)
    expect(st.owner).toBe(0)
    expect(st.colonists.length).toBe(0)
    expect(st.bitter).toBeUndefined()
    expect(said(s, /opened its gates to the Company's wave\. The Company took it without a fight and carried off half the store\.$/)).toMatchObject({ party: COMPANY })
    expect(said(s, new RegExp(`^The people of ${st.name} have walked out`))).toBeDefined()
  })

  it('with the flag off the gates stay shut, and it rises in its own time', () => {
    FLAGS.diplomacyCompany = false
    const { s, st, u } = kept('gates-off')
    declareNow(s)
    s.units = s.units.filter(x => x !== u)
    expect(gatesAtRisk(s)).toEqual([])
    waveOnto(s, besideLand(s, st.tile)[0])
    endTurn(s)
    expect(said(s, /opened its gates/)).toBeUndefined()
    expect(allProblems(s).find(x => x.key === `garrison:${st.id}`)?.title ?? `${st.name} has no garrison`).toBe(`${st.name} has no garrison`)
  })
})
