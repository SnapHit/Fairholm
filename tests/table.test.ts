// Diplomacy, phase 2 (docs/builds/diplomacy-and-conquest.md, section 7): the table and how a party
// values a deal, every term but the Crew's, keeping and breaking, word with a deadline and what
// silence means, agents with rivals, the rivals' dealings with each other, the queue's ceiling with
// three rivals talking, and a whole game in which a machine makes agreements and keeps them.
// Everything a player could do goes through applyAction, as the interface does; what a hundred
// turns of play would bring about is set by hand and said so where it is.

import { describe, it, expect } from 'vitest'
import { applyAction, createGame } from '../src/sim/actions'
import { C } from '../src/sim/constants'
import { deriveQueue } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { makeUnit } from '../src/sim/units'
import { makeColonist } from '../src/sim/labour'
import { foundSettlement } from '../src/sim/settlement'
import { neighbours8, isLand, dist } from '../src/sim/worldgen'
import { policyTurn } from '../src/sim/policy'
import { sellPrice } from '../src/sim/market'
import { toSave, fromSave, type SaveState } from '../src/io/save'
import { ledger, standing } from '../src/sim/diplomacy'
import { charterParty, recordOf, diplomacyOf, hasMet, inForce, record, remember, agreementsWith, ensureDiplomacy, openMessage, sendMessage } from '../src/sim/ledger'
import { weigh, tip, reply, acceptanceFactor, termWorth, worthToYou, agentReport, settlementWorth, surplusOf, emptyDeal, purseOf } from '../src/sim/table'
import { wordCard, purchaseOffer } from '../src/sim/word'
import { rivalView, dealBetween, goToWar, coalition, takesTooMuch, noteCapture, betweenTurn } from '../src/sim/between'
import { makeContext } from '../src/sim/turn'
import type { GameState, Deal, Term, PartyId } from '../src/sim/state'
import { acquainted, ashore, meet } from './helpers'

const HARROW = charterParty(1), VANE = charterParty(2), SABLE = charterParty(3)
const endTurn = (s: GameState) => applyAction(s, { t: 'endTurn' })
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const home = (s: GameState) => mine(s)[0]
const deal = (d: Partial<Deal>): Deal => ({ give: [], ask: [], both: [], ...d })
const propose = (s: GameState, party: PartyId, d: Partial<Deal>) => applyAction(s, { t: 'propose', party, deal: deal(d) })
const refused = (s: GameState, party: PartyId, d: Partial<Deal>) => { try { propose(s, party, d); return null } catch (e) { return (e as Error).message } }
/** A line of their ledger set by hand, to put a party where a test wants it. */
const stand = (s: GameState, id: PartyId, weight: number) => remember(s, id, 'staged', 'Set for the test', weight, 200)
const cards = (s: GameState) => { const q = deriveQueue(s, SYSTEMS); return [...q.shown, ...q.folded].flatMap(g => g.items) }
/** A rival with gold in its purse and people enough to send goods. */
function rich(s: GameState) {
  for (const ch of s.charters.slice(1)) { ch.gold = 300; for (const st of s.settlements.filter(x => x.owner === ch.id)) st.abstractPop = Math.max(st.abstractPop, 12) }
  s.charters[0].gold = 1000
}

describe('how a party values a deal', () => {
  it('wants 1.2 times what it gives at even standing, less 0.03 a point, and an even deal at about +6', () => {
    const s = acquainted('table-factor')
    rich(s)
    stand(s, VANE, -standing(s, VANE))
    expect(standing(s, VANE)).toBe(0)
    expect(acceptanceFactor(s, VANE)).toBeCloseTo(1.2)
    // 100 gold asked: 119 is not enough, 120 is
    expect(weigh(s, VANE, deal({ give: [{ kind: 'gold', amount: 119 }], ask: [{ kind: 'gold', amount: 100 }] })).ok).toBe(false)
    expect(weigh(s, VANE, deal({ give: [{ kind: 'gold', amount: 120 }], ask: [{ kind: 'gold', amount: 100 }] })).ok).toBe(true)
    stand(s, VANE, 6)
    expect(acceptanceFactor(s, VANE)).toBeCloseTo(1.02)
    stand(s, VANE, -3)
    expect(acceptanceFactor(s, VANE)).toBeCloseTo(1.29)
    expect(weigh(s, VANE, deal({ give: [{ kind: 'gold', amount: 128 }], ask: [{ kind: 'gold', amount: 100 }] })).ok).toBe(false)
    expect(weigh(s, VANE, deal({ give: [{ kind: 'gold', amount: 129 }], ask: [{ kind: 'gold', amount: 100 }] })).ok).toBe(true)
  })

  it('each term is worth what the brief gives it, and a party its own temperament', () => {
    const s = acquainted('table-worths')
    rich(s)
    const W = C.diplomacy.table.worth
    // a line: 15 a turn to Harrow, 5 to the others, and 5 a turn given by whoever keeps it
    expect(termWorth(s, HARROW, { kind: 'line' }, 'both')).toEqual({ gets: 15 * 48, gives: 5 * 48 })
    expect(termWorth(s, VANE, { kind: 'line' }, 'both')).toEqual({ gets: 5 * 48, gives: 5 * 48 })
    // passage 2 a turn, and Harrow, who lives by ground, weighs it double
    expect(termWorth(s, VANE, { kind: 'passage' }, 'give').gets).toBe(2 * 24)
    expect(termWorth(s, HARROW, { kind: 'passage' }, 'ask').gives).toBe(2 * 24 * 2)
    // a recall: 10 a turn to Sable, 4 to the others
    expect(termWorth(s, SABLE, { kind: 'recall' }, 'ask').gives).toBe(10 * 24)
    expect(termWorth(s, VANE, { kind: 'recall' }, 'give').gets).toBe(4 * 24)
    // gold one for one, goods at the Company's price, a quarter more among their wants (linen, for Vane)
    expect(termWorth(s, VANE, { kind: 'gold', amount: 70 }, 'give').gets).toBe(70)
    expect(termWorth(s, VANE, { kind: 'goods', good: 'ore', amount: 10 }, 'give').gets).toBe(10 * sellPrice(s, 'ore'))
    expect(termWorth(s, VANE, { kind: 'goods', good: 'linen', amount: 10 }, 'give').gets).toBe(10 * sellPrice(s, 'linen') * W.wanted)
    // a standing purchase: the difference between its price and the Company's, over its length,
    // and 3 a turn more to Vane and Marlow, who live by contracts
    const p: Term = { kind: 'purchase', good: 'ore', amount: 5, price: sellPrice(s, 'ore') }
    const toVane = termWorth(s, VANE, p, 'give'), toSable = termWorth(s, SABLE, p, 'give')
    expect(toSable.gets - toSable.gives).toBe(0)
    expect(toVane.gets - toVane.gives).toBe(3 * 24)
    // an agent 40 to the host; a pledge 400; a pact 3 a turn for each settlement the other holds
    expect(termWorth(s, VANE, { kind: 'agent' }, 'give')).toEqual({ gets: 40, gives: 0 })
    expect(termWorth(s, VANE, { kind: 'pledge' }, 'ask')).toEqual({ gets: 0, gives: 400 })
    const theirs = s.settlements.filter(x => x.owner === 2).length
    expect(termWorth(s, VANE, { kind: 'pact' }, 'both')).toEqual({ gets: 3 * 48 * mine(s).length, gives: 3 * 48 * theirs })
    // a settlement: 150 a person and its buildings at build cost
    const st = s.settlements.find(x => x.owner === 2)!
    st.abstractPop = 4
    const built = Object.values(st.buildings).filter(t => t > 0).length
    expect(settlementWorth(st)).toBe(4 * 150 + built * C.buildings.costs[1]!.frame * W.frame)
    expect(termWorth(s, VANE, { kind: 'cede', settlement: st.id }, 'ask').gives).toBe(settlementWorth(st))
  })

  it('names the one change that would tip a deal: take out what it will not give, or add a little gold', () => {
    const s = acquainted('table-tip')
    rich(s)
    home(s).stock.linen = 200
    // linen sold to Vane at the Company's price, and their pledge asked on top: not the pledge
    const d = deal({ give: [{ kind: 'purchase', good: 'linen', amount: 10, price: sellPrice(s, 'linen') }], ask: [{ kind: 'pledge' }] })
    expect(weigh(s, VANE, d).ok).toBe(false)
    const t = tip(s, VANE, d)!
    expect(t.label).toBe('Take out the pledge')
    expect(reply(s, VANE, d)).toBe("Not the pledge. Not yet. The rest we'd take.")
    expect(weigh(s, VANE, t.deal).ok).toBe(true)
    // a bare line is worth as much to Vane as it costs: a little gold tips it
    const line = deal({ both: [{ kind: 'line' }] })
    const t2 = tip(s, VANE, line)!
    expect(t2.label).toMatch(/^Add \d+ gold$/)
    expect(weigh(s, VANE, t2.deal).ok).toBe(true)
    // and to Harrow a line is worth three times what it costs: taken as it stands
    expect(weigh(s, HARROW, line).ok).toBe(true)
    expect(tip(s, HARROW, line)).toBeNull()
    // an empty table, and a deal that gives them nothing
    expect(reply(s, VANE, emptyDeal())).toBe('What did you have in mind?')
    expect(reply(s, VANE, deal({ ask: [{ kind: 'gold', amount: 5000 }] }))).toMatch(/gold to spare/)
  })

  it('a proposal they will not take is refused in their words and changes nothing', () => {
    const s = acquainted('table-refuse')
    rich(s)
    const snap = () => JSON.stringify({ ...toSave(s), savedAt: 0 })
    const before = snap()
    expect(refused(s, VANE, { ask: [{ kind: 'gold', amount: 100 }] })).toBe('And what do we get?')
    expect(refused(s, VANE, {})).toBe('There is nothing on the table.')
    expect(snap()).toBe(before)
  })
})

describe('each term', () => {
  it('gold and goods change hands at once, both ways', () => {
    const s = acquainted('term-swap')
    rich(s)
    home(s).stock.linen = 60
    const good = C.diplomacy.rivalWants[1].includes('linen') ? 'linen' as const : 'linen' as const
    const lives = (['timber', 'ore', 'metal', 'linen', 'cordage', 'dye', 'attar', 'horses', 'flax', 'hemp', 'madder'] as const).filter((_, i) => i % 3 === 1)
    const theirs = lives.find(g => g !== 'linen')!
    const gold = s.charters[0].gold, purse = purseOf(s, s.charters[2]), had = home(s).stock[theirs]
    propose(s, VANE, { give: [{ kind: 'goods', good, amount: 40 }], ask: [{ kind: 'goods', good: theirs, amount: 5 }, { kind: 'gold', amount: 20 }] })
    expect(home(s).stock.linen).toBe(20)
    expect(home(s).stock[theirs]).toBe(had + 5)
    expect(s.charters[0].gold).toBe(gold + 20)
    expect(purseOf(s, s.charters[2])).toBe(purse - 20)
    // nothing lasting was agreed, so nothing is in force
    expect(agreementsWith(s, VANE)).toEqual([])
    // more than the stores hold, or than they can send, is no term at all
    expect(refused(s, VANE, { give: [{ kind: 'goods', good: 'linen', amount: 500 }] })).toMatch(/do not hold/)
    expect(refused(s, VANE, { ask: [{ kind: 'goods', good: 'instruments', amount: 5 }], give: [{ kind: 'gold', amount: 500 }] })).toMatch(/no instruments to send/)
  })

  it('a standing purchase is a third market: goods out and gold in every turn, for its length, and then it was kept', () => {
    const s = acquainted('term-purchase')
    rich(s)
    home(s).buildings.storage = 3
    home(s).stock.linen = 400
    const price = sellPrice(s, 'linen')
    propose(s, VANE, { give: [{ kind: 'purchase', good: 'linen', amount: 10, price }] })
    const a = inForce(s, VANE, 'purchase')!
    expect(a).toMatchObject({ by: 'you', good: 'linen', amount: 10, price, until: s.turn + 24 })
    expect(ledger(s, VANE).find(l => l.key === 'agreed:purchase')?.weight).toBe(2)
    const gold = s.charters[0].gold, pressure = s.market.tables[0].linen.pressure
    home(s).orders = { ...home(s).orders, goods: { linen: { destination: { kind: 'hold' } } } }
    endTurn(s)
    expect(home(s).stock.linen).toBe(390)
    // paid at once and in full: no Company charge, no crossing, and no pressure on the Company's price
    expect(s.charters[0].gold).toBeGreaterThanOrEqual(gold + 10 * price)
    expect(s.market.tables[0].linen.pressure).toBeLessThanOrEqual(pressure)
    for (let i = 0; i < 23; i++) endTurn(s)
    expect(home(s).stock.linen).toBe(400 - 24 * 10)
    expect(inForce(s, VANE, 'purchase')).toBeUndefined()
    expect(diplomacyOf(s).kept).toBe(1)
    expect(diplomacyOf(s).goodFaith).toBe(1)
    // and the other way: they sell, the player pays, the goods come ashore at the first settlement
    const lives = (['timber', 'ore', 'metal', 'linen', 'cordage', 'dye', 'attar', 'horses', 'flax', 'hemp', 'madder'] as const).filter((_, i) => i % 3 === 1)
    const g = lives[0]
    const had = home(s).stock[g], purse = s.charters[0].gold
    propose(s, VANE, { ask: [{ kind: 'purchase', good: g, amount: 2, price: sellPrice(s, g) * 2 + 2 }] })
    const cost = 2 * inForce(s, VANE, 'purchase')!.price!
    endTurn(s)
    expect(home(s).stock[g]).toBeGreaterThanOrEqual(had + 2 - 1)
    expect(s.charters[0].gold).toBeLessThanOrEqual(purse - cost + 200)
  })

  it('tribute is gold every turn, either way', () => {
    const s = acquainted('term-tribute')
    rich(s)
    propose(s, VANE, { give: [{ kind: 'tribute', amount: 10 }] })
    const a = inForce(s, VANE, 'tribute')!
    expect(a).toMatchObject({ by: 'you', amount: 10 })
    const theirs = s.charters[2].gold
    s.charters[0].gold = 500
    endTurn(s)
    expect(s.charters[2].gold).toBeGreaterThanOrEqual(theirs + 10 - 1)
    // they would pay only what their people bring in
    s.charters[0].gold = 2000
    expect(refused(s, SABLE, { ask: [{ kind: 'tribute', amount: 500 }], give: [{ kind: 'gold', amount: 900 }] })).toMatch(/gold a turn/)
  })

  it('a line is kept by them and broken by founding inside it', () => {
    const s = acquainted('term-line')
    propose(s, HARROW, { both: [{ kind: 'line' }] })
    const a = inForce(s, HARROW, 'line')!
    expect(a.until).toBe(s.turn + 48)
    expect(refused(s, HARROW, { both: [{ kind: 'line' }] })).toBe('We have a line already.')
    // founding within six tiles of theirs breaks it: -4 for 48 turns, doubled for Harrow, and good faith down two
    const theirs = s.settlements.find(x => x.owner === 1)!
    const w = s.world.width
    const spot = s.world.tiles.map((_, i) => i).find(i => dist(w, i, theirs.tile) === 4 && isLand(s.world.tiles[i]) && s.world.tiles[i].terrain !== 'mountain' && !s.settlements.some(x => dist(w, x.tile, i) < 3) && !s.predecessors.some(p => dist(w, p.tile, i) < 3))!
    const u = makeUnit(s, 0, 'colonist', spot, makeColonist(s, 'free'))
    s.units.push(u)
    applyAction(s, { t: 'found', unit: u.id })
    expect(inForce(s, HARROW, 'line')).toBeUndefined()
    expect(ledger(s, HARROW).find(l => l.key === 'broke:line')?.weight).toBe(-8)
    expect(diplomacyOf(s).goodFaith).toBe(-2)
  })

  it('soldiers on their ground wear on them, and passage stops that', () => {
    const s = acquainted('term-passage')
    rich(s)
    const theirs = s.settlements.find(x => x.owner === 2)!
    const tile = neighbours8(s.world.width, s.world.height, theirs.tile).find(n => isLand(s.world.tiles[n]) && s.world.tiles[n].owner === 2)!
    const u = makeUnit(s, 0, 'militia', tile, makeColonist(s, 'free'))
    u.order = { kind: 'reserve' }
    s.units.push(u)
    for (let i = 0; i < 6; i++) endTurn(s)
    expect(ledger(s, VANE).find(l => l.key === 'trespass')?.weight).toBe(-1)
    stand(s, VANE, 4)
    propose(s, VANE, { ask: [{ kind: 'passage' }], give: [{ kind: 'gold', amount: 80 }] })
    expect(inForce(s, VANE, 'passage')).toMatchObject({ by: 'them' })
    for (let i = 0; i < 14; i++) endTurn(s)
    expect(ledger(s, VANE).find(l => l.key === 'trespass')).toBeUndefined()
    // attacking from it is a break
    const faith = diplomacyOf(s).goodFaith
    u.moves = 1
    applyAction(s, { t: 'attack', unit: u.id, tile: theirs.tile })
    expect(s.charters[2].relation).toBe('war')
    expect(agreementsWith(s, VANE)).toEqual([])
    expect(ledger(s, VANE).some(l => l.key === 'broke:passage')).toBe(true)
    expect(diplomacyOf(s).goodFaith).toBe(faith - 2)
  })

  it('maps lift the fog round their settlements, once', () => {
    const s = acquainted('term-maps', [1, 1, 1])
    const seen = () => s.world.tiles.filter(t => t.explored).length
    const before = seen()
    stand(s, HARROW, 8)
    s.charters[0].gold = 500
    const maps = deal({ both: [{ kind: 'maps' }] })
    applyAction(s, { t: 'propose', party: HARROW, deal: weigh(s, HARROW, maps).ok ? maps : tip(s, HARROW, maps)!.deal })
    expect(seen()).toBeGreaterThan(before)
    expect(recordOf(s, HARROW).maps).toBe(seen())
    // nothing new to show either way: not a term until one of them has seen more
    expect(refused(s, HARROW, { both: [{ kind: 'maps' }] })).toBe('Neither of us has anything new to show.')
  })

  it('a recall keeps their raiders home, and a raider of the player\'s seen in their waters breaks the player\'s own', () => {
    const s = acquainted('term-recall')
    rich(s)
    stand(s, SABLE, 8)
    s.units.push(makeUnit(s, 3, 'raider', s.world.splashdowns[3], null))
    propose(s, SABLE, { give: [{ kind: 'recall' }, { kind: 'gold', amount: 120 }], ask: [{ kind: 'recall' }] })
    expect(s.units.some(u => u.owner === 3 && u.kind === 'raider')).toBe(false)
    expect(agreementsWith(s, SABLE).map(a => a.by).sort()).toEqual(['them', 'you'])
    // a raider of the player's off their settlement
    const theirs = s.settlements.find(x => x.owner === 3)!
    const water = s.world.tiles.map((_, i) => i).find(i => s.world.tiles[i].terrain === 'water' && dist(s.world.width, i, theirs.tile) <= 2)!
    const r = makeUnit(s, 0, 'raider', water, null)
    r.order = { kind: 'reserve' }
    s.units.push(r)
    endTurn(s)
    expect(recordOf(s, SABLE).raiderSeen).toBe(s.turn)
    expect(agreementsWith(s, SABLE).some(a => a.by === 'you')).toBe(false)
    expect(ledger(s, SABLE).find(l => l.key === 'broke:recall')?.weight).toBe(-8)
    expect(diplomacyOf(s).goodFaith).toBe(-2)
  })

  it('a truce ends a war, sends their war parties home, and holds for 48 turns', () => {
    const s = acquainted('term-truce')
    rich(s)
    expect(refused(s, VANE, { both: [{ kind: 'truce' }] })).toBe('We are not at war.')
    s.charters[2].relation = 'war'
    s.charters[2].strength = 2
    const theirs = s.settlements.find(x => x.owner === 2)!
    s.units.push(makeUnit(s, 2, 'militia', neighbours8(s.world.width, s.world.height, theirs.tile).find(n => isLand(s.world.tiles[n]))!, null))
    // at war, nothing but peace and what pays for it can be put
    expect(refused(s, VANE, { both: [{ kind: 'line' }] })).toBe('Not while we are at war. Peace first.')
    // the player is the stronger: two armed units against no war party they could field
    for (let i = 0; i < 2; i++) { const u = makeUnit(s, 0, 'militia', home(s).tile, makeColonist(s, 'free')); u.order = { kind: 'garrison', settlement: home(s).id }; s.units.push(u) }
    propose(s, VANE, { both: [{ kind: 'truce' }] })
    expect(s.charters[2].relation).toBe('peace')
    expect(s.units.some(u => u.owner === 2 && u.kind === 'militia')).toBe(false)
    expect(inForce(s, VANE, 'truce')!.until).toBe(s.turn + 48)
    // however little they think of the player, they do not declare under a truce
    stand(s, VANE, -12)
    for (let i = 0; i < 5; i++) endTurn(s)
    expect(s.charters[2].relation).not.toBe('war')
    expect(recordOf(s, VANE).warned).toBeNull()
  })

  it('a settlement is handed over, either way, with its people', () => {
    const s = acquainted('term-cede')
    rich(s)
    // theirs: a second settlement, so it is not the last they hold
    const first = s.settlements.find(x => x.owner === 2)!
    const w = s.world.width
    const spot = s.world.tiles.map((_, i) => i).find(i => dist(w, i, first.tile) === 4 && isLand(s.world.tiles[i]) && s.world.tiles[i].terrain !== 'mountain' && !s.settlements.some(x => dist(w, x.tile, i) < 3))!
    const st = foundSettlement(s, spot, 2, [], 'Vane Reach')
    st.abstractPop = 5
    expect(refused(s, VANE, { ask: [{ kind: 'cede', settlement: st.id }], give: [{ kind: 'gold', amount: 1000 }] })).toBe('Your people have never seen it.')
    st.seen = { turn: s.turn, pop: 5, buildings: { ...st.buildings } }
    s.charters[0].gold = 3000
    const price = Math.ceil(settlementWorth(st) * acceptanceFactor(s, VANE))
    propose(s, VANE, { ask: [{ kind: 'cede', settlement: st.id }], give: [{ kind: 'gold', amount: price }] })
    expect(st.owner).toBe(0)
    expect(st.colonists.length).toBe(2)
    expect(st.colonists.every(c => c.standing === 'free')).toBe(true)
    expect(st.abstractPop).toBe(0)
    // handed over by treaty, not taken: nothing for a pact against the player to count
    expect(diplomacyOf(s).captures).toEqual([])
    // their last is never handed over, nor the player's first
    s.charters[0].gold = 5000
    expect(refused(s, VANE, { ask: [{ kind: 'cede', settlement: first.id }], give: [{ kind: 'gold', amount: 2000 }] })).toMatch(/last we hold/)
    expect(refused(s, VANE, { give: [{ kind: 'cede', settlement: home(s).id }] })).toMatch(/first settlement/)
    // and back again
    propose(s, VANE, { give: [{ kind: 'cede', settlement: st.id }] })
    expect(st.owner).toBe(2)
    expect(st.abstractPop).toBe(2)
    expect(st.colonists).toEqual([])
    // the game plays on
    for (let i = 0; i < 5; i++) endTurn(s)
    expect(s.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
  })

  it('a pledge is theirs to keep, and its ships are the ones that come when the player declares', () => {
    const s = acquainted('term-pledge')
    rich(s)
    propose(s, SABLE, { ask: [{ kind: 'pledge' }], give: [{ kind: 'gold', amount: Math.ceil(400 * acceptanceFactor(s, SABLE)) }] })
    const a = inForce(s, SABLE, 'pledge')!
    expect(a).toMatchObject({ by: 'them', open: true })
    // it runs until the declaration, not to a turn, and survives a save
    const back = fromSave(JSON.parse(JSON.stringify(toSave(s))) as SaveState, 9)
    expect(inForce(back, SABLE, 'pledge')?.until).toBe(a.until)
    // the declaration: with the war's grievance gathered, the pledged charter is the one that comes
    for (const st of mine(s)) st.resolve = 1
    home(s).buildings.meeting = 1
    applyAction(s, { t: 'declare' })
    s.declaration!.interventionProgress = C.military.interventionGrievance
    s.declaration!.waves.push({ id: 99, units: [], target: home(s).tile, at: home(s).tile, turnsToLand: 0, landed: true, excluded: [] })
    for (let i = 0; i < 3 && s.declaration!.intervened === null; i++) endTurn(s)
    expect(s.declaration!.intervened).toBe(3)
  })
})

describe('keeping and breaking', () => {
  it('an agreement in force is +2 with its party, each kind once and never more than +4 between them all', () => {
    const s = acquainted('keep-inforce')
    rich(s)
    stand(s, HARROW, 6)
    const base = standing(s, HARROW)
    propose(s, HARROW, { both: [{ kind: 'line' }] })
    expect(standing(s, HARROW)).toBe(base + 2)
    propose(s, HARROW, { give: [{ kind: 'passage' }] })
    expect(standing(s, HARROW)).toBe(base + 4)
    propose(s, HARROW, { give: [{ kind: 'recall' }] })
    expect(agreementsWith(s, HARROW).length).toBe(3)
    expect(standing(s, HARROW)).toBe(base + 4)
  })

  it('kept to its end adds one to good faith where it bound the player, and once in 24 turns with any one party', () => {
    const s = acquainted('keep-faith')
    rich(s)
    stand(s, VANE, 8)
    // two the player is bound by, ending together, and one that binds only them
    propose(s, VANE, { give: [{ kind: 'passage' }, { kind: 'recall' }], ask: [{ kind: 'passage' }] })
    expect(agreementsWith(s, VANE).length).toBe(3)
    for (let i = 0; i < 24; i++) endTurn(s)
    expect(agreementsWith(s, VANE)).toEqual([])
    expect(diplomacyOf(s).kept).toBe(1)
    expect(diplomacyOf(s).goodFaith).toBe(1)
    // every party met weighs half of it, rounded toward nought: nothing yet at one
    expect(ledger(s, HARROW).find(l => l.key === 'faith')).toBeUndefined()
  })

  it('ending early is a break: -4 for 48 turns with its party and good faith down two; letting them off is not', () => {
    const s = acquainted('keep-break')
    rich(s)
    stand(s, VANE, 8)
    propose(s, VANE, { give: [{ kind: 'passage' }], ask: [{ kind: 'passage' }] })
    const [mineToKeep, theirsToKeep] = ['you', 'them'].map(by => agreementsWith(s, VANE).find(a => a.by === by)!)
    applyAction(s, { t: 'endAgreement', agreement: theirsToKeep.id })
    expect(diplomacyOf(s).broken).toBe(0)
    expect(diplomacyOf(s).goodFaith).toBe(0)
    applyAction(s, { t: 'endAgreement', agreement: mineToKeep.id })
    expect(diplomacyOf(s).broken).toBe(1)
    expect(diplomacyOf(s).goodFaith).toBe(-2)
    const line = ledger(s, VANE).find(l => l.key === 'broke:passage')!
    expect(line.weight).toBe(-4)
    expect(line.until).toBe(s.turn + 48)
    expect(agreementsWith(s, VANE)).toEqual([])
  })

  it('a standing purchase unfilled three turns running is a card with its fix, and a break on the fourth', () => {
    const s = acquainted('keep-unfilled')
    rich(s)
    home(s).stock.linen = 10
    propose(s, VANE, { give: [{ kind: 'purchase', good: 'linen', amount: 10, price: sellPrice(s, 'linen') }] })
    const id = inForce(s, VANE, 'purchase')!.id
    endTurn(s)
    expect(inForce(s, VANE, 'purchase')!.missed).toBe(0)
    for (const st of mine(s)) st.stock.linen = 0
    endTurn(s); endTurn(s)
    expect(inForce(s, VANE, 'purchase')!.missed).toBe(2)
    expect(cards(s).some(c => c.group === 'contract')).toBe(false)
    endTurn(s)
    for (const st of mine(s)) st.stock.linen = 0
    const card = cards(s).find(c => c.key === `contract:${id}`)!
    expect(card.title).toBe('Vane and Marlow have gone 3 turns without what you agreed')
    // nothing in the stores: the fix buys it from the Company and sends it
    expect(card.choices[0].label).toBe('Buy 10 and send it')
    const gold = s.charters[0].gold
    applyAction(s, card.choices[0].action as never)
    expect(inForce(s, VANE, 'purchase')!.missed).toBe(0)
    expect(cards(s).some(c => c.group === 'contract')).toBe(false)
    expect(s.charters[0].gold).toBeLessThan(gold)
    // left alone, it breaks on the fourth turn, and Vane and Marlow, who live by contracts, weigh that double
    for (let i = 0; i < 4; i++) { for (const st of mine(s)) st.stock.linen = 0; endTurn(s) }
    expect(inForce(s, VANE, 'purchase')).toBeUndefined()
    expect(diplomacyOf(s).broken).toBe(1)
    expect(ledger(s, VANE).find(l => l.key === 'broke:purchase')?.weight).toBe(-8)
    // with nothing in the stores and nothing in the purse, the card says so and offers only to end it
    stand(s, SABLE, 8)
    propose(s, SABLE, { give: [{ kind: 'purchase', good: 'linen', amount: 10, price: 1 }] })
    const b = inForce(s, SABLE, 'purchase')!
    b.missed = 3
    s.charters[0].gold = 0
    for (const st of mine(s)) st.stock.linen = 0
    const stuck = cards(s).find(c => c.key === `contract:${b.id}`)!
    expect(stuck.body).toMatch(/Nothing in the stores or the purse would fill it/)
    expect(stuck.choices.map(c => c.label)).toEqual(['End it now'])
  })

  it('agreements, word and what the rivals have agreed survive a save and a load', () => {
    const s = acquainted('keep-save')
    rich(s)
    home(s).stock.linen = 100
    propose(s, VANE, { give: [{ kind: 'purchase', good: 'linen', amount: 5, price: sellPrice(s, 'linen') }] })
    sendMessage(s, HARROW, { kind: 'accusation', what: 'raids' })
    ensureDiplomacy(s).between.push({ a: 1, b: 3, term: 'pact', since: s.turn, until: s.turn + 48 })
    const back = fromSave(JSON.parse(JSON.stringify(toSave(s))) as SaveState, 9)
    expect(diplomacyOf(back).agreements).toEqual(diplomacyOf(s).agreements)
    expect(diplomacyOf(back).messages).toEqual(diplomacyOf(s).messages)
    expect(diplomacyOf(back).between).toEqual(diplomacyOf(s).between)
    for (let i = 0; i < 5; i++) endTurn(back)
    expect(back.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
  })
})

describe('word with a deadline', () => {
  /** Crowding worn to its worst with a charter, by hand, with the player working ground near them. */
  function crowded(s: GameState, charter: number) {
    const theirs = s.settlements.find(x => x.owner === charter)!
    const w = s.world.width
    const spot = s.world.tiles.map((_, i) => i).find(i => dist(w, i, theirs.tile) === 4 && isLand(s.world.tiles[i]) && s.world.tiles[i].terrain !== 'mountain' && !s.settlements.some(x => dist(w, x.tile, i) < 3) && !s.predecessors.some(p => dist(w, p.tile, i) < 3))!
    const st = foundSettlement(s, spot, 0, [makeColonist(s, 'free'), makeColonist(s, 'free'), makeColonist(s, 'free')], 'Nearby')
    st.foodStore = 200
    record(s, charterParty(charter)).wear.crowding = C.diplomacy.wear.crowdingMost
    return st
  }

  it('a demand comes when a line of theirs is at its worst: pull back, and the tiles are left alone for 24 turns', () => {
    const s = acquainted('word-pullback')
    const st = crowded(s, 2)
    endTurn(s)
    const m = openMessage(s, VANE)!
    expect(m).toMatchObject({ kind: 'demand', what: 'pullBack', since: s.turn, until: s.turn + 3 })
    expect(m.tiles!.length).toBeGreaterThan(0)
    expect(m.tiles!.length).toBeLessThanOrEqual(C.diplomacy.word.pullBackMost)
    const card = cards(s).find(c => c.key === `word:${m.id}`)!
    expect(card.title).toBe('Tobias Marlow wants your people pulled back')
    expect(card.body).toMatch(/3 turns to answer\. Silence is a refusal\.$/)
    expect(card.choices.map(c => c.label)).toEqual(['Pull them back', 'Refuse'])
    const worked = () => st.colonists.filter(c => c.job.kind === 'tile' && m.tiles!.includes(c.job.tile)).length
    expect(worked()).toBeGreaterThan(0)
    const before = standing(s, VANE)
    applyAction(s, card.choices[0].action as never)
    expect(openMessage(s, VANE)).toBeUndefined()
    expect(worked()).toBe(0)
    expect(standing(s, VANE)).toBeGreaterThan(before)
    // nobody can be put back on them, by hand or by the machine, until the time is up
    expect(() => applyAction(s, { t: 'assignWorker', settlement: st.id, colonist: 0, job: { kind: 'tile', tile: m.tiles![0], good: 'food' } })).toThrow()
    for (let i = 0; i < 24; i++) endTurn(s)
    expect(recordOf(s, VANE).pulled).toBeNull()
    // and the same demand is not made again for a long while
    expect(openMessage(s, VANE)?.what).not.toBe('pullBack')
  })

  it('a demand refused costs -3 for 24 turns, and silence is a refusal on the third turn', () => {
    const s = acquainted('word-refuse')
    crowded(s, 2)
    endTurn(s)
    const m = openMessage(s, VANE)!
    const before = standing(s, VANE)
    endTurn(s); endTurn(s)
    expect(openMessage(s, VANE)?.id).toBe(m.id)
    expect(cards(s).find(c => c.key === `word:${m.id}`)!.body).toMatch(/This turn to answer\./)
    endTurn(s)
    expect(openMessage(s, VANE)).toBeUndefined()
    const line = ledger(s, VANE).find(l => l.key === 'refused:pullBack')!
    expect(line.weight).toBe(-3)
    expect(line.until).toBe(s.turn + 24)
    expect(standing(s, VANE)).toBeLessThanOrEqual(before - 3)
    expect(s.dispatch.some(d => /had no answer from you, and took it as a refusal/.test(d.text))).toBe(true)
  })

  it('undercutting at its worst brings a demand to keep the price up: agreed, nothing is consigned under it', () => {
    const s = acquainted('word-floor')
    const st = home(s)
    // a good Vane and Marlow live by, walked well down by the player's own selling
    const lives = (['timber', 'ore', 'metal', 'linen', 'cordage', 'dye', 'attar', 'horses', 'flax', 'hemp', 'madder'] as const).filter((_, i) => i % 3 === 1)
    const g = lives.find(x => x !== 'horses')!
    const e = s.market.tables[0][g]
    e.pressure = (e.baseline - C.market.goods[g].floor) * C.market.goods[g].volumeToShift
    e.price = C.market.goods[g].floor
    record(s, VANE).wear.undercut = C.diplomacy.wear.undercutMost
    endTurn(s)
    const m = openMessage(s, VANE)!
    expect(m).toMatchObject({ kind: 'demand', what: 'floor', good: g })
    const card = wordCard(s, m)!
    expect(card.words).toBe(`You've been selling ${g} under our price. Keep it above ${m.price} for a year and we'll do the same.`)
    applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
    expect(inForce(s, VANE, 'floor')).toMatchObject({ good: g, price: m.price, until: s.turn + 12 })
    st.stock[g] = 30
    expect(() => applyAction(s, { t: 'consign', settlement: st.id, good: g, amount: 10 })).toThrow(/You agreed to keep/)
    expect(st.stock[g]).toBe(30)
    // a year on it is over, and it was a demand met, not a bargain kept: good faith is as it was
    for (let i = 0; i < 12; i++) endTurn(s)
    expect(inForce(s, VANE, 'floor')).toBeUndefined()
    expect(diplomacyOf(s).kept).toBe(0)
  })

  it('an accusation comes when suspicion reaches tense; each answer does what its line says', () => {
    const accuse = (seed: string) => {
      // (Sable asked who else is on this water: nothing agreed, and nothing held against the player)
      const s = acquainted(seed, [1, 1, 2])
      s.charters[3].suspicion = C.rivals.tenseAt + 0.02
      endTurn(s)
      const m = openMessage(s, SABLE)!
      expect(m).toMatchObject({ kind: 'accusation', what: 'raids' })
      expect(cards(s).find(c => c.key === `word:${m.id}`)!.choices.map(c => c.label)).toEqual(['Deny it', 'Recall our raiders', 'Prove it'])
      return { s, m }
    }
    const raiderOff = (s: GameState) => {
      const theirs = s.settlements.find(x => x.owner === 3)!
      const water = s.world.tiles.map((_, i) => i).find(i => s.world.tiles[i].terrain === 'water' && dist(s.world.width, i, theirs.tile) <= 2)!
      const r = makeUnit(s, 0, 'raider', water, null)
      r.order = { kind: 'reserve' }
      s.units.push(r)
    }
    // deny it: suspicion halves; a raider of the player's seen within 24 turns is war
    { const { s, m } = accuse('word-deny')
      const was = s.charters[3].suspicion
      applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
      expect(s.charters[3].suspicion).toBeCloseTo(was / 2)
      raiderOff(s)
      endTurn(s)
      expect(s.charters[3].relation).toBe('war') }
    // recall our raiders: a recall for 24 turns, and suspicion gone
    { const { s, m } = accuse('word-recall')
      applyAction(s, { t: 'answerWord', message: m.id, choice: 1 })
      expect(s.charters[3].suspicion).toBe(0)
      expect(inForce(s, SABLE, 'recall')).toMatchObject({ by: 'you', until: s.turn + 24 }) }
    // prove it, and they cannot: suspicion gone, and every other charter thinks the less of them
    { const { s, m } = accuse('word-prove')
      applyAction(s, { t: 'answerWord', message: m.id, choice: 2 })
      expect(s.charters[3].suspicion).toBe(0)
      expect(s.charters[3].relation).not.toBe('war')
      expect(rivalView(s, 1, 3).lines.some(l => /could not prove it/.test(l.text) && l.weight === -1)).toBe(true)
      expect(rivalView(s, 2, 3).lines.some(l => /could not prove it/.test(l.text))).toBe(true) }
    // prove it, and they can: war
    { const { s, m } = accuse('word-proved')
      record(s, SABLE).raiderSeen = s.turn - 5
      applyAction(s, { t: 'answerWord', message: m.id, choice: 2 })
      expect(s.charters[3].relation).toBe('war') }
    // silence is a denial
    { const { s } = accuse('word-silent')
      const was = s.charters[3].suspicion
      for (let i = 0; i < 3; i++) endTurn(s)
      expect(openMessage(s, SABLE)).toBeUndefined()
      expect(s.charters[3].suspicion).toBeLessThan(was * 0.6)
      expect(s.dispatch.some(d => /took it as a denial/.test(d.text))).toBe(true) }
  })

  it('the first answers that promise an offer bring one within their turns, and accepting it strikes the deal', () => {
    const s = ashore('word-offer')
    home(s).buildings.storage = 3
    home(s).stock.linen = 120
    home(s).stock.horses = 60
    // "We won't undercut each other": they offer within two turns
    meet(s, VANE, 0)
    expect(ledger(s, VANE).find(l => l.key === 'meeting')?.weight).toBe(1)
    let m = openMessage(s, VANE)
    for (let i = 0; i < 2 && !m; i++) { endTurn(s); m = openMessage(s, VANE) }
    expect(m?.kind).toBe('offer')
    expect(weigh(s, VANE, m!.deal!).ok).toBe(true)
    expect(worthToYou(s, VANE, m!.deal!)).toBeGreaterThan(0)
    const card = cards(s).find(c => c.key === `word:${m!.id}`)!
    expect(card.group).toBe('offer')
    expect(card.opens).toBe('table')
    expect(card.choices.map(c => c.label)).toEqual(['Accept', 'Decline'])
    expect(card.body).toMatch(/Silence declines\.$/)
    const linen = home(s).stock.linen
    applyAction(s, card.choices[0].action as never)
    expect(openMessage(s, VANE)).toBeUndefined()
    if (m!.what === 'purchase') expect(inForce(s, VANE, 'purchase')).toMatchObject({ by: 'you', good: m!.deal!.give[0].good })
    else expect(home(s).stock.linen).toBeLessThan(linen)
    expect(s.dispatch.some(d => /^You took Vane and Marlow's offer/.test(d.text))).toBe(true)
    // "Then let's trade": Harrow's first offer within three turns
    meet(s, HARROW, 2)
    let h = openMessage(s, HARROW)
    for (let i = 0; i < 3 && !h; i++) { endTurn(s); h = openMessage(s, HARROW) }
    expect(h?.kind).toBe('offer')
  })

  it('an offer that was promised waits for something they want, and is not forgotten (DECISIONS.md 310)', () => {
    const s = ashore('word-promise')
    const bare = () => { const st = home(s); for (const g of Object.keys(st.stock) as (keyof typeof st.stock)[]) st.stock[g] = 0; home(s).lastProduced = {} }
    bare()
    meet(s, HARROW, 2)
    for (let i = 0; i < 6; i++) { bare(); endTurn(s) }
    // nothing to offer for: until 24 December 2026 the promise ran out here, without a word
    expect(openMessage(s, HARROW)).toBeUndefined()
    let h = openMessage(s, HARROW)
    for (let i = 0; i < 3 && !h; i++) { home(s).buildings.storage = 3; home(s).stock.linen = 120; home(s).stock.horses = 60; endTurn(s); h = openMessage(s, HARROW) }
    expect(h?.kind).toBe('offer')
  })

  it('an offer to buy is of a share of what the player makes each turn, at better than the Company nets', () => {
    const s = acquainted('word-purchase')
    home(s).buildings.storage = 3
    home(s).stock.linen = 120
    home(s).lastProduced = { linen: 20 }
    const d = purchaseOffer(s, s.charters[2])!
    const term = d.give[0]
    expect(term).toMatchObject({ kind: 'purchase', good: 'linen', amount: 10 })
    expect(term.price!).toBeGreaterThan(sellPrice(s, 'linen') * (1 - s.company.charge))
    expect(term.price!).toBeLessThanOrEqual(Math.round(sellPrice(s, 'linen') * C.diplomacy.word.purchasePremium))
    expect(weigh(s, VANE, d).ok).toBe(true)
    // nothing made, nothing to buy every turn
    home(s).lastProduced = {}
    expect(purchaseOffer(s, s.charters[2])).toBeNull()
  })

  it('an offer left alone lapses at no cost, one card a party at most, and the next comes much later', () => {
    const s = acquainted('word-lapse')
    home(s).buildings.storage = 3
    home(s).stock.linen = 120
    for (const id of [HARROW, VANE, SABLE]) stand(s, id, 3 - standing(s, id))
    let most = 0, offers = 0
    const seen = new Set<number>()
    home(s).stock.horses = 60
    for (let i = 0; i < 100; i++) {
      home(s).stock.linen = 120
      home(s).stock.horses = 60
      endTurn(s)
      for (const m of diplomacyOf(s).messages) if (!seen.has(m.id)) { seen.add(m.id); if (m.kind === 'offer') offers++ }
      for (const id of [HARROW, VANE, SABLE]) most = Math.max(most, diplomacyOf(s).messages.filter(m => m.party === id).length + (recordOf(s, id).warned !== null ? 1 : 0))
    }
    expect(most).toBe(1)
    // (three at the least until 24 December 2026: the player's orders keep ten of a good now and not
    // twenty, DECISIONS.md 337, so there is less in the store for a rival to ask after)
    expect(offers).toBeGreaterThanOrEqual(2)
    // three rivals, a hundred turns, each offer left to lapse: no more than two apiece
    expect(offers).toBeLessThanOrEqual(6)
    expect(diplomacyOf(s).broken).toBe(0)
    expect(s.dispatch.some(d => /has lapsed/.test(d.text))).toBe(true)
  })

  it('a warning opens the table, where a deal may still stop the war', () => {
    const s = acquainted('word-warning')
    rich(s)
    stand(s, VANE, -9 - standing(s, VANE))
    endTurn(s)
    expect(recordOf(s, VANE).warned).toBe(s.turn)
    const card = cards(s).find(c => c.group === 'warning')!
    expect(card.opens).toBe('table')
    // a gift is past helping; a line and gold for it, struck now, is +2 in force and lifts them clear
    const d = deal({ both: [{ kind: 'line' }], give: [{ kind: 'gold', amount: 200 }] })
    expect(weigh(s, VANE, d).ok).toBe(true)
    applyAction(s, { t: 'propose', party: VANE, deal: d })
    expect(standing(s, VANE)).toBeGreaterThan(C.diplomacy.rival.warAt)
    endTurn(s)
    expect(s.charters[2].relation).not.toBe('war')
    expect(recordOf(s, VANE).warned).toBeNull()
  })
})

describe('agents with rivals', () => {
  it('an agent is a colonist who lives with them: better terms, a report, and two turns of warning', () => {
    const s = acquainted('agent-place')
    rich(s)
    const people = home(s).colonists.length
    const factor = acceptanceFactor(s, VANE)
    expect(agentReport(s, VANE)).toBeNull()
    // worth 40 to the host, so they take it as it stands
    propose(s, VANE, { give: [{ kind: 'agent' }] })
    expect(home(s).colonists.length).toBe(people - 1)
    expect(recordOf(s, VANE).agent).toMatchObject({ since: s.turn })
    expect(inForce(s, VANE, 'agent')).toMatchObject({ by: 'you', open: true })
    expect(acceptanceFactor(s, VANE)).toBeCloseTo(factor - 0.03 * 2 - 0.1)
    expect(refused(s, VANE, { give: [{ kind: 'agent' }] })).toBe('Your agent lives with us already.')
    // what it reports: where they mean to found, what they can field, what they are short of
    s.charters[2].expansion = 0.6
    endTurn(s)
    const r = agentReport(s, VANE)!
    expect(recordOf(s, VANE).plan).not.toBeNull()
    expect(r.founding).toMatch(/^They mean to found next \d+ tiles [a-z-]+ of /)
    expect(r.arming).toMatch(/^They can put (one war party|\d+ war parties) in the field/)
    expect(r.short).toMatch(/^They are short of /)
    expect(r.others.length).toBe(2)
    // and it is where they found, if the ground still stands
    const plan = recordOf(s, VANE).plan!
    s.charters[2].expansion = 1
    endTurn(s)
    expect(s.settlements.some(x => x.owner === 2 && x.tile === plan)).toBe(true)
    expect(recordOf(s, VANE).plan).toBeNull()
    // two turns of warning instead of one
    stand(s, VANE, -12 - standing(s, VANE))
    endTurn(s)
    expect(recordOf(s, VANE).warned).toBe(s.turn)
    expect(cards(s).find(c => c.group === 'warning')!.title).toBe('Vane and Marlow will be at war with you in 2 turns')
    endTurn(s)
    expect(s.charters[2].relation).not.toBe('war')
    expect(cards(s).find(c => c.group === 'warning')!.title).toBe('Vane and Marlow will be at war with you next turn')
    endTurn(s)
    expect(s.charters[2].relation).toBe('war')
  })

  it('an agent is sent home when they turn tense, and walks back a colonist; calling one home breaks nothing', () => {
    const s = acquainted('agent-home')
    rich(s)
    propose(s, VANE, { give: [{ kind: 'agent' }] })
    propose(s, SABLE, { give: [{ kind: 'agent' }] })
    const people = () => mine(s).reduce((a, st) => a + st.colonists.length, 0) + s.units.filter(u => u.owner === 0 && u.colonist).length
    const before = people()
    stand(s, VANE, -5 - standing(s, VANE))
    endTurn(s)
    expect(s.charters[2].relation).toBe('tense')
    expect(recordOf(s, VANE).agent).toBeNull()
    expect(inForce(s, VANE, 'agent')).toBeUndefined()
    expect(people()).toBe(before + 1)
    expect(s.dispatch.some(d => /^Your agent with Vane and Marlow is on the way home/.test(d.text))).toBe(true)
    // tense, they take no agent
    expect(refused(s, VANE, { give: [{ kind: 'agent' }] })).toBe('Not while things stand as they do between us.')
    // called home by the player: not a break
    applyAction(s, { t: 'endAgreement', agreement: inForce(s, SABLE, 'agent')!.id })
    expect(recordOf(s, SABLE).agent).toBeNull()
    expect(people()).toBe(before + 2)
    expect(diplomacyOf(s).broken).toBe(0)
    expect(diplomacyOf(s).goodFaith).toBe(0)
  })
})

describe("the rivals' dealings with each other", () => {
  const wearBetween = (s: GameState, a: number, b: number, what: string, v: number) => { ensureDiplomacy(s).wears[`${Math.min(a, b)}-${Math.max(a, b)}:${what}`] = v }

  it('each has a view of each other that is the sum of its reasons, and Harrow weighs ground double', () => {
    const s = acquainted('between-view')
    for (const k of Object.keys(diplomacyOf(s).wears)) delete ensureDiplomacy(s).wears[k]
    wearBetween(s, 1, 2, 'crowding', 2)
    const harrow = rivalView(s, 1, 2), vane = rivalView(s, 2, 1)
    expect(harrow.lines.find(l => /crowd/.test(l.text))?.weight).toBe(-4)
    expect(vane.lines.find(l => /crowd/.test(l.text))?.weight).toBe(-2)
    // Sable's raiders trouble the others, and not the other way about
    wearBetween(s, 2, 3, 'raiding', 3)
    expect(rivalView(s, 2, 3).lines.find(l => /raiders/.test(l.text))?.weight).toBe(-3)
    expect(rivalView(s, 3, 2).lines.some(l => /raiders/.test(l.text))).toBe(false)
  })

  it('a pair that crowd each other sign a line when it is worth it to both, one paying where it is worth more to one', () => {
    const s = acquainted('between-line')
    for (const k of Object.keys(diplomacyOf(s).wears)) delete ensureDiplomacy(s).wears[k]
    // Harrow and Vane and Marlow, set a little crowded by hand: Harrow has not yet turned against them
    const ctx = makeContext(s)
    let signed = false
    for (let i = 0; i < C.diplomacy.between.talkEvery && !signed; i++) {
      wearBetween(s, 1, 2, 'crowding', 0.6)
      endTurn(s)
      signed = !!dealBetween(s, 1, 2, 'line')
    }
    void ctx
    expect(signed).toBe(true)
    expect(dealBetween(s, 1, 2, 'line')!.until).toBe(s.turn + 48)
    expect(s.dispatch.some(d => d.text === 'Harrow Charter and Vane and Marlow have agreed a line between them.')).toBe(true)
    expect(rivalView(s, 1, 2).lines.some(l => l.weight === 2)).toBe(true)
    // a line between them, and the crowding stops wearing
    const k = '1-2:crowding'
    const was = diplomacyOf(s).wears[k]
    endTurn(s)
    expect(diplomacyOf(s).wears[k] ?? 0).toBeLessThan(was)
  })

  it('one declares on another at its worst; the war wears both, and ends in a line', () => {
    const s = acquainted('between-war')
    wearBetween(s, 1, 3, 'crowding', 3)
    wearBetween(s, 1, 3, 'raiding', 3)
    expect(rivalView(s, 1, 3).value).toBeLessThanOrEqual(C.diplomacy.between.warAt)
    s.charters[1].strength = 10
    s.charters[3].strength = 10
    endTurn(s)
    expect(dealBetween(s, 1, 3, 'war')).toBeDefined()
    expect(s.dispatch.some(d => d.text === 'Harrow Charter have gone to war with The Sable Company.')).toBe(true)
    for (let i = 0; i < 10; i++) endTurn(s)
    expect(s.charters[3].strength).toBeLessThan(10 + 10 * C.rivals.strengthPerTurn)
    for (let i = 0; i < C.diplomacy.between.warTurns; i++) endTurn(s)
    expect(dealBetween(s, 1, 3, 'war')).toBeUndefined()
    expect(dealBetween(s, 1, 3, 'line')).toBeDefined()
    expect(s.dispatch.some(d => /have made peace, and agreed a line between them/.test(d.text))).toBe(true)
  })

  it('a rival at war with another asks the player to join it, once: accepted, it is war for the player too', () => {
    const s = acquainted('between-join')
    rich(s)
    stand(s, HARROW, 3 - standing(s, HARROW))
    goToWar(s, 1, 3, makeContext(s))
    endTurn(s)
    const m = openMessage(s, HARROW)!
    expect(m).toMatchObject({ kind: 'offer', what: 'jointWar', against: 3 })
    const card = wordCard(s, m)!
    expect(card.title).toBe('Ruth Calder asks you to join a war')
    expect(card.words).toMatch(/^We are at war with The Sable Company\. Join us/)
    const gold = s.charters[0].gold
    const paid = m.deal!.ask.find(t => t.kind === 'gold')?.amount ?? 0
    applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
    expect(s.charters[3].relation).toBe('war')
    expect(inForce(s, HARROW, 'jointWar')).toMatchObject({ against: 3, open: true })
    expect(s.charters[0].gold).toBe(gold + paid)
    expect(paid).toBeGreaterThan(0)
    // not asked again in the same war
    for (let i = 0; i < 20; i++) endTurn(s)
    expect(diplomacyOf(s).messages.filter(x => x.what === 'jointWar').length).toBe(0)
  })

  it('a settlement taken by force is counted; two in 48 turns, and the others sign a pact that names the player', () => {
    const s = acquainted('between-coalition')
    // a settlement of Vane and Marlow's with nobody in it, and a militia of the player's beside it
    const theirs = s.settlements.find(x => x.owner === 2)!
    theirs.abstractPop = 0
    const beside = neighbours8(s.world.width, s.world.height, theirs.tile).find(n => isLand(s.world.tiles[n]))!
    const u = makeUnit(s, 0, 'militia', beside, makeColonist(s, 'free'))
    u.order = { kind: 'reserve' }
    s.units.push(u)
    applyAction(s, { t: 'attack', unit: u.id, tile: theirs.tile })
    // it has fallen and waits on the player (phase 3): kept, it is the player's, and the taking is counted
    expect(theirs.occupied).toMatchObject({ by: 0 })
    expect(diplomacyOf(s).captures).toEqual([])
    applyAction(s, { t: 'fall', settlement: theirs.id, choice: 'keep' })
    expect(theirs.owner).toBe(0)
    expect(diplomacyOf(s).captures).toEqual([s.turn])
    expect(takesTooMuch(s)).toBe(false)
    endTurn(s)
    expect(coalition(s)).toEqual([])
    // a second, counted as the attack counts it
    noteCapture(s)
    expect(takesTooMuch(s)).toBe(true)
    endTurn(s)
    const pact = coalition(s)
    expect(pact.length).toBe(1)
    expect(pact[0]).toMatchObject({ a: 1, b: 3, term: 'pact', againstYou: true, until: s.turn + 48 })
    expect(s.dispatch.some(d => d.text === 'Harrow Charter and The Sable Company have signed a defence pact. They name you as the reason.')).toBe(true)
    // attack either, and the other joins the war
    const harrow = s.settlements.find(x => x.owner === 1)!
    const by = neighbours8(s.world.width, s.world.height, harrow.tile).find(n => isLand(s.world.tiles[n]))!
    const v = makeUnit(s, 0, 'militia', by, makeColonist(s, 'free'))
    v.order = { kind: 'reserve' }
    s.units.push(v)
    applyAction(s, { t: 'attack', unit: v.id, tile: harrow.tile })
    expect(s.charters[1].relation).toBe('war')
    expect(s.charters[3].relation).not.toBe('war')
    endTurn(s)
    expect(s.charters[3].relation).toBe('war')
    expect(s.dispatch.some(d => d.text === 'The Sable Company have joined the war against you.')).toBe(true)
  })

  it('a third of every settlement on the map taken is enough by itself, however slowly', () => {
    const s = acquainted('between-share')
    const all = s.settlements.length + s.predecessors.length
    const d = ensureDiplomacy(s)
    for (let i = 0; i < Math.ceil(all / 3); i++) d.captures.push(s.turn - 100 - i * 60)
    expect(takesTooMuch(s)).toBe(true)
    d.captures.pop()
    expect(takesTooMuch(s)).toBe(false)
  })

  it('a defence pact with the player: attacked, they call on it, and silence breaks it; at war, they fight whoever fights the player', () => {
    const s = acquainted('between-pact')
    rich(s)
    stand(s, VANE, 9 - standing(s, VANE))
    // a pact is worth to them what the player's settlements are, and costs them what theirs are
    for (let i = 0; i < 2; i++) { const w = s.world.width; const at = s.world.tiles.map((_, j) => j).find(j => isLand(s.world.tiles[j]) && s.world.tiles[j].terrain !== 'mountain' && !s.settlements.some(x => dist(w, x.tile, j) < 3) && !s.predecessors.some(p => dist(w, p.tile, j) < 3))!; foundSettlement(s, at, 0, [makeColonist(s, 'free')]).foodStore = 300 }
    propose(s, VANE, { both: [{ kind: 'pact' }] })
    expect(inForce(s, VANE, 'pact')!.until).toBe(s.turn + 48)
    // Harrow attacks them: they call on the pact
    goToWar(s, 1, 2, makeContext(s))
    const m = openMessage(s, VANE)!
    expect(m).toMatchObject({ kind: 'call', what: 'pact', against: 1 })
    expect(wordCard(s, m)!.choices.map(c => c.label)).toEqual(['Stand with them', 'Break the pact'])
    const again = JSON.parse(JSON.stringify(toSave(s))) as SaveState
    // stood with: war with Harrow
    applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
    expect(s.charters[1].relation).toBe('war')
    expect(inForce(s, VANE, 'pact')).toBeDefined()
    // and they wear down whoever is at war with the player
    const strength = s.charters[1].strength
    endTurn(s)
    expect(s.charters[1].strength).toBeLessThan(strength + C.rivals.strengthPerTurn)
    // silence, in the same place: the pact is broken
    const t = fromSave(again, 9)
    for (let i = 0; i < 3; i++) endTurn(t)
    expect(inForce(t, VANE, 'pact')).toBeUndefined()
    expect(diplomacyOf(t).broken).toBe(1)
    expect(t.charters[1].relation).not.toBe('war')
  })
})

describe('the queue with three rivals talking', () => {
  it('stays under its ceiling on a standard map, one card a party, whether word is answered or left to silence', () => {
    for (const mute of [false, true]) {
      const s = acquainted('ceiling', [0, 0, 0], { size: 'standard', difficulty: 'standard' })
      const sent: Record<string, number> = {}, seen = new Set<number>()
      let most = 0, mostWord = 0, mostParty = 0, turns = 0, over = 0, withWord = 0
      const until = s.turn + 240
      while (s.turn < until) {
        policyTurn(s, 'competent', { mute })
        endTurn(s)
        turns++
        const q = deriveQueue(s, SYSTEMS)
        const word = [...q.shown, ...q.folded].flatMap(g => g.items).filter(it => it.party !== undefined && it.group !== 'contract' && it.group !== 'held')
        for (const m of diplomacyOf(s).messages) if (!seen.has(m.id)) { seen.add(m.id); sent[m.what] = (sent[m.what] ?? 0) + 1 }
        most = Math.max(most, q.shown.length)
        mostWord = Math.max(mostWord, word.length)
        if (word.length) withWord++
        if (q.shown.length > C.queue.shown) over++
        for (const id of [HARROW, VANE, SABLE]) mostParty = Math.max(mostParty, word.filter(it => it.party === id).length)
        expect(s.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
      }
      console.log(`queue ceiling, standard map, three rivals met, ${turns} turns, word ${mute ? 'left to silence' : 'answered'}: most cards shown ${most} of ${C.queue.shown}; turns over the ceiling ${over}; most diplomacy cards at once ${mostWord}; most from one party ${mostParty}; turns with any ${withWord}; word sent ${JSON.stringify(sent)}`)
      expect(most).toBeLessThanOrEqual(C.queue.shown)
      expect(mostParty).toBeLessThanOrEqual(1)
      expect(mostWord).toBeLessThanOrEqual(3)
      expect(Object.values(sent).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(6)
    }
  }, 120000)
})

describe('a machine at the table', () => {
  it('finds the other charters, makes agreements and keeps them, over a whole game', () => {
    for (const [policy, size] of [['competent', 'small'], ['strong', 'small'], ['competent', 'standard']] as const) {
      const s = createGame(`pace-${size}-standard-${policy}`, { size, difficulty: 'standard' }, 7)
      const turns = C.session.sizes[size].turns
      const metAt: number[] = []
      let offers = 0, taken = 0
      const seen = new Set<number>()
      while (s.turn < turns) {
        policyTurn(s, policy)
        const open = diplomacyOf(s).messages.filter(m => m.kind === 'offer').map(m => m.id)
        endTurn(s)
        for (const m of diplomacyOf(s).messages) if (!seen.has(m.id)) { seen.add(m.id); if (m.kind === 'offer') offers++ }
        void open
        for (const c of s.charters) if (!c.player && hasMet(s, charterParty(c.id)) && metAt[c.id] === undefined) metAt[c.id] = s.turn
        if (s.declaration && (s.declaration.won || s.declaration.lost)) break
      }
      taken = s.dispatch.filter(d => /^You took .* offer/.test(d.text)).length
      const d = diplomacyOf(s)
      const made = d.nextAgreement - 1
      console.log(`machine at the table, ${policy} on ${size}: charters met ${metAt.filter(t => t !== undefined).length} of 3 (turns ${metAt.filter(t => t !== undefined).join(', ')}); offers received ${offers}; agreements made ${made}; kept to their end and counted ${d.kept}; broken ${d.broken}; good faith ${d.goodFaith}; in force at the end ${d.agreements.length}; relations ${s.charters.slice(1).map(c => c.relation).join(', ')}; war of independence ${s.declaration?.won ? 'won' : s.declaration?.lost ? 'lost' : 'not over'} on turn ${s.turn}`)
      void taken
      expect(metAt.filter(t => t !== undefined).length).toBeGreaterThanOrEqual(2)
      expect(made).toBeGreaterThanOrEqual(6)
      expect(d.kept).toBeGreaterThanOrEqual(3)
      expect(d.broken).toBe(0)
      expect(d.goodFaith).toBeGreaterThan(0)
    }
  }, 120000)
})

describe('behind its flag', () => {
  it('with the table off nothing is proposed either way, no word is sent, and the game runs as it did', () => {
    const flags = C.flags as { diplomacyTable: boolean }
    flags.diplomacyTable = false
    try {
      const s = acquainted('table-off')
      rich(s)
      expect(refused(s, HARROW, { both: [{ kind: 'line' }] })).toBe('The table is not in this build yet.')
      s.charters[3].suspicion = 0.5
      record(s, VANE).wear.undercut = 2
      for (let i = 0; i < 30; i++) endTurn(s)
      expect(diplomacyOf(s).messages).toEqual([])
      expect(diplomacyOf(s).between).toEqual([])
      expect(s.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
    } finally { flags.diplomacyTable = true }
  })
})
