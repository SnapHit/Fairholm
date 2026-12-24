// Pinned behaviour. Each test here protects something believed correct today so that a future
// refactor cannot change it quietly. Where a number is hard-coded it was read off this build, not
// derived from a brief; if a deliberate tuning change moves it, update the pin in the same commit
// and say so. Nothing here touches /src.

import { describe, it, expect } from 'vitest'
import { createGame, applyAction } from '../src/sim/actions'
import { deriveQueue, noteUnresolved } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { C } from '../src/sim/constants'
import { consign, sellPrice, buyPrice, recompute } from '../src/sim/market'
import { makeContext } from '../src/sim/turn'
import { foundSettlement } from '../src/sim/settlement'
import { makeColonist } from '../src/sim/labour'
import { makeUnit, unitAttack } from '../src/sim/units'
import { fight, defenceOf } from '../src/sim/military'
import { nationalResolve } from '../src/sim/grievance'
import { toSave, fromSave } from '../src/io/save'
import { GOODS, type GameState, type Tile, type UnitKind } from '../src/sim/state'
import { isLand, dist, neighbours8 } from '../src/sim/worldgen'
import { arrived, playOpening } from './helpers'

function landed(seed: string, size: 'small' | 'standard' | 'large' = 'small', difficulty: 'generous' | 'standard' | 'hard' | 'punitive' = 'standard'): GameState {
  const s = arrived(seed, { size, difficulty }, 5)
  s.rng.play = [11, 22, 33, 44]
  return s
}

// The same aggregate the probe used to take the snapshot. Anything that changes turn order, a
// production formula, the Word rule or the demand schedule shows up here as a diff.
function aggregates(s: GameState) {
  const mine = s.settlements.filter(x => x.owner === 0)
  const stock: Record<string, number> = {}
  for (const g of GOODS) stock[g] = mine.reduce((a, st) => a + st.stock[g], 0)
  return {
    turn: s.turn, pop: mine.reduce((a, st) => a + st.colonists.length, 0), settlements: mine.length, rivalSettlements: s.settlements.filter(x => x.owner > 0).length,
    gold: Math.round(s.charters[0].gold), word: Math.round(s.charters[0].word * 10) / 10, passages: s.charters[0].passages,
    foodStore: Math.round(mine.reduce((a, st) => a + st.foodStore, 0)), frame: mine.reduce((a, st) => a + st.frame, 0),
    stock: Object.fromEntries(Object.entries(stock).filter(([, v]) => v > 0)),
    prices: { timber: s.market.tables[0].timber.price, tooling: s.market.tables[0].tooling.price, arms: s.market.tables[0].arms.price, instruments: s.market.tables[0].instruments.price, linen: s.market.tables[0].linen.price },
    charge: s.company.charge, units: s.units.length, dispatch: s.dispatch.length, grievance: Math.round(s.charters[0].grievanceTotal), fleet: s.company.fleetStrength,
    nextId: s.nextId, demand: s.company.demand ? s.company.demand.good : null, embargoed: s.company.embargoed.length,
  }
}

describe('market pins', () => {
  // Protects: price = baseline - pressure / volumeToShift, rounded and clamped. A sign error or a
  // changed rounding rule moves the exact number.
  it('150 linen lands the price on the exact number the formula gives', () => {
    const s = landed('pin-market')
    const st = s.settlements.find(x => x.owner === 0)!
    // the Company's own market, as it is once the ship has gone: while it is overhead its hold
    // presses harder on a price (C.ship.holdWeight), which tests/ship.test.ts holds
    delete s.ship
    expect(sellPrice(s, 'linen')).toBe(C.market.goods.linen.open)
    st.stock.linen = 150
    const r = consign(s, st, 'linen', 150, makeContext(s))
    const expected = Math.max(C.market.goods.linen.floor, Math.min(C.market.goods.linen.ceiling, Math.round(C.market.goods.linen.open - 150 / C.market.goods.linen.volumeToShift)))
    expect(sellPrice(s, 'linen')).toBe(expected)
    expect(r.units).toBe(150)
    // recovery: quiet turns take pressure off at the recovery rate; 60 turns clears 150 at 3 a turn.
    // What is left is the rivals' own linen coupled into the player's table. Re-recorded on 2 October
    // 2026 for the fast lander: old 0, new 0.1621 to four places. The rival landers now sail six
    // tiles a turn, keep clear of the other charters and found the turn they reach their coast, so
    // they are trading inside the sixty turns' window and the last of their coupled sales has not
    // quite recovered. Re-recorded on 3 October 2026 for the rival expansion drag (DECISIONS.md
    // 149): old 0.1621, new 0.7712. The rivals' second settlements now come later, so their people
    // are spread across fewer places inside the window and the footprint of the last coupled sales
    // falls differently. With the rivals switched off the pressure is still exactly 0, checked on
    // each re-recording, which is what this protects. Re-recorded on 22 November 2026 for the centre
    // tile (DECISIONS.md 200): old 0.7712, new 9.5650. Nobody works a settlement's own tile now, which
    // was worked free and by a colonist besides, so that colonist works elsewhere, and the player's
    // own linen is sold inside the window: with the rivals switched off it is 8, the player's
    // sales alone, checked on this re-recording. Re-recorded on 12 December 2026 for phase 2 of the
    // diplomacy build (DECISIONS.md 224): old 9.5650, new 9.4050. A rival now makes up its mind
    // where it will found next while it is still on the way there, so an agent has something to
    // report, and that draw from the play stream comes earlier than it did; no formula moved, and
    // with the rivals switched off it is still 8. Re-recorded on 24 December 2026 for the first forty
    // turns build (DECISIONS.md 290): old 9.4050, new 0. The first settlement's people now begin on
    // food, timber and frame, so nobody left alone for sixty turns makes linen to sell, and the 150
    // consigned here recover to nothing, which is what the comment above first protected
    // (and what the player's own orders would sell in the window is held, by a rule for linen: they send
    // ten at a time since DECISIONS.md 337, and a weaver come by passage makes that many inside it)
    applyAction(s, { t: 'setGoodRule', settlement: s.settlements.find(x => x.owner === 0)!.id, good: 'linen', rule: { destination: { kind: 'hold' } } })
    for (let i = 0; i < 60; i++) applyAction(s, { t: 'endTurn' })
    expect(s.market.tables[0].linen.pressure).toBeCloseTo(0, 4)
    expect(sellPrice(s, 'linen')).toBeGreaterThanOrEqual(C.market.goods.linen.open - 1)
  })

  // Protects: lots of 25, the price recalculated between lots, the revenue being the sum of lot
  // prices rather than the opening price times the volume, and the charge and freight rate.
  it('a 400 unit consignment is paid lot by lot at falling prices', () => {
    const s = landed('pin-lots')
    const st = s.settlements.find(x => x.owner === 0)!
    delete s.ship   // the Company's market, the ship gone: see the pin above
    st.stock.linen = 400
    const rate = 1 - s.company.charge   // the landing has no freight loss
    // independent re-derivation of what the lots should pay
    let pressure = 0, gold = 0, last = 0
    const p = C.market.goods.linen
    for (let left = 400; left > 0; left -= C.market.lotSize) {
      const lot = Math.min(C.market.lotSize, left)
      const price = Math.max(p.floor, Math.min(p.ceiling, Math.round(p.open - pressure / p.volumeToShift)))
      gold += price * lot * rate
      last = price
      pressure += lot
    }
    const r = consign(s, st, 'linen', 400, makeContext(s))
    expect(r.first).toBe(p.open)
    expect(r.last).toBe(last)
    expect(r.gold).toBe(Math.round(gold))
    expect(r.last).toBeLessThan(r.first)
    // payment is deferred by the crossing, not credited now
    expect(s.charters[0].gold).toBe(C.onboarding.startingGold)
    expect(s.company.payments.length).toBe(1)
    expect(s.company.payments[0].due).toBe(s.turn + C.market.crossingTurns[s.settings.crossing])
  })

  // Protects: the three ratchet goods climb by drift per turn while nothing else does, and the
  // clamp to the ceiling holds. Jitter is play randomness, so the pin is a band, not a number.
  it('drift raises tooling, arms and instruments and leaves timber alone', () => {
    const s = landed('pin-drift')
    for (let i = 0; i < 200; i++) applyAction(s, { t: 'endTurn' })
    const t = s.market.tables[0]
    expect(t.tooling.baseline).toBeGreaterThanOrEqual(C.market.goods.tooling.open + 200 * C.market.goods.tooling.drift - 2.5)
    expect(t.arms.baseline).toBeGreaterThanOrEqual(C.market.goods.arms.open + 200 * C.market.goods.arms.drift - 2.5)
    expect(t.instruments.baseline).toBeGreaterThanOrEqual(C.market.goods.instruments.open + 200 * C.market.goods.instruments.drift - 2.5)
    expect(t.timber.baseline).toBeLessThanOrEqual(C.market.goods.timber.open + 2)
    expect(t.timber.baseline).toBeGreaterThanOrEqual(C.market.goods.timber.floor)
    for (const g of GOODS) { expect(t[g].baseline).toBeLessThanOrEqual(C.market.goods[g].ceiling); expect(t[g].price).toBeGreaterThanOrEqual(C.market.goods[g].floor) }
  })

  // Protects: the buy side is the sell side plus the spread, and signatory two halves the spread.
  it('the spread sits on top of the sell price', () => {
    const s = landed('pin-spread')
    expect(buyPrice(s, 'tooling')).toBe(sellPrice(s, 'tooling') + C.market.goods.tooling.spread)
    s.charters[0].signatories.push(1)
    expect(buyPrice(s, 'tooling')).toBe(sellPrice(s, 'tooling') + Math.max(1, Math.round(C.market.goods.tooling.spread * 0.5)))
  })
})

describe('turn loop pin', () => {
  // Protects: the fifteen-step order in src/sim/systems.ts and every formula those steps run.
  // Taken from this build with seed pin-seed, standard terms, play stream [11, 22, 33, 44]. If a
  // deliberate change moves it, update the object and name the change in the commit.
  //
  // Re-recorded on 1 October 2026 for the fog opening. The old game began ashore on turn one at an
  // offered site with three starting colonists in the settlement and a spare colonist unit; this one
  // sails the lander for two turns and founds The Landing on turn 3 where the autopilot judged best,
  // so the fifty turns end on turn 53, the ground is different ground (flax country with little
  // timber in reach), the spare colonist is the lighter the lander carried, and the rivals' landers
  // took two more ids. Old: turn 51, foodStore 4, stock { timber: 40, tooling: 8, flax: 40 },
  // prices { timber: 2, tooling: 5, instruments: 14 }, units 1, dispatch 40, nextId 7.
  //
  // Re-recorded again on 2 October 2026: the generator now prefers a splashdown whose whole sight
  // square lies on the map, so the opening shot has open sea all round the lander (DECISIONS.md,
  // the fog opening). That moved pin-seed's splashdown, and with it the coast the autopilot chose
  // and everything the fifty turns did on it: timber country rather than flax, a hungrier store.
  // Old: foodStore 108, stock { timber: 10, tooling: 8, flax: 40 }, prices { timber: 1, tooling: 6,
  // arms: 6, instruments: 15, linen: 11 }, units 2, dispatch 49, nextId 11. The founding turn and
  // the rival count did not move.
  //
  // Re-recorded a third time on 2 October 2026 for the fast lander (DECISIONS.md 114 to 121): it
  // sails six tiles a turn and sees three; the splashdown is five to eight tiles of open water from
  // a coast, placed where land lies in the most directions; WORLDGEN_VERSION went to three, which
  // reseeds every world, so pin-seed is a different map; and movement now comes back at the start of
  // the turn loop. The autopilot founds on turn 1 rather than turn 3, so the fifty turns end on turn
  // 51; the rivals keep clear of the other charters and found the turn they reach their coast.
  // Old: founded on turn 3, turn 53, foodStore 4, stock { timber: 40, tooling: 8 }, prices
  // { timber: 2, tooling: 4, arms: 6, instruments: 13, linen: 11 }, units 1, dispatch 53, nextId 10.
  // New: founded on turn 1, turn 51, prices { instruments: 14 }, dispatch 41, both from the turns
  // the voyage no longer takes and the rivals' earlier trade; foodStore, stock, the timber price,
  // units, nextId, the rival count and everything else did not move.
  //
  // Re-recorded a fourth time on 3 October 2026 for the reachability tuning (DECISIONS.md 151 to
  // 157), which moved several formulas at once and is the first change since the probe that was
  // meant to move this pin: everyone eats one food a turn rather than two, so the passive settlement
  // banks food and a child comes of age inside the fifty turns (pop 4 to 5, foodStore 4 to 54 with
  // the granary at 100); the surplus rule's default threshold is 20 and it sells a full store, so
  // the timber the ground gives is consigned and paid for (gold 40 to 567, word 0 to 7.2 after two
  // passages at the first passage of 20 Word, passages 0 to 2, nextId 10 to 11); the volume that
  // moves a price is halved, so that selling shows (timber 2 to 1), and with it the rivals' coupled
  // trade and the drift show differently (tooling 4 to 5, instruments 14 to 13); and every sale and
  // payment writes a line, so the dispatch is 41 to 98. The rival count, the charge, units, frame,
  // grievance and the fleet did not move.
  it('fifty turns from a fixed seed reproduce the recorded aggregates', () => {
    // Re-recorded on 12 December 2026 for diplomacy (DECISIONS.md 209): a rival's relation now moves
    // by its ledger and not by a roll each turn, so the play stream is drawn from less often and
    // every roll after falls differently. No formula moved. Old: gold 567, word 7.2, foodStore 54,
    // prices { tooling: 5, instruments: 13 }, dispatch 98.
    // Re-recorded on 12 December 2026 for phase 2 of the diplomacy build (DECISIONS.md 224): a rival
    // picks its next site earlier than it founds, so the play stream falls differently from there.
    // No formula moved. Old: prices { linen: 11 }.
    // Re-recorded on 24 December 2026 for the first forty turns build (DECISIONS.md 290): the first
    // settlement's three people begin on food, timber and in the carpenter's shop, where until now
    // two of them cut timber that the standing orders sold. Left alone for fifty turns with nothing
    // chosen to build, the settlement turns its timber into frame nobody asked for (frame 0 to 100,
    // and a card says so), sells nothing (gold 639 to 40, word 15.6 to 0, passages 2 to 0, pop 5 to
    // 3, nextId 11 to 9, timber's price 1 to 2); foodStore 60 to 70. The dispatch is 99 to 10: nothing
    // is sold, and the timber that spoils every turn is now one line that grows, not a line a turn
    // (DECISIONS.md 297). No formula moved. A player who chooses a building on the first turn, as
    // the first card asks, is who this is for: the pace table has the whole game's numbers
    // Re-recorded on 24 December 2026 for phase 2 of the same build (DECISIONS.md 312 to 320): the
    // lander's decking is 12 frame (frame 100 to 112); everybody has a trade, which adds one to what
    // they make at that work, so the one cutting timber or growing here makes more and the standing
    // orders have a surplus to sell again (gold 40 to 299, word 0 to 6.1, passages 0 to 1, pop 3 to
    // 4, dispatch 10 to 99, foodStore 70 to 64); and the three sleepers nobody woke were people made
    // (nextId 9 to 13). No formula moved but the trade's one more. Nobody is woken here, since
    // nothing is tapped: tests/ship.test.ts has the ship
    // Re-recorded on 24 December 2026 for DECISIONS.md 337: standing orders keep ten of a good and send
    // ten or more at a time, where they kept twenty and waited for twenty five (timber held 40 to 20,
    // gold 299 to 327, word 6.1 to 9.6, foodStore 64 to 57), and the timber never piles up to spoil,
    // which was a line in the dispatch most turns (dispatch 99 to 60). No formula moved
    // Re-recorded on 25 December 2026 for DECISIONS.md 356: three people put their names down at home once
    // the purse could pay a fare (nextId 13 to 16, and one more for the child below), and are named before
    // whoever Word brings, who is therefore somebody else: a farmhand. There is food for a child to come
    // of age by turn fifty (pop 4 to 5, foodStore 57 to 7, dispatch 60 to 61), and a little less to sell
    // (gold 327 to 295, word 9.6 to 6, timber's price 1 to 2). No formula moved
    const s = landed('pin-seed')
    expect(s.turn).toBe(1)
    for (let i = 0; i < 50; i++) applyAction(s, { t: 'endTurn' })
    expect(aggregates(s)).toEqual({
      turn: 51, pop: 5, settlements: 1, rivalSettlements: 3,
      gold: 295, word: 6, passages: 1,
      foodStore: 7, frame: 112,
      stock: { timber: 20, tooling: 8 },
      prices: { timber: 2, tooling: 4, arms: 6, instruments: 14, linen: 10 },
      charge: 0.08, units: 1, dispatch: 61, grievance: 0, fleet: 4,
      nextId: 17, demand: null, embargoed: 0,
    })
  })

  // Protects: the play stream alone decides the dice; the same seed and stream give the same
  // game, and a different stream gives a different one. Both halves matter.
  it('is deterministic only with respect to the play stream', () => {
    const a = landed('pin-det'), b = landed('pin-det'), c = landed('pin-det')
    c.rng.play = [1, 1, 1, 1]
    for (let i = 0; i < 60; i++) { applyAction(a, { t: 'endTurn' }); applyAction(b, { t: 'endTurn' }); applyAction(c, { t: 'endTurn' }) }
    expect(JSON.stringify(aggregates(a))).toBe(JSON.stringify(aggregates(b)))
    expect(JSON.stringify({ ...aggregates(a), dispatch: 0 })).not.toBe(JSON.stringify({ ...aggregates(c), dispatch: 0 }))
  })
})

describe('grievance gate pin', () => {
  // Protects: two meeting-house workers gather six a turn, resolve is grievance over so much a head
  // scaled by the map's pace and the charter's terms, the gate is sixty per cent, the first
  // signatory costs 300 and is taken from the national pool without touching the settlement's own
  // grievance, and the fleet scales per point of grievance times the generous multiplier over the
  // pace. The turn number is exact. It was turn 126 when the game began ashore on turn one; with the
  // voyage in front of it the pin counts from the founding turn instead.
  //
  // Re-recorded on 3 October 2026 for the reachability tuning (DECISIONS.md 153): old 125 turns and
  // 750 grievance, at 250 a head; new 64 turns and 384 grievance, at 150 a head times the small
  // map's pace of 1 and generous terms' 0.85 (150 * 0.85 * 5 * 0.6 = 382.5, reached on the 64th
  // turn of gathering at six a turn). The fleet moves with it: old 4.0 + 750 * 0.004 * 0.6, new
  // 4 + 384 * 0.0025 * 0.6 / 1. The settlement's surplus is now held, because the surplus rule
  // sells by default from the first turn and the Word that paid would bring a sixth and a seventh
  // person ashore inside the window, and the pin is about a settlement of five.
  it('a settlement of five reaches the gate 64 turns after founding and can then declare', () => {
    const g = createGame('gate-seed', { size: 'small', difficulty: 'generous' }, 5)
    const founded = playOpening(g)
    g.rng.play = [11, 22, 33, 44]
    const st = g.settlements.find(x => x.owner === 0)!
    expect(st.colonists.length).toBe(5)
    st.buildings.meeting = 1
    applyAction(g, { t: 'setStandingOrder', settlement: st.id, rule: 'surplus', value: { threshold: C.market.defaultSurplusThreshold, destination: { kind: 'hold' } } })
    applyAction(g, { t: 'assignWorker', settlement: st.id, colonist: 0, job: { kind: 'building', line: 'meeting' } })
    applyAction(g, { t: 'assignWorker', settlement: st.id, colonist: 1, job: { kind: 'building', line: 'meeting' } })
    applyAction(g, { t: 'autoAssign', settlement: st.id })
    let gate = -1
    for (let i = 0; i < 300; i++) {
      st.foodStore = 50   // fed, but below the granary threshold so the roster stays five
      for (const k of [0, 1]) expect(st.colonists[k].job).toEqual({ kind: 'building', line: 'meeting' })
      applyAction(g, { t: 'endTurn' })
      if (nationalResolve(g) >= C.grievance.declarationGate) { gate = g.turn; break }
    }
    expect(gate).toBe(founded + 64)
    expect(Math.round(st.grievance)).toBe(384)
    expect(g.charters[0].signatories).toEqual([0])
    // the strength is kept to one decimal, so 4.576 reads 4.6
    expect(g.company.fleetStrength).toBeCloseTo(Math.round((C.military.fleetBase + 384 * C.military.fleetPerGrievance * C.difficulty.generous.fleetMultiplier / C.session.pace.small) * 10) / 10, 5)
    expect(g.charters[0].unlocked.fleet).toBe(true)
    const q = deriveQueue(g, SYSTEMS)
    expect(q.shown.some(x => x.group === 'declaration' && x.type === 5)).toBe(true)
    applyAction(g, { t: 'declare' })
    expect(g.declaration?.declared).toBe(true)
    expect(g.company.fleetPool?.length).toBe(Math.max(3, Math.round(g.company.fleetStrength)))
    // the muster window is exactly six turns with no wave at sea
    for (let i = 0; i < C.military.declarationWindow - 1; i++) { applyAction(g, { t: 'endTurn' }); expect(g.declaration!.waves.length).toBe(0) }
    applyAction(g, { t: 'endTurn' })
    expect(g.declaration!.waves.length).toBe(1)
  })

  // Protects: declaring before the gate is refused, not silently allowed.
  it('refuses a declaration below the gate', () => {
    const s = landed('pin-nogate')
    expect(() => applyAction(s, { t: 'declare' })).toThrow()
    expect(s.declaration).toBeNull()
  })
})

describe('combat odds pins', () => {
  // Protects: best of three exchanges at P = A / (A + D), the unit tables in the military brief
  // (militia 3/3, outrider 5/5, battery 2 in the open, regulars 8), the works multiplier of 1.5,
  // and the ambush flip. Each matchup is sampled; the expectation is the closed form of best of
  // three. A changed table, a fourth exchange or a broken flip all move the sampled rate.
  const bestOf3 = (p: number) => p * p * p + 3 * p * p * (1 - p)

  function sample(s: GameState, attackerKind: UnitKind, defenderKind: UnitKind, from: number, to: number, n: number, defenderOwner = 1): number {
    let wins = 0
    for (let i = 0; i < n; i++) {
      const a = makeUnit(s, 0, attackerKind, from, null)
      const d = makeUnit(s, defenderOwner, defenderKind, to, null)
      s.units = [a, d]
      if (fight(s, a, to, makeContext(s))) wins++
    }
    return wins / n
  }

  function openTile(t: Tile): boolean { return (t.terrain === 'grassland' || t.terrain === 'plains') && !t.forest && t.river === 0 }

  function pair(s: GameState, second: (t: Tile) => boolean): [number, number] {
    const w = s.world.width
    for (let i = 0; i < s.world.tiles.length; i++) {
      if ((i % w) + 1 >= w) continue
      const a = s.world.tiles[i], b = s.world.tiles[i + 1]
      if (!openTile(a) || !second(b) || !isLand(b)) continue
      if (s.settlements.some(st => dist(w, st.tile, i) < 3)) continue
      if (s.predecessors.some(p => p.territory.includes(i) || p.territory.includes(i + 1))) continue
      return [i, i + 1]
    }
    throw new Error('no suitable pair of tiles')
  }

  it('militia against militia in the open is an even fight', () => {
    const s = landed('pin-combat-a', 'standard')
    const [from, to] = pair(s, openTile)
    const d = makeUnit(s, 1, 'militia', to, null)
    const p = unitAttack(makeUnit(s, 0, 'militia', from, null), 'open') / (unitAttack(makeUnit(s, 0, 'militia', from, null), 'open') + defenceOf(s, d, to))
    expect(p).toBeCloseTo(0.5, 5)
    const rate = sample(s, 'militia', 'militia', from, to, 3000)
    expect(Math.abs(rate - bestOf3(p))).toBeLessThan(0.03)
  })

  it('outriders beat militia about two times in three', () => {
    const s = landed('pin-combat-b', 'standard')
    const [from, to] = pair(s, openTile)
    const p = C.military.units.outrider.attack / (C.military.units.outrider.attack + C.military.units.militia.defence)
    expect(bestOf3(p)).toBeCloseTo(0.683, 2)
    const rate = sample(s, 'outrider', 'militia', from, to, 3000)
    expect(Math.abs(rate - bestOf3(p))).toBeLessThan(0.03)
  })

  it('a battery in the open is weak', () => {
    const s = landed('pin-combat-c', 'standard')
    const [from, to] = pair(s, openTile)
    const p = C.military.units.battery.attackOpen / (C.military.units.battery.attackOpen + C.military.units.militia.defence)
    const rate = sample(s, 'battery', 'militia', from, to, 3000)
    expect(Math.abs(rate - bestOf3(p))).toBeLessThan(0.03)
  })

  it('militia against regulars in the open lose most of the time', () => {
    const s = landed('pin-combat-d', 'standard')
    const [from, to] = pair(s, openTile)
    const p = C.military.units.militia.attack / (C.military.units.militia.attack + C.military.company.regulars)
    expect(bestOf3(p)).toBeLessThan(0.2)
    const rate = sample(s, 'militia', 'regulars', from, to, 3000, -1)
    expect(Math.abs(rate - bestOf3(p))).toBeLessThan(0.03)
  })

  it('the ambush flips the forest bonus from regulars to militia', () => {
    const s = landed('pin-combat-e', 'standard')
    const forest = (t: Tile) => !!t.forest && (t.terrain === 'grassland' || t.terrain === 'plains') && t.river === 0
    const [from, to] = pair(s, forest)
    const bonus = C.military.forestDefence
    const A = C.military.units.militia.attack * bonus
    const D = C.military.company.regulars   // the forest multiplier is applied and then flipped away
    const p = A / (A + D)
    const rate = sample(s, 'militia', 'regulars', from, to, 3000, -1)
    expect(Math.abs(rate - bestOf3(p))).toBeLessThan(0.03)
    // and without the flip the same fight would be worse for the militia
    expect(bestOf3(p)).toBeGreaterThan(bestOf3(C.military.units.militia.attack / (C.military.units.militia.attack + C.military.company.regulars * bonus)))
  })

  it('a palisade multiplies the garrison by one and a half', () => {
    const s = landed('pin-combat-f', 'standard')
    const [from, to] = pair(s, openTile)
    const fort = foundSettlement(s, to, 1, [], 'Fort')
    fort.buildings.works = 1
    fort.abstractPop = 0
    const D = C.military.units.militia.defence * C.military.fortMultipliers[1]
    const p = C.military.units.militia.attack / (C.military.units.militia.attack + D)
    const rate = sample(s, 'militia', 'militia', from, to, 3000)
    expect(Math.abs(rate - bestOf3(p))).toBeLessThan(0.03)
  })

  // Protects: losers degrade rather than die, in the order the brief gives.
  it('a beaten outrider is militia, a beaten militia is a colonist, a beaten battery is damaged', () => {
    const s = landed('pin-degrade', 'standard')
    const [from, to] = pair(s, openTile)
    const check = (kind: UnitKind, expected: UnitKind) => {
      for (let i = 0; i < 200; i++) {
        const a = makeUnit(s, 0, kind, from, null)
        const d = makeUnit(s, -1, 'regulars', to, null)
        d.quality = 'sworn'
        s.units = [a, d]
        const won = fight(s, a, to, makeContext(s))
        if (!won) { expect(s.units.includes(a)).toBe(true); expect(a.kind).toBe(expected); return }
      }
      throw new Error('never lost in 200 fights, which is itself wrong')
    }
    check('outrider', 'militia')
    check('militia', 'colonist')
    check('battery', 'damagedBattery')
  })
})

describe('long game save round-trip', () => {
  // Protects: every field a long game touches survives the seed-plus-deltas save, including roads
  // and improvements laid by play, transits on the road, a declaration in progress, rival
  // settlements and the dispatch. A new state field that is not added to toSave/fromSave shows up
  // here as a diff after a long run even when the short smoke test passes.
  it('two hundred turns of play survive save, serialise, load', () => {
    const s = createGame('long-save', { size: 'small', difficulty: 'standard' }, 99)
    const founded = playOpening(s)
    s.rng.play = [3, 1, 4, 1]
    const home = s.settlements.find(x => x.owner === 0)!
    for (let turn = 1; turn <= 200; turn++) {
      for (const st of s.settlements.filter(x => x.owner === 0)) {
        if (st.colonists.some(c => c.job.kind === 'idle')) applyAction(s, { t: 'autoAssign', settlement: st.id })
        if (!st.buildQueue.length && !st.building) {
          const want = (['carpenter', 'meeting', 'storage', 'works', 'smelter', 'school'] as const).find(l => st.buildings[l] === 0)
          if (want) try { applyAction(s, { t: 'setBuildOrder', settlement: st.id, queue: [{ line: want, tier: 1 }] }) } catch { /* gated */ }
        }
      }
      if (s.company.demand) applyAction(s, { t: 'answerDemand', accept: turn % 3 !== 0 })
      if (turn === 30) { home.stock.tooling = 40; try { applyAction(s, { t: 'equip', settlement: home.id, colonist: 0, as: 'improver' }) } catch { /* fine */ } }
      const imp = s.units.find(u => u.owner === 0 && u.kind === 'improver')
      if (imp && !imp.order) { const t = s.world.tiles[imp.tile]; if (!t.road) try { applyAction(s, { t: 'improve', unit: imp.id, task: 'road' }) } catch { /* fine */ } }
      if (turn === 120) { for (const st of s.settlements.filter(x => x.owner === 0)) st.resolve = 1; try { applyAction(s, { t: 'declare' }) } catch { /* fine */ } }
      applyAction(s, { t: 'endTurn' })
    }
    expect(s.turn).toBe(founded + 200)
    expect(s.world.tiles.some(t => t.road)).toBe(true)
    const save = toSave(s)
    const json = JSON.stringify(save)
    expect(json.length).toBeLessThan(120000)
    const back = fromSave(JSON.parse(json), 7)
    const strip = (x: GameState) => JSON.stringify({ turn: x.turn, tiles: x.world.tiles, settlements: x.settlements, units: x.units, market: x.market, company: x.company, charters: x.charters, predecessors: x.predecessors, declaration: x.declaration, dispatch: x.dispatch, intent: x.intent, nextId: x.nextId, telemetry: x.telemetry, shown: x.opportunitiesShown, transits: x.transits, flags: x.flags, rngWorld: x.rng.world })
    expect(strip(back)).toBe(strip(s))
    // and the loaded game keeps running identically from here with the same play stream
    s.rng.play = [9, 9, 9, 9]; back.rng.play = [9, 9, 9, 9]
    for (let i = 0; i < 10; i++) { applyAction(s, { t: 'endTurn' }); applyAction(back, { t: 'endTurn' }) }
    expect(strip(back)).toBe(strip(s))
  })

  // Documents a known bug rather than protecting a behaviour, so it is marked as expected to fail.
  // Worldgen places some forests on ground that clearing changes (forestClearsTo differs from the
  // tile's terrain on about twenty tiles of a standard map), and `terrain` is not in the save's
  // DELTA_FIELDS. Clearing such a tile changes its yields until the next load, when the terrain
  // reverts to the generated one with the forest gone. Fix in src/io/save.ts (add terrain to the
  // delta list) or in worldgen (place forests only on the terrain they clear to); then this test
  // starts passing, vitest reports it as an unexpected pass, and it should become a plain `it`.
  it.fails('a cleared forest keeps its new terrain through a save (known bug, see RISKS.md)', () => {
    let s: GameState | null = null, tile = -1
    for (const seed of ['a', 'b', 'c', 'd']) {
      const g = createGame(seed + 'standard', { size: 'standard' }, 1)
      const i = g.world.tiles.findIndex(t => t.forest && C.terrain.forestClearsTo[t.forest] !== t.terrain)
      if (i >= 0) { s = g; tile = i; break }
    }
    expect(s).not.toBeNull()
    playOpening(s!)
    const t = s!.world.tiles[tile]
    t.terrain = C.terrain.forestClearsTo[t.forest!]
    t.forest = null
    const back = fromSave(JSON.parse(JSON.stringify(toSave(s!))), 2)
    expect(back.world.tiles[tile].forest).toBeNull()
    expect(back.world.tiles[tile].terrain).toBe(t.terrain)
  })
})

describe('queue ceiling, adversarial', () => {
  // Protects: the fold and the pace cap under a state with every condition the queue knows about
  // firing at once, across many settlements and units, plus a demand, a declaration in progress,
  // alarmed predecessors, tense rivals and a raider. Types one and two must all be shown, the cap
  // must hold for types three and up, keys must be unique, every card must be actionable, and the
  // whole derivation must stay cheap. A new queue item that forgets its group or its key fails here.
  it('a war-time, famine, spoilage, all-stuck state folds correctly and derives fast', () => {
    const s = createGame('adversarial', { size: 'large', difficulty: 'standard' }, 7)
    playOpening(s)
    s.rng.play = [5, 5, 5, 5]
    const w = s.world.width
    const ch = s.charters[0]
    for (const k of ['market', 'orders', 'grievance', 'signatories', 'predecessors', 'rivals', 'military', 'naval', 'fleet', 'demands']) ch.unlocked[k] = true
    // twenty-five settlements, each starving, spoiling, with an empty or blocked build order and an impossible surplus rule
    let planted = 1
    for (let i = 0; i < s.world.tiles.length && planted < 25; i += 5) {
      const t = s.world.tiles[i]
      if (!isLand(t) || t.terrain === 'mountain') continue
      if (s.settlements.some(st => dist(w, st.tile, i) < 3)) continue
      if (s.predecessors.some(p => p.territory.includes(i))) continue
      const colonists = [] as ReturnType<typeof makeColonist>[]
      for (let k = 0; k < 3; k++) colonists.push(makeColonist(s, 'free'))
      const st = foundSettlement(s, i, 0, colonists)
      st.colonists.forEach(c => { c.job = { kind: 'idle' } })
      st.foodStore = 0
      st.stock.timber = 500
      st.stock.ore = 300
      if (planted % 2 === 0) st.buildQueue = [{ line: 'smelter', tier: 3 }]   // pop gate blocks it
      if (planted % 3 === 0) st.orders.surplus = { threshold: 20, destination: { kind: 'ship', settlement: 999 } }
      st.orders.purpose = 'ask'
      planted++
    }
    const mine = s.settlements.filter(x => x.owner === 0)
    expect(mine.length).toBe(25)
    // hostile units beside every third settlement, a blockade ship and a raider off the landing
    for (let k = 0; k < mine.length; k += 3) {
      const near = [mine[k].tile + 1, mine[k].tile - 1, mine[k].tile + w].find(n => n >= 0 && n < s.world.tiles.length && isLand(s.world.tiles[n]) && !s.settlements.some(st => st.tile === n))
      if (near !== undefined) s.units.push(makeUnit(s, -1, k % 2 ? 'regulars' : 'siegeTrain', near, null))
    }
    // water off the Landing, nearest first
    const nearLanding = s.world.tiles.map((t, i) => i).filter(i => s.world.tiles[i].terrain === 'water' && dist(w, i, ch.landing) <= 4).sort((a, b) => dist(w, a, ch.landing) - dist(w, b, ch.landing))
    for (const a of nearLanding.slice(0, 3)) { const r = makeUnit(s, 1, 'raider', a, null); r.flagged = false; s.units.push(r) }
    s.units.push(makeUnit(s, -1, 'companyShip', nearLanding[0], null))
    const shore = neighbours8(w, s.world.height, nearLanding[0]).find(n => isLand(s.world.tiles[n])) ?? ch.landing
    // thirty idle colonists and five stuck haulers
    for (let k = 0; k < 30; k++) s.units.push(makeUnit(s, 0, 'colonist', mine[k % mine.length].tile, makeColonist(s, 'free')))
    for (let k = 0; k < 5; k++) { const u = makeUnit(s, 0, 'hauler', mine[k].tile, null); u.order = { kind: 'haul', stops: [{ settlement: mine[0].id, load: {}, unload: {} }], next: 0, risk: 'avoid' }; u.since['contact'] = s.turn - 3; s.units.push(u) }
    // a demand, a declaration with a wave at sea, alarmed predecessors, tense rivals
    s.company.demand = { turnOffered: s.turn, rise: 0.03, good: 'timber' }
    s.declaration = { declared: true, turnDeclared: s.turn - 2, waves: [{ id: 1, units: [{ kind: 'regulars', quality: 'raw' }], target: shore, at: nearLanding[0], turnsToLand: 4, landed: false, excluded: [] }], interventionProgress: 0, nextWaveId: 2, won: false, lost: false, intervened: null }
    s.company.fleetPool = [{ kind: 'horse', quality: 'raw' }]
    for (const p of s.predecessors) p.alarm = 0.7
    for (const c of s.charters.slice(1)) { c.relation = 'tense'; c.suspicion = 0.8 }
    // let two turns settle the conditions (hunger, spoilage, blocked builds) and leave the mess in place
    for (let i = 0; i < 2; i++) applyAction(s, { t: 'endTurn' })
    // a laden lighter where a raider lies: a raider is a card only while a ship with cargo is in its
    // reach (DECISIONS.md 197)
    const raider = s.units.find(u => u.kind === 'raider' && u.owner > 0)
    expect(raider).toBeDefined()
    const laden = makeUnit(s, 0, 'lighter', raider!.tile, null)
    laden.cargo = { timber: 40 }
    s.units.push(laden)
    const t0 = performance.now()
    const q = deriveQueue(s, SYSTEMS)
    const ms = performance.now() - t0
    const all = [...q.shown, ...q.folded]
    const items = all.flatMap(g => g.items)
    const groups = all.map(g => g.group)
    expect(ms).toBeLessThan(100)
    expect(items.length).toBeGreaterThan(60)
    expect(new Set(groups).size).toBe(groups.length)
    // keys are unique within a group except for the known duplicate noted in RISKS.md: the threat
    // item is keyed by the threatened settlement, so two hostile units beside one settlement share
    // a key. The strict check lives in the expected-failure test below.
    const dupes = items.map(it => it.key).filter((k, i, a) => a.indexOf(k) !== i)
    expect(dupes.every(k => k.startsWith('threat:'))).toBe(true)
    // types one and two never fold, types three and up respect the cap
    for (const g of q.folded) expect(g.type).toBeGreaterThanOrEqual(3)
    expect(q.shown.filter(g => g.type >= 3).length).toBeLessThanOrEqual(C.queue.paces[s.settings.pace])
    for (const g of all) { expect(g.title.length).toBeGreaterThan(0); expect(g.body.length).toBeGreaterThan(0) }
    // every card can be acted on or at least dismissed; only types three and up may rely on dismiss alone
    for (const it of items) { const actionable = !!(it.opens || it.choices.length || it.settlement !== undefined || it.unit !== undefined || it.tile !== undefined); if (!actionable) expect(it.type, it.key).toBeGreaterThanOrEqual(3) }
    // the conditions this state was built to trigger are all present somewhere
    // (a rival close to war is no longer a card with no one to talk to: with diplomacy on it is a
    // warning with a turn's notice, and the first meeting stands in the queue here instead)
    for (const g of ['hunger', 'spoilage', 'buildEmpty', 'buildBlocked', 'demand', 'wave', 'muster', 'unitIdle', 'threat', 'alarm', 'firstMeeting', 'sail', 'orderUnsat', 'haulStopped']) expect(groups, g).toContain(g)
    // ranking: every loss and Company item outranks every opportunity that is shown
    const worstShownTop = Math.min(...q.shown.filter(g => g.type <= 2).map(g => g.rank))
    const bestChance = Math.max(...all.filter(g => g.type === 5).map(g => g.rank), -Infinity)
    expect(worstShownTop).toBeGreaterThan(bestChance)
    // end of turn bookkeeping and another three turns do not throw or crash a system
    noteUnresolved(s, q, () => { /* ignore */ })
    for (let i = 0; i < 3; i++) applyAction(s, { t: 'endTurn' })
    expect(s.dispatch.filter(d => /system failed this turn/.test(d.text)).map(d => d.text)).toEqual([])
    // pace light shows fewer, pace all shows everything
    applyAction(s, { t: 'setPace', pace: 'light' })
    expect(deriveQueue(s, SYSTEMS).shown.filter(g => g.type >= 3).length).toBeLessThanOrEqual(C.queue.paces.light)
    applyAction(s, { t: 'setPace', pace: 'all' })
    expect(deriveQueue(s, SYSTEMS).folded.length).toBe(0)
  })

  // Documents a known bug: src/sim/military.ts keys the threat item by settlement, not by hostile
  // unit, so two hostiles beside one settlement produce two items with the same key. The group
  // still collapses correctly, but the item count in the card overstates the number of distinct
  // threats and a dismiss by key would hit both. Fix by keying on the unit id; then this passes
  // unexpectedly and should become a plain `it`.
  it.fails('every queue item key is unique (known bug: threat keys collide)', () => {
    const s = createGame('dupe-key', { size: 'small', difficulty: 'standard' }, 7)
    playOpening(s)
    s.charters[0].unlocked.military = true
    const w = s.world.width
    const home = s.settlements.find(x => x.owner === 0)!.tile
    const spots = [home + 1, home - 1, home + w, home - w].filter(n => n >= 0 && n < s.world.tiles.length && isLand(s.world.tiles[n]))
    // two hostiles beside the settlement are the bug's condition; without them this would pass for
    // the wrong reason and read as the bug fixed
    if (spots.length < 2) throw new Error('the setup needs two land tiles beside the settlement')
    for (const n of spots.slice(0, 2)) s.units.push(makeUnit(s, -1, 'regulars', n, null))
    const items = [...deriveQueue(s, SYSTEMS).shown, ...deriveQueue(s, SYSTEMS).folded].flatMap(g => g.items)
    expect(new Set(items.map(it => it.key)).size).toBe(items.length)
  })
})

// recompute is re-exported by the market; this keeps it referenced so a rename there is noticed here
void recompute
