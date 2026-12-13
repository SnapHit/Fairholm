// The Crew, take or trade, on a phone. Build brief "diplomacy and conquest" (docs/builds), section 9,
// and its mockup 6.
//
// A Crew settlement's sheet sets the two roads side by side, each as a card with what it pays and
// what it costs: trade, with what selling to them is worth a turn, how near they are to asking to
// join, and the offers they take; and take, with their wardens and wall, what is known of their
// hoard, and what a raid, a taking or a demand for tribute sets going. The copy says what each does
// and what it costs, and leaves the choosing to the player.
//
// A raid or a taking is planned here and carried out on the map, by the ordinary hold on the
// settlement with an armed unit: the odds show, and the release commits it. Nothing here moves a
// unit or strikes a blow.

import type { GameState, PredecessorSettlement, Unit, GoodId, Settlement } from '../sim/state'
import { C } from '../sim/constants'
import { standing, partyInfo } from '../sim/diplomacy'
import { crewParty, agreementsWith, hasMet, recordOf } from '../sim/ledger'
import {
  crewOn, wardensOf, hoardOf, hoardKnown, crewOdds, crewShut, struck, tributeProblem, wouldPay, tributeATurn, joining, guideProblem, guideCost, guideSites,
  protectable, protectionProblem, purchaseProblem, purchaseAmount, takenPeople, joiningPeople, crewPop,
} from '../sim/crew'
import { purchasePrice, MANUFACTURED } from '../sim/predecessors'
import { isArmed, isAfloat } from '../sim/units'
import { dist } from '../sim/worldgen'
import { unitLabel } from '../sim/queue'
import { h, button, muted, fmt, plural } from './dom'
import { icon } from './icons'
import { goodMark } from './pictures'
import { GOOD_WORDS } from './selectors'
import { section } from './sheets'
import { partyBadge } from './diplomacy'
import { oddsWords } from './route'
import type { App } from './app'

const goodWord = (g: GoodId) => GOOD_WORDS[g].toLowerCase()

/** The armed land unit of the player's that is chosen, if one is. */
function armedChosen(app: App, s: GameState): Unit | null {
  const u = s.units.find(x => x.id === app.scene.cam.view.activeUnit && x.owner === 0)
  return u && isArmed(u.kind) && !isAfloat(u.kind) ? u : null
}

/** A unit in the middle of a sentence: "outrider", "militia". */
function unitWord(u: Unit): string { return unitLabel(u.kind).replace(/^(A|An|The) /, '').toLowerCase() }

/** What is known of their wardens and wall, in a few words: "wardens 3 · no works". */
function defenceWords(s: GameState, p: PredecessorSettlement): string {
  const w = wardensOf(s, p)
  const who = w.standing === w.all ? `wardens ${w.all}` : `wardens ${w.standing} of ${w.all}`
  return `${who}${w.mounted ? ', mounted' : ''}${w.hardened ? ', hardened' : ''} · ${w.works ? 'a wall' : 'no works'}`
}

/** The last thing done to them by force, while it is fresh: what a raid carried off, what a taking
 *  found, or how a demand was answered. */
function struckBox(s: GameState, p: PredecessorSettlement): HTMLElement | null {
  const l = p.last
  if (!l || s.turn - l.turn > C.diplomacy.gift.turns) return null
  const when = l.turn === s.turn ? 'This turn' : `${plural(s.turn - l.turn, 'turn')} ago`
  const text = l.what === 'raid' ? `${when} your people raided them and carried off ${l.cores} cores and ${l.attar} attar.${l.bounty ? ` The Company paid ${l.bounty} gold for the cores.` : ''}`
    : l.what === 'tribute' ? `${when} they agreed to pay you tribute.`
    : l.what === 'refused' ? `${when} you demanded tribute, and they would not pay.`
    : `${when} you took it.`
  const after = l.what === 'raid' ? 'They have put up their wall and hardened their wardens. Every Crew settlement has heard.' : 'Every Crew settlement has heard.'
  return h('div', { class: 'struck-box' }, icon(l.what === 'raid' ? 'cores' : 'purse', 'tile'), h('div', {}, h('b', {}, text), h('span', {}, after)))
}

/** The two roads, mockup 6: trade and take, each as a card. */
export function crewRoads(app: App, s: GameState, p: PredecessorSettlement): HTMLElement | null {
  if (!crewOn() || p.gone) return null
  const id = crewParty(p.id)
  const met = hasMet(s, id)
  const value = standing(s, id)
  const shut = crewShut(s, p)
  const u = armedChosen(app, s)
  const w = s.world.width

  // ---- trade ----
  // what selling to them pays a turn: the standing purchase in force, or the best one they would sign
  const has = agreementsWith(s, id).find(a => a.term === 'purchase')
  const made = (g: GoodId) => s.settlements.reduce((a, st) => a + (st.owner === 0 ? st.lastProduced[g] ?? 0 : 0), 0)
  const best = MANUFACTURED.filter(g => made(g) > 0).map(g => { const price = purchasePrice(s, p, g); return { g, gold: price * purchaseAmount(price) } }).sort((a, b) => b.gold - a.gold)[0]
  const figure = shut ? 'closed to you' : has ? `now · ${fmt((has.amount ?? 0) * (has.price ?? 0))} gold a turn` : best ? `about ${fmt(best.gold)} gold a turn for your ${goodWord(best.g)}` : 'nothing of yours to sell them yet'
  const j = joining(s, p, value)
  const next = j.lines.find(l => !l.ok)
  const paying = agreementsWith(s, id).some(a => a.term === 'crewTribute')
  const trade = h('div', { class: 'road trade' + (shut ? ' shut' : '') },
    h('div', { class: 'road-head' }, h('span', { class: 'road-name' }, 'Trade'), h('span', { class: 'road-fig' }, figure)),
    h('p', { class: 'road-text' }, shut ? shut : 'Premiums that grow with standing, barter, their teaching and your agent. Add a standing purchase, a guide to their country, or protection paid in crop.'))
  if (met && !shut) {
    trade.append(h('p', { class: 'road-join' + (j.all ? ' all' : '') }, icon('joining', 'inline'),
      j.all ? `Join you: ${j.met} of ${j.of} met. They will ask.` : `Join you: ${j.met} of ${j.of} met. ${next ? next.text + '.' : ''}`))
    trade.append(h('div', { class: 'road-acts' }, button('Make an offer', () => app.open({ kind: 'crewOffer', crew: p.id }), 'small')))
  } else if (!met) trade.append(h('p', { class: 'road-join' }, 'You have not met them yet. They speak when your people next see theirs.'))

  // ---- take ----
  const known = hoardKnown(s, p)
  const left = hoardOf(p)
  const empty = left.cores + left.attar === 0
  const hoard = h('div', { class: 'hoard-box' }, icon('cores', 'tile'),
    h('div', {},
      h('b', {}, empty ? 'Their hoard is gone' : known.exact ? `Their hoard: about ${fmt(known.about)} gold` : `Their hoard: ${fmt(known.low)} to ${fmt(known.high)} gold`),
      h('span', {}, empty ? 'every core and all the attar has been carried off' : `cores and attar never shipped to the Company · ${p.agent ? "your agent's estimate" : known.exact ? 'what your people saw of it' : 'nobody of yours has counted it'}`)))
  const take = h('div', { class: 'road take' },
    h('div', { class: 'road-head' }, h('span', { class: 'road-name' }, 'Take'), h('span', { class: 'road-fig' }, defenceWords(s, p))),
    hoard)
  const last = struckBox(s, p)
  if (last) take.append(last)
  take.append(h('p', { class: 'road-text' }, struck(s, p)
    ? 'They remember what you did, and neither trade with you nor teach you while they do. A second raid finds half as much, behind a wall.'
    : 'Raid it, take it, or demand tribute. Their teaching ends, every Crew settlement hears, and trade with all of them turns to refusal. The Company pays a bounty on the cores.'))
  if (paying) {
    const t = tributeATurn(p)
    take.append(h('p', { class: 'road-plan' }, `They pay you ${t.amount} ${goodWord(t.crop)}${t.cores ? ` and ${t.cores} cores` : ''} a turn, for as long as they are afraid of you. Keep an armed unit within ${plural(C.crew.tribute.within, 'tile')} of them, or the fear fades.`))
  }
  if (p.intent) {
    const beside = u && dist(w, u.tile, p.tile) <= 1
    const odds = u ? crewOdds(s, u, p, p.intent) : null
    const wardens = wardensOf(s, p).standing
    const what = p.intent === 'raid' ? 'A raid is planned.' : 'You mean to take it.'
    const how = p.intent === 'raid'
      ? `It carries off ${Math.ceil(left.cores * C.crew.raid.share)} cores and ${Math.ceil(left.attar * C.crew.raid.share)} attar if it wins.`
      : `${wardens ? `${wardens === 1 ? 'One warden stands' : `${wardens} wardens stand`}, to be beaten one at a time, and then its people.` : 'No warden stands. Its people are next.'} ${takenPeople(p)} of its ${crewPop(p)} people would stay, bitter.`
    take.append(h('p', { class: 'road-plan' }, h('b', {}, what), ` ${how} `,
      u ? `Your ${unitWord(u)}${beside ? ' beside them' : ''} would win ${oddsWords(odds ?? 0).toLowerCase()}. Hold ${p.name} on the map with it: the odds show before you let go.` : `Tap an armed unit, then hold ${p.name} on the map: the odds show before you let go.`))
  }
  const plan = (intent: 'raid' | 'take' | null, said: string) => { if (app.dispatch({ t: 'planCrew', crew: p.id, intent }, said)) app.renderSheet() }
  const tributeWhy = tributeProblem(s, u, p)
  const acts = h('div', { class: 'road-acts' })
  if (!paying) acts.append(button('Demand tribute', () => {
    if (tributeWhy) { app.toast(tributeWhy); return }
    app.dispatch({ t: 'demandTribute', unit: u!.id, crew: p.id }, wouldPay(s, u!, p) ? 'They will pay' : 'They would not pay')
  }, 'small' + (tributeWhy ? ' wont' : '')))
  if (p.intent !== 'raid' && !empty) acts.append(button('Plan a raid', () => plan('raid', 'A raid is planned'), 'small danger'))
  if (p.intent !== 'take') acts.append(button('Plan to take it', () => plan('take', 'You mean to take it'), 'small' + (empty ? ' danger' : '')))
  if (p.intent) acts.append(button('Call it off', () => plan(null, 'Called off'), 'small ghost'))
  take.append(acts)
  if (u && !tributeWhy && !paying) take.append(h('p', { class: 'road-note' }, wouldPay(s, u, p) ? `With your ${unitWord(u)} beside them, they would pay.` : `Their wardens are a match for your ${unitWord(u)}. They would say no, and every Crew settlement would hear all the same.`))
  return section('Take or trade', trade, take)
}

// ---- an offer to a settlement of the Crew --------------------------------------------------------------

/** What a settlement of the Crew takes, each as one tap that says what it costs and what it brings:
 *  a standing purchase, a guide, protection, and a gift. */
export function crewOfferSheet(app: App, s: GameState, crew: number): HTMLElement {
  const p = s.predecessors[crew]
  const info = p ? partyInfo(s, crewParty(p.id)) : null
  if (!p || !info || p.gone) return app.renderQueue()
  const id = crewParty(p.id)
  const value = standing(s, id)
  const shut = crewShut(s, p)
  const panel = h('div', { class: 'panel crew-offer' },
    h('div', { class: 'sheet-head hero' },
      button('‹', () => app.back(), 'back'),
      partyBadge(s, id, 'large'),
      h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, `An offer to ${p.name}`), h('div', { class: 'says' }, shut ? `“${shut}”` : `“${info.speaker}. Tell me what you have in mind.”`))))
  if (!crewOn()) { panel.append(h('p', { class: 'muted' }, 'Dealing with the Crew beyond trade at their gate is not in this build yet.')); return panel }
  if (shut) return panel
  const row = (pic: Element, title: string, sub: string, problem: string | null, act: () => void) =>
    h('button', { class: 'term-row pick' + (problem ? ' off' : ''), type: 'button', 'aria-disabled': problem ? 'true' : null, onClick: () => { if (problem) app.toast(problem); else act() } },
      h('span', { class: 'term-pic' }, pic),
      h('span', { class: 'term-main' }, h('span', { class: 'term-title' }, title), h('span', { class: 'term-sub' }, problem ? `“${problem}”` : sub)))
  const P = C.crew.purchase
  // a standing purchase: the goods the colony makes or holds that they take, the dearest first
  const mine = s.settlements.filter(x => x.owner === 0)
  const has = agreementsWith(s, id).find(a => a.term === 'purchase')
  // what the colony makes first, then what it only holds; the dearest of each first
  const makes = (g: GoodId) => mine.reduce((a, st) => a + (st.lastProduced[g] ?? 0), 0)
  const goods = MANUFACTURED.filter(g => mine.reduce((a, st) => a + (st.lastProduced[g] ?? 0) + st.stock[g], 0) > 0)
    .map(g => ({ g, price: purchasePrice(s, p, g) })).sort((a, b) => Number(makes(b.g) > 0) - Number(makes(a.g) > 0) || b.price * purchaseAmount(b.price) - a.price * purchaseAmount(a.price)).slice(0, 4)
  const buys = has
    ? [h('p', { class: 'muted' }, `They buy ${has.amount} ${goodWord(has.good!)} a turn at ${has.price} gold each, for ${plural(Math.max(0, has.until - s.turn), 'more turn')}.`)]
    : goods.length ? goods.map(({ g, price }) => {
      const n = purchaseAmount(price)
      return row(goodMark(g, 'tile'), `${n} ${goodWord(g)} a turn`, `they pay ${price} gold each, ${n * price} a turn, for ${P.turns} turns. No charge, and the price does not fall`, purchaseProblem(s, p, g),
        () => { if (app.dispatch({ t: 'crewPurchase', crew: p.id, good: g }, 'Agreed')) app.back() })
    }) : [h('p', { class: 'muted' }, 'They buy what is made, not what is grown: linen, cordage, dye, attar, cores, metal. You have none yet.')]
  panel.append(section('A standing purchase: they buy, every turn', h('div', { class: 'term-list' }, buys),
    h('p', { class: 'temper' }, value > 0 ? `Their price carries ${Math.round(Math.min(C.crew.premium.most, C.crew.premium.perPoint * value) * 100)} per cent for your standing with them, and rises with it.` : `Their price rises ${Math.round(C.crew.premium.perPoint * 100)} per cent for each point of standing above nought.`)))
  // a guide
  const cost = guideCost(s, p)
  const sites = guideSites(s, p)
  panel.append(section('A guide', h('div', { class: 'term-list' },
    row(icon('guide', 'tile'), 'A guide to their country', `${cost ? `${cost} gold` : 'the gift they remember pays for it'}. The fog lifts round the best ground to found on within ${C.crew.guide.reach} tiles of them`, guideProblem(s, p),
      () => { if (app.dispatch({ t: 'guide', crew: p.id }, 'Their guide showed you the ground')) { app.closeSheet(); if (sites[0] !== undefined) app.focus(sites[0]) } }))))
  // protection
  const posts: (Settlement | null)[] = protectable(s, p)
  const crop = p.teaches as GoodId
  const R = C.crew.protection
  if (!posts.length) posts.push(null)
  panel.append(section('Protection, paid in crop', h('div', { class: 'term-list' }, posts.slice(0, 3).map(st =>
    row(icon('shield', 'tile'), st ? `A warden at ${st.name}` : 'A warden at a settlement of yours', `${C.predecessors.storePerTurn} ${goodWord(crop)} a turn from its store, for ${R.turns} turns. Its people resist twice as hard, and nobody rides against its ground`, protectionProblem(s, p, st, value),
      () => { if (st && app.dispatch({ t: 'protection', crew: p.id, settlement: st.id }, 'A warden is posted')) app.back() })))))
  // a gift, and an agent
  const gifts = recordOf(s, id).gifts.length
  panel.append(section('And', h('div', { class: 'term-list' },
    row(icon('gift', 'tile'), 'A gift', gifts ? 'they remember one already, so the next counts half' : `every ${C.diplomacy.gift.per} gold's worth is a point of standing, and it buys a guide`, null, () => app.open({ kind: 'gift', party: id })),
    row(icon('agent', 'tile'), p.agent ? 'Your agent lives there' : 'An agent', p.agent ? `${plural(s.turn - (p.agentSince ?? s.turn), 'turn')} so far. Better terms, and their alarm rises more slowly` : 'walk a colonist to stand beside them, and station them from this sheet. Better terms, slower alarm, and they count the hoard',
      null, () => app.back()))))
  panel.append(h('p', { class: 'temper' }, `${joiningPeople(p)} people live here. If they ever ask to join you, all of them come.`))
  return panel
}

/** A settlement of the Crew that is one no longer: taken, or joined. */
export function crewGoneSheet(app: App, s: GameState, p: PredecessorSettlement): HTMLElement {
  const g = p.gone!
  const st = s.settlements[g.settlement]
  return h('div', { class: 'panel' },
    h('div', { class: 'sheet-head hero' }, button('‹', () => app.back(), 'back'), h('span', { class: 'hero-pic' }, goodMark(p.teaches, 'hero')),
      h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, p.name), h('div', { class: 'muted sub' }, g.how === 'joined' ? `Joined you on turn ${g.turn}` : `Taken on turn ${g.turn}`))),
    h('p', { class: 'muted' }, g.how === 'joined'
      ? `${p.name} chose to join you. Its people are yours, of free standing, and still teach ${goodWord(p.teaches as GoodId)} to any colonist you bring.`
      : `${p.name} is yours. They tell it now as the year the Company's people came back, and took it.`),
    st && st.owner === 0 ? button(`Open ${st.name}`, () => app.open({ kind: 'settlement', id: st.id }), 'primary') : null)
}

/** What a Crew settlement's mark over the map says, or null where it has none: what is planned
 *  against it, that it pays tribute, or that it is hostile. Only for one the player has found. */
export function crewMark(s: GameState, p: PredecessorSettlement): { text: string; cls: string } | null {
  if (!crewOn() || p.gone || !p.scouted) return null
  if (p.intent) return { text: p.intent === 'raid' ? 'A raid planned' : 'To be taken', cls: 'yours' }
  if (agreementsWith(s, crewParty(p.id)).some(a => a.term === 'crewTribute')) return { text: 'Pays tribute', cls: 'yours' }
  if (standing(s, crewParty(p.id)) <= C.diplomacy.crew.hostileAt) return { text: 'Hostile', cls: 'theirs' }
  return null
}

export { muted }
