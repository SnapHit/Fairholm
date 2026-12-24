// Read-only views of the state for the settlement screen. The simulation is not changed to suit the
// screen; anything the screen needs that the simulation does not already expose is derived here from
// what it does expose. Nothing in this file mutates anything.

import type {
  GameState, Settlement, Colonist, GoodId, TileGood, BuildingLine, BuildId, PrimeId, DispatchEntry,
} from '../sim/state'
import { GOODS, BUILDING_LINES } from '../sim/state'
import { C } from '../sim/constants'
import { tradeWords } from '../sim/people'
import {
  workableTiles, tileOffers, tileYield, workerOutput, buildingWorkers,
} from '../sim/labour'
import {
  previewProduction, buildable, buildingName, storageCapacity, outputModifier, effectiveTier, canStart, surplusRuleFor,
  isCoastalSettlement, foodFlow,
} from '../sim/settlement'
import { signatoryList } from '../sim/grievance'
import { sellPrice, canConsign } from '../sim/market'
import { settlementProblems, spoilsThisTurn } from '../sim/problems'
import { tileLook, tileWords, type TileLook } from '../render/tiles'

/** The one place a good becomes a word. A good with no entry here renders as its id, not undefined. */
export const GOOD_WORDS: Record<GoodId, string> = {
  food: 'Food', timber: 'Timber', gold: 'Gold', horses: 'Horses', ore: 'Ore', metal: 'Metal',
  tooling: 'Tooling', arms: 'Arms', flax: 'Flax', linen: 'Linen', hemp: 'Hemp', cordage: 'Cordage',
  madder: 'Madder', dye: 'Dye', bloom: 'Bloom', attar: 'Attar', cores: 'Cores', instruments: 'Instruments',
}

export function goodWord(g: GoodId | 'frame' | 'grievance'): string {
  if (g === 'frame') return 'Frame'
  if (g === 'grievance') return 'Grievance'
  return GOOD_WORDS[g] ?? g
}

/** What a building line does when it makes nothing. */
export function lineRole(l: BuildingLine): string {
  switch (l) {
    case 'meeting': return 'gathers grievance'
    case 'press': return 'spreads grievance'
    case 'school': return 'teaches'
    case 'storage': return 'holds more'
    case 'stable': return 'breeds horses'
    case 'wharf': return 'builds hulls'
    case 'works': return 'defends'
    case 'agentOffice': return 'more Word'
    case 'consignment': return 'sells surplus'
    default: return ''
  }
}

/** Lines that take workers even though they make no good. */
const STAFFED_WITHOUT_OUTPUT: BuildingLine[] = ['meeting', 'press', 'school', 'agentOffice']

export function takesWorkers(l: BuildingLine): boolean {
  return !!C.buildings.lines[l].output || STAFFED_WITHOUT_OUTPUT.includes(l)
}

// ---- the ring -----------------------------------------------------------------------------------

export interface RingWorker { index: number; colonist: Colonist; good: TileGood; yield: number }

export interface RingCell {
  /** 0 to 8 in reading order; 4 is the settlement itself. */
  slot: number
  tile: number | null           // null when the ring runs off the edge of the map
  centre: boolean
  look: TileLook | null
  words: string
  offers: TileGood[]
  best: { good: TileGood; yield: number } | null
  worker: RingWorker | null
  available: boolean
  reason: string | null
}

/** The nine tiles a settlement works, in reading order, with everything the ring draws. */
export function ringCells(s: GameState, st: Settlement): RingCell[] {
  const w = s.world.width, h = s.world.height
  const cx = st.tile % w, cy = Math.floor(st.tile / w)
  const reach = workableTiles(s, st)
  const out: RingCell[] = []
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const slot = (dy + 1) * 3 + (dx + 1)
    const x = cx + dx, y = cy + dy
    if (x < 0 || y < 0 || x >= w || y >= h) {
      out.push({ slot, tile: null, centre: false, look: null, words: 'Off the map', offers: [], best: null, worker: null, available: false, reason: 'Beyond the edge of the map.' })
      continue
    }
    const tile = y * w + x
    const t = s.world.tiles[tile]
    const centre = tile === st.tile
    const look = tileLook(s, tile)
    const offers = tileOffers(t)
    let best: { good: TileGood; yield: number } | null = null
    for (const g of offers) {
      const v = tileYield(s, tile, g, null)
      if (v > 0 && (!best || v > best.yield)) best = { good: g, yield: v }
    }
    let worker: RingWorker | null = null
    st.colonists.forEach((c, i) => {
      if (c.job.kind === 'tile' && c.job.tile === tile) worker = { index: i, colonist: c, good: c.job.good, yield: tileYield(s, tile, c.job.good, c) }
    })
    let available = reach.includes(tile)
    let reason: string | null = null
    if (t.worked !== null && t.worked !== st.id) { available = false; reason = `Worked by ${s.settlements[t.worked]?.name ?? 'another settlement'}.` }
    else if (t.owner !== null && t.owner !== st.owner) { available = false; reason = `${s.charters[t.owner]?.name ?? 'Another charter'} holds this ground.` }
    else if (s.predecessors.some(p => p.territory.includes(tile))) { available = false; reason = 'This is predecessor ground.' }
    else if (!best) { available = false; reason = 'Nothing grows or is dug here.' }
    out.push({ slot, tile, centre, look, words: tileWords(look), offers, best, worker, available: centre ? false : available, reason: centre ? 'The settlement works its own ground for nothing.' : reason })
  }
  return out
}

/** What the settlement's own tile makes for nothing each turn: its food, and half its best other
 *  yield, rounded down, gold aside. Mirrors `produce` in src/sim/settlement.ts, which credits both;
 *  `previewProduction` counts only the food, so this is derived here rather than read from it, and
 *  the two must move together. */
export function centreYield(s: GameState, st: Settlement): { good: TileGood; yield: number }[] {
  const out: { good: TileGood; yield: number }[] = []
  const food = tileYield(s, st.tile, 'food', null)
  if (food > 0) out.push({ good: 'food', yield: food })
  let bestG: TileGood | null = null, bestV = 0
  for (const g of tileOffers(s.world.tiles[st.tile])) {
    if (g === 'food' || g === 'gold') continue
    const v = tileYield(s, st.tile, g, null)
    if (v > bestV) { bestV = v; bestG = g }
  }
  const half = Math.floor(bestV / 2)
  if (bestG && half > 0) out.push({ good: bestG, yield: half })
  return out
}

/** One tile of a ring that does not exist yet: what a settlement founded at `centre` would have to
 *  work. For the founding control, interaction brief section 8. */
export interface PreviewCell {
  slot: number
  tile: number | null
  centre: boolean
  look: TileLook | null
  words: string
  best: { good: TileGood; yield: number } | null
  /** Why this tile would yield nothing to the new settlement: someone else's, or barren. */
  reason: string | null
}

/** The nine tiles a settlement founded at `centre` would work, in reading order, with the best
 *  yield of each. Unexplored tiles are shown as unknown, because the player has not seen them. */
export function ringPreview(s: GameState, centre: number): PreviewCell[] {
  const w = s.world.width, h = s.world.height
  const cx = centre % w, cy = Math.floor(centre / w)
  const out: PreviewCell[] = []
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const slot = (dy + 1) * 3 + (dx + 1)
    const x = cx + dx, y = cy + dy
    if (x < 0 || y < 0 || x >= w || y >= h) { out.push({ slot, tile: null, centre: false, look: null, words: 'Off the map', best: null, reason: 'Beyond the edge of the map.' }); continue }
    const tile = y * w + x
    const t = s.world.tiles[tile]
    if (C.flags.fogOfWar && !t.explored) { out.push({ slot, tile, centre: tile === centre, look: null, words: 'Unexplored', best: null, reason: 'Not seen yet.' }); continue }
    const look = tileLook(s, tile)
    let best: { good: TileGood; yield: number } | null = null
    for (const g of tileOffers(t)) {
      const v = tileYield(s, tile, g, null)
      if (v > 0 && (!best || v > best.yield)) best = { good: g, yield: v }
    }
    let reason: string | null = null
    if (t.worked !== null) reason = `Worked by ${s.settlements[t.worked]?.name ?? 'another settlement'}.`
    else if (t.owner !== null && t.owner !== 0) reason = `${s.charters[t.owner]?.name ?? 'Another charter'} holds this ground.`
    else if (s.predecessors.some(p => p.territory.includes(tile))) reason = 'Predecessor ground.'
    else if (!best) reason = 'Nothing grows or is dug here.'
    out.push({ slot, tile, centre: tile === centre, look, words: tileWords(look), best, reason })
  }
  return out
}

// ---- buildings ----------------------------------------------------------------------------------

export interface BuildingSlot {
  line: BuildingLine
  tier: number
  name: string
  built: boolean
  /** How the line reads in one short phrase: "flax to linen", or what it does instead. */
  conversion: string
  workers: { index: number; colonist: Colonist }[]
  capacity: number
  output: number
  outputWord: string | null
  warning: string | null
  /** Set on a slot that is not built yet: what it would cost and what gates it. */
  option: BuildId | null
  cost: string | null
  gate: string | null
}

/** Per-line output for the coming turn. Mirrors previewProduction in the simulation, which returns
 *  totals per good rather than per line; the numbers are the same, split by the building making them. */
export function buildingOutputs(s: GameState, st: Settlement): Partial<Record<BuildingLine, number>> {
  const mod = outputModifier(s, st)
  const made = previewProduction(s, st)
  const out: Partial<Record<BuildingLine, number>> = {}
  for (const line of BUILDING_LINES) {
    const def = C.buildings.lines[line]
    if (!def.output || st.buildings[line] === 0) continue
    const tier = effectiveTier(st, line)
    let cap = 0
    for (const c of st.colonists) {
      if (c.job.kind === 'building' && c.job.line === line) cap += Math.max(0, workerOutput(c, line) + mod) * C.labour.tierMultiplier[tier]
    }
    let possible = Math.min(cap, st.stock[def.input!] + (made[def.input!] ?? 0))
    if (def.secondInput) possible = Math.min(possible, st.stock[def.secondInput] + (made[def.secondInput] ?? 0))
    out[line] = Math.max(0, possible)
  }
  return out
}

/** An imported machine whose age has overtaken its base risk is near failure. Both terms come from
 *  the constants, so this moves with them rather than carrying a threshold of its own. */
export function machineNearFailure(s: GameState, st: Settlement, line: BuildingLine): boolean {
  const m = st.imported[line]
  if (!m) return false
  if (m.starved > 0) return true
  const years = (s.turn - m.boughtTurn) / C.session.turnsPerYear
  return years * C.buildings.importedFailPerYear >= C.buildings.importedFailBase
}

/** Those who died as this turn began, as the dispatch has them: a loss with somebody's face to it. */
export function lostNow(s: GameState): DispatchEntry[] {
  return s.dispatch.filter(d => d.turn === s.turn && d.kind === 'loss' && d.face !== undefined)
}

/** What somebody works at, as the end of a sentence: "timber", "the linen shop", or nothing. */
export function workWords(st: Settlement, job: Colonist['job']): string {
  if (job.kind === 'tile') return GOOD_WORDS[job.good].toLowerCase()
  if (job.kind === 'building') return `the ${buildingName({ line: job.line, tier: Math.max(1, st.buildings[job.line]) as 1 | 2 | 3 }).toLowerCase()}`
  return ''
}

function conversionWords(line: BuildingLine): string {
  const def = C.buildings.lines[line]
  if (def.output && def.input) {
    const second = def.secondInput ? ` and ${GOOD_WORDS[def.secondInput].toLowerCase()}` : ''
    return `${GOOD_WORDS[def.input].toLowerCase()}${second} to ${def.output === 'frame' ? 'frame' : GOOD_WORDS[def.output].toLowerCase()}`
  }
  return lineRole(line)
}

/** Every building this settlement holds, then everything it could build, in one list. Slots fill the
 *  left flank top to bottom, then the right, then the overflow row. */
export function buildingSlots(s: GameState, st: Settlement): BuildingSlot[] {
  const outputs = buildingOutputs(s, st)
  // a building's warning mark is the problem the queue raises about it, word for word, so the street
  // and the queue never disagree (src/sim/problems.ts)
  const problems = settlementProblems(s, st)
  const slots: BuildingSlot[] = []
  for (const line of BUILDING_LINES) {
    const tier = st.buildings[line]
    if (tier === 0) continue
    const def = C.buildings.lines[line]
    const workers: { index: number; colonist: Colonist }[] = []
    st.colonists.forEach((c, i) => { if (c.job.kind === 'building' && c.job.line === line) workers.push({ index: i, colonist: c }) })
    const problem = problems.find(p => p.line === line)
    let warning: string | null = problem ? problem.title : null
    if (!warning && machineNearFailure(s, st, line)) warning = st.imported[line]!.starved > 0 ? 'The machine is starved of instruments.' : 'The machine is wearing out.'
    void def
    slots.push({
      line, tier, name: buildingName({ line, tier: tier as 1 | 2 | 3 }), built: true,
      conversion: conversionWords(line),
      workers, capacity: takesWorkers(line) ? C.labour.workersPerBuilding : 0,
      output: Math.round(outputs[line] ?? 0),
      outputWord: def.output ? (def.output === 'frame' ? 'frame' : GOOD_WORDS[def.output]) : null,
      warning, option: null, cost: null, gate: null,
    })
  }
  for (const b of buildable(s, st)) {
    const cost = C.buildings.costs[b.tier]!
    const start = canStart(st, b)
    slots.push({
      line: b.line, tier: b.tier, name: buildingName(b), built: false,
      conversion: conversionWords(b.line), workers: [], capacity: 0, output: 0, outputWord: null,
      warning: null, option: b,
      cost: b.imported ? `${C.buildings.importedMachineGold} gold` : `${cost.frame} frame${cost.tooling ? `, ${cost.tooling} tooling` : ''}`,
      gate: start.ok ? null : (start.reason ?? null),
    })
  }
  return slots
}

/** One card of the build order's catalogue: something that could be built, and what stops it now,
 *  if anything does. */
export interface CatalogueEntry { id: BuildId; gate: string | null }

/** Everything the build order offers, in the simulation's own order (`buildable`), and after it the
 *  next tier of each line that something nameable stops for now: the population a tier needs, a
 *  signatory who has not signed, horses for a stable, the gold for an imported machine. Mirrors the
 *  filters in `buildable` (src/sim/settlement.ts), which drops these without saying why; a refinery
 *  that onboarding has not shown yet stays hidden, and so does what can never be built here (a wharf
 *  inland), so the catalogue teaches nothing early. */
export function catalogue(s: GameState, st: Settlement): CatalogueEntry[] {
  const gold = s.charters[0].gold
  const out: CatalogueEntry[] = buildable(s, st).map(id => ({
    id, gate: id.imported && gold < C.buildings.importedMachineGold ? `Needs ${C.buildings.importedMachineGold} gold; the treasury holds ${Math.floor(gold)}.` : null,
  }))
  const offered = new Set(out.map(e => e.id.line))
  const sigs = s.charters[0].signatories
  for (const line of BUILDING_LINES) {
    if (offered.has(line)) continue
    const def = C.buildings.lines[line]
    const cur = st.buildings[line]
    if (cur >= def.tiers) continue
    if (st.buildQueue.some(b => b.line === line) || st.building?.id.line === line) continue
    const tier = (cur + 1) as 1 | 2 | 3
    if (line === 'wharf' && !isCoastalSettlement(s, st)) continue
    // a refinery onboarding has not shown yet is not shown here either
    if (def.input && def.output && def.output !== 'frame' && cur === 0) continue
    let gate: string | null = null
    if (st.colonists.length < C.buildings.popGate[tier]) gate = `Needs ${C.buildings.popGate[tier]} people here; ${st.colonists.length} now.`
    else if (line === 'consignment' && !sigs.includes(0)) gate = `Needs a signatory: ${signatoryList()[0].name}.`
    else if (line === 'press' && tier === 2 && !sigs.includes(9)) gate = `Needs a signatory: ${signatoryList()[9].name}.`
    else if (line === 'stable') gate = 'Needs horses here, or someone working a pasture.'
    if (gate) out.push({ id: { line, tier }, gate })
  }
  return out
}

// ---- who can work what --------------------------------------------------------------------------

export interface Candidate {
  index: number
  colonist: Colonist
  /** What they would make there, per turn. */
  amount: number
  /** Where they are now, in words. */
  now: string
  /** True when taking this place means the two of them trade places. */
  swap: boolean
}

/** Everyone in the settlement, best first, for a tile and a good. */
export function tileCandidates(s: GameState, st: Settlement, tile: number, good: TileGood): Candidate[] {
  const holder = st.colonists.findIndex(c => c.job.kind === 'tile' && c.job.tile === tile)
  const rows: Candidate[] = []
  st.colonists.forEach((c, i) => {
    if (i === holder) return
    rows.push({ index: i, colonist: c, amount: tileYield(s, tile, good, c), now: jobWords(s, st, c), swap: holder >= 0 && c.job.kind !== 'idle' })
  })
  rows.sort((a, b) => b.amount - a.amount || a.index - b.index)
  return rows
}

/** What one colonist makes in a building a turn, before its input runs short: their output at it,
 *  the settlement's modifier, and the tier's multiplier. Nought for a line that makes no good. */
export function makesIn(s: GameState, st: Settlement, c: Colonist, line: BuildingLine): number {
  if (!C.buildings.lines[line].output) return 0
  return Math.max(0, workerOutput(c, line) + outputModifier(s, st)) * C.labour.tierMultiplier[effectiveTier(st, line)]
}

/** Everyone in the settlement, best first, for a building line. */
export function buildingCandidates(s: GameState, st: Settlement, line: BuildingLine): Candidate[] {
  const inside = st.colonists.some(c => c.job.kind === 'building' && c.job.line === line)
  const full = buildingWorkers(st, line) >= C.labour.workersPerBuilding
  const rows: Candidate[] = []
  st.colonists.forEach((c, i) => {
    if (c.job.kind === 'building' && c.job.line === line) return
    rows.push({ index: i, colonist: c, amount: makesIn(s, st, c, line), now: jobWords(s, st, c), swap: full && inside && c.job.kind !== 'idle' })
  })
  // (anybody can teach, and a teacher makes nothing meanwhile: for the school whoever makes least now
  // comes first, where "best here first" put the only real carpenter at the top, DECISIONS.md 336)
  const costs = (c: Candidate) => { const j = c.colonist.job; return j.kind === 'idle' ? 0 : j.kind === 'building' ? makesIn(s, st, c.colonist, j.line) : tileYield(s, j.tile, j.good, c.colonist) }
  if (line === 'school') rows.sort((a, b) => costs(a) - costs(b) || a.index - b.index)
  else rows.sort((a, b) => b.amount - a.amount || a.index - b.index)
  return rows
}

/** Where one colonist would be useful: the ring cells that would yield and the slots with room. */
export function destinationsFor(s: GameState, st: Settlement, colonist: number): { tiles: Set<number>; lines: Set<BuildingLine> } {
  const c = st.colonists[colonist]
  const tiles = new Set<number>()
  const lines = new Set<BuildingLine>()
  if (!c) return { tiles, lines }
  for (const cell of ringCells(s, st)) {
    if (!cell.tile || !cell.available || !cell.best) continue
    // somewhere someone already works is not a free destination; a swap is offered by tapping it
    if (cell.worker) continue
    if (tileYield(s, cell.tile, cell.best.good, c) > 0) tiles.add(cell.tile)
  }
  for (const line of BUILDING_LINES) {
    if (st.buildings[line] === 0 || !takesWorkers(line)) continue
    if (c.job.kind === 'building' && c.job.line === line) continue
    if (buildingWorkers(st, line) >= C.labour.workersPerBuilding) continue
    lines.add(line)
  }
  return { tiles, lines }
}

export function jobWords(s: GameState, st: Settlement, c: Colonist): string {
  if (c.job.kind === 'idle') return 'idle'
  if (c.job.kind === 'tile') return `${GOOD_WORDS[c.job.good]} ${tileYield(s, c.job.tile, c.job.good, c)}`
  return buildingName({ line: c.job.line, tier: 1 })
}

export function standingWords(c: Colonist): string {
  if (c.standing !== 'master' || !c.speciality) return c.standing
  const sp = (GOOD_WORDS[c.speciality as GoodId] ?? buildingName({ line: c.speciality as BuildingLine, tier: 1 })).toLowerCase()
  return `master of ${sp}`
}

/** A colonist as the title of a sheet or a card. A standing that is a word for a person leads
 *  ("A debtor", "A master of timber"); the other two come after the word colonist, never before it as
 *  a title (`DECISIONS.md` 174 and 189): "A colonist under contract", "A colonist of free standing". */
export function personTitle(c: Colonist): string {
  if (c.standing === 'debtor' || c.standing === 'master') return `A ${standingWords(c)}`
  return c.standing === 'contracted' ? 'A colonist under contract' : 'A colonist of free standing'
}

/** How many chevrons a colonist's standing is drawn with: none for a debtor, one contracted, two
 *  free, three a master. */
/** What to call somebody in a list: their name, or their standing where they have none. */
export function personName(c: Colonist): string {
  return c.name ?? standingWords(c)
}

/** Their first name, for a tile too narrow for both. */
export function personShort(c: Colonist): string {
  return c.name ? c.name.split(' ')[0] : standingWords(c)
}

/** Their standing and what they did before, under their name: "debtor, was a weaver". */
export function personUnder(c: Colonist): string {
  return c.name ? `${standingWords(c)}${c.trade ? `, ${tradeWords(c)}` : ''}` : ''
}

export function standingLevel(c: Colonist): 0 | 1 | 2 | 3 {
  return c.standing === 'master' ? 3 : c.standing === 'free' ? 2 : c.standing === 'contracted' ? 1 : 0
}

/** One letter for the ring's worker mark. */
export function standingMark(c: Colonist): string {
  return c.standing === 'master' ? 'M' : c.standing === 'free' ? 'F' : c.standing === 'contracted' ? 'C' : 'D'
}

// ---- goods --------------------------------------------------------------------------------------

export interface GoodChip {
  good: GoodId
  stock: number
  capacity: number
  spoiling: boolean
  price: number | null
  made: number
  /** What the surplus rule does with it, in a word or two, and whether the rule is this good's own. */
  rule: string
  ownRule: boolean
}

/** What is stored against capacity, what is about to spoil, what it fetches. */
export function goodsStrip(s: GameState, st: Settlement): GoodChip[] {
  const cap = storageCapacity(st)
  const made = previewProduction(s, st)
  const out: GoodChip[] = []
  for (const g of GOODS) {
    const stock = st.stock[g]
    const m = made[g] ?? 0
    if (stock <= 0 && m <= 0) continue
    const r = surplusRuleFor(s, st, g)
    const traded = C.market.goods[g].traded
    const rule = g === 'food' ? '' : r.destination.kind === 'consign' ? (traded ? `consigned above ${r.threshold}` : '') : r.destination.kind === 'hold' ? 'held' : r.destination.kind === 'ship' ? `to ${s.settlements[r.destination.settlement]?.name ?? '?'} above ${r.threshold}` : r.destination.kind === 'offer' ? `offered to ${s.predecessors[r.destination.predecessor]?.name ?? '?'}` : ''
    out.push({
      good: g, stock, capacity: cap,
      spoiling: g !== 'food' && stock > cap,
      price: traded ? sellPrice(s, g) : null,
      made: m,
      rule, ownRule: r.own,
    })
  }
  out.sort((a, b) => (b.spoiling ? 1 : 0) - (a.spoiling ? 1 : 0) || b.stock - a.stock)
  return out
}

/** The least surplus a send or an offer moves: the literal 10 in `shipSurplus` (src/sim/orders.ts)
 *  and in `offerSurplus` (src/sim/predecessors.ts), mirrored here; TUNING.md lists both among the
 *  literals that should be constants. */
const SURPLUS_SHIPMENT_MIN = 10

/** The stock at which a good's surplus rule next acts at this settlement, selling, sending or
 *  offering: the tick on its fullness bar (art direction brief section 11a, rule 2). Null where no
 *  rule acts on it: a hold, a good the Company does not take, the capability goods a settlement-wide
 *  rule keeps (tooling, arms, instruments), a settlement that cannot consign. Mirrors the turn: the
 *  market system's consignment, which keeps twice the threshold of a building's input and of horses
 *  and sells a lot at a time, or what is above the threshold short of a lot once the store is full;
 *  and the orders' sending and the predecessors' offering, which move anything above the threshold
 *  once it is worth a shipment. The three must move together. */
export function ruleStarts(s: GameState, st: Settlement, g: GoodId): number | null {
  if (g === 'food') return null
  const rule = surplusRuleFor(s, st, g)
  const cap = storageCapacity(st)
  const office = st.buildings.consignment > 0
  const starts: number[] = []
  const p = C.market.goods[g]
  const consigns = rule.destination.kind === 'consign' || (office && !rule.own && rule.destination.kind !== 'hold')
  if (p.traded && consigns && (office || (canConsign(s, st).ok && !s.company.embargoed.includes(g))) && g !== 'tooling' && g !== 'arms' && g !== 'instruments') {
    const threshold = office ? Math.min(rule.threshold, C.market.consignmentOfficeThreshold) : rule.threshold
    const input = BUILDING_LINES.some(l => st.buildings[l] > 0 && (C.buildings.lines[l].input === g || C.buildings.lines[l].secondInput === g))
    const keep = input || g === 'horses' ? threshold * 2 : threshold
    if (keep + C.market.standingLot <= cap) starts.push(keep + C.market.standingLot)
    else if (keep + C.market.fullStoreMinSale <= cap) starts.push(cap)
  }
  if (rule.destination.kind === 'ship' && (rule.own || !['tooling', 'arms', 'horses', 'instruments'].includes(g))) {
    const to = s.settlements[rule.destination.settlement]
    if (to && to.owner === 0) starts.push(rule.threshold + SURPLUS_SHIPMENT_MIN)
  }
  if (rule.destination.kind === 'offer' && p.predecessor && s.predecessors[rule.destination.predecessor]) starts.push(rule.threshold + SURPLUS_SHIPMENT_MIN)
  return starts.length ? Math.min(...starts) : null
}

/** One good on the settlement screen's shelf: what is held, what the store holds, what this turn
 *  will add or take away, and how full that leaves it. */
export interface GoodFill {
  good: GoodId
  /** What is held. For food, the bank: what is put by toward the next colonist. */
  stock: number
  /** What the store holds before the rest spoils; for food, what the bank holds before it becomes
   *  a colonist, which is the granary threshold. */
  capacity: number
  /** What this turn adds or takes away: what is made, less what the buildings work up and, for food,
   *  what is eaten. */
  change: number
  /** How full, nought to one. */
  fill: number
  /** Plain when there is room; warm as it nears capacity; spoils when it is over and the excess will
   *  be lost at the end of the turn; short when food will run out this turn. */
  state: 'plain' | 'warm' | 'spoils' | 'short'
  /** Where the surplus rule starts to sell, as a share of the capacity, or null (`ruleStarts`). */
  tick: number | null
}

/** Every good the settlement holds or touches this turn, food first, then in the order of the goods.
 *  The change mirrors the turn: production as `previewProduction` has it, the half of its best yield
 *  the settlement's own ground gives (`centreYield`), and each building's input used one for one. */
export function goodsShelf(s: GameState, st: Settlement, warmAt: number): GoodFill[] {
  const cap = storageCapacity(st)
  const made = previewProduction(s, st)
  const outputs = buildingOutputs(s, st)
  const used: Partial<Record<GoodId, number>> = {}
  for (const line of BUILDING_LINES) {
    const def = C.buildings.lines[line]
    const amount = outputs[line] ?? 0
    if (!def.input || amount <= 0) continue
    used[def.input] = (used[def.input] ?? 0) + amount
    if (def.secondInput) used[def.secondInput] = (used[def.secondInput] ?? 0) + amount
  }
  const free: Partial<Record<GoodId, number>> = {}
  for (const y of centreYield(s, st)) if (y.good !== 'food') free[y.good] = (free[y.good] ?? 0) + y.yield
  // what spoils is what the spoilage card says will spoil: after this turn's making, using and selling
  const spoils = spoilsThisTurn(s, st)
  const out: GoodFill[] = []
  for (const g of GOODS) {
    if (g === 'food') {
      const stock = st.foodStore, capacity = C.labour.granaryThreshold
      const change = foodFlow(s, st)
      out.push({ good: g, stock, capacity, change, fill: Math.max(0, Math.min(1, stock / capacity)), state: stock + change < 0 ? 'short' : 'plain', tick: null })
      continue
    }
    const stock = st.stock[g]
    const change = (made[g] ?? 0) + (free[g] ?? 0) - (used[g] ?? 0)
    if (stock <= 0 && change === 0) continue
    const state = stock > cap || (spoils[g] ?? 0) > 0 ? 'spoils' : Math.max(stock, stock + change) >= warmAt * cap ? 'warm' : 'plain'
    const starts = ruleStarts(s, st, g)
    out.push({ good: g, stock, capacity: cap, change, fill: Math.max(0, Math.min(1, stock / cap)), state, tick: starts === null ? null : Math.min(1, starts / cap) })
  }
  return out
}

export function consignable(s: GameState, st: Settlement): { ok: boolean; reason?: string } {
  return canConsign(s, st)
}

/** The player's own settlements in id order, for the header's previous and next. */
export function ownSettlements(s: GameState): Settlement[] {
  return s.settlements.filter(x => x.owner === 0)
}

export type { PrimeId }
