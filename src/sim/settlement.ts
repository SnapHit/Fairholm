// Settlements: production, consumption, growth, construction, storage and spoilage.
// Turn loop steps 2 to 5 and 14, build specification section 6. Production before consumption, so a
// settlement does not starve before this turn's harvest. Spoilage after everything that adds goods.

import { C, difficultyOf } from './constants'
import type { GameState, Settlement, Colonist, BuildingLine, BuildId, GoodId, TileGood, TurnContext, StandingOrders, Purpose, QueueItem, SurplusDestination } from './state'
import { GOODS, emptyStock, emptyBuildings } from './state'
import type { System } from './turn'
import { tileYield, tileOffers, workerOutput, workableTiles, clerksRequired, buildingWorkers, defaultJob, makeColonist, foodBalance } from './labour'
import { chance, next } from './rng'
import { tradeHelps } from './people'
import { SETTLEMENT_NAMES, neighbours8, dist } from './worldgen'

export function storageCapacity(st: Settlement): number {
  return C.buildings.storage[st.buildings.storage] ?? C.buildings.storage[0]
}

/** Flat per-worker output modifier from resolve and the unresolved penalty. */
export function outputModifier(s: GameState, st: Settlement): number {
  if (st.owner !== 0 || !C.flags.grievance) return 0
  let m = 0
  if (st.resolve >= 0.5) m += C.grievance.bonusAt50
  if (st.resolve >= 1) m += C.grievance.bonusAt100
  const unresolved = st.colonists.length * (1 - Math.min(1, st.resolve))
  if (unresolved > difficultyOf(s.settings.difficulty).unresolvedThreshold) m -= C.grievance.unresolvedPenalty
  return m
}

/** Whether a settlement has, or with `extra` more people would have, more than it holds together:
 *  past the charter's threshold, until grievance gathered there has given it resolve, everyone in it
 *  makes less (`outputModifier`). */
export function crowded(s: GameState, st: Settlement, extra = 0): boolean {
  if (st.owner !== 0 || !C.flags.grievance) return false
  return (st.colonists.length + extra) * (1 - Math.min(1, st.resolve)) > difficultyOf(s.settings.difficulty).unresolvedThreshold
}

/** Where somebody whose passage is paid in gold comes ashore: the Landing, unless one more there
 *  would be more than it holds together, and then the settlement on a coast with the fewest people
 *  that has room. A passage the player pays for never makes a place work worse (decision 318). */
export function passageSettlement(s: GameState, landing: Settlement | null): Settlement | null {
  if (!landing || !crowded(s, landing, 1)) return landing
  const others = s.settlements.filter(st => st.owner === 0 && st !== landing && !st.occupied && isCoastalSettlement(s, st) && !crowded(s, st, 1))
  return others.sort((a, b) => a.colonists.length - b.colonists.length)[0] ?? landing
}

/** The share of their output a settlement's people make: half while they are bitter, having been
 *  kept when the place fell (build brief "diplomacy and conquest", section 8). */
export function outputShare(s: GameState, st: Settlement): number {
  return st.bitter && st.bitter.until > s.turn ? C.war.fall.bitterOutput : 1
}

/** Bodies that are neither on a tile nor in a building because the ledger needs them. */
export function clerkShortfall(st: Settlement): number {
  const needed = clerksRequired(st.colonists.length)
  const idle = st.colonists.filter(c => c.job.kind === 'idle').length
  return Math.max(0, needed - idle)
}

export function effectiveTier(st: Settlement, line: BuildingLine): number {
  const tier = st.buildings[line]
  if (tier === 3 && st.imported[line] && st.imported[line]!.starved > 0) return 2
  return tier
}

/** What this settlement would produce this turn, for the sheet. Does not mutate. */
export function previewProduction(s: GameState, st: Settlement): Partial<Record<GoodId | 'frame' | 'grievance', number>> {
  const out: Partial<Record<GoodId | 'frame' | 'grievance', number>> = {}
  const mod = outputModifier(s, st)
  const share = outputShare(s, st)
  const add = (g: GoodId | 'frame' | 'grievance', v: number) => { out[g] = (out[g] ?? 0) + v }
  add('food', tileYield(s, st.tile, 'food', null))
  for (const c of st.colonists) {
    if (c.job.kind === 'tile') add(c.job.good, Math.round(Math.max(0, tileYield(s, c.job.tile, c.job.good, c) + mod) * share))
  }
  for (const line of Object.keys(C.buildings.lines) as BuildingLine[]) {
    const def = C.buildings.lines[line]
    if (!def.output || st.buildings[line] === 0) continue
    const tier = effectiveTier(st, line)
    let cap = 0
    for (const c of st.colonists) if (c.job.kind === 'building' && c.job.line === line) cap += Math.max(0, workerOutput(c, line) + mod) * C.labour.tierMultiplier[tier] * share
    let possible = Math.min(cap, st.stock[def.input!] + (out[def.input!] ?? 0))
    if (def.secondInput) possible = Math.min(possible, st.stock[def.secondInput] + (out[def.secondInput] ?? 0))
    if (possible > 0) add(def.output, possible)
  }
  return out
}

/** Everything this settlement's people and buildings would move this turn, as the turn's own
 *  production step moves it (`produce` below): what is made, the settlement's own tile included,
 *  what the buildings use up, what each line makes, and the horses that breed (their whole number,
 *  without the chance of one more). Read-only. The problems a settlement has are read from this
 *  (src/sim/problems.ts), so they and the turn agree. */
export interface Flows {
  made: Partial<Record<GoodId | 'frame', number>>
  used: Partial<Record<GoodId, number>>
  byLine: Partial<Record<BuildingLine, number>>
  food: number
}

export function previewFlows(s: GameState, st: Settlement): Flows {
  const mod = outputModifier(s, st)
  const share = outputShare(s, st)
  const made: Flows['made'] = {}, used: Flows['used'] = {}, byLine: Flows['byLine'] = {}
  const add = (g: GoodId | 'frame', v: number) => { if (v > 0) made[g] = (made[g] ?? 0) + v }
  let food = tileYield(s, st.tile, 'food', null)
  const own = s.world.tiles[st.tile]
  let bestG: TileGood | null = null, bestV = 0
  for (const g of tileOffers(own)) { if (g === 'food' || g === 'gold') continue; const v = tileYield(s, st.tile, g, null); if (v > bestV) { bestV = v; bestG = g } }
  if (bestG) add(bestG, Math.floor(bestV / 2))
  for (const c of st.colonists) {
    if (c.job.kind !== 'tile') continue
    let v = Math.round(Math.max(0, tileYield(s, c.job.tile, c.job.good, c) + mod) * share)
    if (c.job.good === 'gold') v = Math.min(v, s.world.tiles[c.job.tile].goldReserve)
    if (c.job.good === 'food') food += v
    else add(c.job.good, v)
  }
  for (const line of Object.keys(C.buildings.lines) as BuildingLine[]) {
    const def = C.buildings.lines[line]
    if (!def.output || st.buildings[line] === 0) continue
    const tier = effectiveTier(st, line)
    let cap = 0
    for (const c of st.colonists) if (c.job.kind === 'building' && c.job.line === line) cap += Math.max(0, workerOutput(c, line) + mod) * C.labour.tierMultiplier[tier] * share
    if (cap <= 0) continue
    // the stock as the production step finds it: the tiles' yield is added before the buildings work
    let amount = Math.min(cap, st.stock[def.input!] + (made[def.input!] ?? 0) - (used[def.input!] ?? 0))
    if (def.secondInput) amount = Math.min(amount, st.stock[def.secondInput] + (made[def.secondInput] ?? 0) - (used[def.secondInput] ?? 0))
    if (amount <= 0) { byLine[line] = 0; continue }
    used[def.input!] = (used[def.input!] ?? 0) + amount
    if (def.secondInput) used[def.secondInput] = (used[def.secondInput] ?? 0) + amount
    byLine[line] = amount
    add(def.output, amount)
  }
  if (st.stock.horses >= 2) add('horses', Math.floor(st.stock.horses * C.buildings.horseBreedBase + (st.buildings.stable > 0 ? C.buildings.stableHorseBonus : 0)))
  return { made, used, byLine, food }
}

/** What a settlement grows past what it eats, as the turn will reckon it: less for everyone where there
 *  are more than it holds together, more with resolve. `foodBalance` (src/sim/labour.ts) counts the
 *  ground alone, and until 25 December 2026 it was what the screen, the hunger card and the count for
 *  waking somebody read: a crowded settlement said it was fed, and starved (decision 352). */
export function foodFlow(s: GameState, st: Settlement): number {
  return previewFlows(s, st).food - st.colonists.length * C.labour.eats
}

/** Which lines this settlement could add to its build order right now. */
export function buildable(s: GameState, st: Settlement): BuildId[] {
  const out: BuildId[] = []
  const pop = st.colonists.length
  const ch = s.charters[0]
  for (const line of Object.keys(C.buildings.lines) as BuildingLine[]) {
    const def = C.buildings.lines[line]
    const cur = st.buildings[line]
    if (cur >= def.tiers) continue
    const tier = (cur + 1) as 1 | 2 | 3
    if (st.buildQueue.some(b => b.line === line) || (st.building && st.building.id.line === line)) continue
    if (pop < C.buildings.popGate[tier]) continue
    if (line === 'consignment' && !ch.signatories.includes(0)) continue
    if (line === 'press' && tier === 2 && !ch.signatories.includes(9)) continue
    if (line === 'wharf' && !isCoastalSettlement(s, st)) continue
    if (line === 'stable' && st.stock.horses < 2 && !st.colonists.some(c => c.job.kind === 'tile' && c.job.good === 'horses')) continue
    // onboarding: a refinery appears only when its crop is held, with a turn backstop
    if (def.input && def.output && def.output !== 'frame' && cur === 0) {
      const held = st.stock[def.input] >= C.onboarding.refiningUnlockCrop || s.settlements.some(o => o.owner === 0 && o.stock[def.input!] >= C.onboarding.refiningUnlockCrop)
      const producing = st.colonists.some(c => c.job.kind === 'tile' && c.job.good === def.input)
      if (!held && !producing && s.turn < C.onboarding.unlockBackstop.refining) continue
    }
    out.push({ line, tier })
    if (tier === 3 && def.output) out.push({ line, tier, imported: true })
  }
  return out
}

export function buildingName(id: BuildId): string {
  const def = C.buildings.lines[id.line]
  const n = def.names[id.tier - 1] || def.names[0]
  return id.imported ? `${n} (imported machine)` : n
}

export function isCoastalSettlement(s: GameState, st: Settlement): boolean {
  for (const n of neighbours8(s.world.width, s.world.height, st.tile)) if (s.world.tiles[n].terrain === 'water') return true
  return false
}

/** The surplus rule that applies to one good at a settlement: the good's own, where the player set
 *  one, else the settlement's. The threshold is the good's own where it has one. */
export function surplusRuleFor(s: GameState, st: Settlement, g: GoodId): { threshold: number; destination: SurplusDestination; own: boolean } {
  const own = st.orders.goods?.[g]
  if (own) return { threshold: own.threshold ?? st.orders.surplus.threshold, destination: own.destination, own: true }
  return { threshold: Math.max(st.orders.surplus.threshold, g === 'timber' ? timberWanted(s, st) : 0), destination: st.orders.surplus.destination, own: false }
}

/** The timber a settlement's own building still wants: what the build under way needs, or the next one
 *  ordered. Its general rule keeps that back (decision 336): the orders the player was asked to keep
 *  sold the timber out from under the building they had just ordered. A rule set for timber itself is
 *  the player's, and does as it says. What another settlement has asked for is kept back the same way. */
function timberWanted(s: GameState, st: Settlement): number {
  const asked = frameAsked(s, st)
  const next = st.building && !st.building.id.imported ? st.building.id : st.buildQueue.find(b => !b.imported)
  if (!next) return Math.max(0, asked - st.frame)
  // (a building whose frame is made elsewhere wants no timber here)
  const own = st.building?.from !== undefined ? 0 : (C.buildings.costs[next.tier]?.frame ?? 0) - (st.building && next === st.building.id ? st.building.frame : 0)
  return Math.max(0, own + asked - st.frame)
}

/** The frame the building under way here still wants, past what is held here and what is on the road
 *  to it. */
export function frameShort(s: GameState, st: Settlement): number {
  const b = st.building
  if (!b || b.id.imported) return 0
  const road = (s.transits ?? []).reduce((n, t) => n + (t.good === 'frame' && t.to === st.id ? t.amount : 0), 0)
  return Math.max(0, Math.ceil(C.buildings.costs[b.id.tier]!.frame - b.frame - st.frame - road))
}

/** The frame other settlements of the player's have asked this one to make for what is going up there
 *  (decision 338). It goes before what is going up here: asking was the player's latest word. */
export function frameAsked(s: GameState, st: Settlement): number {
  let n = 0
  for (const x of s.settlements) if (x.owner === 0 && x !== st && x.building?.from === st.id) n += frameShort(s, x)
  return n
}

/** A settlement's standing orders in one plain clause, for the card that asks about them and the line
 *  that says it was founded: what its people are put to first, what it keeps, and where the rest goes. */
export function ordersWords(s: GameState, st: Settlement): string {
  const p = st.orders.purpose
  const d = st.orders.surplus.destination
  const first = p === 'ask' ? 'it asks what each new arrival should do' : p === 'industry' ? 'new arrivals go to its workshops' : p === 'civic' ? 'new arrivals go to its meeting house' : `new arrivals are put on ${p} first`
  const rest = d.kind === 'consign' ? `sends the rest to the Company, ${C.market.standingLot} or more at a time` : d.kind === 'ship' ? `sends the rest to ${s.settlements[d.settlement]?.name ?? 'another settlement'}` : d.kind === 'hold' ? 'holds the rest' : 'offers the rest to a people nearby'
  return `${first}, and it keeps ${st.orders.surplus.threshold} of each good and ${rest}`
}

/** Infer the four standing orders from the surrounding terrain, queue brief section 3. */
export function inferOrders(s: GameState, tile: number): StandingOrders {
  const tiles = [tile, ...neighbours8(s.world.width, s.world.height, tile)]
  const totals: Partial<Record<TileGood, number>> = {}
  for (const t of tiles) {
    for (const g of tileOffers(s.world.tiles[t])) totals[g] = (totals[g] ?? 0) + tileYield(s, t, g, null)
  }
  let purpose: Purpose = 'food'
  let best = 0
  for (const g of ['timber', 'ore', 'flax', 'hemp', 'madder', 'bloom', 'horses', 'gold'] as TileGood[]) {
    const v = (totals[g] ?? 0) * (g === 'bloom' ? 1.4 : g === 'gold' ? 0.6 : 1)
    if (v > best) { best = v; purpose = g }
  }
  if (best < 6) purpose = 'food'
  return { purpose, surplus: { threshold: C.market.defaultSurplusThreshold, destination: { kind: 'consign' } }, growth: { kind: 'keep' }, reviewed: false }
}

/** What a settlement of the player's is for, and where what it makes goes, where the ground alone does
 *  not say (decision 338). Ground they marked at an old place beside it is what it was founded for, so
 *  it begins with the workshop for that. And inland, where no freight lands, what it can spare goes to
 *  their nearest place on the coast: its orders used to send everything to a Company that could not
 *  reach it, and a few turns on a card asked the player to put that right. Answers with the marked tile. */
function ordersAtFounding(s: GameState, tile: number, orders: StandingOrders): number | null {
  const w = s.world.width, h = s.world.height
  const mark = (s.finds?.places ?? []).find(f => f.done?.choice === 'mark' && dist(w, f.tile, tile) <= 1)
  if (mark) orders.purpose = mark.kind === 'bloomfield' ? 'bloom' : 'ore'
  if (neighbours8(w, h, tile).some(n => s.world.tiles[n].terrain === 'water')) return mark?.tile ?? null
  const coast = s.settlements.filter(x => x.owner === 0 && isCoastalSettlement(s, x)).sort((a, b) => dist(w, a.tile, tile) - dist(w, b.tile, tile))[0]
  if (coast) orders.surplus.destination = { kind: 'ship', settlement: coast.id }
  return mark?.tile ?? null
}

function firstBuilding(purpose: Purpose): BuildingLine | null {
  switch (purpose) {
    case 'timber': return 'carpenter'
    case 'ore': return 'smelter'
    case 'flax': return 'linenWorks'
    case 'hemp': return 'ropeWorks'
    case 'madder': return 'dyeWorks'
    case 'bloom': return 'still'
    case 'horses': return 'stable'
    default: return 'carpenter'
  }
}

export function nextSettlementName(s: GameState): string {
  const used = new Set(s.settlements.map(x => x.name))
  for (const n of SETTLEMENT_NAMES) if (!used.has(n)) return n
  return 'Settlement ' + (s.settlements.length + 1)
}

/** Why a settlement cannot be founded on a tile, in the player's words, or null when it can.
 *  Session brief section 8: any tile but mountain and water, and two settlements' centres at least
 *  three tiles apart in every direction, anyone's, the predecessors' included, so that no two rings
 *  ever share a tile. */
export function foundingProblem(s: GameState, tile: number): string | null {
  const w = s.world.width
  const t = s.world.tiles[tile]
  if (!t) return 'off the map'
  if (t.terrain === 'water') return 'water'
  if (t.terrain === 'mountain') return 'mountain'
  for (const st of s.settlements) if (dist(w, st.tile, tile) < C.founding.spacing) return `too close to ${st.name}`
  for (const p of s.predecessors) if (dist(w, p.tile, tile) < C.founding.spacing) return `too close to ${p.name}`
  return null
}

/** Found a settlement. Claims the nine tiles where unowned. Every settlement begins with a meeting
 * house, a carpenter's shop and the tier-one building its terrain suggests, remaining systems
 * proposal section 4 and DECISIONS.md 151. */
export function foundSettlement(s: GameState, tile: number, owner: number, colonists: Colonist[], name?: string, stores: Partial<Record<GoodId, number>> = {}): Settlement {
  const orders = inferOrders(s, tile)
  const field = owner === 0 ? ordersAtFounding(s, tile, orders) : null
  const st: Settlement = {
    id: s.settlements.length,
    name: name ?? nextSettlementName(s),
    tile,
    owner,
    founded: s.turn,
    colonists,
    stock: emptyStock(),
    frame: 0,
    foodStore: 0,
    hunger: 0,
    buildings: emptyBuildings(),
    imported: {},
    buildQueue: [],
    building: null,
    orders,
    grievance: 0,
    resolve: 0,
    education: null,
    conditions: {},
    lastProduced: {},
    abstractPop: 0,
    nameChosen: false,
    seen: null,
  }
  st.buildings.meeting = 1
  // and a carpenter's shop, always: frame comes from nowhere else, and a settlement that cannot
  // make frame can never build anything (DECISIONS.md 151). The line its ground suggests as well
  st.buildings.carpenter = 1
  const fb = orders.purpose === 'ask' ? null : firstBuilding(orders.purpose)
  if (fb) { st.buildings[fb] = 1; st.given = fb }
  if (s.charters[owner]?.signatories.includes(4)) st.buildings.works = 1
  for (const t of [tile, ...neighbours8(s.world.width, s.world.height, tile)]) {
    const tl = s.world.tiles[t]
    if (tl.owner === null) tl.owner = owner
  }
  s.world.tiles[tile].worked = st.id
  s.settlements.push(st)
  // what came with them is in the store before anyone is given work, so the work fits what is held
  for (const g of Object.keys(stores) as GoodId[]) {
    const n = stores[g] ?? 0
    if (g === 'food') st.foodStore += n
    else st.stock[g] += n
  }
  // the first of the player's settlements begins as a settlement would: fed, cutting timber and
  // making frame of it, and only those left over on a crop (DECISIONS.md 290)
  if (owner === 0 && C.flags.guide && !s.settlements.some(x => x !== st && x.owner === 0)) openingJobs(s, st)
  for (const c of colonists) if (c.job.kind === 'idle') c.job = defaultJob(s, st, c)
  // and whoever founds beside ground they marked goes straight to it, while the place feeds itself
  if (field !== null && !colonists.some(c => c.job.kind === 'tile' && c.job.tile === field)) {
    const c = colonists[0], was = c?.job, good = orders.purpose as TileGood
    if (c && tileYield(s, field, good, c) > 0 && (s.world.tiles[field].worked ?? st.id) === st.id) {
      c.job = { kind: 'tile', tile: field, good }
      if (foodBalance(s, st) < 0) c.job = was
    }
  }
  return st
}

/** How the people who came down in the lander begin (docs/builds/first-forty-turns.md section 5,
 *  DECISIONS.md 290): food first, with a little to spare; one cutting timber where there is forest;
 *  then the carpenter's shop while there is timber to work, the best hands there, two of them where
 *  five came down; and whoever is left on what the ground grows best, which `defaultJob` chooses.
 *  Until 24 December 2026 everyone past the first on food went to the crop, in half of all worlds
 *  most of them, and nothing was built for twenty turns. */
function openingJobs(s: GameState, st: Settlement) {
  const idle = () => st.colonists.filter(c => c.job.kind === 'idle')
  const freeTile = (good: TileGood): number | null => {
    let best: number | null = null, bv = 0
    for (const t of workableTiles(s, st)) {
      const tile = s.world.tiles[t]
      if (tile.worked !== null && tile.worked !== st.id) continue
      if (st.colonists.some(c => c.job.kind === 'tile' && c.job.tile === t)) continue
      const v = tileYield(s, t, good, null)
      if (v > bv) { bv = v; best = t }
    }
    return best
  }
  // on the land a debtor's hands are as good as anyone's, so the least of them go there and the best
  // are kept for the shop
  // (and whoever's trade the work was goes to it first: the farmhand to the field, the forester to the forest)
  // (nobody is taken from a trade there is work for here to do another's)
  const wanted = (c: Colonist, work?: TileGood) => (work && tradeHelps(c, work) ? 2 : 0) - (tradeHelps(c, 'carpenter') || (work !== 'timber' && tradeHelps(c, 'timber') && freeTile('timber') !== null) || (work !== 'food' && tradeHelps(c, 'food')) ? 1 : 0)
  const least = (work?: TileGood) => idle().sort((a, b) => wanted(b, work) - wanted(a, work) || workerOutput(a, 'carpenter') - workerOutput(b, 'carpenter'))[0]
  const best = () => idle().sort((a, b) => workerOutput(b, 'carpenter') - workerOutput(a, 'carpenter'))[0]
  while (idle().length > 1 && foodBalance(s, st) < C.guide.foodSpare) {
    const t = freeTile('food')
    if (t === null) break
    least('food').job = { kind: 'tile', tile: t, good: 'food' }
  }
  const forest = freeTile('timber')
  const shop = st.buildings.carpenter > 0 && st.stock.timber + (forest !== null ? 1 : 0) > 0
  // with two hands to spare the held timber is worked before any is cut; with three, both
  if (forest !== null && idle().length > (shop ? 1 : 0)) least('timber').job = { kind: 'tile', tile: forest, good: 'timber' }
  if (shop) {
    const cut = st.colonists.some(c => c.job.kind === 'tile' && c.job.good === 'timber')
    // one is kept back for a crop where the ground has one; where it is food or forest, they do more in the shop
    const crop = st.orders.purpose !== 'food' && st.orders.purpose !== 'timber' && st.orders.purpose !== 'ask'
    const hands = Math.min(cut ? C.guide.firstCarpenters : 1, C.labour.workersPerBuilding, crop ? Math.max(1, idle().length - 1) : idle().length)
    for (let k = 0; k < hands && idle().length > 0; k++) best().job = { kind: 'building', line: 'carpenter' }
  }
}

/** Release a tile claim when a worker leaves it. */
export function syncWorkedTiles(s: GameState) {
  for (const t of s.world.tiles) if (t.worked !== null && !s.settlements[t.worked]) t.worked = null
  for (const st of s.settlements) {
    if (st.owner !== 0) continue
    for (const t of workableTiles(s, st)) {
      const tl = s.world.tiles[t]
      const workedHere = st.colonists.some(c => c.job.kind === 'tile' && c.job.tile === t) || t === st.tile
      if (workedHere) tl.worked = st.id
      else if (tl.worked === st.id && t !== st.tile) tl.worked = null
    }
  }
}

function produce(s: GameState, st: Settlement, ctx: TurnContext) {
  const mod = outputModifier(s, st)
  const share = outputShare(s, st)
  const produced: Partial<Record<GoodId, number>> = {}
  let food = tileYield(s, st.tile, 'food', null)
  // the settlement tile also gives half of its best non-food yield for free
  const own = s.world.tiles[st.tile]
  let bestG: TileGood | null = null, bestV = 0
  for (const g of tileOffers(own)) { if (g === 'food' || g === 'gold') continue; const v = tileYield(s, st.tile, g, null); if (v > bestV) { bestV = v; bestG = g } }
  if (bestG) { const v = Math.floor(bestV / 2); if (v > 0) { st.stock[bestG] += v; produced[bestG] = (produced[bestG] ?? 0) + v } }
  // tiles
  for (const c of st.colonists) {
    if (c.job.kind !== 'tile') continue
    let v = Math.round(Math.max(0, tileYield(s, c.job.tile, c.job.good, c) + mod) * share)
    const good = c.job.good, tileIdx = c.job.tile
    if (good === 'gold') {
      const tile = s.world.tiles[tileIdx]
      v = Math.min(v, tile.goldReserve)
      tile.goldReserve -= v
      if (tile.goldReserve <= 0) {
        tile.goldReserve = 0
        tile.prime = null
        tile.workings = true
        c.job = { kind: 'idle' }
        ctx.log({ kind: 'loss', text: `${st.name}: the seam is worked out. The diggings stay on the map.`, why: 'Gold reserves are finite and deplete as they are worked.', settlement: st.id, tile: tileIdx })
      }
    }
    if (good === 'food') food += v
    else { st.stock[good] += v; produced[good] = (produced[good] ?? 0) + v }
  }
  // buildings, consuming their inputs
  for (const line of Object.keys(C.buildings.lines) as BuildingLine[]) {
    const def = C.buildings.lines[line]
    if (!def.output || st.buildings[line] === 0) continue
    const tier = effectiveTier(st, line)
    let cap = 0
    for (const c of st.colonists) if (c.job.kind === 'building' && c.job.line === line) cap += Math.max(0, workerOutput(c, line) + mod) * C.labour.tierMultiplier[tier] * share
    if (cap <= 0) continue
    let amount = Math.min(cap, st.stock[def.input!])
    if (def.secondInput) amount = Math.min(amount, st.stock[def.secondInput])
    if (amount <= 0) continue
    st.stock[def.input!] -= amount
    if (def.secondInput) st.stock[def.secondInput] -= amount
    if (def.output === 'frame') st.frame += amount
    else { st.stock[def.output] += amount; produced[def.output] = (produced[def.output] ?? 0) + amount }
  }
  // horses breed
  if (st.stock.horses >= 2) {
    let bred = st.stock.horses * C.buildings.horseBreedBase
    if (st.buildings.stable > 0) bred += C.buildings.stableHorseBonus
    const whole = Math.floor(bred + (chance(ctx.rngPlay, bred % 1) ? 1 : 0))
    if (whole > 0) { st.stock.horses += whole; produced.horses = (produced.horses ?? 0) + whole }
  }
  produced.food = food
  st.lastProduced = produced
  return food
}

function consume(s: GameState, st: Settlement, food: number, ctx: TurnContext) {
  const eaten = st.colonists.length * C.labour.eats
  const balance = food - eaten
  if (balance >= 0) {
    st.foodStore += balance
    st.hunger = 0
  } else {
    st.foodStore += balance
    if (st.foodStore < 0) {
      st.foodStore = 0
      st.hunger++
      if (st.hunger >= C.labour.starvationTurns && st.colonists.length > 1) {
        const lost = st.colonists.sort((a, b) => b.arrived - a.arrived)[0]
        st.colonists = st.colonists.filter(c => c !== lost)
        st.hunger = 0
        ctx.log({ kind: 'loss', face: lost.face, text: `${lost.name ?? 'A colonist'} died of hunger at ${st.name}.`, why: 'More was eaten there than was grown for three turns running, and nothing was banked.', settlement: st.id })
      }
    }
  }
  // imported machines consume Instruments
  for (const line of Object.keys(st.imported) as BuildingLine[]) {
    const m = st.imported[line]!
    if (st.stock.instruments >= C.buildings.importedInstrumentsPerTurn) {
      st.stock.instruments -= C.buildings.importedInstrumentsPerTurn
      m.starved = 0
    } else {
      m.starved++
    }
    const years = (s.turn - m.boughtTurn) / C.session.turnsPerYear
    if (chance(ctx.rngPlay, C.buildings.importedFailBase + C.buildings.importedFailPerYear * years)) {
      delete st.imported[line]
      st.buildings[line] = 2
      ctx.log({ kind: 'loss', text: `${st.name}: the imported ${C.buildings.lines[line].names[2]} failed and nothing local can mend it. It runs as a ${C.buildings.lines[line].names[1]} until replaced.`, why: 'Imported machines fail with rising chance each year.', settlement: st.id })
    }
  }
}

function grow(s: GameState, st: Settlement, ctx: TurnContext) {
  if (st.foodStore < C.labour.granaryThreshold) return
  st.foodStore -= C.labour.granaryThreshold
  const born = makeColonist(s, 'free', null, { young: true })
  const rule = st.orders.growth
  if (rule.kind === 'send' && s.settlements[rule.settlement] && s.settlements[rule.settlement].owner === 0) {
    born.job = { kind: 'idle' }
    s.units.push({ id: s.nextId++, owner: 0, kind: 'colonist', tile: st.tile, quality: 'raw', moves: 0, cargo: {}, colonist: born, order: { kind: 'goto', tile: s.settlements[rule.settlement].tile }, path: [], damage: 0, progress: 0, since: {}, flagged: true, aboard: [] })
    ctx.log({ kind: 'growth', face: born.face, text: `${st.name}: ${born.name ?? 'a child'} came of age and set out for ${s.settlements[rule.settlement].name}.`, settlement: st.id })
  } else {
    born.job = defaultJob(s, st, born)
    st.colonists.push(born)
    ctx.log({ kind: 'growth', face: born.face, text: `${st.name}: ${born.name ? `${born.name}, a child of the place,` : 'a child'} came of age and joined the roster, owing nothing.`, why: 'Banked food reached the granary threshold.', settlement: st.id })
    if (rule.kind === 'ask') st.conditions['growthAsk'] = st.conditions['growthAsk'] ?? s.turn
  }
}

export function canStart(st: Settlement, id: BuildId): { ok: boolean; reason?: string } {
  if (st.colonists.length < C.buildings.popGate[id.tier]) return { ok: false, reason: `needs population ${C.buildings.popGate[id.tier]}` }
  return { ok: true }
}

function construct(s: GameState, st: Settlement, ctx: TurnContext) {
  if (!st.building && st.buildQueue.length) {
    const id = st.buildQueue[0]
    // a head of the queue that cannot start waits there, and src/sim/problems.ts says why
    if (canStart(st, id).ok) {
      st.buildQueue.shift()
      st.building = { id, frame: 0, tooling: 0 }
    } else return
  }
  if (!st.building) return
  const b = st.building
  const cost = C.buildings.costs[b.id.tier]!
  if (b.id.imported) {
    // imported machines arrive immediately once bought; the action handles payment
    return
  }
  const needFrame = cost.frame - b.frame
  // what another settlement asked this one to make is not used here (decision 338)
  const useFrame = Math.min(needFrame, Math.max(0, st.frame - frameAsked(s, st)))
  st.frame -= useFrame; b.frame += useFrame
  const needTool = cost.tooling - b.tooling
  const useTool = Math.min(needTool, st.stock.tooling)
  st.stock.tooling -= useTool; b.tooling += useTool
  if (b.frame >= cost.frame && b.tooling >= cost.tooling) {
    completeBuilding(s, st, b.id, ctx)
  }
}

export function completeBuilding(s: GameState, st: Settlement, id: BuildId, ctx: TurnContext) {
  st.buildings[id.line] = id.tier
  st.building = null
  st.lastBuilt = id.line
  // the first thing the settlement built for itself: until then the first settlement is drawn as the
  // lander it came down in, and nothing standing (DECISIONS.md 203)
  st.conditions['built'] = st.conditions['built'] ?? s.turn
  if (id.imported) st.imported[id.line] = { boughtTurn: s.turn, starved: 0 }
  ctx.log({ kind: 'build', text: `${st.name} finished its ${buildingName(id).toLowerCase()}.`, settlement: st.id })
}

function spoil(s: GameState, st: Settlement, ctx: TurnContext) {
  const cap = storageCapacity(st)
  const lost: Partial<Record<GoodId, number>> = {}
  for (const g of GOODS) {
    if (g === 'food') continue
    if (st.stock[g] > cap) {
      lost[g] = st.stock[g] - cap
      st.stock[g] = cap
    }
  }
  if (!Object.keys(lost).length) return
  // a loss that comes turn after turn is one line, which grows: "Brightwater lost 14 hemp to spoilage
  // over 14 turns". Until 24 December 2026 it was a line a turn, and half of the first hundred lines
  // of a written game were the same one (docs/builds/first-forty-turns.md section 2). The line it
  // continues is the one written last turn; it is taken out of its place and said again, grown
  const at = s.dispatch.findIndex((d, i) => i >= s.dispatch.length - C.session.spoilageLookBack && d.run !== undefined && d.settlement === st.id && d.turn === s.turn - 1)
  const was = at >= 0 ? s.dispatch.splice(at, 1)[0].run! : { since: s.turn, lost: {} }
  const run = { since: was.since, lost: { ...was.lost } }
  for (const g of Object.keys(lost) as GoodId[]) run.lost[g] = (run.lost[g] ?? 0) + lost[g]!
  const turns = s.turn - run.since + 1
  const spoiled = (Object.keys(run.lost) as GoodId[]).map(g => `${Math.round(run.lost[g]!)} ${g}`)
  ctx.log({ kind: 'loss', run, text: `${st.name} lost ${spoiled.join(', ')} to spoilage${turns > 1 ? ` over ${turns} turns` : ''}.`, why: `Storage holds ${cap} of each good. Build storage or ship the surplus.`, settlement: st.id })
}

/** Turn loop steps 2 to 5 for every player settlement. Rival settlements are abstract, rivals.ts. */
export const settlementSystem: System = {
  id: 'settlement',
  enabled: c => c.flags.settlement,
  resolve(s: GameState, ctx: TurnContext) {
    syncWorkedTiles(s)
    for (const st of s.settlements) {
      // one held for the peace by another charter works for no one
      if (st.owner !== 0 || st.occupied) continue
      // a new colonist to place is news for the turn they arrive, and only that turn
      delete st.conditions['growthAsk']
      const food = produce(s, st, ctx)
      consume(s, st, food, ctx)
      grow(s, st, ctx)
      construct(s, st, ctx)
      // what is not working here, hunger, spoilage, the build order, idleness and the rest, is read
      // from the state as it stands by src/sim/problems.ts, which also notes since when
    }
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    for (const st of s.settlements) {
      if (st.owner !== 0) continue
      const c = st.conditions
      // said once a game, the turn after something is first sold unasked, with the other way of it to
      // choose. It came ten turns later, once for every settlement, under a title that said nothing and
      // with only "Carry on like that" to press (decision 353)
      if (c.reviewOrders !== undefined && !st.orders.reviewed) out.push({
        key: `reviewOrders:${st.id}`, group: 'reviewOrders', type: 5, title: `${st.name} sells what it can spare by itself`, short: 'Selling by itself',
        body: `Every turn, without being asked: ${ordersWords(s, st)}. These are its standing orders, and you can change them whenever you like.`, settlement: st.id, magnitude: 1, since: c.reviewOrders, opens: 'orders',
        choices: [
          { label: 'Let it go on selling', hint: 'Gold comes in without you, and the store never fills and spoils.', action: { t: 'reviewOrders', settlement: st.id } },
          { label: 'Keep everything instead', hint: 'Nothing leaves until you send it yourself.', action: { t: 'reviewOrders', settlement: st.id, hold: true } },
        ],
        step: { label: 'Choose what it does', choose: true },
      })
      if (c.growthAsk !== undefined) out.push({
        key: `growthAsk:${st.id}`, group: 'growthAsk', type: 5, title: `${st.name} has a new colonist`,
        body: `Decide where they go.`, settlement: st.id, magnitude: 1, since: c.growthAsk, choices: [], opens: 'settlement',
      })
    }
    return out
  },
}

/** Spoilage, turn loop step 14, after everything that could add goods. */
export const spoilageSystem: System = {
  id: 'spoilage',
  enabled: c => c.flags.settlement,
  resolve(s: GameState, ctx: TurnContext) {
    for (const st of s.settlements) if (st.owner === 0 && !st.occupied) spoil(s, st, ctx)
  },
  queueItems: () => [],
}

export { next }
