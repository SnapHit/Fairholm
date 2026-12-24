// The ship overhead. docs/builds/first-forty-turns.md section 6, DECISIONS.md 312 to 314.
//
// The vessel that brought the player holds off the planet, and nobody sees it land (setting brief
// section 7). For a year after the first founding it is still up there, and three things follow:
//
// - **Its hold takes cargo.** What is consigned while it is overhead is paid at the end of that
//   turn, not after the crossing (`holdDue`, read by `consign` in src/sim/market.ts). It is
//   provisioning for the crossing home, so it takes food and timber as well as anything the Company
//   buys (`shipTakes`, `spare`). A hold is small: what goes into it presses on the price harder than
//   freight sent the long way (`C.ship.holdWeight`), so the price is seen to fall
// - **Its sleepers are still aboard.** The lander carried the first of the player's people. The rest
//   are asleep in the ship, and one can be woken whenever the Landing grows more food than it eats
//   and the cradle is free (`wakeProblem`). The player chooses who, from up to three (`offered`),
//   each with a face, a name, a trade and what that trade would add here. They come down next turn
// - **Then it goes.** Three turns' warning, then a line in the dispatch. Whoever is still asleep
//   goes home with it, and freight takes the crossing from then on
//
// The ship is made at the first founding (`raiseShip`, called by the `found` action), so a game
// saved after its first founding and before 24 December 2026 has none, and loses nothing.
// Behind `C.flags.ship`: off, nothing stays overhead and the game runs as it did.

import { C } from './constants'
import type { GameState, Settlement, Colonist, Ship, GoodId, TradeId, TurnContext, QueueItem, QueueChoice, TileGood } from './state'
import type { System } from './turn'
import { makeColonist, settleIn, addsHere, tradeLine, workableTiles, tileYield, buildingWorkers, goldPassageCost, landingSettlement } from './labour'
import { nameOf, firstName, TRADES } from './people'
import { seedRng, shuffle } from './rng'
import { foodFix } from './problems'
import { cargoGood, canConsign, consignPreview } from './market'
import { crowded, passageSettlement, foodFlow } from './settlement'

/** The ship, while it is overhead; null before the first founding, after it has left, and with the
 *  flag off. */
export function overhead(s: GameState): Ship | null {
  return C.flags.ship && s.ship && s.ship.left === undefined ? s.ship : null
}

/** How many turns it has left, or nought. */
export function turnsLeft(s: GameState): number {
  const ship = overhead(s)
  return ship ? Math.max(0, ship.until - s.turn) : 0
}

/** The player's first settlement, where the sleepers come down. */
function landingOf(s: GameState): Settlement | null {
  return s.settlements.find(st => st.owner === 0 && st.tile === s.charters[0].landing) ?? s.settlements.find(st => st.owner === 0) ?? null
}

/** The trades the sleepers are given, to suit the ground they will wake on: somebody for its crop
 *  where it has one, a farmhand, a joiner, and one whose trade has no work here yet, so that who to
 *  wake is a choice between kinds of help and never between better and worse. In an order the seed
 *  shuffles. */
function sleeperTrades(s: GameState, st: Settlement): TradeId[] {
  const grows = (g: TileGood) => workableTiles(s, st).some(t => tileYield(s, t, g, null) > 0)
  const crop = (['flax', 'hemp', 'madder'] as TileGood[]).find(grows)
  const list: TradeId[] = [crop ? 'grower' : grows('timber') ? 'forester' : 'stockman', 'farmhand', 'joiner']
  // and a fourth whose trade is not one of those: the workshop for the crop, or what else the ground
  // gives, or a weaver for the second settlement
  const more: TradeId[] = [...(crop === 'flax' ? ['weaver' as const] : crop === 'hemp' ? ['ropemaker' as const] : crop === 'madder' ? ['dyer' as const] : []), ...(grows('ore') ? ['miner' as const] : []), ...(grows('horses') ? ['stockman' as const] : []), 'weaver', 'toolmaker']
  list.push(more.find(t => !list.includes(t))!)
  return shuffle(seedRng(`${s.seed}:sleepers`), list)
}

/** The ship takes up its year overhead: called when the first settlement is founded. */
export function raiseShip(s: GameState, st: Settlement, ctx: TurnContext | null) {
  if (!C.flags.ship || s.ship) return
  const n = C.ship.sleepers[s.settings.difficulty]
  const trades = sleeperTrades(s, st)
  const asleep: Colonist[] = []
  for (let k = 0; k < n; k++) {
    const c = makeColonist(s, 'debtor')
    if (C.flags.people) c.trade = trades[k % trades.length]
    asleep.push(c)
  }
  s.ship = { until: s.turn + C.ship.stays, asleep, coming: [], woke: null, woken: 0, sent: null }
  // the lander's own decking is the first frame the settlement has (decision 317)
  st.frame += C.ship.landerFrame
  if (ctx) ctx.log({ kind: 'event', text: `The ship that brought you is still overhead, and will be for ${C.ship.stays} turns. ${n === 1 ? 'One more of your people is' : `${n} more of your people are`} asleep aboard: food to spare at ${st.name} lets one be woken and brought down. Its hold takes what you can spare and pays the same turn.`, why: 'It is provisioning for the crossing home. Whoever is still asleep when it leaves goes home with it.', settlement: st.id })
}

/** Who is offered to be woken: the first few of those asleep. */
export function offered(s: GameState): Colonist[] {
  return overhead(s)?.asleep.slice(0, C.ship.shown) ?? []
}

/** What bringing somebody out for gold comes to, for the card, the goal and the sheet that offer it: up to
 *  three who have put their names down at home, by face, as whoever is woken is chosen (decision 356).
 *  Somebody bought came ashore with no name and no face shown, three times running, and "these bought
 *  people are nobodies compared with Tilda and Kiri". One choice, of whoever it is, where nobody is on
 *  the list yet. */
export function passageChoices(s: GameState): QueueChoice[] {
  const dest = passageSettlement(s, landingSettlement(s))
  const cost = goldPassageCost(s)
  const list = C.flags.people && dest ? (s.applicants ?? []).slice(0, C.ship.shown) : []
  if (!dest || !list.length) return [{ label: `Bring somebody out · ${cost} gold`, action: { t: 'buyPassage' } }]
  return list.map(c => ({
    label: `Bring ${nameOf(c)}`,
    hint: `${c.trade ? `Was ${TRADES[c.trade].was}` : firstName(c)}: ${addsHere(s, dest, c).words}.`,
    face: c.face,
    action: { t: 'buyPassage', who: c.id },
  }))
}

/** The passage, in the words every place that offers it uses. */
export function passageWords(s: GameState): { title: string; body: string; label: string } | null {
  const dest = passageSettlement(s, landingSettlement(s))
  if (!dest) return null
  const cost = goldPassageCost(s)
  const n = Math.min(C.ship.shown, s.applicants?.length ?? 0)
  return {
    title: 'Somebody more could come out',
    body: `${cost} gold pays a fare out from home to ${dest.name}, and they come ashore at once, owing the Company for the trip as the rest of you do. The next will cost ${cost + C.labour.goldPassageStep}.${n > 1 ? ` ${n === 2 ? 'Two' : 'Three'} have put their names down: choose who comes.` : ''}`,
    label: n > 1 ? `Choose who comes out · ${cost} gold` : `Bring somebody out · ${cost} gold`,
  }
}

/** Where somebody whose way is paid in gold would come ashore now, where one could be brought: the purse can pay
 *  it, the last is a few turns gone, nobody is still asleep in the ship, and there is a place that one more
 *  would not be too many for. Null else. The card and the goals that ask for more people read this. */
export function fareOpen(s: GameState): Settlement | null {
  const ch = s.charters[0]
  const dest = passageSettlement(s, landingSettlement(s))
  if (!dest || crowded(s, dest, 1) || ch.gold < goldPassageCost(s)) return null
  if (ch.lastPassage !== undefined && s.turn - ch.lastPassage < C.ship.passageRest) return null
  const ship = overhead(s)
  if (ship && ship.asleep.length + ship.coming.length > 0) return null
  // names are put down as a turn ends, so a purse that has only just come to the price waits for them: on
  // that one turn it was "Bring somebody out", with nobody to choose from and no face to who came
  if (C.flags.people && C.flags.ship && !s.applicants?.length) return null
  return s.declaration?.declared && s.declaration.won ? null : dest
}

/** Names are put down at home while there is gold here to pay somebody's way. */
function fillList(s: GameState) {
  if (!C.flags.people || s.charters[0].gold < goldPassageCost(s) || !s.settlements.some(st => st.owner === 0)) return
  if (s.ship && s.ship.left === undefined && s.ship.asleep.length + s.ship.coming.length > 0) return
  const list = s.applicants ?? (s.applicants = [])
  while (list.length < C.ship.shown) list.push(makeColonist(s, 'debtor'))
}

/** Why nobody can be woken now, or null when somebody can: `wait` is the turns until the cradle is
 *  free, `food` that the Landing grows no more than it eats. */
export function wakeProblem(s: GameState): { kind: 'none' | 'coming' | 'wait' | 'food'; turns?: number } | null {
  const ship = overhead(s)
  const st = landingOf(s)
  if (!ship || !st || !ship.asleep.length) return { kind: 'none' }
  if (ship.coming.length) return { kind: 'coming' }
  const free = ship.woke === null ? st.founded + C.ship.firstWake : ship.woke + C.ship.thaw
  if (s.turn < free) return { kind: 'wait', turns: free - s.turn }
  if (s.turn >= ship.until) return { kind: 'none' }
  if (foodFlow(s, st) < C.ship.wakeFood) return { kind: 'food' }
  return null
}

/** Wake somebody: they come down at the start of the next turn. */
export function wake(s: GameState, id: number, ctx: TurnContext | null) {
  const ship = overhead(s)
  if (!ship) throw new Error('The ship has gone.')
  const problem = wakeProblem(s)
  if (problem) throw new Error(problem.kind === 'food' ? 'There is no food to spare for another mouth.' : problem.kind === 'wait' ? `The cradle is not free for ${problem.turns} more turn${problem.turns === 1 ? '' : 's'}.` : 'Nobody can be woken now.')
  const at = ship.asleep.findIndex(c => c.id === id)
  if (at < 0 || at >= C.ship.shown) throw new Error('Nobody of that number is asleep aboard.')
  const c = ship.asleep.splice(at, 1)[0]
  ship.coming.push(c)
  ship.woke = s.turn
  ship.woken++
  // somebody woken is a passage the Company has carried, and the next is dearer for it as after any
  // other: what comes quickly does not come cheaply, and twenty five people come no sooner than
  // they did (decision 320)
  s.charters[0].passages++
  if (ctx) ctx.log({ kind: 'growth', face: c.face, text: `${nameOf(c)} is being woken aboard the ship, and comes down next turn.`, why: `The ship keeps one cradle warm at a time: the next can be woken in ${C.ship.thaw} turns, while there is food to spare.` })
}

/** The choices of who to wake, each with a face, what they did before and what it would add here. */
export function wakeChoices(s: GameState): QueueChoice[] {
  const st = landingOf(s)
  if (!st) return []
  return offered(s).map(c => ({
    label: `Wake ${nameOf(c)}`,
    hint: `${c.trade ? `${firstName(c)} was ${TRADES[c.trade].was}` : firstName(c)}: ${addsHere(s, st, c).words}.`,
    face: c.face,
    action: { t: 'wake', sleeper: c.id },
  }))
}

/** The card that asks who to wake, or the one that says food is what stands in the way, or nothing. */
export function wakeCard(s: GameState): Omit<QueueItem, 'key' | 'group' | 'type' | 'magnitude' | 'since'> | null {
  const ship = overhead(s)
  const st = landingOf(s)
  if (!ship || !st || !ship.asleep.length) return null
  const problem = wakeProblem(s)
  const n = ship.asleep.length
  const left = turnsLeft(s)
  // the first time it is asked, who these people are: both testers thought everybody had come ashore
  const asleep = ship.woken === 0
    ? `The lander carried the first of you. ${n === 1 ? 'One more is' : `${n} more are`} asleep in the ship overhead, which leaves in ${left} turn${left === 1 ? '' : 's'}.`
    : `${n === 1 ? 'One is' : `${n} are`} still asleep in the ship, which leaves in ${left} turn${left === 1 ? '' : 's'}.`
  if (!problem) return {
    title: 'Somebody can be woken', settlement: st.id, tile: st.tile,
    body: `${asleep} ${st.name} has food to spare for one more. Choose who comes down${n > C.ship.shown ? `, from the next ${C.ship.shown} of them` : ''}.`,
    choices: wakeChoices(s), step: { label: 'Choose who to wake', choose: true },
    explain: 'The lander carried the first of you. The rest are asleep in the ship overhead until there is food for them.',
  }
  if (problem.kind !== 'food') return null
  const fix = foodFix(s, st)
  return fix ? {
    title: 'Nobody can be woken: no food to spare', settlement: st.id, tile: st.tile, opens: 'settlement',
    body: `${asleep} Nobody can be woken while ${st.name} grows no more food than it eats. One more on food, and one more can come down.`,
    choices: [fix], step: { label: fix.label },
  } : null
}

/** Whether anybody else can still be brought down before the ship goes, and what it would take: said on
 *  the card that says it is leaving, where "will go home with it" alone read as something lost by a
 *  mistake nobody had explained. */
export function lastWaking(s: GameState): string {
  const ship = overhead(s)
  const st = landingOf(s)
  if (!ship || !st || !ship.asleep.length) return ''
  const n = ship.asleep.length
  const who = n === 1 ? nameOf(ship.asleep[0]) : `${n} of your people`
  const p = wakeProblem(s)
  const free = ship.woke === null ? st.founded + C.ship.firstWake : ship.woke + C.ship.thaw
  if (!p) return `${who} ${n === 1 ? 'is' : 'are'} still asleep aboard, and ${n === 1 ? 'can' : 'one more can'} be woken now.`
  if (p.kind === 'food') return `${who} ${n === 1 ? 'is' : 'are'} still asleep aboard. One more on food at ${st.name}, and ${n === 1 ? 'they' : 'one of them'} can come down.`
  if (free < ship.until) return `${who} ${n === 1 ? 'is' : 'are'} still asleep aboard. The ship wakes one at a time, so the next can be woken in ${free - s.turn} turn${free - s.turn === 1 ? '' : 's'}, just before it goes.`
  return `${who} will go home with it, asleep: the ship wakes one at a time, ${C.ship.thaw} turns apart, and there is no time left for another.`
}

/** What the ship would take from a settlement now: the good, how much can be spared, and what it
 *  pays before and after. Null where nothing worth sending is held, or the ship is not there. */
export function holdOffer(s: GameState, st: Settlement): { good: GoodId; amount: number; first: number; after: number; gold: number } | null {
  if (!overhead(s) || !canConsign(s, st).ok) return null
  const c = cargoGood(s, st)
  if (!c || c.held < C.ship.cargo) return null
  const amount = Math.min(Math.floor(c.held), C.market.lotSize)
  const p = consignPreview(s, c.good, amount)
  return { good: c.good, amount, first: p.first, after: p.after, gold: Math.round(p.gross * (1 - s.company.charge)) }
}

/** How much of a good a settlement can spare for the ship beyond what the Company's market would
 *  take from it: food past a little kept back, and timber past what the build under way still needs
 *  and a few turns of the carpenters' work. */
export function spare(s: GameState, st: Settlement, g: 'food' | 'timber'): number {
  if (!overhead(s)) return 0
  if (g === 'food') return Math.max(0, Math.floor(st.foodStore - C.ship.keepFood))
  const cost = st.building && !st.building.id.imported ? (C.buildings.costs[st.building.id.tier]?.frame ?? 0) - st.building.frame : st.buildQueue.length ? C.buildings.costs[st.buildQueue[0].tier]?.frame ?? 0 : 0
  const need = Math.max(0, cost - st.frame)
  const hands = Math.max(1, buildingWorkers(st, 'carpenter'))
  return Math.max(0, Math.floor(st.stock.timber - need - hands * C.labour.baseBuildingOutput * C.ship.keepTimberTurns))
}

/** The ship as a system: who comes down, when it leaves, and its cards. */
export const shipSystem: System = {
  id: 'ship',
  enabled: c => c.flags.ship,
  resolve(s: GameState, ctx: TurnContext) {
    fillList(s)
    const ship = overhead(s)
    if (!ship) return
    const st = landingSettlement(s) ?? landingOf(s)
    // whoever was woken last turn comes down, and is put to the work they know where there is some
    if (st) for (const c of ship.coming.splice(0)) {
      c.arrived = s.turn
      const room = settleIn(s, st, c)
      const left = ship.asleep.length
      ctx.log({ kind: 'growth', face: c.face, settlement: st.id, text: `${nameOf(c)} came down from the ship to ${st.name}.${tradeLine(s, st, c)}${room}${left ? ` ${left} still asleep aboard.` : ' Nobody is left asleep aboard.'}`, why: 'Food to spare lets one more be woken while the ship is overhead.' })
    }
    if (s.turn >= ship.until) {
      ship.left = s.turn
      ship.lost = ship.asleep.length
      const lost = ship.asleep.splice(0)
      const turns = C.market.crossingTurns[s.settings.crossing]
      ctx.log({ kind: 'event', text: `The ship has left for home${lost.length ? `, with ${lost.length === 1 ? nameOf(lost[0]) : `${lost.length} of your people`} still asleep aboard` : ''}. From now on what you send crosses in a freight lander and is paid ${turns} turns later, and new people come by Word of your cargoes, by gold, or by food banked.`, why: `It stayed ${C.ship.stays} turns after you founded, provisioning for the crossing.` })
    }
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    const ship = overhead(s)
    const st = landingOf(s)
    if (!st) return out
    // until the goal that teaches each of these has been met, the goal's own card says it
    const taught = (goal: string) => !C.flags.guide || s.goals?.[goal] !== undefined
    if (ship) {
      const left = turnsLeft(s)
      const w = taught('newcomer') ? wakeCard(s) : null
      if (w) out.push({ ...w, key: 'wake', group: 'wake', type: 5, magnitude: C.ship.rank.wake, since: s.turn })
      if (taught('cargo') && (ship.sent === null || s.turn - ship.sent >= C.ship.rest)) {
        const o = holdOffer(s, st)
        if (o) out.push({
          key: 'hold', group: 'hold', type: 5, magnitude: C.ship.rank.hold, since: s.turn, settlement: st.id, opens: 'market',
          title: `The ship will take ${o.amount} ${o.good}`,
          body: `Its hold pays ${o.first} each for ${o.good} now${o.after < o.first ? `, and ${o.after} after this much: the more of one thing it is sent, the less it pays for the next` : ''}. ${o.gold} gold, paid at the end of the turn.`,
          choices: [{ label: `Send ${o.amount} ${o.good} · ${o.gold} gold`, action: { t: 'consign', settlement: st.id, good: o.good, amount: o.amount } }],
        })
      }
      if (left <= C.ship.warns && !s.charters[0].explained['shipLeaving']) {
        out.push({
          key: 'shipLeaving', group: 'shipLeaving', type: 5, magnitude: C.ship.rank.leaving, since: s.turn, settlement: st.id,
          title: `The ship leaves in ${left} turn${left === 1 ? '' : 's'}`,
          body: `${ship.asleep.length ? `${lastWaking(s)} ` : ''}Until it goes, what you send it is paid the same turn. After that, freight takes ${C.market.crossingTurns[s.settings.crossing]} turns to cross.`,
          choices: [{ label: 'Understood', action: { t: 'markExplained', key: 'shipLeaving' } }],
        })
      }
    }
    // the purse pays for something as soon as it is full enough, and the offer stays while it can be
    // paid for (decision 314): a passage, once nobody is left to wake for nothing
    // (never where one more would be more than the place holds together: its own card says that)
    const dest = fareOpen(s)
    const fare = passageWords(s)
    if (dest && fare && taught('newcomer')) out.push({
      key: 'passage', group: 'passage', type: 5, magnitude: C.ship.rank.passage, since: s.turn, settlement: dest.id,
      title: fare.title, body: `${fare.body} Word of your cargoes brings people too, for nothing.`,
      choices: passageChoices(s), step: { label: fare.label, choose: (s.applicants?.length ?? 0) > 1 },
    })
    return out
  },
}
