// The slim card that takes the queue bar's place while something on the map is chosen. Settlement
// screen and layout brief section 1, as changed on 2 October 2026: the map is the hero, and every
// panel opens at the smallest size that answers the question and grows only when the player asks.
//
// Two lines, what it is and the one thing worth knowing now, and at most three actions that fit
// the moment: Found here when it can, Save and Cancel while a circuit is planned. Movement has no
// control here: a hold aims the route, the line says what it is, and letting go moves (DECISIONS.md
// 163), but for stepping off the lander and back on, which have a button each (DECISIONS.md 286). Everything else is behind More, which opens the full sheet. End turn stays where it is.

import type { GameState, Unit, UnitOrder } from '../sim/state'
import type { NoRoute } from '../sim/route'
import { unitLabel } from '../sim/queue'
import { maxMoves, unitAttack, unitDefence, isHull } from '../sim/units'
import { neighbours8, isLand } from '../sim/worldgen'
import { foundingProblem } from '../sim/settlement'
import { siteReport, exploreWay } from '../sim/autopilot'
import { goodGroundHere } from '../sim/guide'
import { markedNear, FIND_NAMES } from '../sim/finds'
import { lineCrossedAt } from '../sim/actions'
import { tileOffers, tileYield } from '../sim/labour'
import { sightMask, unitVisible, settlementKnown } from '../sim/fog'
import { C } from '../sim/constants'
import { tileLook, tileWords } from '../render/tiles'
import { GOOD_WORDS, standingWords, personTitle } from './selectors'
import { oddsWords } from './route'
import { button, plural } from './dom'
import { firstName, tradeWords } from '../sim/people'
import { charterParty, hasMet } from '../sim/ledger'
import { partyInfo } from '../sim/diplomacy'
import type { App, UiRoute, Authoring } from './app'

/** What to call a unit in a sentence: somebody with a name by the first of it, anything else by its kind. */
export function called(u: Unit): string {
  return u.colonist?.name ? firstName(u.colonist) : unitLabel(u.kind)
}

/** What the card shows: a title with a short tag beside it (the moves left), one line, the actions
 *  that fit, and what More opens, or null where there is nothing more to say. */
export interface Card {
  title: string
  tag: string | null
  /** What a tap on the tag does, where it does anything: the lander's aboard count chooses the next
   *  one off, to be sent onto a shore chosen on the map. */
  tagAction?: () => void
  line: string
  warn: boolean
  actions: HTMLElement[]
  more: (() => void) | null
}

/** Which way from one tile to another, in a word. */
export function bearing(w: number, from: number, to: number): string {
  const dx = (to % w) - (from % w), dz = Math.floor(to / w) - Math.floor(from / w)
  const ns = dz < 0 ? 'north' : dz > 0 ? 'south' : ''
  const ew = dx < 0 ? 'west' : dx > 0 ? 'east' : ''
  return ns && ew ? `${ns}-${ew}` : ns || ew || 'here'
}

const ORDER_WORDS: Record<UnitOrder['kind'], string> = {
  explore: 'exploring by itself',
  goto: 'on the way',
  garrison: 'garrisoned',
  patrol: 'on patrol',
  haul: 'on a haul route',
  improve: 'at work on the ground',
  reserve: 'in reserve',
  screen: 'screening',
}

function cargoWords(u: Unit): string | null {
  const held = Object.entries(u.cargo).filter(([, n]) => n)
  return held.length ? 'carrying ' + held.map(([g, n]) => `${n} ${(GOOD_WORDS[g as keyof typeof GOOD_WORDS] ?? g).toLowerCase()}`).join(', ') : null
}

/** The plotted route in one line: "4 tiles, 1 turn", or "Attack Company regulars, 2 in 10". */
export function routeLine(s: GameState, u: Unit, r: UiRoute): string {
  if (!r.ok) return noRouteWords(s, u, r)
  if ('ashore' in r) {
    const ground = tileWords(tileLook(s, r.end)).toLowerCase()
    return u.aboard.length <= 1
      ? `Ashore onto ${ground}. The last one aboard: the lander cannot found until someone is back.`
      : `Ashore onto ${ground}, this turn.`
  }
  const turns = plural(Math.max(1, r.arrives), 'turn')
  const later = r.startsNextTurn ? ', starting next turn' : ''
  if (r.kind === 'attack') {
    const odds = r.odds === null ? 'odds unknown until in sight' : oddsWords(r.odds).toLowerCase()
    if (r.crew) return `${r.crew.intent === 'raid' ? 'Raid' : 'Take'} ${s.predecessors[r.crew.id]?.name ?? 'them'}, ${odds}${r.arrives > 1 ? `, in ${turns}` : ''}${later}`
    return `Attack ${r.target}, ${odds}${r.arrives > 1 ? `, in ${turns}` : ''}${later}${r.declares !== null ? `. A declaration of war on ${s.charters[r.declares].name}` : ''}`
  }
  if (r.kind === 'board') return r.arrives <= 1 ? 'Back aboard the lander, this turn' : `Back aboard the lander in ${turns}${later}`
  return `${plural(r.path.length, 'tile')}, ${turns}${r.unseen.some(Boolean) ? ', through fog' : ''}${later}`
}

/** Why there is no route, in the card's words. For the lander holding the shore beside it the card
 *  says what the shore is and that Found here beaches it; letting go there moves nothing, because
 *  the lander cannot go ashore. A passenger is sent ashore by choosing them from the aboard count. */
function noRouteWords(s: GameState, u: Unit, r: NoRoute): string {
  if (r.problem === 'landerAshore') {
    if (r.shore === null) return 'The lander goes ashore by founding. Sail in beside that shore first.'
    const problem = foundingProblem(s, r.shore)
    const who = u.aboard.length > 0 ? ` Send a scout puts one of them off there to look about.` : ''
    // what a settlement here would have, before it is founded: food, forest for timber, water (decision 205)
    return problem ? `Not here: ${problem}.${who}` : `${cap(tileWords(tileLook(s, r.shore)).toLowerCase())}: ${siteReport(s, r.shore).words}. Found here beaches the lander.${who}`
  }
  return r.words
}

/** A unit of the player's, chosen. */
export function unitCard(app: App, s: GameState, u: Unit): Card {
  const w = s.world.width, h = s.world.height
  const r = app.route && app.route.unit === u.id && !('ashore' in app.route) ? app.route : null
  const actions: HTMLElement[] = []
  const lander = u.kind === 'lander'
  const card: Card = {
    // a mounted warden's name with its article is a word too long for the card beside its moves
    // (and the one boat the lander carried is "your boat" until there is another: nobody new knows
    // what a lighter is)
    title: u.kind === 'colonist' && u.colonist?.name ? u.colonist.name : u.kind === 'mountedWarden' ? 'Mounted warden' : u.kind === 'lighter' && s.units.filter(x => x.owner === 0 && isHull(x.kind) && x.kind !== 'lander').length === 1 ? 'Your boat' : unitLabel(u.kind),
    // the lander's tag is its aboard count, and a tap on it chooses the next one off; everything
    // else wears its moves
    tag: lander ? `${u.aboard.length} aboard, ${plural(u.moves, 'move')}` : `${u.moves}/${maxMoves(u)} moves`,
    tagAction: lander && u.aboard.length > 0 ? () => app.choosePassenger(u.id) : undefined,
    line: '',
    warn: false,
    actions,
    more: () => app.openMore({ kind: 'unit', id: u.id }, u.tile),
  }
  // the shore Found here is looking at, and whether it may be founded on
  const target = lander && app.foundTarget !== null && neighbours8(w, h, u.tile).includes(app.foundTarget) ? app.foundTarget : null
  const canFound = target !== null && foundingProblem(s, target) === null && u.aboard.length > 0
  const found = () => button('Found here', () => { void app.found(u.id, target!) }, 'go')
  // someone put off on the shore looked at, to go and see what is inland. The last one aboard stays,
  // since the lander cannot found without anyone (More still lets them go): DECISIONS.md 286
  const canScout = target !== null && u.aboard.length > 1 && s.world.tiles[target].terrain !== 'mountain'
  const scout = () => button('Send a scout', () => { app.sendAshore(u.id, target!) })

  if (r) {
    // the route under the finger, or why there is none after a release that moved nothing: the
    // release is the only thing that commits, so there is nothing here to press
    card.line = routeLine(s, u, r)
    if (!r.ok) {
      const shore = r.shore
      card.warn = shore === null || !canFound
      if (shore !== null && canFound) actions.push(found())
      if (shore !== null && canScout) actions.push(scout())
    }
    return card
  }
  if (app.aimNotice) {
    card.line = app.aimNotice
    card.warn = true
    return card
  }
  // the next step is a hold by this unit: the card says so and offers nothing else, so the ring on
  // the map and the orange button are all there is to look at (DECISIONS.md 293)
  const hold = app.next.button?.does
  if (hold && hold.kind === 'show' && hold.unit === u.id && !lander) {
    card.line = hold.say
    return card
  }

  const bits: string[] = []
  if (lander) {
    if (target !== null) {
      const problem = foundingProblem(s, target)
      const site = problem ? null : siteReport(s, target)
      // every shore beside it is marked on the map, and a tap on a mark looks at that one (285)
      if (app.shoreMarks().length > 1) bits.push('tap a ring to choose the spot')
      bits.push(problem ? `the shore ${bearing(w, u.tile, target)} is ${problem}` : `${bearing(w, u.tile, target)}: ${site!.poor ? `food ${site!.food}, no forest to build with` : site!.words}`)
      if (problem || site?.poor) card.warn = true
      if (canFound) actions.push(found())
      if (canScout) actions.push(scout())
    } else if (neighbours8(w, h, u.tile).some(n => isLand(s.world.tiles[n]) && s.world.tiles[n].explored)) {
      bits.push('no shore here to found on')
    } else bits.push(u.moves > 0 ? (app.mustSail() !== null ? 'press and hold the ring on the water, then let go' : 'press and hold where you want to sail, then let go') : 'no moves left: end the turn to sail on')
  } else {
    // (somebody out looking for ground: what they stand on is the news, and the line is short of room)
    const looking = u.order?.kind === 'explore' && u.order.until === 'site'
    // (what they were rather than what they owe: "Debtor" under somebody's name read as rude)
    if (u.colonist && !looking) bits.push(u.colonist.trade ? tradeWords(u.colonist) : standingWords(u.colonist))
    else if (!u.colonist && !isHull(u.kind)) bits.push(u.quality)
    // a warden of the Crew says where it came from, and that it is the player's now
    if ((u.kind === 'warden' || u.kind === 'mountedWarden') && u.home !== undefined && s.settlements[u.home]) bits.push(`sent by ${s.settlements[u.home].name}`)
    if (u.order) bits.push(looking ? 'looking for ground to found on' : u.order.kind === 'explore' && isHull(u.kind) ? 'exploring the water near home' : ORDER_WORDS[u.order.kind])
    const cargo = cargoWords(u)
    if (cargo) bits.push(cargo)
    // a colonist with the best ground marked for it is told to hold a mark (DECISIONS.md 195)
    const marked = u.kind === 'colonist' && !!app.scene.siteMarks?.length && app.scene.cam.view.activeUnit === u.id
    if (!u.order && !cargo) bits.push(marked ? 'hold a marked place, and let go to walk there' : u.moves > 0 ? 'hold where to go, and let go to set off' : 'hold where to go: it sets off next turn')
    // a colonist founds where it stands, once the lander has founded the first settlement
    if (u.kind === 'colonist' && s.settlements.some(x => x.owner === 0) && !s.settlements.some(x => x.tile === u.tile) && foundingProblem(s, u.tile) === null) {
      const site = siteReport(s, u.tile)
      // inside a line agreed with a charter, founding breaks it: said before, not after (DECISIONS.md 215)
      const crossed = lineCrossedAt(s, u.tile)
      // good ground under their feet is the news: it leads the line, and the hold is not asked for
      if (!crossed && !u.order && goodGroundHere(s, u)) { const k = bits.findIndex(b => b.startsWith('hold ')); if (k >= 0) bits.splice(k, 1); bits.unshift(`${site.poor ? 'the best ground near by' : 'good ground here'}: ${site.words}`) }
      else bits.push(crossed ? `here is inside the line agreed with ${crossed.name}: founding breaks it` : `here: ${site.words}`)
      // ground they marked at an old place, near by: in reach of a settlement here or not is the choice
      const near = markedNear(s, u.tile)
      if (near && near.d > 0) bits.push(near.d === 1 ? `${FIND_NAMES[near.f.kind].the} you marked is in reach` : `${FIND_NAMES[near.f.kind].the} you marked is ${near.d - 1 === 1 ? 'a tile' : `${near.d - 1} tiles`} out of reach`)
      if (site.poor || crossed) card.warn = true
      actions.push(button('Found here', () => { void app.found(u.id, u.tile) }, 'go'))
    }
    if (u.kind === 'colonist' && !u.order) {
      // off to see the unseen by itself, only where there is some it can walk to
      if (exploreWay(s, u)?.path?.length) actions.push(button('Explore', () => { app.dispatch({ t: 'setUnitOrder', unit: u.id, order: { kind: 'explore' } }, 'Exploring') }))
      const boat = s.units.find(x => x.owner === 0 && x.kind === 'lander' && neighbours8(w, h, x.tile).includes(u.tile))
      if (boat) actions.push(button('Go aboard', () => { app.goAboard(u.id, boat.id) }))
    }
  }
  // the lander's stores are in its detail: they go ashore with the founding and are not news
  card.line = cap(bits.join(' · '))
  return card
}

/** A passenger chosen from the lander's aboard count or its detail: the next one off, whom a hold
 *  on the shore beside the lander and a release sends ashore. */
export function passengerCard(app: App, s: GameState, lander: Unit): Card {
  const which = app.passenger?.aboard ?? lander.aboard.length - 1
  const next = lander.aboard[which] ?? lander.aboard[lander.aboard.length - 1]
  const r = app.route && app.route.unit === lander.id && ('ashore' in app.route || !app.route.ok) ? app.route : null
  const actions: HTMLElement[] = []
  const card: Card = {
    title: next ? `${next.name ?? personTitle(next)}, aboard` : 'No one aboard',
    tag: null,
    line: app.shoreMarks().length > 1 ? 'Tap a ring to choose where they step off.' : 'They step off onto the marked shore.',
    warn: false,
    actions,
    more: () => app.openMore({ kind: 'unit', id: lander.id }, lander.tile),
  }
  if (r) {
    card.line = routeLine(s, lander, r)
    card.warn = !r.ok
  }
  const target = app.foundTarget
  if (!r && target !== null) actions.push(button('Send ashore', () => { app.sendAshore(lander.id, target, app.passenger?.aboard ?? null) }, 'go'))
  actions.push(button('Stay aboard', () => app.select(lander.id), 'ghost'))
  return card
}

/** A tile looked at with a tap: what is on it as far as the player can see, or the ground itself. */
export function tileCard(app: App, s: GameState, tile: number): Card {
  const t = s.world.tiles[tile]
  const fog = C.flags.fogOfWar
  const card: Card = { title: '', tag: null, line: '', warn: false, actions: [], more: () => app.openMore({ kind: 'tile', tile }, tile) }
  if (fog && !t.explored) {
    card.title = 'Unexplored'
    card.line = 'Nothing is known of this ground yet. Go toward it and it will show itself.'
    card.more = null
    return card
  }
  const mask = fog ? sightMask(s) : null
  const foe = s.units.find(o => o.tile === tile && o.owner !== 0 && (!mask || unitVisible(s, o, mask)))
  const st = s.settlements.find(x => x.tile === tile && x.owner !== 0 && (!fog || settlementKnown(x)))
  const whose = (owner: number) => owner === -1 ? 'the Company' : s.charters[owner]?.name ?? 'a rival'
  if (foe) {
    card.title = foe.pledged !== undefined ? 'A pledged ship' : foe.owner > 0 ? `${s.charters[foe.owner]?.name ?? 'A rival'}'s ${unitLabel(foe.kind).replace(/^(A|An|The) /, '').toLowerCase()}` : unitLabel(foe.kind)
    card.line = foe.pledged !== undefined ? cap(`${whose(foe.owner)} · between you and the Company`)
      : cap(`${whose(foe.owner)} · attack ${unitAttack(foe, 'open')}, defence ${unitDefence(foe, !!st)}`)
    return card
  }
  if (st) {
    card.title = st.name
    card.line = cap(`${whose(st.owner)} · ${plural(Math.round(st.abstractPop), 'person', 'people')}`)
    // whoever speaks for them is a tap away: reaching their sheet from their own town took three taps, and
    // two of them were guesses (decision 354)
    const id = charterParty(st.owner)
    const info = C.flags.diplomacy && hasMet(s, id) ? partyInfo(s, id) : null
    if (info) card.actions.push(button(`Talk to ${info.speaker}`, () => app.open({ kind: 'party', party: id }), 'go'))
    return card
  }
  card.title = cap(tileWords(tileLook(s, tile)))
  const yields = tileOffers(t).map(g => ({ g, y: tileYield(s, tile, g, null) })).filter(e => e.y > 0).sort((a, b) => b.y - a.y)
  const owner = t.owner !== null ? s.charters[t.owner] : null
  const bits = [yields.length ? yields.slice(0, 4).map(e => `${GOOD_WORDS[e.g]} ${e.y}`).join(', ') : 'nothing to work here']
  if (owner) bits.push(owner.player ? 'your ground' : `${owner.name}'s ground`)
  card.line = cap(bits.join(' · '))
  return card
}

/** The card while a circuit or a patrol is being planned: what has been tapped so far, and Save and
 *  Cancel. More opens the stops' detail, where each stop's load and unload and the risk posture
 *  are set. */
export function authoringCard(app: App, s: GameState, a: Authoring): Card {
  const u = s.units.find(x => x.id === a.unit)
  const haul = a.kind === 'haul'
  const names = haul ? a.stops.map(st => s.settlements[st.settlement]?.name ?? '?') : a.tiles.map(t => tileWords(tileLook(s, t)).toLowerCase())
  const n = names.length
  const enough = n >= 2
  const line = n === 0
    ? (haul ? 'Tap your settlements in the order to visit them.' : 'Tap the tiles the patrol should walk between.')
    : `${names.map((x, i) => `${i + 1} ${x}`).join(', ')}${enough ? `, and back to ${names[0]}` : haul ? '. Tap the next settlement.' : '. Tap the next tile.'}`
  const actions: HTMLElement[] = []
  if (enough) actions.push(button('Save', () => { app.saveAuthoring() }, 'go'))
  actions.push(button('Cancel', () => app.cancelAuthoring(), 'ghost'))
  return {
    title: haul ? `Planning a haul circuit${u ? ` for ${unitLabel(u.kind).toLowerCase()}` : ''}` : `Planning a patrol${u ? ` for ${unitLabel(u.kind).toLowerCase()}` : ''}`,
    tag: n ? plural(n, haul ? 'stop' : 'point') : null,
    line,
    warn: false,
    actions,
    more: haul && n > 0 ? () => app.open({ kind: 'authoring' }) : null,
  }
}

function cap(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text
}
