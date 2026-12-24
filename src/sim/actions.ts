// Every mutation is an action. Nothing writes to state except applyAction. This buys undo, the
// dispatch log and determinism in one move, and makes the read-only rule for /ui and /render
// enforceable. Build specification section 3.
//
// A game begins at sea: the lander is a unit, and the first settlement is founded from it with the
// `found` action, which a colonist uses afterwards to found the next. There is no landing action
// and no offered site.

import { C, SCHEMA_VERSION, WORLDGEN_VERSION, difficultyOf } from './constants'
import type { PartyId, Deal, WarAim } from './state'
import type { GameState, Settings, Job, BuildId, GoodId, UnitOrder, Charter, SignatoryCategory, Difficulty, Pace, LandKind, HullKind, Purpose, SurplusDestination, GrowthRule, MapSize, LandShape, Unit, TurnContext, GoodRule } from './state'
import { GOODS, emptyStock } from './state'
import { seedRng, playRng, randomSeed, fork, next } from './rng'
import { homeInReach } from './autopilot'
import { generateWorld, worldToState, describeSite, type World } from './worldgen'
import { foundSettlement, foundingProblem, buildable, canStart, completeBuilding, syncWorkedTiles, isCoastalSettlement, storageCapacity, ordersWords, passageSettlement } from './settlement'
import { consign, buyFromCompany, answerDemand, canConsign, buyPrice } from './market'
import { makeColonist, defaultJob, settleIn, workableTiles, tileYield, buildingWorkers, goldPassageCost, landingSettlement, tileOffers } from './labour'
import { initMarket } from './market'
import { runTurn, makeContext, pushDispatch } from './turn'
import { SYSTEMS } from './systems'
import { shipRuleState, sendFood, comeHome } from './orders'
import { deriveQueue, noteUnresolved } from './queue'
import { findPath, advance, makeUnit, equipCost, cargoCapacity, isHull, isAfloat, maxMoves } from './units'
import { neighbours8, isLand } from './worldgen'
import { declareIndependence } from './fleet'
import { attackWith } from './military'
import { reveal } from './fog'
import { offerToPredecessor, learnFromPredecessor, stationAgent, scoutPredecessor, purchasePrice } from './predecessors'
import { buildHull, raidTarget } from './naval'
import { signatoryList } from './grievance'
import { emptyDiplomacy, inForce, breakAgreement, charterParty, lineCrossedAt, priceFloor } from './ledger'
import { noteContact, giveGift, askStory, standing, type Gift } from './diplomacy'
import { crewOn, demandTribute, takeGuide, takeProtection, crewPurchase } from './crew'
import { crewParty } from './ledger'
import { answerMeeting } from './meetings'
import { strike, endAgreement, makeGood, attackedParty } from './table'
import { answerWord } from './word'
import { noteCapture } from './between'
import { mark } from './ledger'
import { declareWar, nameAim, takeSurrender } from './conquest'
import { chooseFall, warOn, type FallChoice } from './war'
import { noteGoals } from './guide'
import { raiseShip, wake } from './ship'
import { nameOf } from './people'
import { tradeLine } from './labour'
import { noteFinds, answerFind, busyUntil } from './finds'

export type Action =
  /** `hand` when the player put them there themselves, not a card: a card's fix leaves them there while
   *  anybody else can be spared (decision 351). */
  | { t: 'assignWorker'; settlement: number; colonist: number; job: Job; hand?: true }
  /** Two colonists of one settlement trade jobs, as one action: how a full workshop gets a better
   *  hand without a third place (a problem's fix, src/sim/problems.ts, DECISIONS.md 194). */
  | { t: 'swapWorkers'; settlement: number; a: number; b: number }
  /** Everyone idle put to the work a new arrival would be given; with `only`, just those people,
   *  by their place in the settlement's list, whatever they do now (a problem's fix, src/sim/problems.ts). */
  | { t: 'autoAssign'; settlement: number; only?: number[] }
  | { t: 'setBuildOrder'; settlement: number; queue: BuildId[] }
  | { t: 'setStandingOrder'; settlement: number; rule: 'purpose' | 'surplus' | 'growth'; value: unknown }
  /** A surplus rule for one good at one settlement, or at every settlement of the player's when
   *  `settlement` is -1; null clears it and the settlement's rule applies again. */
  | { t: 'setGoodRule'; settlement: number; good: GoodId; rule: GoodRule | null }
  | { t: 'reviewOrders'; settlement: number; hold?: true }
  | { t: 'renameSettlement'; settlement: number; name: string }
  | { t: 'consign'; settlement: number; good: GoodId; amount: number }
  | { t: 'buy'; settlement: number; good: GoodId; amount: number }
  | { t: 'buyImported'; settlement: number; line: BuildId['line'] }
  /** `who` is one of those who have put their names down (src/sim/ship.ts); without it, whoever comes. */
  | { t: 'buyPassage'; who?: number }
  /** Wake one of those asleep aboard the ship, by their number: they come down next turn. */
  | { t: 'wake'; sleeper: number }
  | { t: 'educate'; settlement: number; colonist: number }
  /** With `order`, the new unit starts under it: a colonist sent out to look for ground (decision 195). */
  | { t: 'equip'; settlement: number; colonist: number; as: LandKind; order?: UnitOrder }
  | { t: 'disband'; unit: number }
  | { t: 'moveUnit'; unit: number; path: number[] }
  | { t: 'setUnitOrder'; unit: number; order: UnitOrder | null }
  /** A colonist founds where it stands; the lander founds on the shore tile beside it. */
  | { t: 'found'; unit: number; tile?: number; name?: string }
  /** One of the lander's passengers steps ashore onto a land tile beside it, to scout on foot: the
   *  one at `aboard` in the lander's list, or the last aboard when none is named. */
  | { t: 'disembark'; unit: number; tile: number; aboard?: number }
  /** A colonist beside the lander climbs back aboard. */
  | { t: 'embark'; unit: number; lander: number }
  | { t: 'attack'; unit: number; tile: number }
  | { t: 'load'; unit: number; good: GoodId; amount: number }
  | { t: 'unload'; unit: number; good: GoodId; amount: number }
  | { t: 'improve'; unit: number; task: 'road' | 'clear' | 'plough' }
  | { t: 'buildHull'; settlement: number; hull: HullKind }
  /** Offer a good to a people beside the unit; `want` asks for a good of theirs in kind, the rest in gold. */
  | { t: 'offer'; unit: number; predecessor: number; good: GoodId; amount: number; haggle: boolean; want?: GoodId }
  | { t: 'learn'; unit: number; predecessor: number }
  | { t: 'stationAgent'; unit: number; predecessor: number }
  /** Answer the Company's demand: accept or refuse, or one of the assessor's counter-offers, part
   *  paid in goods (an acceptance of half the rise) or time bought (which leaves it open). */
  | { t: 'answerDemand'; accept: boolean; counter?: 'goods' | 'time' }
  | { t: 'setSignatoryTarget'; category: SignatoryCategory }
  | { t: 'declare' }
  | { t: 'lowerDifficulty'; difficulty: Difficulty }
  | { t: 'setIntent'; text: string }
  | { t: 'setPace'; pace: Pace }
  | { t: 'setAutoTurns'; on: boolean }
  | { t: 'setAudio'; audio: Partial<Settings['audio']> }
  | { t: 'setSound'; sound: Partial<NonNullable<Settings['sound']>> }
  | { t: 'markExplained'; key: string }
  | { t: 'dismiss'; key: string }
  | { t: 'leaveStall'; settlement: number }
  /** Call off the building under way: what has gone into it goes back to the store (decision 336). */
  | { t: 'stopBuilding'; settlement: number }
  /** Have another of the player's settlements make the frame for what is going up here and carry it over
   *  (decision 338): for `build`, begun by this, or what is under way or first in the build order.
   *  `staff` is somebody there who goes into its empty carpenter's shop to do it, and `cutter` somebody
   *  who goes to its forest for the timber; `buy` is timber bought there for it first. */
  | { t: 'askFrame'; settlement: number; from: number; build?: BuildId; staff?: number; cutter?: { colonist: number; tile: number }; buy?: number }
  /** Have one settlement send another the food it is short of, each turn it is, or (null) stop it (352). */
  | { t: 'askFood'; settlement: number; from: number | null }
  /** Answer the first meeting that is open, by the place of the answer among those it offers. */
  | { t: 'answerMeeting'; choice: number }
  /** Gold from the purse, or goods from a settlement's store or a unit's cargo, sent to a party. */
  | { t: 'gift'; party: PartyId; gift: Gift }
  /** Ask a settlement of the Crew what happened here. */
  | { t: 'askStory'; crew: number }
  /** Put a deal to a charter at the table. Struck if they take it; refused, with their words, if not. */
  | { t: 'propose'; party: PartyId; deal: Deal }
  /** Answer word that is waiting, by the place of the answer among those its card offers. */
  | { t: 'answerWord'; message: number; choice: number }
  /** End an agreement before its time. Where it bound the player, that is a break. */
  | { t: 'endAgreement'; agreement: number }
  /** Make good a turn of a standing purchase or a payment that has gone unfilled. */
  | { t: 'makeGood'; agreement: number }
  /** Declare war on a charter, naming what it is for. */
  | { t: 'declareWar'; party: PartyId; aim: WarAim }
  /** Name an aim in a war that began without one. */
  | { t: 'nameAim'; party: PartyId; aim: WarAim }
  /** Take a besieged settlement that has asked for terms, as it stands. */
  | { t: 'takeSurrender'; settlement: number }
  /** What happens to the people of a settlement that has fallen: kept, let go, or held for the peace. */
  | { t: 'fall'; settlement: number; choice: FallChoice }
  /** What the player means to do at a Crew settlement: raid it, take it, or neither. A hold on it
   *  with an armed unit then does what is planned, at the odds shown. */
  | { t: 'planCrew'; crew: number; intent: 'raid' | 'take' | null }
  /** Demand tribute of a Crew settlement, with an armed unit beside it. */
  | { t: 'demandTribute'; unit: number; crew: number }
  /** A Crew settlement signs to buy a good of the player's each turn, at what it pays for it today. */
  | { t: 'crewPurchase'; crew: number; good: GoodId }
  /** Ask a Crew settlement for a guide to its country. */
  | { t: 'guide'; crew: number }
  /** Have a Crew settlement post a warden at one of the player's, paid in its crop. */
  | { t: 'protection'; crew: number; settlement: number }
  /** Take one of an old place's choices, by its name, or 'leave' it for now (src/sim/finds.ts). */
  | { t: 'find'; find: number; choice: string }
  | { t: 'endTurn' }

export const DEFAULT_SETTINGS: Settings = {
  size: 'small',
  shape: 'continent',
  landArea: 0,
  roughness: 0.5,
  temperature: 0.5,
  moisture: 0.5,
  abundance: 0.5,
  predecessorDensity: 0.5,
  crossing: 'standard',
  difficulty: 'generous',
  turns: C.session.sizes.small.turns,
  pace: 'normal',
  audio: { on: true, muted: false, volume: C.feel.audio.defaultVolume, track: 0 },
  sound: { on: true, volume: C.feel.sound.defaultVolume },
  firstGame: true,
}

export function settingsFor(partial: Partial<Settings>): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS, ...partial, audio: { ...DEFAULT_SETTINGS.audio, ...(partial.audio ?? {}) }, sound: { ...DEFAULT_SETTINGS.sound!, ...(partial.sound ?? {}) } }
  if (!partial.turns) s.turns = C.session.sizes[s.size].turns
  return s
}

function makeCharter(id: number, name: string, colour: string, player: boolean, landing: number, charge: number): Charter {
  return {
    id, name, colour, player, gold: 0, word: 0, passages: 0, grievance: 0, grievanceTotal: 0, signatories: [], signatoryTarget: 'trade',
    relation: 'peace', suspicion: 0, strength: 0, expansion: 0, declared: false, independent: false, fell: false, landing, charge,
    unlocked: {}, explained: {},
  }
}

/** A new game on a world nobody asked for by its seed. One draw in two or three hundred puts the lander down with
 *  no shore in reach to build a first home on, so the ring leads to bare ground and the game then asks
 *  whether that is meant: another is drawn instead (decision 358). */
export function newWorld(partial: Partial<Settings>, now: number): GameState {
  const play = playRng(now)
  let s = createGame(randomSeed(play), partial, now)
  for (let k = 1; k < C.guide.home.draws && !homeInReach(s); k++) s = createGame(randomSeed(play), partial, now)
  return s
}

/** Create a new game at turn one, at sea. The world is generated here, and every charter's lander
 *  is put down at its splashdown with its people and stores aboard. Nothing is ashore yet. */
export function createGame(seed: string, partial: Partial<Settings>, now: number): GameState {
  const settings = settingsFor(partial)
  const world: World = generateWorld(seed, settings)
  const diff = difficultyOf(settings.difficulty)
  const charters: Charter[] = []
  const splash = (i: number) => world.splashdowns[i] ?? world.splashdowns[0] ?? 0
  charters.push(makeCharter(0, 'Your charter', C.art.palette.player, true, splash(0), diff.openingCharge))
  for (let i = 0; i < C.rivals.count; i++) {
    charters.push(makeCharter(i + 1, C.rivals.names[i], C.rivals.colours[i], false, splash(i + 1), diff.openingCharge))
  }
  const s: GameState = {
    schemaVersion: SCHEMA_VERSION,
    worldgenVersion: WORLDGEN_VERSION,
    seed,
    settings,
    turn: 1,
    world: worldToState(world),
    charters,
    settlements: [],
    units: [],
    predecessors: world.predecessors,
    market: initMarket(charters.length),
    company: { charge: diff.openingCharge, nextDemandTurn: diff.turnsBetweenDemands, demand: null, embargoed: [], embargoShield: 0, fleetStrength: C.military.fleetBase, fleetPool: null, payments: [], demandsAccepted: 0 },
    declaration: null,
    dispatch: [],
    // the goal at the top is worked out from the state until the ladder is climbed (src/sim/guide.ts);
    // this is the one it ends on, and the player's own words once they write some
    intent: C.session.intentDefault,
    flags: { ...C.flags },
    rng: { world: seedRng(seed + ':world:' + WORLDGEN_VERSION), play: playRng(now) },
    nextId: 1,
    telemetry: { firstConsignment: null, secondSettlement: null, foldOpened: null, founded: null },
    opportunitiesShown: {},
    actionsThisTurn: 0,
    transits: [],
    diplomacy: emptyDiplomacy(),
    goals: {},
  }
  const problem = (world as World & { problem?: string }).problem
  if (problem) s.flags['worldgenProblem'] = true
  charters[0].gold = C.onboarding.startingGold
  // the landers, down in open sea. The player's carries the starting colonists, the first of them
  // contracted and the rest in debt, and the stores; a rival's people are abstract until it founds
  for (let i = 0; i < charters.length; i++) {
    if (world.splashdowns[i] === undefined) continue
    const lander = makeUnit(s, i, 'lander', world.splashdowns[i], null)
    if (i === 0) {
      for (let k = 0; k < diff.startingColonists; k++) lander.aboard.push(makeColonist(s, k === 0 ? 'contracted' : 'debtor'))
      for (const g of Object.keys(C.onboarding.startingStock) as GoodId[]) { const n = C.onboarding.startingStock[g] ?? 0; if (n > 0) lander.cargo[g] = n }
    }
    lander.moves = maxMoves(lander)
    s.units.push(lander)
  }
  pushDispatch(s, { turn: 1, kind: 'event', text: 'The lander is down and steaming in open sea. Land is near, just out of sight. Sail and look, and go ashore where you choose.', why: 'The Company spent its last cores to send you, and you woke from stasis on the water.' })
  reveal(s)
  return s
}

/** One line of plain characterisation of the ground around a tile, for the founding preview. */
export function describeTile(s: GameState, tile: number): string {
  return describeSite(s.world.width, s.world.height, s.world.tiles, tile)
}

function settlementOf(s: GameState, i: number) {
  const st = s.settlements[i]
  if (!st || st.owner !== 0) throw new Error('not your settlement')
  return st
}
function unitOf(s: GameState, id: number): Unit {
  const u = s.units.find(x => x.id === id)
  if (!u || u.owner !== 0) throw new Error('not your unit')
  return u
}

/** The settlement a unit can load from and unload to: the one it stands in, or, for a ship, one
 *  on the shore beside it. A ship may unload onto any coastal tile, and a settlement there takes
 *  the goods; bare shore has nowhere to put them. */
function settlementToTrade(s: GameState, u: Unit) {
  const at = s.settlements.find(x => x.tile === u.tile && x.owner === 0)
  if (at || !isAfloat(u.kind)) return at
  const beside = neighbours8(s.world.width, s.world.height, u.tile)
  return s.settlements.find(x => x.owner === 0 && beside.includes(x.tile))
}

/** A whole group done in one tap (turn queue brief section 6, DECISIONS.md 198): the first fix of
 * each card named, each read afresh from the queue after the one before, since a fix can change what
 * the next card offers or end it. A founding is never taken this way, and a fix that no longer
 * applies is passed over. Returns the actions taken, each through applyAction. */
export function fixAll(s: GameState, keys: string[]): Action[] {
  const done: Action[] = []
  for (const key of keys) {
    const q = deriveQueue(s, SYSTEMS)
    const c = [...q.shown, ...q.folded].flatMap(g => g.items).find(it => it.key === key)?.choices[0]
    const a = c?.action as Action | undefined
    if (!a || a.t === 'found') continue
    try { applyAction(s, a); done.push(a) } catch { /* no longer applies */ }
  }
  return done
}

/** Apply one action. Mutates and returns the same state object. Throws on an invalid action, which
 * the interface treats as "nothing happened". */
export function applyAction(s: GameState, a: Action): GameState {
  const ctx = makeContext(s)
  applyOne(s, a, ctx)
  // whatever moved, the ground in its sight is known now, and so is anyone seen there for the
  // first time: contact, and the first meeting it leads to (src/sim/diplomacy.ts)
  noteContact(s, reveal(s))
  // and any old place come into sight, or reached (src/sim/finds.ts)
  noteFinds(s, ctx)
  // a goal of the ladder met by this is written down once, with its line in the dispatch
  noteGoals(s, ctx, a.t === 'endTurn')
  return s
}

function applyOne(s: GameState, a: Action, ctx: TurnContext): GameState {
  switch (a.t) {
    case 'assignWorker': {
      const st = settlementOf(s, a.settlement)
      const col = st.colonists[a.colonist]
      if (!col) throw new Error('no such colonist')
      if (a.job.kind === 'tile') {
        if (!workableTiles(s, st).includes(a.job.tile)) throw new Error('tile out of reach')
        const t = s.world.tiles[a.job.tile]
        if (t.worked !== null && t.worked !== st.id) throw new Error('tile worked by another settlement')
        const target = a.job.tile
        if (st.colonists.some((c, i) => i !== a.colonist && c.job.kind === 'tile' && c.job.tile === target)) throw new Error('tile already worked')
        if (tileYield(s, a.job.tile, a.job.good, col) <= 0 && !tileOffers(t).includes(a.job.good)) throw new Error('tile does not yield that')
      }
      if (a.job.kind === 'building') {
        if (st.buildings[a.job.line] === 0) throw new Error('no such building')
        if (buildingWorkers(st, a.job.line) >= C.labour.workersPerBuilding && !(col.job.kind === 'building' && col.job.line === a.job.line)) throw new Error('building full')
      }
      col.job = a.job
      if (a.hand && a.job.kind !== 'idle') col.placed = s.turn
      else delete col.placed
      syncWorkedTiles(s)
      s.actionsThisTurn++
      return s
    }
    case 'swapWorkers': {
      const st = settlementOf(s, a.settlement)
      const x = st.colonists[a.a], y = st.colonists[a.b]
      if (!x || !y || a.a === a.b) throw new Error('no such colonists')
      const jx = x.job, jy = y.job
      x.job = jy
      y.job = jx
      syncWorkedTiles(s)
      s.actionsThisTurn++
      return s
    }
    case 'autoAssign': {
      const st = settlementOf(s, a.settlement)
      if (a.only) {
        const who = a.only.map(i => st.colonists[i]).filter(c => !!c)
        for (const c of who) c.job = { kind: 'idle' }
        syncWorkedTiles(s)
        for (const c of who) { c.job = defaultJob(s, st); syncWorkedTiles(s) }
      } else for (const c of st.colonists) if (c.job.kind === 'idle') c.job = defaultJob(s, st)
      syncWorkedTiles(s)
      s.actionsThisTurn++
      return s
    }
    case 'setBuildOrder': {
      const st = settlementOf(s, a.settlement)
      const allowed = buildable(s, st)
      st.buildQueue = a.queue.filter(b => allowed.some(x => x.line === b.line && x.tier === b.tier && !!x.imported === !!b.imported) || st.buildQueue.some(x => x.line === b.line && x.tier === b.tier))
      if (st.buildQueue.length) delete st.conditions['buildEmpty']
      s.actionsThisTurn++
      return s
    }
    case 'stopBuilding': {
      const st = settlementOf(s, a.settlement)
      const b = st.building
      if (!b) throw new Error('Nothing is being built.')
      st.frame += b.frame
      st.stock.tooling += b.tooling
      st.building = null
      delete st.conditions['stallLeft']
      s.actionsThisTurn++
      return s
    }
    case 'askFrame': {
      const st = settlementOf(s, a.settlement), from = settlementOf(s, a.from)
      if (from === st) throw new Error('It makes its own frame.')
      if (from.buildings.carpenter === 0) throw new Error(`${from.name} has no carpenter's shop.`)
      if (shipRuleState(s, from, st.id) !== 'ok') throw new Error('The way between them is not safe now.')
      if (!st.building) {
        const id = a.build ?? st.buildQueue[0]
        if (!id || id.imported || (a.build !== undefined && !buildable(s, st).some(b => b.line === id.line && b.tier === id.tier && !b.imported))) throw new Error('Nothing is going up there.')
        const ok = canStart(st, id)
        if (!ok.ok) throw new Error(`${st.name} ${ok.reason ?? 'cannot start it yet'}.`)
        if (a.build === undefined) st.buildQueue.shift()
        st.building = { id, frame: 0, tooling: 0 }
        delete st.conditions['buildEmpty']
      }
      if (a.buy) {
        if (!canConsign(s, from).ok || a.buy * buyPrice(s, 'timber') > s.charters[0].gold) throw new Error('There is not gold enough for the timber.')
        buyFromCompany(s, from, 'timber', a.buy)
      }
      const hand = a.staff !== undefined ? from.colonists[a.staff] : undefined
      if (hand && buildingWorkers(from, 'carpenter') < C.labour.workersPerBuilding) hand.job = { kind: 'building', line: 'carpenter' }
      const cut = a.cutter
      if (cut && from.colonists[cut.colonist] && workableTiles(s, from).includes(cut.tile) && s.world.tiles[cut.tile].forest && (s.world.tiles[cut.tile].worked ?? from.id) === from.id
        && !from.colonists.some((c, i) => i !== cut.colonist && c.job.kind === 'tile' && c.job.tile === cut.tile)) from.colonists[cut.colonist].job = { kind: 'tile', tile: cut.tile, good: 'timber' }
      syncWorkedTiles(s)
      st.building.from = from.id
      delete st.conditions['stallLeft']
      s.actionsThisTurn++
      return s
    }
    case 'askFood': {
      const st = settlementOf(s, a.settlement)
      if (a.from === null) { delete st.fedBy; s.actionsThisTurn++; return s }
      const from = settlementOf(s, a.from)
      if (from === st) throw new Error('It grows its own food.')
      if (shipRuleState(s, from, st.id) !== 'ok') throw new Error('The way between them is not safe now.')
      st.fedBy = from.id
      // the first of it sets off at once
      sendFood(s, st, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'setStandingOrder': {
      const st = settlementOf(s, a.settlement)
      if (a.rule === 'purpose') st.orders.purpose = a.value as Purpose | 'ask'
      if (a.rule === 'surplus') st.orders.surplus = a.value as { threshold: number; destination: SurplusDestination }
      if (a.rule === 'growth') st.orders.growth = a.value as GrowthRule
      s.actionsThisTurn++
      return s
    }
    case 'setGoodRule': {
      const targets = a.settlement === -1 ? s.settlements.filter(x => x.owner === 0) : [settlementOf(s, a.settlement)]
      if (!GOODS.includes(a.good)) throw new Error('no such good')
      for (const st of targets) {
        const goods = { ...(st.orders.goods ?? {}) }
        if (a.rule === null) delete goods[a.good]
        else goods[a.good] = { destination: a.rule.destination, ...(a.rule.threshold !== undefined ? { threshold: a.rule.threshold } : {}) }
        st.orders = { ...st.orders, goods }
      }
      s.actionsThisTurn++
      return s
    }
    case 'reviewOrders': {
      const st = settlementOf(s, a.settlement)
      st.orders.reviewed = true
      if (a.hold) st.orders.surplus = { ...st.orders.surplus, destination: { kind: 'hold' } }
      delete st.conditions['reviewOrders']
      return s
    }
    case 'renameSettlement': {
      const st = settlementOf(s, a.settlement)
      st.name = a.name.trim().slice(0, 24) || st.name
      st.nameChosen = true
      return s
    }
    case 'consign': {
      const st = settlementOf(s, a.settlement)
      const ok = canConsign(s, st)
      if (!ok.ok) throw new Error(ok.reason)
      const floor = priceFloor(s, a.good)
      if (floor !== null && s.market.tables[0][a.good].price <= floor) throw new Error(`You agreed to keep ${a.good} above ${floor}. The Company pays ${s.market.tables[0][a.good].price}.`)
      const r = consign(s, st, a.good, a.amount, ctx)
      if (r.units === 0) throw new Error('nothing consigned')
      s.charters[0].unlocked.market = true
      s.actionsThisTurn++
      return s
    }
    case 'buy': {
      const st = settlementOf(s, a.settlement)
      const ok = canConsign(s, st)
      if (!ok.ok) throw new Error(ok.reason)
      const n = buyFromCompany(s, st, a.good, a.amount)
      if (n === 0) throw new Error('cannot afford')
      ctx.log({ kind: 'market', text: `${st.name} bought ${n} ${a.good} from the Company at ${buyPrice(s, a.good)}.`, settlement: st.id })
      s.actionsThisTurn++
      return s
    }
    case 'buyImported': {
      const st = settlementOf(s, a.settlement)
      const ch = s.charters[0]
      if (st.buildings[a.line] !== 2) throw new Error('needs the tier-two building first')
      if (ch.gold < C.buildings.importedMachineGold) throw new Error('cannot afford')
      const ok = canStart(st, { line: a.line, tier: 3 })
      if (!ok.ok) throw new Error(ok.reason)
      ch.gold -= C.buildings.importedMachineGold
      completeBuilding(s, st, { line: a.line, tier: 3, imported: true }, ctx)
      ctx.log({ kind: 'company', text: `${st.name} bought an imported machine. It runs on Instruments the Company sells, and it will fail one day.`, why: 'A machine you cannot mend is a subscription.', settlement: st.id })
      s.actionsThisTurn++
      return s
    }
    case 'buyPassage': {
      const ch = s.charters[0]
      const cost = goldPassageCost(s)
      if (ch.gold < cost) throw new Error('cannot afford')
      const dest = passageSettlement(s, landingSettlement(s))
      if (!dest) throw new Error('no settlement at the Landing')
      const at = a.who !== undefined ? (s.applicants ?? []).findIndex(c => c.id === a.who) : -1
      if (a.who !== undefined && at < 0) throw new Error('They are not on the list any more.')
      ch.gold -= cost
      ch.passages++
      ch.lastPassage = s.turn
      const col = at >= 0 ? s.applicants!.splice(at, 1)[0] : makeColonist(s, 'debtor')
      col.arrived = s.turn
      const room = settleIn(s, dest, col)
      ctx.log({ kind: 'growth', face: col.face, text: `${C.flags.people ? nameOf(col) : 'A settler'} came ashore at ${dest.name} on the passage you paid for.${tradeLine(s, dest, col)}${room}`, settlement: dest.id })
      s.actionsThisTurn++
      return s
    }
    case 'wake': {
      wake(s, a.sleeper, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'educate': {
      const st = settlementOf(s, a.settlement)
      if (st.buildings.school === 0) throw new Error('no school')
      const col = st.colonists[a.colonist]
      if (!col || col.standing === 'master') throw new Error('nothing to learn')
      st.education = { colonist: col.id, turnsLeft: C.labour.educationCycle[st.buildings.school] }
      s.actionsThisTurn++
      return s
    }
    case 'equip': {
      const st = settlementOf(s, a.settlement)
      const col = st.colonists[a.colonist]
      if (!col) throw new Error('no such colonist')
      const cost = equipCost(a.as)
      for (const g of Object.keys(cost) as GoodId[]) if (st.stock[g] < (cost[g as keyof typeof cost] ?? 0)) throw new Error(`needs ${cost[g as keyof typeof cost]} ${g}`)
      for (const g of Object.keys(cost) as GoodId[]) st.stock[g] -= cost[g as keyof typeof cost] ?? 0
      st.colonists.splice(a.colonist, 1)
      col.job = { kind: 'idle' }
      const u = makeUnit(s, 0, a.as, st.tile, col)
      if (a.order) u.order = a.order
      s.units.push(u)
      syncWorkedTiles(s)
      s.actionsThisTurn++
      return s
    }
    case 'disband': {
      const u = unitOf(s, a.unit)
      const st = s.settlements.find(x => x.tile === u.tile && x.owner === 0)
      if (!st) throw new Error('must be at a settlement')
      // somebody on foot has nothing to hand in: they take their place among the people there
      if (u.kind === 'colonist' && u.colonist && !st.occupied) { comeHome(s, u, ctx); syncWorkedTiles(s); s.actionsThisTurn++; return s }
      // equipment returns to stock, the person returns to the roster
      const cost = equipCost(u.kind as LandKind)
      for (const g of Object.keys(cost) as GoodId[]) st.stock[g] += cost[g as keyof typeof cost] ?? 0
      if (u.kind === 'damagedBattery') st.stock.arms -= Math.floor(C.military.units.battery.arms / 2)
      for (const g of Object.keys(u.cargo) as GoodId[]) st.stock[g] += u.cargo[g] ?? 0
      if (u.colonist) { u.colonist.job = defaultJob(s, st); st.colonists.push(u.colonist) }
      s.units = s.units.filter(x => x !== u)
      syncWorkedTiles(s)
      s.actionsThisTurn++
      return s
    }
    case 'moveUnit': {
      const u = unitOf(s, a.unit)
      const dest = a.path[a.path.length - 1]
      if (dest === undefined) throw new Error('empty path')
      if (busyUntil(s, u)) throw new Error(`They are kept where they are until turn ${busyUntil(s, u)}.`)
      const path = findPath(s, u, u.tile, dest)
      if (!path) throw new Error('no route')
      u.path = path
      u.order = path.length ? { kind: 'goto', tile: dest } : null
      delete u.since['contact']
      delete u.since['idle']
      advance(s, u)
      if (u.path.length === 0) u.order = null
      // walked home, or to another of the player's settlements, in the one move: they live there now
      if (u.tile === dest) { comeHome(s, u, ctx); syncWorkedTiles(s) }
      s.actionsThisTurn++
      return s
    }
    case 'setUnitOrder': {
      const u = unitOf(s, a.unit)
      u.order = a.order
      delete u.since['contact']
      delete u.since['idle']
      // told again to look for ground, they look for as long again
      if (a.order?.kind === 'explore') delete u.since['looking']
      if (a.order && a.order.kind === 'goto') { u.path = findPath(s, u, u.tile, a.order.tile) ?? [] }
      s.actionsThisTurn++
      return s
    }
    case 'found': {
      const u = unitOf(s, a.unit)
      const w = s.world.width, h = s.world.height
      const own = s.settlements.filter(x => x.owner === 0)
      if (u.kind === 'lander') {
        // the lander beaches on the shore beside it and is consumed; everyone aboard is the
        // settlement's people, the stores are its stores, and the boat it carried is the first ship
        if (!u.aboard.length) throw new Error('No one is aboard to found with.')
        if (a.tile === undefined) throw new Error('Choose the shore to beach on.')
        if (!neighbours8(w, h, u.tile).includes(a.tile)) throw new Error('The lander must lie beside the shore it beaches on.')
        const problem = foundingProblem(s, a.tile)
        if (problem) throw new Error(`Not there: ${problem}.`)
        const first = own.length === 0
        const st = foundSettlement(s, a.tile, 0, u.aboard, a.name ?? (first ? C.lander.firstName : undefined), u.cargo)
        st.nameChosen = first
        u.aboard = []
        s.units.push(makeUnit(s, 0, C.lander.boat, u.tile, null))
        s.units = s.units.filter(x => x !== u)
        if (first) {
          s.charters[0].landing = st.tile
          s.telemetry.founded = s.turn
          s.company.nextDemandTurn = s.turn + Math.max(C.market.demandFirstTurn, difficultyOf(s.settings.difficulty).turnsBetweenDemands)
          ctx.log({ kind: 'event', text: `The lander beached and ${st.name} was founded from what came out of it. The boat it carried is yours. The Company has written the lander off against your passage.`, why: 'The first metal in the colony is the thing that brought you.', settlement: st.id })
          // the ship that brought them stays a year, with its hold and its sleepers (src/sim/ship.ts)
          raiseShip(s, st, ctx)
        } else {
          ctx.log({ kind: 'event', text: `${st.name} was founded from the lander.`, settlement: st.id })
        }
        s.actionsThisTurn++
        return s
      }
      if (u.kind !== 'colonist' || !u.colonist) throw new Error('Only a colonist or the lander can found.')
      if (!own.length) throw new Error('The lander founds the first settlement. Beach it first.')
      if (a.tile !== undefined && a.tile !== u.tile) throw new Error('A colonist founds where it stands.')
      const problem = foundingProblem(s, u.tile)
      if (problem) throw new Error(`Not here: ${problem}.`)
      const founder = u.colonist
      const st = foundSettlement(s, u.tile, 0, [u.colonist], a.name)
      s.units = s.units.filter(x => x !== u)
      const count = s.settlements.filter(x => x.owner === 0).length
      if (count === 2 && s.telemetry.secondSettlement === null) s.telemetry.secondSettlement = s.turn
      if (count >= 2) s.charters[0].unlocked.orders = true
      ctx.log({ kind: 'event', face: founder.face, text: `${founder.name ? `${founder.name} founded ${st.name}` : `${st.name} was founded`}. It runs itself: ${ordersWords(s, st)}.`, why: 'A settlement works to its standing orders, read from the ground it was founded on. They can be changed on its sheet.', settlement: st.id })
      crossedLines(s, st.tile, st.name, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'disembark': {
      const u = unitOf(s, a.unit)
      if (u.kind !== 'lander') throw new Error('Only the lander carries people.')
      if (!u.aboard.length) throw new Error('No one is aboard.')
      const w = s.world.width, h = s.world.height
      if (!neighbours8(w, h, u.tile).includes(a.tile)) throw new Error('The shore must be beside the lander.')
      const t = s.world.tiles[a.tile]
      if (!isLand(t) || t.terrain === 'mountain') throw new Error('Not onto that.')
      // the last aboard steps off unless one is named, so the contracted colonist at the head of the
      // list stays to found by default
      const idx = a.aboard ?? u.aboard.length - 1
      if (idx < 0 || idx >= u.aboard.length) throw new Error('No one of that number is aboard.')
      const col = u.aboard.splice(idx, 1)[0]
      const scout = makeUnit(s, 0, 'colonist', a.tile, col)
      scout.moves = 0
      s.units.push(scout)
      s.actionsThisTurn++
      return s
    }
    case 'embark': {
      const u = unitOf(s, a.unit)
      const lander = unitOf(s, a.lander)
      if (u.kind !== 'colonist' || !u.colonist) throw new Error('Only a colonist can go aboard.')
      if (lander.kind !== 'lander') throw new Error('That is not the lander.')
      const w = s.world.width, h = s.world.height
      if (!neighbours8(w, h, lander.tile).includes(u.tile)) throw new Error('The colonist must be beside the lander.')
      lander.aboard.push(u.colonist)
      s.units = s.units.filter(x => x !== u)
      s.actionsThisTurn++
      return s
    }
    case 'attack': {
      const u = unitOf(s, a.unit)
      // an attack on a charter at peace is a declaration, and breaks what was agreed with it; a
      // settlement taken by force is counted, for the pact the others sign against a player who
      // takes too much (build brief, diplomacy and conquest, section 7)
      const peace = s.charters.filter(c => !c.player && c.relation !== 'war').map(c => c.id)
      const held = s.settlements.filter(x => x.owner > 0).map(x => x.id)
      attackWith(s, u, a.tile, ctx)
      if (C.flags.diplomacy) {
        for (const id of peace) if (s.charters[id].relation === 'war') { attackedParty(s, charterParty(id), ctx); mark(s, charterParty(id), 'attacked', C.diplomacy.table.forever) }
        // with conquest on, a settlement that falls is counted when the player takes it for good
        if (!warOn()) for (const id of held) if (s.settlements[id].owner === 0) noteCapture(s)
      }
      s.actionsThisTurn++
      return s
    }
    case 'load': {
      const u = unitOf(s, a.unit)
      const st = settlementToTrade(s, u)
      if (!st) throw new Error('must be at a settlement')
      const held = Object.values(u.cargo).reduce((x, y) => x + (y ?? 0), 0)
      const room = cargoCapacity(u) - held
      const n = Math.max(0, Math.min(a.amount, st.stock[a.good], room))
      if (n <= 0) throw new Error('no room or nothing to load')
      st.stock[a.good] -= n
      u.cargo[a.good] = (u.cargo[a.good] ?? 0) + n
      s.actionsThisTurn++
      return s
    }
    case 'unload': {
      const u = unitOf(s, a.unit)
      const st = settlementToTrade(s, u)
      if (!st) throw new Error('must be at a settlement')
      const n = Math.min(a.amount, u.cargo[a.good] ?? 0)
      if (n <= 0) throw new Error('nothing to unload')
      u.cargo[a.good] = (u.cargo[a.good] ?? 0) - n
      if ((u.cargo[a.good] ?? 0) <= 0) delete u.cargo[a.good]
      st.stock[a.good] += n
      s.actionsThisTurn++
      return s
    }
    case 'improve': {
      const u = unitOf(s, a.unit)
      if (u.kind !== 'improver') throw new Error('only an improver can')
      const t = s.world.tiles[u.tile]
      if (a.task === 'road' && t.road) throw new Error('already a road')
      if (a.task === 'clear' && !t.forest) throw new Error('nothing to clear')
      if (a.task === 'plough' && (t.improved || t.forest || t.terrain === 'water' || t.terrain === 'mountain')) throw new Error('cannot plough here')
      u.order = { kind: 'improve', tasks: [{ tile: u.tile, task: a.task }] }
      u.progress = 0
      delete u.since['idle']
      s.actionsThisTurn++
      return s
    }
    case 'buildHull': {
      const st = settlementOf(s, a.settlement)
      buildHull(s, st, a.hull, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'offer': {
      const u = unitOf(s, a.unit)
      offerToPredecessor(s, u, a.predecessor, a.good, a.amount, a.haggle, ctx, a.want ?? null)
      s.actionsThisTurn++
      return s
    }
    case 'learn': {
      const u = unitOf(s, a.unit)
      learnFromPredecessor(s, u, a.predecessor, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'stationAgent': {
      const u = unitOf(s, a.unit)
      stationAgent(s, u, a.predecessor, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'answerDemand': {
      if (!s.company.demand) throw new Error('no demand open')
      answerDemand(s, a.accept, ctx, a.counter)
      s.actionsThisTurn++
      return s
    }
    case 'setSignatoryTarget': {
      s.charters[0].signatoryTarget = a.category
      return s
    }
    case 'declare': {
      declareIndependence(s, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'lowerDifficulty': {
      const order: Difficulty[] = ['generous', 'standard', 'hard', 'punitive']
      if (order.indexOf(a.difficulty) >= order.indexOf(s.settings.difficulty)) throw new Error('raising requires a new game')
      s.settings.difficulty = a.difficulty
      ctx.log({ kind: 'note', text: `The charter was renegotiated to ${a.difficulty} terms.` })
      return s
    }
    case 'setIntent': {
      s.intent = a.text.slice(0, 120)
      return s
    }
    case 'setPace': {
      s.settings.pace = a.pace
      return s
    }
    case 'setAutoTurns': {
      s.settings.autoTurns = a.on
      return s
    }
    case 'setAudio': {
      s.settings.audio = { ...s.settings.audio, ...a.audio }
      return s
    }
    case 'setSound': {
      s.settings.sound = { ...DEFAULT_SETTINGS.sound!, ...s.settings.sound, ...a.sound }
      return s
    }
    case 'markExplained': {
      s.charters[0].explained[a.key] = true
      return s
    }
    case 'dismiss': {
      s.opportunitiesShown[a.key] = (s.opportunitiesShown[a.key] ?? 0) + 2
      return s
    }
    case 'leaveStall': {
      // a stalled build nothing can help now, left: its card is quiet until something can be done,
      // and the mark goes when the stall is over (src/sim/problems.ts, DECISIONS.md 198)
      const st = settlementOf(s, a.settlement)
      st.conditions['stallLeft'] = s.turn
      return s
    }
    case 'answerMeeting': {
      answerMeeting(s, a.choice, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'gift': {
      giveGift(s, a.party, a.gift, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'askStory': {
      askStory(s, a.crew, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'propose': {
      strike(s, a.party, a.deal, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'answerWord': {
      answerWord(s, a.message, a.choice, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'endAgreement': {
      endAgreement(s, a.agreement, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'makeGood': {
      makeGood(s, a.agreement, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'declareWar': {
      declareWar(s, a.party, a.aim, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'nameAim': {
      nameAim(s, a.party, a.aim, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'takeSurrender': {
      takeSurrender(s, a.settlement, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'fall': {
      chooseFall(s, a.settlement, a.choice, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'planCrew': {
      const p = s.predecessors[a.crew]
      if (!crewOn()) throw new Error('Raids on the Crew are not in this build yet.')
      if (!p || p.gone) throw new Error('There is no one there.')
      if (!p.scouted) throw new Error('Your people have not found them yet.')
      if (a.intent) p.intent = a.intent
      else delete p.intent
      return s
    }
    case 'demandTribute': {
      const u = unitOf(s, a.unit)
      const p = s.predecessors[a.crew]
      if (!p) throw new Error('There is no one there.')
      demandTribute(s, u, p, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'crewPurchase': {
      const p = s.predecessors[a.crew]
      if (!p) throw new Error('There is no one there.')
      crewPurchase(s, a.crew, a.good, purchasePrice(s, p, a.good), ctx)
      s.actionsThisTurn++
      return s
    }
    case 'guide': {
      takeGuide(s, a.crew, ctx)
      s.actionsThisTurn++
      return s
    }
    case 'protection': {
      takeProtection(s, a.crew, a.settlement, standing(s, crewParty(a.crew)), ctx)
      s.actionsThisTurn++
      return s
    }
    case 'find': {
      answerFind(s, a.find, a.choice, ctx)
      if (a.choice !== 'leave') s.actionsThisTurn++
      return s
    }
    case 'endTurn': {
      if (s.turn === 0) throw new Error('not landed')
      const q = deriveQueue(s, SYSTEMS)
      noteUnresolved(s, q, text => pushDispatch(s, { turn: s.turn, kind: 'note', text }))
      runTurn(s, SYSTEMS)
      return s
    }
  }
  return s
}

/** Founding inside a line agreed with a charter breaks it: the agreement ends, the charter
 *  remembers, and good faith is the worse for it with everyone (build brief section 7). */
function crossedLines(s: GameState, tile: number, name: string, ctx: TurnContext) {
  for (;;) {
    const ch = lineCrossedAt(s, tile)
    const a = ch ? inForce(s, charterParty(ch.id), 'line') : undefined
    if (!ch || !a) return
    breakAgreement(s, a, `You founded ${name} inside the line`)
    ctx.log({ kind: 'rival', text: `${name} stands inside the line agreed with ${ch.name}. The line is broken, and your good faith is the worse for it.`, why: `Neither was to found within ${C.diplomacy.line.radius} tiles of the other's settlements. A broken agreement is remembered by its party for ${C.diplomacy.agreement.brokenTurns} turns, and by everyone through your good faith.`, tile })
  }
}

export { lineCrossedAt }
export { deriveQueue, SYSTEMS, next, fork, storageCapacity, isCoastalSettlement, isHull, maxMoves, GOODS, emptyStock, signatoryList, raidTarget, scoutPredecessor, type MapSize, type LandShape }
