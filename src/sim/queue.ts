// The queue is derived, never stored. Turn, queue and standing orders brief.
// Events go to the dispatch; only decisions come here. Identical conditions across many settlements
// collapse into one item (section 6). Eight are shown by default and the rest are folded, not
// filtered (section 7). Types 1 and 2 never fold. Persistence adds an escalating rank boost.

import { C } from './constants'
import type { GameState, QueueItem, QueueGroup, DerivedQueue } from './state'
import type { System } from './turn'
import { collectQueueItems } from './turn'
import { foundingProblem } from './settlement'
import { unseenLandNear, bestSites, sweepWay, exploreWay } from './autopilot'
import { isHull } from './units'
import { dist } from './worldgen'
import { lineCrossedAt } from './ledger'
import { holdsBack } from './guide'

/** Plural titles for grouped conditions. The group key is the condition, not the settlement. Each
 *  fits the queue bar on a phone beside End turn, about thirty characters (decision 196). */
const GROUP_TITLES: Record<string, (n: number) => string> = {
  hunger: n => `Short of food at ${n} places`,
  spoilage: n => `Losing goods at ${n} places`,
  purposeLost: n => `Purpose lost at ${n} places`,
  buildBlocked: n => `${n} build orders cannot start`,
  buildEmpty: n => `${n} empty build orders`,
  idle: n => `People idle at ${n} places`,
  crowded: n => `${n} places are crowded`,
  reviewOrders: n => `What ${n} settlements do by themselves`,
  growthAsk: n => `New colonists at ${n} places`,
  unitIdle: n => `${n} units are awaiting orders`,
  blockade: n => `${n} settlements blockaded`,
  unitContact: n => `${n} units made contact`,
  routeUnviable: n => `${n} haulage routes unviable`,
  threatened: n => `${n} settlements threatened`,
  breach: n => `Works breached at ${n} places`,
  predecessorWants: n => `${n} peoples want what you make`,
  rivalFounded: n => `${n} rivals settled your ground`,
  buildingUnlocked: n => `${n} new buildings available`,
  // what is not working, and what is going to waste: src/sim/problems.ts
  buildStalled: n => `${n} buildings not rising`,
  inputWasted: n => `Needed timber sold at ${n} places`,
  workerWasted: n => `Working for nothing at ${n} places`,
  masterMisplaced: n => `${n} masters away from their trade`,
  shopEmpty: n => `${n} workshops stand empty`,
  schoolStalled: n => `${n} schools stopped teaching`,
  schoolFutile: n => `${n} schools teaching in vain`,
  schoolIdle: n => `${n} schools with no pupil`,
  schoolEmpty: n => `${n} schools with no teacher`,
  machineStarved: n => `${n} machines need instruments`,
  orderUnsat: n => `Orders failing at ${n} places`,
  orderBlocked: n => `Orders held up at ${n} places`,
  dumping: n => `Your orders dump ${n} goods`,
  exploreDone: n => `${n} explorers have seen it all`,
  haulEmpty: n => `${n} circuits carry nothing`,
  // the Crew (src/sim/problems.ts, src/sim/word.ts)
  riders: n => `Riders threaten ${n} places`,
  wardenUnpaid: n => `${n} wardens unpaid`,
  crewJoin: n => `${n} settlements ask to join`,
  ultimatum: n => `${n} ultimatums`,
  // word from the other charters (src/sim/word.ts): one card a party, grouped by its kind
  offer: n => `${n} offers are waiting`,
  rivalDemand: n => `${n} charters make demands`,
  accusation: n => `${n} charters accuse you`,
  pactCall: n => `${n} pacts called on`,
  warning: n => `${n} charters close to war`,
  contract: n => `${n} agreements going unfilled`,
  // war and conquest (src/sim/conquest.ts, and its checks in src/sim/problems.ts)
  fall: n => `${n} settlements have fallen`,
  surrender: n => `${n} settlements ask for terms`,
  garrison: n => `${n} settlements need a garrison`,
  empty: n => `${n} settlements stand empty`,
  held: n => `${n} settlements held by others`,
  siegeShort: n => `${n} sieges a unit short`,
}

/** Queue items that come from units rather than systems. */
function unitItems(s: GameState): QueueItem[] {
  const out: QueueItem[] = []
  for (const u of s.units) {
    if (u.owner !== 0) continue
    const contact = u.since['contact']
    if (contact !== undefined) {
      out.push({ key: `contact:${u.id}`, group: 'unitContact', type: 1, title: `${unitLabel(u.kind)} made contact`, body: 'It has reverted to your control. Hold where you want it to go and let go, or let it wait where it is.', unit: u.id, tile: u.tile, magnitude: 5, since: contact, choices: [{ label: 'Wait where it is', action: { t: 'setUnitOrder', unit: u.id, order: { kind: 'reserve' } } }], opens: 'unit' })
      continue
    }
    if (!u.order && u.kind !== 'companyShip') {
      const atSettlement = s.settlements.some(st => st.tile === u.tile && st.owner === 0)
      if (atSettlement && (u.kind === 'militia' || u.kind === 'battery' || u.kind === 'damagedBattery' || u.kind === 'warden' || u.kind === 'mountedWarden')) continue
      const since = u.since['idle'] ?? s.turn
      const lander = u.kind === 'lander'
      // a colonist standing where it may found is offered Found here; elsewhere the card says where
      // the marked ground is, which shows on the map while it is chosen (DECISIONS.md 195)
      // (never where it would break a line agreed with a charter: its own card warns and still lets
      // the player choose to; the queue does not offer it as a fix, DECISIONS.md 215)
      const canFound = u.kind === 'colonist' && s.settlements.some(x => x.owner === 0) && !s.settlements.some(x => x.tile === u.tile) && foundingProblem(s, u.tile) === null && !lineCrossedAt(s, u.tile)
      // before the first settlement only the lander founds, so someone put ashore is there to look
      // about, and is told so rather than shown ground they cannot found on (DECISIONS.md 286)
      const scout = u.kind === 'colonist' && !s.settlements.some(x => x.owner === 0)
      const colonistBody = scout ? 'Ashore to look about. Let them explore by themselves, or hold where you want them to go and let go to set off. Only the lander can found the first settlement: hold the lander and let go to send them back aboard.'
        : canFound ? 'They stand on ground they can found a settlement on. Found here, or hold where you want them to go and let go to set off.'
        : 'Tap them, and the best ground for a settlement within a walk is marked. Hold a marked place and let go to walk there, then found; or hold one of your settlements, and they live there.'
      // or it goes on looking by itself, and stops when it sees ground fit for a settlement
      // only while no good ground has been seen within reach: with some seen, it is marked when the
      // colonist is chosen, and the hold is the way there
      const look = u.kind === 'colonist' && !canFound && s.settlements.some(x => x.owner === 0) && unseenLandNear(s, u.tile, C.autopilot.settleRange.max) && !bestSites(s, { tile: u.tile }, 1, { seen: true }).length
      // anything else can be told to wait, which it does until it is moved or given an order: in port
      // where a ship lies beside a settlement of the player's (decision 197)
      const inPort = isHull(u.kind) && s.settlements.some(x => x.owner === 0 && (x.tile === u.tile || dist(s.world.width, x.tile, u.tile) <= 1))
      const waits = lander || u.kind === 'colonist' ? null : inPort ? 'Wait in port' : 'Wait here'
      // a ship can explore the water near home by itself, while any of it is unseen (decision 200)
      const sweep = isHull(u.kind) && !lander && sweepWay(s, u) !== null
      out.push({ key: `unitIdle:${u.id}`, group: lander && !u.path.length ? 'lander' : 'unitIdle', type: lander ? 2 : 4, title: lander ? 'The lander is at sea' : u.kind === 'lighter' ? 'Your boat is awaiting orders' : u.kind === 'colonist' && u.colonist?.name ? `${u.colonist.name} is waiting to be told where to go` : `${unitLabel(u.kind)} is awaiting orders`, body: lander ? `${u.aboard.length} aboard. Hold where you want to go and let go to sail toward land, then beach it on the shore of your choosing to found the first settlement.` : u.kind === 'colonist' ? colonistBody : u.kind === 'lighter' ? 'The boat the lander carried, a lighter. Let it explore the coast nearby, or hold where you want it to go and let go to sail.' : 'Give it a standing order, or hold where you want it to go and let go to set off.', unit: u.id, tile: u.tile, magnitude: 1, since, choices: scout ? (exploreWay(s, u)?.path?.length ? [{ label: 'Explore', action: { t: 'setUnitOrder', unit: u.id, order: { kind: 'explore' } } }] : []) : canFound ? [{ label: 'Found here', action: { t: 'found', unit: u.id } }] : look ? [{ label: 'Look for ground', action: { t: 'setUnitOrder', unit: u.id, order: { kind: 'explore', until: 'site' } } }] : [...(sweep ? [{ label: 'Explore nearby', action: { t: 'setUnitOrder', unit: u.id, order: { kind: 'explore' } } }] : []), ...(waits ? [{ label: waits, action: { t: 'setUnitOrder', unit: u.id, order: { kind: 'reserve' } } }] : [])], opens: 'unit',
        explain: lander ? `Tap the lander, then press and hold where you want to go. The course shows while you hold, and nothing moves yet; let go to sail. It goes up to ${C.lander.moves} tiles a turn and stops at any coast it meets. When land is beside it, every place it can beach has a ring: tap one to look at it, then Found here, or Send a scout to look inland first.` : u.kind === 'colonist' ? 'Tap the unit, then press and hold where you want it to go. The way shows while you hold; let go to walk. A colonist in open country can found a settlement.' : undefined })
    }
  }
  return out
}

export function unitLabel(kind: string): string {
  const names: Record<string, string> = {
    colonist: 'A colonist', militia: 'Militia', outrider: 'An outrider', battery: 'A battery', damagedBattery: 'A damaged battery',
    improver: 'An improver', hauler: 'A hauler', lighter: 'A lighter', trader: 'A trader', raider: 'A raider', cutter: 'A cutter',
    regulars: 'Company regulars', horse: 'Company horse', siegeTrain: 'A Company siege train', damagedSiegeTrain: 'A damaged siege train', companyShip: 'A Company landing craft',
    lander: 'The lander', warden: 'A warden', mountedWarden: 'A mounted warden',
  }
  return names[kind] ?? kind
}

/** What one tap can do across a group, which the brief lets be resolved in bulk or one at a time
 *  (section 6): the first fix of every card that has one, each read afresh after the one before.
 *  Never a founding, which is a choice of ground made card by card. Where every card offers the same
 *  fix the button says it, "Wait in port, all 4"; where they differ it says "Fix all 4", and only for
 *  what is wrong (a loss, something stuck or idle), never for a chance or a Company card. Null where
 *  fewer than two cards would be done. DECISIONS.md 198. */
export function bulkFix(g: QueueGroup): { label: string; keys: string[]; same: string | null } | null {
  const fixable = g.items.filter(it => it.choices.length > 0 && (it.choices[0].action as { t?: string }).t !== 'found')
  if (fixable.length < 2) return null
  // never word from the other charters: each is its own answer to its own party, and no one tap
  // takes three offers or meets three demands
  if (g.items.some(it => it.key.startsWith('word:'))) return null
  // nor what happens to the people of a settlement that has fallen: each is its own choice
  if (g.group === 'fall') return null
  const labels = new Set(fixable.map(it => it.choices[0].label))
  const same = labels.size === 1 ? fixable[0].choices[0].label : null
  if (!same && g.type !== 1 && g.type !== 3 && g.type !== 4) return null
  return { label: same ? `${same}, all ${fixable.length}` : `Fix all ${fixable.length}`, keys: fixable.map(it => it.key), same }
}

/** Chances that stay for as long as they can be taken, where others lapse after two turns: the
 *  ship's (who to wake, its hold, its leaving), a passage the purse can pay for, and the card of a
 *  goal past the opening while there is something to do about it: a goal always has a way to it,
 *  and "madder 20 of 25" stood in the line for twenty turns after its card had lapsed (decision 314). */
const STAYS = new Set(['wake', 'hold', 'shipLeaving', 'passage', 'aim'])

export function deriveQueue(s: GameState, systems: System[]): DerivedQueue {
  const items = [...collectQueueItems(s, systems), ...unitItems(s)]
    // opportunities that have appeared twice lapse, section 8
    // (an offer from another charter has its own deadline, and stays until that is up)
    // (nor the card of the goal the player is on, which stays until the goal is met)
    .filter(it => it.type !== 5 || it.group === 'offer' || it.key.startsWith('word:') || it.group === 'goal' || STAYS.has(it.group) || (s.opportunitiesShown[it.key] ?? 0) <= C.queue.opportunityReturns)
    // one new thing at a time: what belongs to a later goal waits for it (src/sim/guide.ts)
    .filter(it => !holdsBack(s, it))
  const groups = new Map<string, QueueGroup>()
  for (const it of items) {
    let g = groups.get(it.group)
    if (!g) {
      g = { group: it.group, type: it.type, title: it.title, body: it.body, explain: it.explain, items: [], rank: 0, since: it.since }
      groups.set(it.group, g)
    }
    g.items.push(it)
    g.since = Math.min(g.since, it.since)
    if (it.type < g.type) g.type = it.type
  }
  const out: QueueGroup[] = []
  for (const g of groups.values()) {
    if (g.items.length > 1) {
      const t = GROUP_TITLES[g.group]
      g.title = t ? t(g.items.length) : `${g.items.length} items: ${g.items[0].title}`
      g.body = bulkFix(g) ? 'Do them all in one tap, or open the list to take them one at a time.' : 'Opens a list that can be resolved one at a time.'
    }
    // one sentence, once, onboarding brief section 4.3
    if (g.explain && s.charters[0].explained[g.group]) g.explain = undefined
    let magnitude = 0
    for (const it of g.items) magnitude += it.magnitude
    const persisted = Math.max(0, s.turn - g.since)
    g.rank = C.queue.typeWeight[g.type] + magnitude + persisted * C.queue.persistenceBoost * (g.type >= 3 ? 1 : 0)
    out.push(g)
  }
  out.sort((a, b) => b.rank - a.rank)
  const cap = C.queue.paces[s.settings.pace]
  const shown: QueueGroup[] = []
  const folded: QueueGroup[] = []
  let crisis = false
  for (const g of out) {
    if (g.type <= 2 || shown.length < cap) shown.push(g)
    else folded.push(g)
  }
  if (shown.filter(g => g.type === 1).length > C.queue.shown) crisis = true
  return { shown, folded, crisis }
}

/** Called when a turn ends: opportunities that were present count an appearance, and anything
 * unresolved is written to the dispatch per section 8. */
export function noteUnresolved(s: GameState, q: DerivedQueue, log: (text: string) => void) {
  for (const g of [...q.shown, ...q.folded]) {
    for (const it of g.items) {
      if (it.type === 5) s.opportunitiesShown[it.key] = (s.opportunitiesShown[it.key] ?? 0) + 1
    }
  }
  if (q.folded.length) {
    const n = q.folded.reduce((a, g) => a + g.items.length, 0)
    log(`Turn ended with ${n} item${n === 1 ? '' : 's'} folded. ${q.folded.map(g => g.title).join('; ')}.`)
  }
}
