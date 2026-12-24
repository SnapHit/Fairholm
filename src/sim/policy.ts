// A whole game, played by the machine. Three policies, each a rule of thumb for what a player of
// that kind would do with the actions the game offers: lazy does what the cards suggest and no
// more, competent plays a sensible game, strong plays a sharp one. The pace of the game is tuned so
// that competent reaches each era where the design wants it (DECISIONS.md, the reachability
// tables), lazy still reaches the declaration on generous terms, and strong gets there comfortably
// early. The knobs are in C.autopilot.
//
// Everything here goes through applyAction, like a player's taps, so the policies can do nothing a
// player cannot. An action the game refuses is nothing happened, as it is at the table. Nothing is
// stored in the state about the policy; a policy reads the state fresh every turn.

import { C, difficultyOf } from './constants'
import type { GameState, Settlement, Colonist, Job, BuildingLine, TileGood, GoodId, Unit, BuildId, MapSize, Deal } from './state'
import type { Action } from './actions'
import { applyAction } from './actions'
import { openingAction, playerLander, bestSites, nearbyFrontier } from './autopilot'
import { overhead, wakeProblem, offered, holdOffer, wakeCard } from './ship'
import { tileOffers, tileYield, workableTiles, buildingWorkers, workerOutput, clerksRequired, goldPassageCost } from './labour'
import { foundingProblem, buildable, storageCapacity, isCoastalSettlement } from './settlement'
import { sellPrice, buyPrice } from './market'
import { nationalResolve } from './grievance'
import { neighbours8, isLand, dist, isCoastal } from './worldgen'
import { isArmed, isHull, isCompany, isAfloat, findPath } from './units'
import { attackOdds, isHostileTo } from './military'
import { lineCrossedAt, promised, diplomacyOf, hasMet, charterParty } from './ledger'
import { meetingScript } from './meetings'
import { worthToYou, weigh, tip } from './table'
import { isInputHere } from './market'
import { surplusRuleFor } from './settlement'
import { bindsYou } from './ledger'
import { rivalTarget } from './military'
import { warOn, warWith, concedes, holderOf, asksTerms, soldiersAt } from './war'
import { yourTerms } from './conquest'
import { worthPaying } from './ultimatum'
import { crewOn, crewOdds, crewResist, wardenDefence, hoardOf, crewShut, guideProblem, guideCost, protectable, protectionProblem, wouldPay, joining, purchaseProblem, purchaseAmount, wardensOf, bestOf, joiningAgentTurns } from './crew'
import { MANUFACTURED, purchasePrice } from './predecessors'
import { standing, giftNeeded } from './diplomacy'
import { crewParty, recordOf, agreementsWith } from './ledger'
import { unitAttack } from './units'
import type { PredecessorSettlement } from './state'
import { companyOn, counterProblem, demandLeft } from './company'
import { findsToPass } from './finds'

/** A stance toward the Crew, laid over the competent policy for the test of the two roads (build
 *  brief "diplomacy and conquest", section 9): the taker raids, takes and demands tribute where its
 *  odds are good; the trader trades what they want, places agents, takes guides and protection, and
 *  welcomes a settlement that asks to join. */
export type Stance = 'taker' | 'trader'
let stance: Stance | null = null

export type Policy = 'lazy' | 'competent' | 'strong'
export const POLICIES: Policy[] = ['lazy', 'competent', 'strong']

/** A policy's knobs, C.autopilot.policies. */
interface Knobs {
  civicAtPop: number; civicWorkers: number; foodSurplus: number; settleAtPop: number
  settlements: Record<MapSize, number>; sendAtPop: number; acceptChargeTo: number; buyToolingGold: number; buyPassageGold: number
  musterShare: number; declareBy: number; batteries: number; worksTier: number; armsStock: number; musterFrom: number; tierTwoAtPop: number
}

const REFINERY: Partial<Record<TileGood, BuildingLine>> = { ore: 'smelter', flax: 'linenWorks', hemp: 'ropeWorks', madder: 'dyeWorks', bloom: 'still' }
const PRODUCTION: BuildingLine[] = ['carpenter', 'smelter', 'toolworks', 'armoury', 'linenWorks', 'ropeWorks', 'dyeWorks', 'still', 'finishing']

/** One try at an action. The game refusing it is nothing happened. */
function tryAction(s: GameState, a: Action): boolean {
  try { applyAction(s, a); return true } catch { return false }
}

function mine(s: GameState): Settlement[] { return s.settlements.filter(x => x.owner === 0) }
function pop(s: GameState): number { return mine(s).reduce((a, st) => a + st.colonists.length, 0) }
function landingOf(s: GameState): Settlement | undefined { return mine(s).find(st => st.tile === s.charters[0].landing) ?? mine(s)[0] }
function gameTurns(s: GameState): number { return s.settings.turns || C.session.sizes[s.settings.size].turns }

/** Play the opening: sail the lander to the best coast and found. True once ashore. */
function playOpening(s: GameState): boolean {
  if (!playerLander(s)) return mine(s).length > 0
  let guard = 0
  for (;;) {
    const a = openingAction(s)
    if (!a || guard++ > 4) break
    if (!tryAction(s, a)) break
    if (a.t === 'found') break
  }
  return mine(s).length > 0
}

// ---------------------------------------------------------------------------------------------
// Workers
// ---------------------------------------------------------------------------------------------

interface Slot { job: Job; value: number; food: number; input: TileGood | null }

/** What a unit of a good is worth to this player right now: the Company's price for what is
 *  traded, frame a little over timber, and timber itself more while a build is waiting on frame
 *  the shop has no timber to make. */
function worth(s: GameState, st: Settlement, g: GoodId | 'frame'): number {
  if (g === 'frame') return 3
  if (g === 'food') return 2
  if (g === 'timber') {
    const building = st.building && !st.building.id.imported ? st.building : null
    const needFrame = building ? (C.buildings.costs[building.id.tier]?.frame ?? 0) - building.frame - st.frame : st.buildQueue.length ? C.buildings.costs[1]!.frame - st.frame : 0
    if (needFrame > 0 && st.stock.timber < needFrame) return 4
  }
  return C.market.goods[g].traded ? sellPrice(s, g) : 1
}

/** The jobs a settlement could fill this turn, each with its value a turn to the colony. */
function slots(s: GameState, st: Settlement, k: Knobs): Slot[] {
  const out: Slot[] = []
  for (const t of workableTiles(s, st)) {
    if (t === st.tile) continue
    const tile = s.world.tiles[t]
    if (tile.worked !== null && tile.worked !== st.id) continue
    for (const g of tileOffers(tile)) {
      const y = tileYield(s, t, g, null)
      if (y <= 0) continue
      // a crop the settlement refines is worth what the refinery makes of it
      const line = REFINERY[g]
      const refined = line && st.buildings[line] > 0 ? C.buildings.lines[line].output as GoodId : null
      const v = y * (refined ? Math.max(worth(s, st, g), worth(s, st, refined) * 0.8) : worth(s, st, g))
      out.push({ job: { kind: 'tile', tile: t, good: g }, value: v, food: g === 'food' ? y : 0, input: null })
    }
  }
  for (const line of PRODUCTION) {
    if (st.buildings[line] === 0) continue
    const def = C.buildings.lines[line]
    const input = def.input!
    const per = C.labour.baseBuildingOutput * C.labour.tierMultiplier[st.buildings[line]]
    // a shop with any of its input in store runs on that, short or not; otherwise it needs someone
    // on the ground producing it, which the planner pairs with it
    const stocked = st.stock[input] > 0
    let v: number
    // frame while something is being built is worth more than any good, the meeting house
    // included: nothing else gets built without it
    if (def.output === 'frame') v = (st.buildQueue.length || st.building) ? 45 : 0
    else v = per * (worth(s, st, def.output as GoodId) - worth(s, st, input) * 0.5)
    if (def.secondInput && st.stock[def.secondInput] < per) continue
    if (v <= 0) continue
    const seats = def.output === 'frame' && (st.building?.id.tier ?? st.buildQueue[0]?.tier ?? 1) === 1 ? 1 : C.labour.workersPerBuilding
    for (let i = 0; i < seats; i++) out.push({ job: { kind: 'building', line }, value: v - i, food: 0, input: stocked ? null : input as TileGood })
  }
  // civic work: grievance is the spine of the game, and a settlement of size staffs its meeting
  // house before anything that is not food
  if (st.buildings.meeting > 0 && st.colonists.length >= k.civicAtPop) {
    for (let i = 0; i < Math.min(k.civicWorkers, C.labour.workersPerBuilding); i++) out.push({ job: { kind: 'building', line: 'meeting' }, value: 40, food: 0, input: null })
  }
  return out
}

function sameJob(a: Job, b: Job): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'tile' && b.kind === 'tile') return a.tile === b.tile && a.good === b.good
  if (a.kind === 'building' && b.kind === 'building') return a.line === b.line
  return a.kind === 'idle' && b.kind === 'idle'
}

/** How well one colonist fills a slot, against the slot's value with nobody in particular. */
function fit(s: GameState, c: Colonist, slot: Slot): number {
  const j = slot.job
  // the ground takes anyone equally, so the debtors go there and leave the shops to the free
  if (j.kind === 'tile') return tileYield(s, j.tile, j.good, c) / Math.max(1, tileYield(s, j.tile, j.good, null)) + C.labour.standingPenalty[c.standing] * 0.01
  if (j.kind === 'building') return workerOutput(c, j.line) / C.labour.baseBuildingOutput
  return 1
}

/** The plan for a settlement's people: food to the target first, then the meeting house, then the
 *  best of everything else, and the ledger's clerks left idle as the design asks. */
function planJobs(s: GameState, st: Settlement, k: Knobs): Job[] {
  const n = st.colonists.length
  const free = slots(s, st, k)
  const plan: Job[] = new Array(n).fill(null).map(() => ({ kind: 'idle' as const }))
  const used = new Array(n).fill(false)
  const clerks = clerksRequired(n)
  let bodies = Math.max(0, n - clerks)
  const take = (slot: Slot) => {
    // the colonist who fills it best, debtors to the ground and masters to their craft
    let best = -1, bf = -1
    for (let i = 0; i < n; i++) { if (used[i]) continue; const f = fit(s, st.colonists[i], slot); if (f > bf) { bf = f; best = i } }
    if (best < 0) return false
    used[best] = true
    plan[best] = slot.job
    free.splice(free.indexOf(slot), 1)
    // a tile taken is taken for every good it offers
    if (slot.job.kind === 'tile') for (let i = free.length - 1; i >= 0; i--) { const j = free[i].job; if (j.kind === 'tile' && j.tile === slot.job.tile) free.splice(i, 1) }
    bodies--
    return true
  }
  // food first: the settlement's own tile feeds for free, the rest to the target, never more than
  // half the people on it once the balance is met
  let food = tileYield(s, st.tile, 'food', null) - n * C.labour.eats
  const target = k.foodSurplus
  let onFood = 0
  while (bodies > 0 && food < target && (food < 0 || onFood < Math.floor(n / 2))) {
    const best = free.filter(x => x.food > 0).sort((a, b) => b.food - a.food)[0]
    if (!best) break
    food += best.food
    onFood++
    take(best)
  }
  // then the rest by value, civic work included at its own weight. A shop that needs its input
  // grown takes a grower with it, or is passed over
  const grows = (g: TileGood) => plan.some(j => j.kind === 'tile' && j.good === g)
  while (bodies > 0 && free.length) {
    const best = free.slice().sort((a, b) => b.value - a.value)[0]
    if (best.value <= 0) break
    if (best.input && !grows(best.input)) {
      const grower = free.filter(x => x.job.kind === 'tile' && x.job.good === best.input).sort((a, b) => b.value - a.value)[0]
      if (!grower || bodies < 2) { free.splice(free.indexOf(best), 1); continue }
      take(grower)
    }
    take(best)
  }
  return plan
}

function assignWorkers(s: GameState, st: Settlement, k: Knobs, policy: Policy) {
  if (policy === 'lazy') {
    if (st.colonists.some(c => c.job.kind === 'idle') ) tryAction(s, { t: 'autoAssign', settlement: st.id })
    // the one civic act a lazy player makes: someone in the meeting house once the card has said so
    if (st.colonists.length >= k.civicAtPop && st.buildings.meeting > 0 && buildingWorkers(st, 'meeting') < k.civicWorkers) {
      const i = st.colonists.findIndex(c => c.job.kind === 'idle' || (c.job.kind === 'tile' && c.job.good !== 'food'))
      if (i >= 0) tryAction(s, { t: 'assignWorker', settlement: st.id, colonist: i, job: { kind: 'building', line: 'meeting' } })
    }
    return
  }
  const plan = planJobs(s, st, k)
  const changed = plan.map((j, i) => !sameJob(j, st.colonists[i].job) ? i : -1).filter(i => i >= 0)
  if (!changed.length) return
  // clear first, so two colonists swapping tiles do not block each other
  for (const i of changed) if (st.colonists[i].job.kind !== 'idle') tryAction(s, { t: 'assignWorker', settlement: st.id, colonist: i, job: { kind: 'idle' } })
  for (const i of changed) if (plan[i].kind !== 'idle') tryAction(s, { t: 'assignWorker', settlement: st.id, colonist: i, job: plan[i] })
}

// ---------------------------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------------------------

/** The crop this settlement works most, and the refinery that would take it. */
function mainCrop(s: GameState, st: Settlement): TileGood | null {
  const counts: Partial<Record<TileGood, number>> = {}
  for (const c of st.colonists) if (c.job.kind === 'tile' && c.job.good !== 'food' && c.job.good !== 'timber') counts[c.job.good] = (counts[c.job.good] ?? 0) + tileYield(s, c.job.tile, c.job.good, c)
  let best: TileGood | null = null, bv = 0
  for (const [g, v] of Object.entries(counts) as [TileGood, number][]) if (v > bv) { bv = v; best = g }
  return best
}

/** The one line that the whole colony needs only one of, somewhere. */
function anyHas(s: GameState, line: BuildingLine): boolean { return mine(s).some(st => st.buildings[line] > 0 || st.buildQueue.some(b => b.line === line) || st.building?.id.line === line) }

function nextBuild(s: GameState, st: Settlement, k: Knobs, policy: Policy): BuildId | null {
  const can = buildable(s, st).filter(b => !b.imported)
  if (!can.length) return null
  const has = (line: BuildingLine, tier = 1) => st.buildings[line] >= tier
  const want = (line: BuildingLine, tier: 1 | 2 | 3 = 1) => can.find(b => b.line === line && b.tier === tier) ?? null
  if (policy === 'lazy') {
    // the first thing on the list that it can finish without buying anything
    return can.find(b => b.tier === 1) ?? null
  }
  const turns = gameTurns(s)
  const late = s.turn >= turns * 0.4
  const n = st.colonists.length
  const cap = storageCapacity(st)
  const crop = mainCrop(s, st)
  const landing = landingOf(s)
  const toolingFor = (tier: 2 | 3) => (C.buildings.costs[tier]?.tooling ?? 0) - st.stock.tooling
  const canTool = (tier: 1 | 2 | 3) => tier === 1 || toolingFor(tier) <= 0 || mine(s).some(x => x.buildings.toolworks > 0) || s.charters[0].gold > k.buyToolingGold + toolingFor(tier) * buyPrice(s, 'tooling')
  const choices: (BuildId | null)[] = []
  if (!has('carpenter')) choices.push(want('carpenter'))
  // the works at the landing come before everything else once the muster has begun
  const mustering = s.turn >= turns * k.musterFrom
  if (st === landing && mustering && st.buildings.works < k.worksTier && canTool((st.buildings.works + 1) as 1 | 2 | 3)) choices.push(want('works', (st.buildings.works + 1) as 1 | 2 | 3))
  if (!has('meeting')) choices.push(want('meeting'))
  if (Object.values(st.stock).some(v => v > cap * 0.7) && st.buildings.storage < 3 && canTool((st.buildings.storage + 1) as 1 | 2 | 3)) choices.push(want('storage', (st.buildings.storage + 1) as 1 | 2 | 3))
  // the press as soon as the meeting house is near being staffed: grievance is the spine
  if (n >= k.civicAtPop - 1 && !has('press')) choices.push(want('press'))
  if (crop && REFINERY[crop] && !has(REFINERY[crop]!)) choices.push(want(REFINERY[crop]!))
  if (st.colonists.some(c => c.job.kind === 'tile' && c.job.good === 'ore') && !has('smelter')) choices.push(want('smelter'))
  // the second tier of what earns, as soon as there are people enough and the tooling is in hand
  // or can be bought: tiers multiply output, but a build waiting on tooling blocks everything after it
  if (n >= k.tierTwoAtPop && canTool(2)) {
    const earner = crop && REFINERY[crop] && st.buildings[REFINERY[crop]!] === 1 ? REFINERY[crop]! : st.buildings.carpenter === 1 ? 'carpenter' : null
    if (earner) choices.push(want(earner, 2))
  }
  if (!anyHas(s, 'agentOffice') && s.turn - (s.telemetry.founded ?? 0) >= 12) choices.push(want('agentOffice'))
  if (has('smelter') && !has('toolworks')) choices.push(want('toolworks'))
  if (has('smelter') && !anyHas(s, 'armoury')) choices.push(want('armoury'))
  if (st === landing && (s.turn >= turns * k.musterFrom || s.charters[0].unlocked.military) && st.buildings.works < k.worksTier && (st.buildings.works === 0 || canTool((st.buildings.works + 1) as 2 | 3))) choices.push(want('works', (st.buildings.works + 1) as 1 | 2 | 3))
  if (late && st !== landing && !has('works')) choices.push(want('works'))
  // tier two of the lines that earn, once there are people enough and tooling to be had
  if (n >= k.tierTwoAtPop && canTool(2)) {
    for (const line of ['carpenter', ...(crop && REFINERY[crop] ? [REFINERY[crop]!] : []), 'smelter', 'toolworks', 'armoury'] as BuildingLine[]) {
      if (st.buildings[line] === 1 && C.buildings.lines[line].tiers >= 2) choices.push(want(line, 2))
    }
    if (st === landing && n >= C.buildings.popGate[3] && canTool(3)) {
      for (const line of [...(crop && REFINERY[crop] ? [REFINERY[crop]!] : []), 'smelter', 'armoury'] as BuildingLine[]) if (st.buildings[line] === 2 && C.buildings.lines[line].tiers >= 3) choices.push(want(line, 3))
    }
  }
  if (!has('school') && n >= 8) choices.push(want('school'))
  if (has('press') && s.charters[0].signatories.includes(9) && st.buildings.press < 2 && canTool(2)) choices.push(want('press', 2))
  if (!isCoastalSettlement(s, st) && !has('consignment')) choices.push(want('consignment'))
  return choices.find(Boolean) ?? null
}

function keepBuilding(s: GameState, st: Settlement, k: Knobs, policy: Policy) {
  if (st.buildQueue.length || st.building) {
    // a build waiting on tooling it cannot make, or on frame with no timber in reach: buy, if the
    // policy buys
    const b = st.building
    if (b && !b.id.imported && isCoastalSettlement(s, st)) {
      // not while the muster wants the gold for arms, unless the build is the works themselves
      const mustering = s.turn >= gameTurns(s) * k.musterFrom && !s.declaration?.declared && armsHeld(s) < k.armsStock && b.id.line !== 'works'
      const need = (C.buildings.costs[b.id.tier]?.tooling ?? 0) - b.tooling - st.stock.tooling
      if (need > 0 && !mustering && s.charters[0].gold > C.autopilot.toolingFloat + need * buyPrice(s, 'tooling')) tryAction(s, { t: 'buy', settlement: st.id, good: 'tooling', amount: need })
      const frame = (C.buildings.costs[b.id.tier]?.frame ?? 0) - b.frame - st.frame - st.stock.timber
      const forest = workableTiles(s, st).some(t => s.world.tiles[t].forest && (s.world.tiles[t].worked === null || s.world.tiles[t].worked === st.id))
      // no more than the store holds and the shop can use before the surplus rule sells it back
      const room = storageCapacity(st) - st.stock.timber - C.market.fullStoreMinSale
      const lot = Math.min(frame, room, C.labour.baseBuildingOutput * C.labour.tierMultiplier[st.buildings.carpenter] * 4)
      if (frame > 0 && lot > 0 && !forest && s.charters[0].gold > k.buyToolingGold + lot * buyPrice(s, 'timber')) tryAction(s, { t: 'buy', settlement: st.id, good: 'timber', amount: lot })
    }
    return
  }
  const next = nextBuild(s, st, k, policy)
  if (next) tryAction(s, { t: 'setBuildOrder', settlement: st.id, queue: [next] })
}

// ---------------------------------------------------------------------------------------------
// Selling
// ---------------------------------------------------------------------------------------------

/** A lot of something traded, held at a fair price, is consigned: a competent player does not wait
 *  for the standing order to notice. Inputs a shop here needs are kept. And a good the colony's own
 *  selling has walked well down is held, by a rule for that good alone, until the price mends. */
function sellLots(s: GameState, st: Settlement, policy: Policy) {
  if (policy === 'lazy') return
  if (!isCoastalSettlement(s, st) && st.buildings.consignment === 0) return
  const table = s.market.tables[0]
  for (const g of Object.keys(table) as GoodId[]) {
    if (!C.market.goods[g].traded) continue
    const own = st.orders.goods?.[g]
    const low = table[g].price < table[g].baseline * C.autopilot.holdBelow
    const mended = table[g].price >= table[g].baseline * C.autopilot.sellAgainAt
    if (low && !own && st.orders.surplus.destination.kind === 'consign') tryAction(s, { t: 'setGoodRule', settlement: st.id, good: g, rule: { destination: { kind: 'hold' } } })
    else if (mended && own && own.destination.kind === 'hold') tryAction(s, { t: 'setGoodRule', settlement: st.id, good: g, rule: null })
  }
  for (const g of Object.keys(st.stock) as GoodId[]) {
    const p = C.market.goods[g]
    if (!p.traded || g === 'tooling' || g === 'arms' || g === 'horses' || g === 'instruments') continue
    if (s.company.embargoed.includes(g)) continue
    // what a rule offers to the Crew is kept for them, up to half the store
    const own = st.orders.goods?.[g]?.destination.kind
    if ((own === 'offer' || own === 'ship') && st.stock[g] < storageCapacity(st) / 2) continue
    const isInput = PRODUCTION.some(line => st.buildings[line] > 0 && (C.buildings.lines[line].input === g || C.buildings.lines[line].secondInput === g))
    // what a standing purchase is owed each turn is kept back, over what the surplus rule keeps: a
    // promise to another charter comes before the Company
    const owed = promised(s, g)
    const keep = Math.max(isInput ? st.orders.surplus.threshold * 2 : 0, owed > 0 ? surplusRuleFor(s, st, g).threshold * (isInput ? 2 : 1) + owed * C.autopilot.diplomacy.keepTurns : 0)
    const surplus = st.stock[g] - keep
    if (surplus < C.market.lotSize) continue
    // not into a price the colony itself has walked down
    if (table[g].price < table[g].baseline * C.autopilot.holdBelow) continue
    tryAction(s, { t: 'consign', settlement: st.id, good: g, amount: Math.min(surplus, C.market.lotSize * 2) })
  }
}

// ---------------------------------------------------------------------------------------------
// Settlers
// ---------------------------------------------------------------------------------------------

/** The best ground for a new settlement within reach of the one sending the settler: the first of
 *  `bestSites` (src/sim/autopilot.ts), which the interface rings for the player's own settlers. */
function bestSite(s: GameState, from: Settlement): number | null {
  // never inside a line agreed with another charter: a machine that makes agreements keeps them
  // and one that means to stand well with the Crew founds nothing hard against them
  const crowds = (t: number) => stance === 'trader' && s.predecessors.some(p => !p.gone && dist(s.world.width, p.tile, t) <= C.predecessors.crowdingReach)
  return bestSites(s, from, stance === 'trader' ? 40 : 4).find(t => !lineCrossedAt(s, t) && !crowds(t)) ?? null
}

/** Colonists out to found. One out scouting (below) is not a settler. */
function settlers(s: GameState): Unit[] { return s.units.filter(u => u.owner === 0 && u.kind === 'colonist' && u.order?.kind !== 'explore' && !scoutBound(s, u) && !crewBound(s, u)) }

function sendSettlers(s: GameState, k: Knobs) {
  const own = mine(s)
  const target = k.settlements[s.settings.size as MapSize]
  // one at a time: a settler already out walks to its ground and founds there
  for (const u of settlers(s)) {
    if (u.order && u.order.kind === 'goto' && u.tile !== u.order.tile) continue
    // one walking to a settlement joins it on arrival; it is not a settler
    if (u.order && u.order.kind === 'goto' && s.settlements.some(st => st.tile === (u.order as { tile: number }).tile)) continue
    if (!s.settlements.some(st => st.tile === u.tile) && foundingProblem(s, u.tile) === null && !lineCrossedAt(s, u.tile) && own.length < target) { tryAction(s, { t: 'found', unit: u.id }); continue }
    // nowhere to found here after all: look again from the nearest settlement
    const near = own.slice().sort((a, b) => dist(s.world.width, a.tile, u.tile) - dist(s.world.width, b.tile, u.tile))[0]
    const site = near ? bestSite(s, near) : null
    if (site !== null && own.length < target) tryAction(s, { t: 'moveUnit', unit: u.id, path: [site] })
    else if (near) tryAction(s, { t: 'moveUnit', unit: u.id, path: [near.tile] })
  }
  if (settlers(s).length || own.length >= target) return
  // the biggest settlement that can spare a body sends one
  const from = own.filter(st => st.colonists.length >= k.settleAtPop).sort((a, b) => b.colonists.length - a.colonists.length)[0]
  if (!from) return
  const site = bestSite(s, from)
  if (site === null) return
  // the one on the least valuable job, never a master
  let pick = -1, pv = Infinity
  for (let i = 0; i < from.colonists.length; i++) {
    const c = from.colonists[i]
    if (c.standing === 'master') continue
    const v = c.job.kind === 'idle' ? 0 : c.job.kind === 'tile' ? tileYield(s, c.job.tile, c.job.good, c) * (c.job.good === 'food' ? 3 : 1) : 6
    if (v < pv) { pv = v; pick = i }
  }
  if (pick < 0) return
  if (!tryAction(s, { t: 'equip', settlement: from.id, colonist: pick, as: 'colonist' })) return
  const u = settlers(s).find(x => x.tile === from.tile)
  if (u) tryAction(s, { t: 'moveUnit', unit: u.id, path: [site] })
}

// ---------------------------------------------------------------------------------------------
// The Company, the muster and the war
// ---------------------------------------------------------------------------------------------

function answerDemands(s: GameState, k: Knobs, policy: Policy) {
  if (!s.company.demand) return
  if (policy === 'lazy') return   // silence is acceptance
  // the Crew weigh the Company double: a trader with an agent among them who has lived there long
  // enough, or will have while the answer is remembered, refuses the Company to its face
  const J = C.crew.joining
  const courting = stance === 'trader' && crewOn() && s.predecessors.some(p => !p.gone && p.agent && s.turn - (p.agentSince ?? s.turn) + C.diplomacy.crewCompany.turns >= joiningAgentTurns(s) && standing(s, crewParty(p.id)) < J.standing)
  const accept = !courting && s.company.charge + s.company.demand.rise <= k.acceptChargeTo
  // the assessor's counter-offers (build brief "diplomacy and conquest", section 10). Where it
  // would accept, and the game is young enough for a lower charge to earn the goods back, it pays
  // part in goods. Where it would refuse because the charge has gone as high as it will bear, it
  // buys time out of a full purse, and refuses on the last turn of it
  if (companyOn()) {
    const A = C.autopilot.company
    if (accept && s.turn < gameTurns(s) * A.goodsUntil && counterProblem(s, 'goods') === null && tryAction(s, { t: 'answerDemand', accept: true, counter: 'goods' })) return
    if (!accept && !courting) {
      if (s.company.demand.extended && demandLeft(s) > 0) return
      if (s.charters[0].gold >= C.company.time.gold * A.timePurse && counterProblem(s, 'time') === null && tryAction(s, { t: 'answerDemand', accept: true, counter: 'time' })) return
    }
  }
  tryAction(s, { t: 'answerDemand', accept })
}

function armedUnits(s: GameState): Unit[] { return s.units.filter(u => u.owner === 0 && isArmed(u.kind) && !isHull(u.kind)) }

/** Arms in the landing's store and in the hands of every armed unit: what the muster counts. */
function armsHeld(s: GameState): number {
  const landing = landingOf(s)
  return (landing?.stock.arms ?? 0) + armedUnits(s).reduce((a, u) => a + (u.kind === 'battery' || u.kind === 'damagedBattery' ? C.military.units.battery.arms : C.military.units.militia.arms), 0)
}

/** Arm for the war: batteries and works at the landing first, militia from whoever can be spared,
 *  arms bought when the colony cannot make them fast enough. */
function muster(s: GameState, k: Knobs, policy: Policy) {
  if (policy === 'lazy') return
  const landing = landingOf(s)
  if (!landing) return
  const open = nationalResolve(s) >= C.grievance.declarationGate || s.charters[0].unlocked.fleet
  const atWar = !!s.declaration?.declared && !s.declaration.won && !s.declaration.lost
  const preparing = s.turn >= gameTurns(s) * k.musterFrom
  if (!open && !atWar && !preparing) return
  const fleet = s.company.fleetStrength
  const batteries = s.units.filter(u => u.owner === 0 && u.tile === landing.tile && (u.kind === 'battery' || u.kind === 'damagedBattery')).length
  // the stock of arms the policy wants at the landing before it declares, bought a lot at a time
  // while the colony cannot make them fast enough, before the blockade
  if (!atWar && armsHeld(s) < k.armsStock && s.charters[0].gold > C.autopilot.armsGold + buyPrice(s, 'arms') * C.autopilot.armsLot && isCoastalSettlement(s, landing)) {
    tryAction(s, { t: 'buy', settlement: landing.id, good: 'arms', amount: C.autopilot.armsLot })
  }
  if (!open && !atWar) return
  // batteries at the landing, from colonists who are not feeding anyone
  const spare = (st: Settlement, anyone = false) => {
    let best = -1, bv = Infinity
    for (let i = 0; i < st.colonists.length; i++) {
      const c = st.colonists[i]
      if (c.standing === 'master') continue
      if (!anyone && c.job.kind === 'tile' && c.job.good === 'food') continue
      if (c.job.kind === 'building' && c.job.line === 'meeting') continue
      const v = c.job.kind === 'idle' ? 0 : c.job.kind === 'tile' && c.job.good === 'food' ? 2 : 1
      if (v < bv) { bv = v; best = i }
    }
    return best
  }
  if (batteries < k.batteries && landing.stock.arms >= C.military.units.battery.arms && landing.colonists.length > 3) {
    const i = spare(landing)
    if (i >= 0) tryAction(s, { t: 'equip', settlement: landing.id, colonist: i, as: 'battery' })
  }
  // a beaten militia is a colonist standing in the street: back to the roster to be armed again
  for (const u of s.units.filter(u => u.owner === 0 && u.kind === 'colonist' && !u.order)) {
    const st = mine(s).find(x => x.tile === u.tile)
    if (st && (atWar || open) && !settlerBound(s, u)) tryAction(s, { t: 'disband', unit: u.id })
  }
  // militia everywhere there are arms and people, to the share of the fleet the policy wants. The
  // landing keeps arms back for the batteries it still wants
  const armed = armedUnits(s).length
  const want = Math.ceil(fleet * k.musterShare)
  if (armed < want || atWar) {
    for (const st of mine(s)) {
      if (st.colonists.length <= 3) continue
      const horses = st.stock.horses >= C.military.units.outrider.horses
      const reserve = st === landing && batteries < k.batteries ? C.military.units.battery.arms : 0
      if (st.stock.arms - reserve < C.military.units.militia.arms) continue
      // once the batteries stand, the landing arms its field hands too: the store feeds the siege
      const i = spare(st, st === landing && batteries >= k.batteries && st.foodStore > st.colonists.length * C.labour.eats * 10)
      if (i >= 0) tryAction(s, { t: 'equip', settlement: st.id, colonist: i, as: horses ? 'outrider' : 'militia' })
    }
  }
}

/** A colonist unit that is a settler on its way to open ground, which the muster leaves alone. */
function settlerBound(s: GameState, u: Unit): boolean {
  if (!u.order || u.order.kind !== 'goto') return false
  const to = u.order.tile
  return !s.settlements.some(st => st.tile === to)
}

/** During the war: sally against what can be beaten, keep the rest at home. */
function fightWar(s: GameState, k: Knobs, policy: Policy) {
  void k
  if (!s.declaration?.declared || s.declaration.won || s.declaration.lost) return
  const w = s.world.width, h = s.world.height
  const landing = landingOf(s)
  for (const u of armedUnits(s)) {
    if (u.moves <= 0 || u.kind === 'battery' || u.kind === 'damagedBattery') continue
    // never strip the landing bare
    const home = landing && u.tile === landing.tile
    const garrison = landing ? s.units.filter(x => x.owner === 0 && x.tile === landing.tile && isArmed(x.kind) && !isHull(x.kind)).length : 0
    if (home && garrison <= 2 && policy !== 'strong') continue
    let best: { tile: number; odds: number } | null = null
    for (const n of neighbours8(w, h, u.tile)) {
      const foe = s.units.find(x => x.tile === n && x.owner !== 0 && isArmed(x.kind) && !isAfloat(x.kind) && isHostileTo(s, x.owner, 0))
      if (!foe) continue
      const odds = attackOdds(s, u, n)
      const siege = foe.kind === 'siegeTrain' || foe.kind === 'damagedSiegeTrain'
      const floor = siege ? C.autopilot.sallyOdds.siege : C.autopilot.sallyOdds.other
      if (odds >= floor && (!best || odds > best.odds)) best = { tile: n, odds }
    }
    if (best) tryAction(s, { t: 'attack', unit: u.id, tile: best.tile })
    else if (landing && !home && u.order === null && !isCompany(u.kind)) tryAction(s, { t: 'moveUnit', unit: u.id, path: [landing.tile] })
  }
}

function maybeDeclare(s: GameState, k: Knobs, policy: Policy) {
  if (s.declaration?.declared) return
  if (nationalResolve(s) < C.grievance.declarationGate) return
  if (policy === 'lazy') { tryAction(s, { t: 'declare' }); return }
  const landing = landingOf(s)
  if (!landing) return
  const batteries = s.units.filter(u => u.owner === 0 && u.tile === landing.tile && u.kind === 'battery').length
  // ready: the batteries it wanted, the arms it wanted in hand or in hands, and at least a redoubt;
  // a bastion is wanted but not waited for, since the gate is the war's own clock
  const ready = batteries >= k.batteries && landing.buildings.works >= Math.min(k.worksTier, 2) && armsHeld(s) >= k.armsStock
  const overdue = s.turn >= gameTurns(s) * k.declareBy
  if (ready || overdue) tryAction(s, { t: 'declare' })
}

function spend(s: GameState, k: Knobs, policy: Policy) {
  if (policy === 'lazy') return
  const ch = s.charters[0]
  const cost = goldPassageCost(s)
  // passages come ashore at the landing, so they stop once it is as big as the policy likes, and
  // the gold goes to arms instead once the muster has begun
  const landing = landingOf(s)
  const mustering = s.turn >= gameTurns(s) * k.musterFrom && !(s.declaration?.won)
  if (!mustering && ch.gold > cost * k.buyPassageGold && landing && landing.colonists.length < k.sendAtPop) tryAction(s, { t: 'buyPassage' })
}

/** Keep settlements the size the design is built around: a big one sends its children to the
 *  smallest, and the signatories sought are the voices once civic work has begun. */
function steer(s: GameState, k: Knobs, policy: Policy) {
  if (policy === 'lazy') return
  const own = mine(s)
  const ch = s.charters[0]
  if (ch.signatoryTarget !== 'voice' && own.some(st => buildingWorkers(st, 'meeting') > 0) && !ch.signatories.includes(9)) tryAction(s, { t: 'setSignatoryTarget', category: 'voice' })
  if (ch.signatoryTarget === 'voice' && ch.signatories.includes(9) && ch.signatories.includes(10)) tryAction(s, { t: 'setSignatoryTarget', category: 'arms' })
  const atWar = !!s.declaration?.declared && !s.declaration.won && !s.declaration.lost
  for (const st of own) {
    const smallest = own.filter(x => x !== st && x.colonists.length < k.sendAtPop - 4).sort((a, b) => a.colonists.length - b.colonists.length)[0]
    const want = st.colonists.length >= k.sendAtPop && smallest ? { kind: 'send' as const, settlement: smallest.id } : { kind: 'keep' as const }
    const cur = st.orders.growth
    if (cur.kind !== want.kind || (cur.kind === 'send' && want.kind === 'send' && cur.settlement !== want.settlement)) tryAction(s, { t: 'setStandingOrder', settlement: st.id, rule: 'growth', value: want })
    // people standing idle beyond the ledger's clerks walk to a settlement with room for them,
    // one a turn; in war they stay, to be armed
    if (atWar || !smallest) continue
    const idle = st.colonists.map((c, i) => c.job.kind === 'idle' ? i : -1).filter(i => i >= 0)
    if (idle.length <= clerksRequired(st.colonists.length)) continue
    const i = idle[idle.length - 1]
    if (st.colonists[i].standing === 'master') continue
    if (tryAction(s, { t: 'equip', settlement: st.id, colonist: i, as: 'colonist' })) {
      const u = s.units.find(x => x.owner === 0 && x.kind === 'colonist' && x.tile === st.tile && !x.order)
      if (u) tryAction(s, { t: 'moveUnit', unit: u.id, path: [smallest.tile] })
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The other charters: go and find them, answer them, and take what is worth taking
// (build brief "diplomacy and conquest", section 14, phase 2)
// ---------------------------------------------------------------------------------------------

/** Answer a first meeting. Lazy takes the first answer, as the cards' follower does. The others
 *  take the answer that leads to dealing: a line with Harrow for the competent player and trade
 *  for the strong one, prices kept friends with Vane and Marlow, raiders recalled with Sable. */
function answerMeetings(s: GameState, policy: Policy) {
  const id = s.diplomacy?.meeting
  if (!id) return
  let choice = 0
  if (policy !== 'lazy') {
    const script = meetingScript(s, id)
    const want = policy === 'strong' ? ["Then let's trade.", "We won't undercut each other."] : ["We won't undercut each other."]
    // while a charter is still nowhere to be seen, Sable is asked who else is on this water
    if (s.charters.some(c => !c.player && !hasMet(s, charterParty(c.id)) && charterParty(c.id) !== id && !s.settlements.some(x => x.owner === c.id && x.seen))) want.push('Who else is on this water?')
    if (stance === 'trader') want.push("We'd like to trade.")
    const at = script ? script.answers.findIndex(a => want.includes(a.label)) : -1
    if (at >= 0) choice = at
  }
  tryAction(s, { t: 'answerMeeting', choice })
}

/** Whether the colony makes enough of a good each turn to keep a standing purchase of it, and uses
 *  none of it itself: never timber, nor what a workshop of its own works. */
function makes(s: GameState, g: GoodId, amount: number): boolean {
  if (g === 'timber' || mine(s).some(st => isInputHere(st, g))) return false
  return mine(s).reduce((a, st) => a + (st.lastProduced[g] ?? 0), 0) >= amount
}

/** Keep what was agreed: a standing purchase or a payment that went unfilled last turn is made good
 *  at once, from the stores or by buying the shortfall, as its card offers. */
function keepWord(s: GameState, policy: Policy) {
  if (policy === 'lazy') return
  for (const a of diplomacyOf(s).agreements) if ((a.missed ?? 0) > 0) tryAction(s, { t: 'makeGood', agreement: a.id })
}

/** Sit down at the table now and then with each charter met and at peace, and put what is plainly
 *  worth having: maps, raiders kept home both ways, and, for the competent player, a line. Only what
 *  they will take as it stands, or with a little gold on top that the purse can spare. */
function dealOut(s: GameState, policy: Policy) {
  if (policy === 'lazy' || !C.flags.diplomacyTable) return
  const D = C.autopilot.diplomacy
  for (const ch of s.charters) {
    if (ch.player || ch.fell || ch.relation !== 'peace') continue
    const id = charterParty(ch.id)
    if (!hasMet(s, id) || (s.turn + ch.id * 3) % D.dealEvery !== 0) continue
    const inForce = (term: string) => diplomacyOf(s).agreements.some(a => a.party === id && a.term === term)
    const deals: Deal[] = []
    deals.push({ give: [], ask: [], both: [{ kind: 'maps' }] })
    if (!inForce('recall')) deals.push({ give: [{ kind: 'recall' }], ask: [{ kind: 'recall' }], both: [] })
    if (policy === 'competent' && !inForce('line') && !mine(s).some(st => lineWouldCross(s, ch.id, st.tile))) deals.push({ give: [], ask: [], both: [{ kind: 'line' }] })
    for (const deal of deals) {
      if (weigh(s, id, deal).problem) continue
      let put = deal
      if (!weigh(s, id, put).ok) {
        const t = tip(s, id, deal)
        const gold = t ? t.deal.give.filter(x => x.kind === 'gold').reduce((a, x) => a + (x.amount ?? 0), 0) : 0
        if (!t || t.deal.give.length + t.deal.ask.length + t.deal.both.length < deal.give.length + deal.ask.length + deal.both.length + (gold ? 1 : 0)) continue
        if (gold > D.sweetener || gold > s.charters[0].gold * D.goldShare) continue
        put = t.deal
      }
      if (tryAction(s, { t: 'propose', party: id, deal: put })) break
    }
  }
}

/** Whether a settlement of the player's already stands inside what a line with a charter would
 *  keep clear: such a line could be agreed, and would be nothing but a way to break one. */
function lineWouldCross(s: GameState, charter: number, tile: number): boolean {
  return s.settlements.some(st => st.owner === charter && dist(s.world.width, st.tile, tile) <= C.diplomacy.line.radius)
}

/** At war with another charter, sue for peace at the table: a truce, and where they want more for
 *  it, the gold they name, if the purse has it. */
function seekPeace(s: GameState, policy: Policy) {
  if (policy === 'lazy' || !C.flags.diplomacyTable) return
  for (const ch of s.charters) {
    if (ch.player || ch.fell || ch.relation !== 'war') continue
    const id = charterParty(ch.id)
    if (!hasMet(s, id)) continue
    const deal: Deal = { give: [], ask: [], both: [{ kind: 'truce' }] }
    // a war the machine began for something is fought for it: no truce while it is going its way
    const w = warOn() ? warWith(s, ch.id) : null
    if (w && w.by === 'you' && w.aim && w.meter >= 0 && !concedes(s, ch.id)) continue
    if (w && concedes(s, ch.id)) continue
    if (weigh(s, id, deal).ok) { tryAction(s, { t: 'propose', party: id, deal }); continue }
    const t = tip(s, id, deal)
    const gold = t ? t.deal.give.filter(x => x.kind === 'gold').reduce((a, x) => a + (x.amount ?? 0), 0) : 0
    if (t && t.deal.both.some(x => x.kind === 'truce') && (!warOn() || gold <= s.charters[0].gold * C.autopilot.conquest.goldShare)) tryAction(s, { t: 'propose', party: id, deal: t.deal })
  }
}

/** Answer word that is waiting. A demand is met and an accusation denied; an offer is taken when it
 *  is worth something by the game's own reckoning and can be kept: a standing purchase only of a
 *  good the colony makes that much of every turn. Lazy says nothing, and silence answers for it. */
function answerWord(s: GameState, policy: Policy) {
  if (policy === 'lazy') return
  for (const m of [...diplomacyOf(s).messages]) {
    // an ultimatum is paid when the purse can and the war would cost more; refused otherwise. The
    // refusal is the card's last answer, and its only one where the purse cannot pay
    if (m.kind === 'ultimatum') {
      if (!worthPaying(s, m) || !tryAction(s, { t: 'answerWord', message: m.id, choice: 0 })) tryAction(s, { t: 'answerWord', message: m.id, choice: s.charters[0].gold >= (m.gold ?? 0) ? 1 : 0 })
      continue
    }
    // a settlement of the Crew that asks to join is welcomed by whoever has stood well with them
    if (m.what === 'join') { tryAction(s, { t: 'answerWord', message: m.id, choice: 0 }); continue }
    if (m.kind !== 'offer') { tryAction(s, { t: 'answerWord', message: m.id, choice: 0 }); continue }
    const deal = m.deal
    // word of peace: taken on the machine's own terms, or as a truce; on theirs where the purse can bear it
    if (m.what === 'peace' || m.what === 'truce') {
      const asked = (deal?.give ?? []).filter(t => t.kind === 'gold').reduce((a, t) => a + (t.amount ?? 0), 0)
      const yes = m.what === 'truce' || m.terms === 'yours' || asked <= s.charters[0].gold * C.autopilot.conquest.goldShare
      if (!yes || !tryAction(s, { t: 'answerWord', message: m.id, choice: 0 })) tryAction(s, { t: 'answerWord', message: m.id, choice: 1 })
      continue
    }
    const keepable = !!deal && deal.give.every(t => t.kind !== 'purchase' || makes(s, t.good!, (t.amount ?? 0) * C.autopilot.diplomacy.makesOver))
      && !deal.both.some(t => t.kind === 'jointWar') && !deal.give.some(t => t.kind === 'gold' && (t.amount ?? 0) > s.charters[0].gold * C.autopilot.diplomacy.goldShare)
    // one pledge of ships is enough, and only out of a purse that can spare it twice over
    const pledge = !!deal && deal.ask.some(t => t.kind === 'pledge')
    const spare = !pledge || (!diplomacyOf(s).agreements.some(a => a.term === 'pledge') && deal!.give.filter(t => t.kind === 'gold').reduce((a, t) => a + (t.amount ?? 0), 0) * C.autopilot.diplomacy.pledgePurse <= s.charters[0].gold)
    const take = !!deal && keepable && spare && worthToYou(s, m.party, deal) > 0
    if (!take || !tryAction(s, { t: 'answerWord', message: m.id, choice: 0 })) tryAction(s, { t: 'answerWord', message: m.id, choice: 1 })
  }
}

// ---------------------------------------------------------------------------------------------
// War with another charter: an aim, a siege, what happens to the people, and peace
// (build brief "diplomacy and conquest", section 14, phase 3)
// ---------------------------------------------------------------------------------------------

/** The machine's soldiers in the field: militia and outriders, never the batteries. */
function fieldUnits(s: GameState): Unit[] { return s.units.filter(u => u.owner === 0 && (u.kind === 'militia' || u.kind === 'outrider')) }

/** The settlement of a charter's a machine would go to war for: one it has seen, not their first,
 *  not their last, the weakest works first and then the nearest to its own. */
function prize(s: GameState, id: number): Settlement | null {
  const w = s.world.width
  const own = mine(s)
  const all = s.settlements.filter(x => x.owner === id && holderOf(x) === id)
  if (all.length < 2 || !own.length) return null
  const near = (st: Settlement) => Math.min(...own.map(m => dist(w, m.tile, st.tile)))
  return all.filter(x => x.seen && x.tile !== s.charters[id].landing).sort((a, b) => a.buildings.works - b.buildings.works || near(a) - near(b))[0] ?? null
}

/** Go to war, in the window the policy allows: on a charter that is tense, or crowds the machine's
 *  ground, for a settlement of theirs within reach, and only where that breaks nothing agreed. */
function declareWar(s: GameState, policy: Policy) {
  if (policy === 'lazy' || !warOn() || s.declaration?.declared) return
  const K = C.autopilot.conquest
  const t = s.turn / gameTurns(s)
  const own = mine(s)
  if (t < K.from || t > K.until || own.length < K.settlements) return
  if (s.charters.some(c => !c.player && c.relation === 'war')) return
  const w = s.world.width
  const near = (st: Settlement) => Math.min(...own.map(m => dist(w, m.tile, st.tile)))
  const arms = own.reduce((a, st) => a + st.stock.arms, 0) + fieldUnits(s).length * C.military.units.militia.arms
  const need = K.units * C.military.units.militia.arms
  if (arms < need && s.charters[0].gold < K.gold + (need - arms) * buyPrice(s, 'arms')) return
  for (const ch of s.charters) {
    if (ch.player || ch.fell) continue
    const id = charterParty(ch.id)
    if (!hasMet(s, id)) continue
    // a machine that makes agreements keeps them
    if (diplomacyOf(s).agreements.some(a => a.party === id && bindsYou(a) && a.term !== 'agent' && a.term !== 'floor')) continue
    const st = prize(s, ch.id)
    if (!st || near(st) > K.reach) continue
    // somewhere to march from: a settlement of some size within reach of the place, by land
    const base = own.filter(m => m.colonists.length >= K.base && dist(w, m.tile, st.tile) <= K.reach)
      .find(m => { const u = s.units.find(x => x.owner === 0 && !isAfloat(x.kind)); return !u || findPath(s, { ...u, kind: 'militia' } as Unit, m.tile, st.tile, 400, true) !== null })
    if (!base) continue
    const crowded = s.settlements.some(x => x.owner === ch.id && near(x) <= K.crowds)
    if (ch.relation !== 'tense' && !crowded) continue
    if (tryAction(s, { t: 'declareWar', party: id, aim: { kind: 'take', settlement: st.id } })) return
  }
}

/** The land tiles beside a settlement a unit could stand on, the nearest to a tile first. */
function standBeside(s: GameState, st: Settlement, from: number): number[] {
  const w = s.world.width
  return neighbours8(w, s.world.height, st.tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(x => x.tile === n) && !s.units.some(u => u.owner !== 0 && u.tile === n))
    .sort((a, b) => dist(w, a, from) - dist(w, b, from) || a - b)
}

/** Arm one colonist at a settlement as militia, buying the arms where it must and may. */
function raise(s: GameState, st: Settlement): boolean {
  const need = C.military.units.militia.arms
  if (st.stock.arms < need && isCoastalSettlement(s, st) && s.charters[0].gold > C.autopilot.conquest.gold + (need - st.stock.arms) * buyPrice(s, 'arms')) tryAction(s, { t: 'buy', settlement: st.id, good: 'arms', amount: need - st.stock.arms })
  if (st.stock.arms < need || st.colonists.length <= 3) return false
  let pick = -1, pv = Infinity
  for (let i = 0; i < st.colonists.length; i++) {
    const c = st.colonists[i]
    if (c.standing === 'master') continue
    const v = c.job.kind === 'idle' ? 0 : c.job.kind === 'tile' ? tileYield(s, c.job.tile, c.job.good, c) * (c.job.good === 'food' ? 3 : 1) : 6
    if (v < pv) { pv = v; pick = i }
  }
  return pick >= 0 && tryAction(s, { t: 'equip', settlement: st.id, colonist: pick, as: 'militia' })
}

/** Fight the wars the machine is in. A settlement that asks for terms is taken; one that has fallen
 *  has its people kept by the strong machine and let go by the competent one; an aim is named where
 *  there is none; peace is made on the machine's terms the moment they are conceded. For an aim to
 *  take a settlement, two militia are raised at the nearest settlement that can spare them, walked
 *  to stand beside it, and left to besiege it, storming only at good odds. Whatever the other side
 *  makes for is given a garrison where there are arms for one. With no war on, soldiers in the
 *  field walk home, and stand down there until the muster. */
function wageWar(s: GameState, k: Knobs, policy: Policy) {
  if (policy === 'lazy' || !warOn()) return
  const K = C.autopilot.conquest
  const w = s.world.width
  const own = () => mine(s).filter(x => !x.occupied)
  const foes = s.charters.filter(c => !c.player && !c.fell && c.relation === 'war' && s.settlements.some(x => x.owner === c.id))
  const held = (u: Unit) => { const st = s.settlements.find(x => x.tile === u.tile); return !!st && (st.occupied?.by === 0 || (st.owner === 0 && !!st.bitter)) }
  for (const ch of foes) {
    const id = charterParty(ch.id)
    const war = warWith(s, ch.id)
    if (!war) continue
    for (const f of [...diplomacyOf(s).falls]) if (s.settlements[f]?.owner === ch.id) tryAction(s, { t: 'fall', settlement: f, choice: policy === 'strong' ? 'keep' : 'free' })
    for (const st of s.settlements) if (st.owner === ch.id && holderOf(st) === ch.id && asksTerms(s, st) === 0) tryAction(s, { t: 'takeSurrender', settlement: st.id })
    for (const f of [...diplomacyOf(s).falls]) if (s.settlements[f]?.owner === ch.id) tryAction(s, { t: 'fall', settlement: f, choice: policy === 'strong' ? 'keep' : 'free' })
    if (!s.settlements.some(x => x.owner === ch.id) || ch.relation !== 'war') continue
    if (!war.aim) { const st = prize(s, ch.id); tryAction(s, { t: 'nameAim', party: id, aim: st && war.by === 'you' ? { kind: 'take', settlement: st.id } : { kind: 'raiding' } }) }
    if (concedes(s, ch.id) && hasMet(s, id) && tryAction(s, { t: 'propose', party: id, deal: yourTerms(s, ch.id) })) continue
    // what they make for is given a garrison, where there are arms and people for one
    const theirs = rivalTarget(s, ch.id)
    if (theirs && theirs.owner === 0 && !theirs.occupied && soldiersAt(s, 0, theirs.tile).length === 0) raise(s, theirs)
    const aim = war.aim
    const target = aim && aim.kind === 'take' ? s.settlements[aim.settlement] : null
    if (!target || holderOf(target) === 0 || target.owner !== ch.id) continue
    // the expedition: two in the field, raised at the settlement nearest the place
    const field = fieldUnits(s).filter(u => !held(u) && !(theirs && u.tile === theirs.tile))
    if (field.length < K.units) {
      const from = own().filter(x => x.colonists.length >= K.base).sort((a, b) => dist(w, a.tile, target.tile) - dist(w, b.tile, target.tile))[0]
      if (from) raise(s, from)
    }
    const going = fieldUnits(s).filter(u => !held(u) && !(theirs && u.tile === theirs.tile)).slice(0, K.units)
    going.forEach((u, i) => {
      if (dist(w, u.tile, target.tile) === 1) {
        if (u.moves > 0 && attackOdds(s, u, target.tile) >= K.storm) tryAction(s, { t: 'attack', unit: u.id, tile: target.tile })
        else if (!u.order) tryAction(s, { t: 'setUnitOrder', unit: u.id, order: { kind: 'reserve' } })
        return
      }
      const spots = standBeside(s, target, u.tile).filter(n => !going.some(o => o !== u && (o.tile === n || (o.order?.kind === 'goto' && o.order.tile === n))))
      const to = spots[0]
      if (to !== undefined && !(u.order?.kind === 'goto' && u.order.tile === to)) tryAction(s, { t: 'moveUnit', unit: u.id, path: [to] })
      void i
    })
  }
  if (foes.length || (s.declaration?.declared && !s.declaration.won)) return
  // a taker's riders are in the field for the Crew, not for a charter: they are not stood down
  if (stance === 'taker' && crewOn() && crewTargets(s).length) return
  // at peace: soldiers in the field walk home, and stand down there until the muster begins. One
  // stays in a settlement whose people are still bitter
  const mustering = s.turn >= gameTurns(s) * k.musterFrom || nationalResolve(s) >= C.grievance.declarationGate
  for (const u of fieldUnits(s)) {
    const at = s.settlements.find(x => x.tile === u.tile && x.owner === 0)
    if (at && at.bitter && soldiersAt(s, 0, at.tile)[0] === u) continue
    if (!at) {
      const home = own().sort((a, b) => dist(w, a.tile, u.tile) - dist(w, b.tile, u.tile))[0]
      if (home && !(u.order?.kind === 'goto' && u.order.tile === home.tile)) tryAction(s, { t: 'moveUnit', unit: u.id, path: [home.tile] })
    } else if (!mustering && !u.path.length) tryAction(s, { t: 'disband', unit: u.id })
  }
}

/** A colonist on its way to stand beside another charter's settlement: one out scouting, walking to
 *  a charter it knows of and has not met. */
function scoutBound(s: GameState, u: Unit): boolean {
  if (!u.order || u.order.kind !== 'goto') return false
  const to = u.order.tile
  return s.settlements.some(x => x.owner > 0 && dist(s.world.width, x.tile, to) <= 1)
}

/** Go and look for the other charters: once the first settlement can spare someone, one colonist
 *  walks out to explore, and to any charter it has been told of or shown on a map, until every
 *  charter has been met or the looking has gone on long enough, and then walks home. The boat the
 *  lander carried looks along the coast near home meanwhile. A player learns who else is on the
 *  coast the same way. */
function scout(s: GameState, k: Knobs, policy: Policy) {
  if (policy === 'lazy' || !C.flags.diplomacy) return
  const own = mine(s)
  const landing = landingOf(s)
  if (!landing) return
  const w = s.world.width
  const D = C.autopilot.diplomacy
  const founded = s.telemetry.founded ?? s.turn
  const target = k.settlements[s.settings.size as MapSize]
  // with a stance toward the Crew there is always someone still to find
  // (and until well into the turns in which it might go to war, there is their second settlement
  // still to find: with the ship's sleepers the machine met all three before any of them had one,
  // walked home, and never saw a place it could take)
  const unmet = stance !== null || s.charters.some(c => !c.player && !c.fell && !hasMet(s, charterParty(c.id))) || (warOn() && s.turn < gameTurns(s) * C.autopilot.conquest.scoutUntil)
  const looking = unmet && s.turn - founded >= D.scoutAfter && s.turn - founded < gameTurns(s) * D.scoutFor && !s.declaration?.declared
  // one standing somewhere with nothing to do, away from home, where it cannot found: it goes on looking
  if (looking) for (const u of s.units.filter(x => x.owner === 0 && x.kind === 'colonist' && !x.order && !x.path.length)) {
    if (own.some(st => st.tile === u.tile)) continue
    if (foundingProblem(s, u.tile) === null && !lineCrossedAt(s, u.tile) && own.length < target) continue
    tryAction(s, { t: 'setUnitOrder', unit: u.id, order: { kind: 'explore' } })
  }
  const out = s.units.filter(u => u.owner === 0 && u.kind === 'colonist' && (u.order?.kind === 'explore' || scoutBound(s, u)))
  if (looking) {
    // the boat the lander carried looks along the coast near home while there is any of it unseen
    for (const u of s.units.filter(x => x.owner === 0 && x.kind === C.lander.boat && !x.order && !Object.keys(x.cargo).length)) {
      if (nearbyFrontier(s, u).length) tryAction(s, { t: 'setUnitOrder', unit: u.id, order: { kind: 'explore' } })
    }
    // a charter known of and not yet met (shown on a map, or told of): walk to where it is
    for (const u of out) {
      if (u.order?.kind !== 'explore') continue
      const known = s.settlements.filter(x => x.owner > 0 && x.seen && !hasMet(s, charterParty(x.owner)) && s.diplomacy?.meeting !== charterParty(x.owner) && dist(w, x.tile, u.tile) > 1)
        .sort((a, b) => dist(w, a.tile, u.tile) - dist(w, b.tile, u.tile))
      for (const st of known) {
        const beside = neighbours8(w, s.world.height, st.tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain')
          .sort((a, b) => dist(w, a, u.tile) - dist(w, b, u.tile))[0]
        if (beside !== undefined && tryAction(s, { t: 'moveUnit', unit: u.id, path: [beside] })) break
      }
    }
    if (!out.length && landing.colonists.length >= D.scoutAtPop && own.length >= D.scoutSettlements) {
      let pick = -1, pv = Infinity
      for (let i = 0; i < landing.colonists.length; i++) {
        const c = landing.colonists[i]
        if (c.standing === 'master') continue
        const v = c.job.kind === 'idle' ? 0 : c.job.kind === 'tile' ? tileYield(s, c.job.tile, c.job.good, c) * (c.job.good === 'food' ? 3 : 1) : 6
        if (v < pv) { pv = v; pick = i }
      }
      if (pick >= 0) tryAction(s, { t: 'equip', settlement: landing.id, colonist: pick, as: 'colonist', order: { kind: 'explore' } })
    }
  } else {
    // home again: to the nearest settlement, and back on the roster there
    for (const u of out) {
      const near = own.slice().sort((a, b) => dist(w, a.tile, u.tile) - dist(w, b.tile, u.tile))[0]
      if (near) tryAction(s, { t: 'moveUnit', unit: u.id, path: [near.tile] })
    }
  }
  // a colonist standing in a settlement with nothing to do and nowhere left to found: back on the
  // roster (one home from scouting, or a settler with no ground to go to)
  for (const u of s.units.filter(x => x.owner === 0 && x.kind === 'colonist' && !x.order && !x.path.length)) {
    const at = own.find(st => st.tile === u.tile)
    if (at && (own.length >= target || bestSite(s, at) === null)) tryAction(s, { t: 'disband', unit: u.id })
  }
}

// ---------------------------------------------------------------------------------------------
// The Crew: take or trade (build brief "diplomacy and conquest", section 9)
// ---------------------------------------------------------------------------------------------

/** A colonist walking to stand beside a settlement of the Crew, to live there as an agent. */
function crewBound(s: GameState, u: Unit): boolean {
  if (!u.order || u.order.kind !== 'goto') return false
  const to = u.order.tile
  return s.predecessors.some(p => !p.gone && dist(s.world.width, p.tile, to) <= 1)
}

/** The land tiles beside a tile a unit could stand on, the nearest to another tile first. */
function besideTile(s: GameState, tile: number, from: number): number[] {
  const w = s.world.width
  return neighbours8(w, s.world.height, tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(x => x.tile === n) && !s.units.some(u => u.owner !== 0 && u.tile === n))
    .sort((a, b) => dist(w, a, from) - dist(w, b, from) || a - b)
}

/** A rider as the taker would send, for reckoning odds before one is raised. */
function rider(s: GameState, tile: number): Unit {
  return { id: -1, owner: 0, kind: 'outrider', tile, quality: 'raw', moves: 1, cargo: {}, colonist: null, order: null, path: [], damage: 0, progress: 0, since: {}, flagged: true, aboard: [] }
}

/** What the taker would do at a Crew settlement with a unit: take it where the whole of the taking,
 *  each warden standing and then the people, can be won at its odds; raid it where a raid can and
 *  there is hoard left; and otherwise nothing. */
function takerPlan(s: GameState, u: Unit, p: PredecessorSettlement): 'take' | 'raid' | null {
  const K = C.autopilot.crew
  const A = unitAttack(u, 'settlement')
  if (A <= 0) return null
  const fight = crewOdds(s, u, p, 'raid')
  const standingNow = wardenDefence(s, p) > 0 ? wardensOf(s, p).standing : 0
  // the wardens one after another, the last of them alone, and then the people
  let whole = A / (A + crewResist(p))
  for (let i = 0; i < standingNow; i++) whole *= i === 0 ? fight : bestOf(A / (A + wardenDefence(s, p) / (1 + C.crew.wardens.beside * (standingNow - 1)) * (1 + C.crew.wardens.beside * Math.max(0, standingNow - 1 - i))))
  if (whole >= K.odds) return 'take'
  if (fight >= K.odds && hoardOf(p).cores > 0) return 'raid'
  return null
}

/** The Crew settlements the taker could do something at, the nearest to its own first. */
function crewTargets(s: GameState): PredecessorSettlement[] {
  const own = mine(s)
  if (!own.length) return []
  const w = s.world.width
  const near = (p: PredecessorSettlement) => Math.min(...own.map(m => dist(w, m.tile, p.tile)))
  return s.predecessors.filter(p => !p.gone && p.scouted && takerPlan(s, rider(s, p.tile), p) !== null).sort((a, b) => near(a) - near(b))
}

/** Arm one colonist at a settlement as an outrider, buying the arms and the horses where it must and may. */
function raiseRider(s: GameState, st: Settlement): boolean {
  const K = C.autopilot.crew
  const U = C.military.units
  const arms = Math.max(0, U.militia.arms - st.stock.arms), horses = Math.max(0, U.outrider.horses - st.stock.horses)
  const cost = arms * buyPrice(s, 'arms') + horses * buyPrice(s, 'horses')
  if ((arms || horses) && (!isCoastalSettlement(s, st) && st.buildings.consignment === 0)) return false
  if (cost > 0 && s.charters[0].gold < K.gold + cost) return false
  if (st.colonists.length <= 3) return false
  if (arms) tryAction(s, { t: 'buy', settlement: st.id, good: 'arms', amount: arms })
  if (horses) tryAction(s, { t: 'buy', settlement: st.id, good: 'horses', amount: horses })
  let pick = -1, pv = Infinity
  for (let i = 0; i < st.colonists.length; i++) {
    const c = st.colonists[i]
    if (c.standing === 'master') continue
    const v = c.job.kind === 'idle' ? 0 : c.job.kind === 'tile' ? tileYield(s, c.job.tile, c.job.good, c) * (c.job.good === 'food' ? 3 : 1) : 6
    if (v < pv) { pv = v; pick = i }
  }
  return pick >= 0 && tryAction(s, { t: 'equip', settlement: st.id, colonist: pick, as: 'outrider' })
}

/** The taker: one rider in the field at a time, raised at the settlement nearest the Crew
 *  settlement it means to strike, walked to stand beside it, and loosed where the odds are good.
 *  A settlement taken keeps the rider that took it as its garrison, and the next is raised. Where
 *  nothing can be taken or raided but they would pay, tribute is demanded. */
function takeFromCrew(s: GameState) {
  if (!crewOn() || s.declaration?.declared) return
  const K = C.autopilot.crew
  const w = s.world.width
  const founded = s.telemetry.founded ?? s.turn
  if (s.turn - founded < K.after) return
  const own = mine(s).filter(x => !x.occupied)
  if (!own.length) return
  // a settlement taken from the Crew keeps one armed unit in it while its people are bitter
  const garrisons = new Set<number>()
  for (const st of own) if (st.bitter) { const g = soldiersAt(s, 0, st.tile)[0]; if (g) garrisons.add(g.id); else if (st.stock.arms >= C.military.units.militia.arms && st.colonists.length >= 2) raise(s, st) }
  const targets = crewTargets(s)
  const free = fieldUnits(s).filter(u => !garrisons.has(u.id))
  const target = targets[0]
  if (!target) {
    // nothing left to strike: tribute where a unit is beside someone who would pay, and then home
    for (const u of free) {
      const p = s.predecessors.find(q => !q.gone && dist(w, q.tile, u.tile) <= 1 && !agreementsWith(s, crewParty(q.id)).some(a => a.term === 'crewTribute') && wouldPay(s, u, q) && crewOdds(s, u, q, 'raid') >= K.odds)
      if (p) tryAction(s, { t: 'demandTribute', unit: u.id, crew: p.id })
      // and a rider with nobody to strike goes looking for whoever has not been found yet
      else if (!u.order && s.turn - founded < gameTurns(s) * C.autopilot.diplomacy.scoutFor && !own.some(st => st.tile === u.tile && st.bitter)) tryAction(s, { t: 'setUnitOrder', unit: u.id, order: { kind: 'explore' } })
    }
    if (!free.length && s.turn - founded < gameTurns(s) * C.autopilot.diplomacy.scoutFor && s.predecessors.every(p => p.gone || !p.scouted || takerPlan(s, rider(s, p.tile), p) === null) && fieldUnits(s).length === garrisons.size) {
      // nobody in the field and nobody found worth striking: one rider is raised to go and look
      const base = own.filter(x => x.colonists.length > 3).sort((a, b) => b.colonists.length - a.colonists.length)[0]
      if (base && garrisons.size === 0) raiseRider(s, base)
    }
    return
  }
  const from = own.filter(x => x.colonists.length > 3).sort((a, b) => dist(w, a.tile, target.tile) - dist(w, b.tile, target.tile))[0]
  if (!free.length) { if (from) raiseRider(s, from); return }
  const u = free.slice().sort((a, b) => dist(w, a.tile, target.tile) - dist(w, b.tile, target.tile))[0]
  if (dist(w, u.tile, target.tile) <= 1) {
    const plan = takerPlan(s, u, target)
    if (!plan) return
    if (target.intent !== plan) tryAction(s, { t: 'planCrew', crew: target.id, intent: plan })
    if (u.moves > 0) tryAction(s, { t: 'attack', unit: u.id, tile: target.tile })
    return
  }
  const to = besideTile(s, target.tile, u.tile)[0]
  if (to !== undefined && !(u.order?.kind === 'goto' && u.order.tile === to)) tryAction(s, { t: 'moveUnit', unit: u.id, path: [to] })
}

/** The trader: a gift to each settlement of the Crew it has met and does not yet stand close with,
 *  an agent walked to live there, its surplus of what they take offered to any within reach, a
 *  guide where one is to be had for the gift, and a warden posted where a settlement of its own
 *  grows their crop. A settlement that asks to join is welcomed (answerWord). */
function tradeWithCrew(s: GameState) {
  if (!crewOn()) return
  const K = C.autopilot.crew
  const D = C.autopilot.diplomacy
  const w = s.world.width
  const own = mine(s).filter(x => !x.occupied)
  if (!own.length) return
  const gold = () => s.charters[0].gold
  // an agent on the way who has arrived is stationed
  for (const u of s.units.filter(x => x.owner === 0 && x.kind === 'colonist' && x.colonist)) {
    const p = s.predecessors.find(q => !q.gone && !q.agent && dist(w, q.tile, u.tile) <= 1 && hasMet(s, crewParty(q.id)))
    if (p && (crewBound(s, u) || !u.order)) tryAction(s, { t: 'stationAgent', unit: u.id, predecessor: p.id })
  }
  for (const p of s.predecessors) {
    if (p.gone || !p.scouted) continue
    const id = crewParty(p.id)
    if (!hasMet(s, id) || crewShut(s, p)) continue
    const st = standing(s, id)
    // an agent: one colonist from the nearest settlement that can spare one, once one is not already walking there
    const near = own.filter(x => x.colonists.length >= D.scoutAtPop + 1).sort((a, b) => dist(w, a.tile, p.tile) - dist(w, b.tile, p.tile))[0]
    const walking = s.units.some(u => u.owner === 0 && u.kind === 'colonist' && u.order?.kind === 'goto' && dist(w, u.order.tile, p.tile) <= 1)
    if (!p.agent && !walking && near && own.length >= D.scoutSettlements) {
      const to = besideTile(s, p.tile, near.tile)[0]
      let pick = -1, pv = Infinity
      for (let i = 0; i < near.colonists.length; i++) {
        const c = near.colonists[i]
        if (c.standing === 'master') continue
        const v = c.job.kind === 'idle' ? 0 : c.job.kind === 'tile' ? tileYield(s, c.job.tile, c.job.good, c) * (c.job.good === 'food' ? 3 : 1) : 6
        if (v < pv) { pv = v; pick = i }
      }
      const walker: Unit = { ...rider(s, near.tile), kind: 'colonist' }
      if (to !== undefined && pick >= 0 && findPath(s, walker, near.tile, to, 400, true) && tryAction(s, { t: 'equip', settlement: near.id, colonist: pick, as: 'colonist' })) {
        const u = s.units.find(x => x.owner === 0 && x.kind === 'colonist' && x.tile === near.tile && !x.order)
        if (u) tryAction(s, { t: 'moveUnit', unit: u.id, path: [to] })
      }
    }
    // a gift when they are first met, which buys the guide; and after that only the one that
    // would bring them to ask to join, once everything else for it holds
    const gifts = recordOf(s, id).gifts.length
    if (!gifts && p.gifts === 0) {
      const need = giftNeeded(s, id, K.gift)
      if (gold() >= K.gold + need) tryAction(s, { t: 'gift', party: id, gift: { gold: need } })
    } else if (!gifts) {
      const j = joining(s, p, st)
      const short = C.crew.joining.standing - st
      if (j.met === j.of - 1 && !j.lines[0].ok && short <= C.diplomacy.gift.most && gold() >= K.gold + giftNeeded(s, id, short)) tryAction(s, { t: 'gift', party: id, gift: { gold: giftNeeded(s, id, short) } })
    }
    // a guide, where the gift has bought one
    if (guideProblem(s, p) === null && guideCost(s, p) === 0) tryAction(s, { t: 'guide', crew: p.id })
    // a warden, at a settlement in reach that grows their crop
    const crop = p.teaches as GoodId
    const post = protectable(s, p).find(x => (x.lastProduced[crop] ?? 0) >= C.predecessors.storePerTurn && x.stock[crop] >= C.predecessors.storePerTurn * 2)
    if (post && protectionProblem(s, p, post, st) === null) tryAction(s, { t: 'protection', crew: p.id, settlement: post.id })
  }
  // a standing purchase with each that will deal: the good they would pay most for, of those the
  // colony makes enough of each turn to keep its word, over what it has already promised
  for (const p of s.predecessors) {
    if (p.gone || !p.scouted || !hasMet(s, crewParty(p.id)) || crewShut(s, p)) continue
    if (agreementsWith(s, crewParty(p.id)).some(a => a.term === 'purchase')) continue
    let best: GoodId | null = null, bv = 0
    for (const g of MANUFACTURED) {
      if (g === 'tooling' || g === 'arms' || g === 'horses') continue
      if (purchaseProblem(s, p, g) !== null) continue
      const price = purchasePrice(s, p, g)
      const amount = purchaseAmount(price)
      const made = own.reduce((a, x) => a + (x.lastProduced[g] ?? 0), 0)
      if (own.some(x => isInputHere(x, g)) || made < (promised(s, g) + amount) * D.makesOver) continue
      if (price * amount > bv) { bv = price * amount; best = g }
    }
    if (best) tryAction(s, { t: 'crewPurchase', crew: p.id, good: best })
  }
  // the Company's due for a settlement that joined: gold where the purse holds twice it, else the charge
  for (const m of [...diplomacyOf(s).messages]) {
    if (m.what !== 'joinDue') continue
    const pay = gold() >= (m.gold ?? 0) * 2
    tryAction(s, { t: 'answerWord', message: m.id, choice: pay ? 0 : gold() >= (m.gold ?? 0) ? 1 : 0 })
  }
}

/** What a colony is worth, for the test of the two roads: gold, stores at the Company's price, and
 *  so much for each colonist. */
export function colonyWorth(s: GameState): number {
  let v = s.charters[0].gold
  for (const st of mine(s)) {
    for (const g of Object.keys(st.stock) as GoodId[]) if (C.market.goods[g].traded && g !== 'gold') v += st.stock[g] * sellPrice(s, g)
    v += st.colonists.length * C.diplomacy.table.worth.cedePerson
  }
  for (const u of s.units) if (u.owner === 0 && u.colonist) v += C.diplomacy.table.worth.cedePerson
  return Math.round(v)
}

// ---------------------------------------------------------------------------------------------
// The turn
// ---------------------------------------------------------------------------------------------

/** Everything the policy does in one turn, before the turn ends. The caller ends the turn. With
 *  `mute`, word from the other charters is left unanswered, so every deadline runs out in silence:
 *  for the test that the queue keeps under its ceiling whatever the rivals send. */
export function policyTurn(s: GameState, policy: Policy, opts: { mute?: boolean; stance?: Stance } = {}) {
  const k: Knobs = C.autopilot.policies[policy] as Knobs
  stance = opts.stance ?? null
  // a machine player passes every old place by, before it acts and after, so its explorers never
  // turn aside and its games are the games they were (decision 331)
  const pass = () => { for (const a of findsToPass(s)) tryAction(s, a) }
  try { pass(); turnOf(s, policy, k, opts); pass() } finally { stance = null }
}

function turnOf(s: GameState, policy: Policy, k: Knobs, opts: { mute?: boolean; stance?: Stance }) {
  if (!playOpening(s)) return
  // a first meeting is answered before anything else, and word that is waiting after it
  answerMeetings(s, policy)
  // whoever is asleep in the ship is woken as soon as they can be, the first offered: the lazy one
  // too, since its cards would ask (src/sim/ship.ts)
  // (and where food is what stands in the way, somebody is put on food first, as the card offers)
  if (overhead(s) && wakeProblem(s)?.kind === 'food') { const fix = wakeCard(s)?.choices[0]; if (fix) tryAction(s, fix.action as Action) }
  if (overhead(s) && wakeProblem(s) === null) { const who = offered(s)[0]; if (who) tryAction(s, { t: 'wake', sleeper: who.id }) }
  // and the ship's hold is sent what the Landing can spare, as its card would offer
  if (overhead(s) && policy !== 'lazy') { const st = mine(s)[0]; const o = st ? holdOffer(s, st) : null; if (st && o && (s.ship!.sent === null || s.turn - s.ship!.sent >= C.ship.rest)) tryAction(s, { t: 'consign', settlement: st.id, good: o.good, amount: o.amount }) }
  if (!opts.mute) answerWord(s, policy)
  keepWord(s, policy)
  if (opts.stance === 'taker') takeFromCrew(s)
  if (opts.stance === 'trader') tradeWithCrew(s)
  wageWar(s, k, policy)
  declareWar(s, policy)
  seekPeace(s, policy)
  dealOut(s, policy)
  answerDemands(s, k, policy)
  for (const st of mine(s)) {
    keepBuilding(s, st, k, policy)
    assignWorkers(s, st, k, policy)
    sellLots(s, st, policy)
  }
  scout(s, k, policy)
  // nobody is sent out to found while there are still people to wake: the Landing has to be fed to
  // bring them down, and a machine that sent its third hand away in the ship's first turns lost the rest
  const waking = !!overhead(s) && overhead(s)!.asleep.length > 0
  if (!waking && (policy !== 'lazy' || mine(s).length < k.settlements[s.settings.size as MapSize])) sendSettlers(s, k)
  steer(s, k, policy)
  spend(s, k, policy)
  muster(s, k, policy)
  maybeDeclare(s, k, policy)
  fightWar(s, k, policy)
}

/** The milestones the reachability tables record, read from the state and the dispatch. Turns are
 *  absolute; the tables show them after founding. Null where the thing has not happened. */
export interface Milestones {
  founded: number | null
  firstConsignment: number | null
  firstColonist: number | null
  firstPriceFall: number | null
  secondSettlement: number | null
  tierTwo: number | null
  tierThree: number | null
  popTwentyFive: number | null
  firstDemand: number | null
  rivalLeftPeace: number | null
  declarationOpen: number | null
  declared: number | null
  warOver: number | null
  won: boolean | null
  waves: number
  fleet: number
  pop: number
  settlements: number
  rivalSettlements: number
  signatories: number
  armed: number
  gold: number
}

export function freshMilestones(): Milestones {
  return { founded: null, firstConsignment: null, firstColonist: null, firstPriceFall: null, secondSettlement: null, tierTwo: null, tierThree: null, popTwentyFive: null, firstDemand: null, rivalLeftPeace: null, declarationOpen: null, declared: null, warOver: null, won: null, waves: 0, fleet: 0, pop: 0, settlements: 0, rivalSettlements: 0, signatories: 0, armed: 0, gold: 0 }
}

/** Read what happened this turn into the milestones. Call after every turn. */
export function noteMilestones(s: GameState, m: Milestones, startPop: number) {
  const own = mine(s)
  const t = s.turn
  if (m.founded === null && own.length) m.founded = s.telemetry.founded ?? t
  if (m.firstConsignment === null && s.telemetry.firstConsignment !== null) m.firstConsignment = s.telemetry.firstConsignment
  const people = pop(s) + s.units.filter(u => u.owner === 0 && u.colonist).length
  if (m.firstColonist === null && m.founded !== null && people > startPop) m.firstColonist = t
  if (m.firstPriceFall === null && s.dispatch.some(d => d.kind === 'market' && /falling to/.test(d.text))) m.firstPriceFall = s.dispatch.find(d => d.kind === 'market' && /falling to/.test(d.text))!.turn
  if (m.secondSettlement === null && own.length >= 2) m.secondSettlement = s.telemetry.secondSettlement ?? t
  if (m.tierTwo === null && own.some(st => Object.values(st.buildings).some(v => v >= 2))) m.tierTwo = t
  if (m.tierThree === null && own.some(st => Object.values(st.buildings).some(v => v >= 3))) m.tierThree = t
  if (m.popTwentyFive === null && people >= 25) m.popTwentyFive = t
  if (m.firstDemand === null && (s.company.demand || s.company.demandsAccepted > 0 || s.company.embargoed.length)) m.firstDemand = t
  if (m.rivalLeftPeace === null && s.charters.some(c => !c.player && c.relation !== 'peace')) m.rivalLeftPeace = t
  if (m.declarationOpen === null && nationalResolve(s) >= C.grievance.declarationGate) m.declarationOpen = t
  if (m.declared === null && s.declaration?.declared) { m.declared = s.declaration.turnDeclared ?? t; m.fleet = s.company.fleetPool?.length ?? Math.round(s.company.fleetStrength) }
  if (m.declared !== null) m.fleet = Math.max(m.fleet, (s.company.fleetPool?.length ?? 0) + (s.declaration?.waves.reduce((a, w) => a + w.units.length, 0) ?? 0))
  if (m.warOver === null && s.declaration && (s.declaration.won || s.declaration.lost)) { m.warOver = t; m.won = s.declaration.won }
  m.waves = s.declaration?.waves.length ?? 0
  m.pop = people
  m.settlements = own.length
  m.rivalSettlements = s.settlements.filter(x => x.owner > 0).length
  m.signatories = s.charters[0].signatories.length
  m.armed = armedUnits(s).length
  m.gold = Math.round(s.charters[0].gold)
}

export { difficultyOf }
