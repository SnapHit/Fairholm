// Colonists, jobs, education and standing. Colonists and labour brief. Word accrues from consigned
// value (remaining systems proposal section 7) and is credited here when payments land.

import { C, difficultyOf } from './constants'
import type { GameState, Settlement, Colonist, Tile, TileGood, BuildingLine, Standing, TurnContext, Speciality, GoodId } from './state'
import { pulledBack } from './ledger'
import type { System } from './turn'
import { neighbours8 } from './worldgen'
import { isBlockaded } from './military'
import { isCoastalSettlement } from './settlement'
import { namePerson, tradeHelps, nameOf, firstName, TRADES } from './people'

/** The tiles a settlement's people work: the eight around its own, which is worked free and never by
 *  a colonist (DECISIONS.md 9 and 200). Art brief section 3. */
export function workableTiles(s: GameState, st: Settlement): number[] {
  const tiles = neighbours8(s.world.width, s.world.height, st.tile)
  // ground the player agreed to leave alone when a rival asked is not worked until the time is up
  // (a demand to pull back, src/sim/word.ts)
  return st.owner === 0 && s.diplomacy?.parties ? tiles.filter(t => !pulledBack(s, t)) : tiles
}

/** Does a tile yield this good at all, ignoring who works it? */
export function tileOffers(t: Tile): TileGood[] {
  const out: TileGood[] = []
  const base = C.terrain.yields[t.terrain]
  if (t.forest) {
    out.push('timber')
    if (base.food) out.push('food')
  } else {
    for (const g of Object.keys(base) as TileGood[]) out.push(g)
  }
  if (t.prime === 'seam' && t.goldReserve > 0) out.push('gold')
  if (t.workings && !out.includes('ore')) out.push('ore')
  return out
}

/** Yield of one tile for one good, with all modifiers. A master of the good doubles it, and somebody
 *  whose trade it was makes one more (decision 315). */
export function tileYield(s: GameState, tileIdx: number, good: TileGood, worker: Colonist | null): number {
  const t = s.world.tiles[tileIdx]
  const base = C.terrain.yields[t.terrain]
  let v = 0
  if (good === 'timber') {
    if (!t.forest) return 0
    v = C.terrain.forestTimber[t.forest]
  } else if (good === 'gold') {
    if (t.prime !== 'seam' || t.goldReserve <= 0) return 0
    v = C.terrain.goldYield
  } else {
    v = base[good] ?? 0
    if (t.forest && good === 'food') v = Math.min(v, C.terrain.forestFoodCap)
    if (t.forest && good !== 'food') return 0
    if (good === 'ore' && t.workings) v += C.terrain.workingsOre
  }
  if (v <= 0) return 0
  // primes
  if (t.prime && t.prime !== 'seam') {
    const p = C.terrain.primes[t.prime]
    if (p.good === good) v = p.kind === 'multiply' ? v * C.terrain.primeMultiply : v + C.terrain.primeFlat
  }
  // rivers and improvement, which apply to the primary (first listed) yield of the terrain
  const primary = t.forest ? 'timber' : (Object.keys(base)[0] as TileGood)
  if (good === primary || (t.forest && good === 'timber')) {
    if (t.river === 1) v += C.terrain.minorRiverBonus
    if (t.river === 2) v += C.terrain.majorRiverBonus
    if (t.improved && !t.forest) v += C.terrain.ploughBonus
  }
  if (worker && worker.standing === 'master' && worker.speciality === good) v *= C.terrain.masterMultiply
  if (worker && good !== 'gold' && tradeHelps(worker, good)) v += C.people.tradeBonus
  return Math.floor(v)
}

/** Output of one building worker per turn, before tier multiplier. */
export function workerOutput(worker: Colonist, line: BuildingLine): number {
  const base = C.labour.baseBuildingOutput
  // what they did before adds one, whatever their standing (decision 315)
  const trade = tradeHelps(worker, line) ? C.people.tradeBonus : 0
  if (worker.standing === 'master') return (worker.speciality === line ? base * C.labour.masterMultiplier : base) + trade
  return Math.max(0, base - C.labour.standingPenalty[worker.standing]) + trade
}

export function clerksRequired(pop: number): number {
  if (pop < C.labour.clerkFirstAt) return 0
  return 1 + Math.floor((pop - C.labour.clerkFirstAt) / C.labour.clerkEvery)
}

export function population(st: Settlement): number {
  return st.colonists.length
}

export function nextStanding(st: Standing): Standing | null {
  const i = ['debtor', 'contracted', 'free', 'master'].indexOf(st)
  return i < 3 ? (['contracted', 'free', 'master'][i] as Standing) : null
}

export function passageCost(s: GameState): number {
  const ch = s.charters[0]
  let cost = C.labour.firstPassageWord + ch.passages * C.labour.passageWordStep
  if (ch.signatories.includes(11)) cost = Math.round(cost * C.grievance.signatoryPassageDiscount)
  return cost
}

export function goldPassageCost(s: GameState): number {
  const ch = s.charters[0]
  // (those woken in the ship are passages the Company has carried, and Word is dearer for them, but
  // the price in gold begins where it always did: the purse buys its first passage at the base, 320)
  let cost = C.labour.goldPassageBase + Math.max(0, ch.passages - (s.ship?.woken ?? 0)) * C.labour.goldPassageStep
  if (ch.signatories.includes(11)) cost = Math.round(cost * C.grievance.signatoryPassageDiscount)
  return cost
}

/** Where an arriving colonist comes ashore: the Landing, the player's first settlement, while it
 *  stands and is on the coast; else the nearest coastal settlement of the player's to it. Freight
 *  landers come down offshore of any coastal settlement, setting brief section 7. */
export function landingSettlement(s: GameState): Settlement | null {
  const landing = s.charters[0].landing
  const own = s.settlements.filter(st => st.owner === 0)
  if (!own.length) return null
  const at = own.find(st => st.tile === landing)
  if (at && isCoastalSettlement(s, at)) return at
  const w = s.world.width
  const d = (a: number, b: number) => Math.max(Math.abs(a % w - b % w), Math.abs(Math.floor(a / w) - Math.floor(b / w)))
  const coastal = own.filter(st => isCoastalSettlement(s, st))
  return (coastal.length ? coastal : own).slice().sort((a, b) => d(a.tile, landing) - d(b.tile, landing))[0]
}

/** Everybody is made here, whoever they are and however they come: down in the lander, woken in
 *  the ship, by passage, by coming of age, by joining from the Crew or a rival, or out of a cold
 *  camp. So everybody has a name, a face and a trade (src/sim/people.ts, 315). `young` is a child
 *  of the place come of age: a young face, and no trade. */
export function makeColonist(s: GameState, standing: Standing, speciality: Speciality | null = null, opts: { young?: boolean } = {}): Colonist {
  const c: Colonist = { id: s.nextId++, standing, speciality, job: { kind: 'idle' }, arrived: s.turn }
  return C.flags.people ? namePerson(s, c, opts) : c
}

/** What somebody's trade would add at a settlement as it stands, in a few words for the choice of
 *  who to wake and the line that says they came: "one more flax a turn", or why it is nothing yet.
 *  `good` is what there would be more of, where there would be. */
export function addsHere(s: GameState, st: Settlement, c: Colonist): { words: string; good: GoodId | 'frame' | null } {
  if (!c.trade || !C.flags.people) return { words: 'no trade', good: null }
  const trade = TRADES[c.trade]
  for (const work of trade.works) {
    const def = (C.buildings.lines as Record<string, { output: GoodId | 'frame' | null } | undefined>)[work]
    if (def) {
      if (st.buildings[work as BuildingLine] > 0 && def.output) return { words: `one more ${def.output} a turn here`, good: def.output }
      continue
    }
    const good = work as TileGood
    if (workableTiles(s, st).some(t => tileYield(s, t, good, null) > 0 && (s.world.tiles[t].worked === null || s.world.tiles[t].worked === st.id))) return { words: `one more ${good === 'horses' ? 'horse' : good} a turn here`, good }
  }
  const first = trade.works[0]
  const line = (C.buildings.lines as Record<string, { names: [string, string, string] } | undefined>)[first]
  return { words: line ? `nothing here yet (no ${line.names[0].toLowerCase()})` : `nothing here yet (no ${trade.makes} on this ground)`, good: null }
}

/** Somebody's name and what they did before, as one sentence for the dispatch: "Tilda Marsh was a
 *  weaver: one more linen a turn." Empty where they have no trade. */
export function tradeLine(s: GameState, st: Settlement, c: Colonist): string {
  if (!c.trade || !C.flags.people) return ''
  return ` ${firstName(c)} was ${TRADES[c.trade].was}: ${addsHere(s, st, c).words}.`
}

/** Credit Word for consigned value. Called by the market when a consignment is made. */
export function wordForValue(s: GameState, value: number): number {
  const d = difficultyOf(s.settings.difficulty)
  let word = value / d.wordPerValue
  const hasAgentOffice = s.settlements.some(st => st.owner === 0 && st.buildings.agentOffice > 0)
  if (hasAgentOffice) word *= C.labour.agentOfficeWord
  return word
}

/** Pick a job for a new arrival based on the settlement's purpose and what is free. */
export function defaultJob(s: GameState, st: Settlement, who?: Colonist): Colonist['job'] {
  const purpose = st.orders.purpose
  const tiles = workableTiles(s, st)
  const free = tiles.filter(t => {
    const tile = s.world.tiles[t]
    if (tile.worked !== null && tile.worked !== st.id) return false
    return !st.colonists.some(c => c.job.kind === 'tile' && c.job.tile === t)
  })
  const want = (good: TileGood) => {
    let best = -1, bestV = 0
    for (const t of free) {
      const v = tileYield(s, t, good, null)
      if (v > bestV) { bestV = v; best = t }
    }
    return best >= 0 ? { kind: 'tile' as const, tile: best, good } : null
  }
  // a settlement keeps itself fed first
  const fed = foodBalance(s, st)
  if (fed < C.labour.eats) { const j = want('food'); if (j) return j }
  // then their own trade, where there is the work for it here: ground that grows what they grew, or
  // the workshop they worked in with a place free and something to work (decision 315)
  if (who?.trade && C.flags.people) for (const work of TRADES[who.trade].works) {
    const def = (C.buildings.lines as Record<string, { input: GoodId | null } | undefined>)[work]
    if (!def) { if (work === 'food' && fed >= C.labour.eats * C.people.fedEnough) continue; const j = want(work as TileGood); if (j) return j; continue }
    const line = work as BuildingLine
    if (st.buildings[line] === 0 || buildingWorkers(st, line) >= C.labour.workersPerBuilding || !def.input || st.stock[def.input] < C.labour.baseBuildingOutput) continue
    if (line === 'carpenter' && !st.building && !st.buildQueue.length) continue
    return { kind: 'building', line }
  }
  // then, while something is being built: someone in the carpenter's shop whenever it stands empty
  // with timber to work, and someone in the forest while there is not timber enough for the frame
  // still to make. The shop was staffed only while timber was short until 21 November 2026, so a
  // settlement with timber to spare sold it and built nothing (DECISIONS.md 192)
  const need = st.building && !st.building.id.imported ? (C.buildings.costs[st.building.id.tier]?.frame ?? 0) - st.building.frame - st.frame : st.buildQueue.length ? (C.buildings.costs[st.buildQueue[0].tier]?.frame ?? 0) - st.frame : 0
  if (need > 0 && st.buildings.carpenter > 0) {
    if (buildingWorkers(st, 'carpenter') === 0 && st.stock.timber >= C.labour.baseBuildingOutput) return { kind: 'building', line: 'carpenter' }
    if (st.stock.timber < need && !st.colonists.some(c => c.job.kind === 'tile' && c.job.good === 'timber')) { const j = want('timber'); if (j) return j }
  }
  if (purpose !== 'ask' && purpose !== 'industry' && purpose !== 'civic') { const j = want(purpose); if (j) return j }
  if (purpose === 'industry') {
    for (const line of ['carpenter', 'smelter', 'toolworks', 'armoury', 'linenWorks', 'ropeWorks', 'dyeWorks', 'still', 'finishing'] as BuildingLine[]) {
      if (st.buildings[line] > 0 && buildingWorkers(st, line) < C.labour.workersPerBuilding && st.stock[C.buildings.lines[line].input!] > 0) return { kind: 'building', line }
    }
  }
  if (purpose === 'civic' && st.buildings.meeting > 0 && buildingWorkers(st, 'meeting') < C.labour.workersPerBuilding) return { kind: 'building', line: 'meeting' }
  for (const g of ['food', 'timber', 'ore', 'flax', 'hemp', 'madder', 'bloom', 'horses'] as TileGood[]) { const j = want(g); if (j) return j }
  // with no ground left to work, a building with room and something held to work in it, the one
  // with the most held first. Until 21 November 2026 a settlement whose tiles were all worked left
  // its newcomers idle beside an empty linen shop while its flax spoiled, and the idle card's Put
  // them to work put nobody to work (DECISIONS.md 194)
  return roomInAWorkshop(st, need) ?? { kind: 'idle' }
}

/** Somebody who has just come takes their place among the people here, at the work they were said to be
 *  of use at (decision 349). It is the first work `defaultJob` finds them, but that where the workshop of
 *  their own trade is full they take the place of whoever makes least in it, if they would make more, and
 *  whoever that was goes where the newcomer would have gone. Two testers each woke a joiner for "one more
 *  frame a turn here"; the shop had both its hands already, he was sent to cut timber, and the frame a
 *  turn stayed where it was. "Cheated?" one of them wrote. Answers with what is said of whoever gave
 *  up their place, for the line that says the newcomer came, or nothing. */
export function settleIn(s: GameState, st: Settlement, c: Colonist): string {
  let said = ''
  c.job = defaultJob(s, st, c)
  if (c.trade && C.flags.people) for (const work of TRADES[c.trade].works) {
    const line = (C.buildings.lines as Record<string, unknown>)[work] ? work as BuildingLine : null
    // on the land there is always a tile for them, or there is none for anybody
    if (!line) { if (c.job.kind === 'tile' && c.job.good === work) break; continue }
    if (c.job.kind === 'building' && c.job.line === line) break
    const def = C.buildings.lines[line]
    if (st.buildings[line] === 0 || !def.input || st.stock[def.input] < C.labour.baseBuildingOutput) continue
    const hands = st.colonists.filter(o => o.job.kind === 'building' && o.job.line === line && !tradeHelps(o, line))
    // (with a place free there and somebody wanted on food first, food comes first)
    if (buildingWorkers(st, line) < C.labour.workersPerBuilding) break
    if (!hands.length) continue
    const least = hands.sort((a, b) => workerOutput(a, line) - workerOutput(b, line))[0]
    if (workerOutput(least, line) >= workerOutput(c, line)) continue
    const freed = c.job
    c.job = least.job
    least.job = freed
    said = ` ${firstName(least)} makes room for ${firstName(c)} and ${freed.kind === 'tile' ? `goes to work on ${freed.good}` : freed.kind === 'building' ? `goes to the ${C.buildings.lines[freed.line].names[Math.max(0, st.buildings[freed.line] - 1)].toLowerCase()}` : 'waits for other work'}.`
    break
  }
  st.colonists.push(c)
  return said
}

/** The workshops a newcomer can be put in, in the order the industry purpose fills them. */
const WORKSHOPS: BuildingLine[] = ['carpenter', 'smelter', 'toolworks', 'armoury', 'linenWorks', 'ropeWorks', 'dyeWorks', 'still', 'finishing']

/** A workshop with a place free and at least a turn's work held for it, the most held first. The
 *  carpenter's shop only while something wants frame. Null when there is none. */
function roomInAWorkshop(st: Settlement, frameNeed: number): Colonist['job'] | null {
  let best: BuildingLine | null = null, most = 0
  for (const line of WORKSHOPS) {
    const def = C.buildings.lines[line]
    if (!def.input || st.buildings[line] === 0 || buildingWorkers(st, line) >= C.labour.workersPerBuilding) continue
    if (line === 'carpenter' && frameNeed <= 0) continue
    if (def.secondInput && st.stock[def.secondInput] <= 0) continue
    const held = st.stock[def.input]
    if (held >= C.labour.baseBuildingOutput && held > most) { most = held; best = line }
  }
  return best ? { kind: 'building', line: best } : null
}

export function buildingWorkers(st: Settlement, line: BuildingLine): number {
  let n = 0
  for (const c of st.colonists) if (c.job.kind === 'building' && c.job.line === line) n++
  return n
}

/** Food produced minus food eaten this turn, at current assignments. */
export function foodBalance(s: GameState, st: Settlement): number {
  let food = 0
  for (const c of st.colonists) if (c.job.kind === 'tile' && c.job.good === 'food') food += tileYield(s, c.job.tile, 'food', c)
  // the settlement's own tile is worked for free for food
  food += tileYield(s, st.tile, 'food', null)
  return food - st.colonists.length * C.labour.eats
}

/** Word and passage, turn loop step 8. */
export const labourSystem: System = {
  id: 'labour',
  enabled: c => c.flags.labour,
  resolve(s: GameState, ctx: TurnContext) {
    const ch = s.charters[0]
    // payments in transit land here; gold and word are credited
    const due = s.company.payments.filter(p => p.due <= s.turn)
    if (due.length) {
      let gold = 0, word = 0
      for (const p of due) { gold += p.gold; word += p.word }
      // what the Company is still owed of its cut of a conquest comes out of what it pays first
      const owed = Math.min(gold, s.diplomacy?.owed ?? 0)
      if (owed > 0 && s.diplomacy) {
        s.diplomacy.owed -= owed
        gold -= owed
        ctx.log({ kind: 'company', party: 'company', text: `The Company kept ${Math.round(owed)} gold of your payment against its cut of what you took.`, why: 'Its cut of a conquest is charged against the next payment when the purse is short.' })
      }
      ch.gold += gold
      ch.word += word
      s.company.payments = s.company.payments.filter(p => p.due > s.turn)
      const hold = due.every(p => p.hold)
      const cut = Math.round(due.reduce((n, p) => n + (p.cut ?? 0), 0))
      // what it is all for, said once, the first time the Company takes its cut (decision 314)
      const first = C.flags.ship && cut > 0 && !ch.explained['owed']
      if (first) ch.explained['owed'] = true
      if (gold > 0) ctx.log({ kind: 'company', text: `${hold ? `The ship paid ${Math.round(gold)} gold for what you sent up.` : `Payment landed: ${Math.round(gold)} gold for consigned freight.`}${first ? ` The Company kept ${cut} of it: you owe it for your passage here, and the game is to grow strong enough, one day, to stop paying.` : ''}`, why: hold ? 'What goes up to the ship while it is overhead is paid at the end of the turn. After it leaves, freight is paid when it has crossed.' : 'Consignments are paid when the crossing completes.' })
    }
    // immigration
    // passages stop for good once the charter is torn up and won, and while the settlement they
    // would come ashore at is blockaded
    const won = s.declaration?.declared && s.declaration.won
    let guard = 0
    while (!won && ch.word >= passageCost(s) && guard++ < 3) {
      const dest = landingSettlement(s)
      if (!dest || isBlockaded(s, dest)) break
      ch.word -= passageCost(s)
      ch.passages++
      const col = makeColonist(s, 'debtor')
      const room = settleIn(s, dest, col)
      ctx.log({ kind: 'growth', text: `${C.flags.people ? nameOf(col) : 'A settler'} took passage and came ashore at ${dest.name}.${tradeLine(s, dest, col)}${room}`, why: 'Word of the colony travelled home with the freight.', settlement: dest.id, face: col.face })
    }
    // education
    for (const st of s.settlements) {
      if (st.owner !== 0 || !st.education) continue
      const teacher = st.colonists.find(c => c.job.kind === 'building' && c.job.line === 'school')
      if (!teacher) continue
      st.education.turnsLeft--
      if (st.education.turnsLeft > 0) continue
      const student = st.colonists.find(c => c.id === st.education!.colonist)
      st.education = null
      if (!student) continue
      const up = nextStanding(student.standing)
      if (!up) continue
      if (up === 'master') {
        if (teacher.standing !== 'master' || !teacher.speciality) continue
        if (C.labour.predecessorSkills.includes(teacher.speciality as TileGood) === false) {
          student.standing = 'master'
          student.speciality = teacher.speciality
        } else continue
      } else {
        student.standing = up
      }
      ctx.log({ kind: 'growth', text: `${st.name}: ${C.flags.people ? nameOf(student) : 'a colonist'} completed schooling and now stands ${student.standing}.`, settlement: st.id, face: student.face })
    }
  },
  queueItems: () => [],
}
