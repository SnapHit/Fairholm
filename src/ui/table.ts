// The table: a deal built term by term, what the player gives on one side and what they ask on the
// other, and what binds both under them. Build brief "diplomacy and conquest" (docs/builds), section
// 7 and mockup 4. The party's face answers as terms go on, a balance shows how far the deal is from
// a yes, and where one change would tip it the table names the change as one tap.
//
// The deal being built is kept here, one a party, until it is struck or cleared. It is the
// interface's own: nothing of it is in the game until Propose, which is one action with its Undo.
//
// Also here: word that is waiting, as its card and on its party's sheet; what an agreement in force
// reads as; and what an agent reports.

import type { GameState, PartyId, Deal, Term, TermKind, GoodId, Agreement, Message } from '../sim/state'
import { GOODS } from '../sim/state'
import { C } from '../sim/constants'
import { partyInfo } from '../sim/diplomacy'
import { diplomacyOf, partyOf, hasMet, charterParty, openMessage, bindsYou } from '../sim/ledger'
import {
  weigh, tip, reply, balance, termWorth, termProblem, termTurns, emptyDeal, mapsWorth, agentFrom, canSend, purseOf, agentReport,
  TERM_SIDES, type Side, type Weighing,
} from '../sim/table'
import { wordCard } from '../sim/word'
import { handedBack } from '../sim/table'
import { warOn, warWith, concedes, aimWords } from '../sim/war'
import { warMeter } from './war'
import { tableSettles } from '../sim/ultimatum'
import { livingRivals, rivalView } from '../sim/between'
import { livesBy } from '../sim/rivals'
import { sellPrice } from '../sim/market'
import { h, button, muted, fmt, plural } from './dom'
import { WANT_WORDS } from './theme'
import { icon, type IconName } from './icons'
import { GOOD_WORDS } from './selectors'
import { section } from './sheets'
import { partyBadge } from './diplomacy'
import type { App } from './app'

const goodWord = (g: GoodId) => GOOD_WORDS[g].toLowerCase()
const St = () => C.diplomacy.table.steps

// ---- the deal being built --------------------------------------------------------------------------

const drafts = new Map<PartyId, Deal>()

/** The deal on the table with a party, as far as it has been built. */
export function draftFor(id: PartyId): Deal {
  let d = drafts.get(id)
  if (!d) { d = emptyDeal(); drafts.set(id, d) }
  return d
}
/** Put a deal on the table with a party: their own offer, to change, or a term to begin from. */
export function setDraft(id: PartyId, deal: Deal | null) {
  if (deal) drafts.set(id, { give: deal.give.map(t => ({ ...t })), ask: deal.ask.map(t => ({ ...t })), both: deal.both.map(t => ({ ...t })) })
  else drafts.delete(id)
}

// ---- a term, as the table shows it -------------------------------------------------------------------

const TERM_ICON: Record<TermKind, IconName> = {
  line: 'boundary', passage: 'passage', purchase: 'contract', goods: 'swap', gold: 'coin', tribute: 'purse', maps: 'map', agent: 'agent',
  recall: 'anchor', pact: 'shield', jointWar: 'swords', truce: 'truce', cede: 'keys', pledge: 'pledge',
}
/** The picture for a term: the good itself where it is about one. */
function termIcon(t: Term): IconName { return (t.kind === 'goods' || t.kind === 'purchase') && t.good ? t.good : TERM_ICON[t.kind] }

/** A term's name and one line saying what it does, from the player's side of the table. */
export function termLines(s: GameState, id: PartyId, t: Term, side: Side): { title: string; sub: string } {
  const turns = termTurns(t)
  const forTurns = turns ? `for ${turns} turns` : ''
  const yours = side === 'give'
  switch (t.kind) {
    case 'gold': return { title: `${fmt(t.amount ?? 0)} gold`, sub: 'once' }
    case 'tribute': return { title: `${t.amount} gold a turn`, sub: forTurns }
    case 'goods': return { title: `${t.amount} ${goodWord(t.good!)}`, sub: yours ? 'from your stores, once' : 'sent to your first settlement, once' }
    case 'purchase': return yours
      ? { title: `${t.amount} ${goodWord(t.good!)} a turn`, sub: `they pay ${t.price} gold each, ${(t.amount ?? 0) * (t.price ?? 0)} a turn, ${forTurns}` }
      : { title: `${t.amount} ${goodWord(t.good!)} a turn`, sub: `you pay ${t.price} gold each, ${(t.amount ?? 0) * (t.price ?? 0)} a turn, ${forTurns}` }
    case 'line': return { title: 'A line', sub: `neither founds within ${C.diplomacy.line.radius} tiles of the other, ${forTurns}` }
    case 'passage': return yours ? { title: 'Passage across your ground', sub: forTurns } : { title: 'Passage across their ground', sub: `your soldiers cross it without wearing on them, ${forTurns}` }
    case 'recall': return yours ? { title: 'Your raiders kept home', sub: `none within ${C.diplomacy.table.raiderSeenWithin} tiles of their settlements and ships, ${forTurns}` } : { title: 'Their raiders kept home', sub: `none sent against your ships, ${forTurns}` }
    case 'maps': { const m = mapsWorth(s, id); return { title: 'Maps exchanged', sub: `you show ${plural(m.toThem, 'tile')} they have not seen, they show ${m.toYou}` } }
    case 'agent': { const from = agentFrom(s, t.settlement); return { title: 'An agent', sub: from ? `a colonist from ${from.st.name} lives with them and reports` : 'a colonist of yours lives with them and reports' } }
    case 'pact': return { title: 'A defence pact', sub: `each joins the war if the other is attacked, ${forTurns}` }
    case 'jointWar': return { title: `War on ${t.against !== undefined ? s.charters[t.against]?.name ?? 'them' : 'them'}, together`, sub: 'until there is peace' }
    case 'truce': return { title: 'A truce', sub: warOn() ? `the war ends, ${forTurns}. What is held and not named here goes back` : `the war ends, each keeping what it holds, ${forTurns}` }
    case 'cede': {
      const st = t.settlement !== undefined ? s.settlements[t.settlement] : undefined
      // one taken by force and held for the peace is kept as any kept settlement is
      const taken = !yours && st?.occupied?.by === 0
      return { title: st?.name ?? 'A settlement', sub: yours ? `handed over to them, with its ${plural(st?.colonists.length ?? 0, 'person', 'people')}` : taken ? `yours for good: you hold it already. Its people are bitter for ${C.war.fall.bitterTurns} turns` : 'handed over to you, with its people' }
    }
    case 'pledge': return { title: 'Their pledge', sub: 'ships against the Company when you declare' }
  }
}

/** What an agreement in force reads as, in full, on its party's sheet. */
export function agreementLong(s: GameState, a: Agreement): { icon: IconName; text: string } {
  const by = a.by ?? 'both'
  switch (a.term) {
    case 'line': return { icon: 'boundary', text: `A line: neither founds within ${C.diplomacy.line.radius} tiles of the other` }
    case 'recall': return { icon: 'anchor', text: by === 'both' ? "No raiders in each other's waters" : by === 'you' ? 'Your raiders keep out of their waters' : 'Their raiders keep out of yours' }
    case 'passage': return { icon: 'passage', text: by === 'you' ? 'They have passage across your ground' : 'You have passage across their ground' }
    case 'purchase': return { icon: a.good ?? 'contract', text: by === 'you' ? `They buy ${a.amount} ${goodWord(a.good!)} a turn at ${a.price} gold` : `They sell you ${a.amount} ${goodWord(a.good!)} a turn at ${a.price} gold` }
    case 'tribute': return { icon: 'purse', text: by === 'you' ? `You pay them ${a.amount} gold a turn` : `They pay you ${a.amount} gold a turn` }
    case 'pact': return { icon: 'shield', text: 'A defence pact: each joins the war if the other is attacked' }
    case 'jointWar': return { icon: 'swords', text: `At war together with ${a.against !== undefined ? s.charters[a.against]?.name ?? 'another charter' : 'another charter'}` }
    case 'truce': return { icon: 'truce', text: 'A truce: neither attacks the other' }
    case 'agent': return { icon: 'agent', text: 'Your agent lives with them' }
    case 'pledge': return { icon: 'sail', text: 'Their ships are pledged to you when you declare' }
    case 'floor': return { icon: a.good ?? 'contract', text: `You keep ${goodWord(a.good!)} above ${a.price} gold` }
    case 'protection': return { icon: 'shield', text: `Their warden stands at ${a.settlement !== undefined ? s.settlements[a.settlement]?.name ?? 'your settlement' : 'your settlement'}, for ${a.amount} ${goodWord(a.good!)} a turn` }
    case 'crewTribute': return { icon: 'purse', text: 'They pay you tribute while they are afraid of you' }
  }
}

/** The agreements in force with a party, each with how long it has to run and a way to end it. */
export function inForceSection(app: App, s: GameState, id: PartyId): HTMLElement | null {
  const list = diplomacyOf(s).agreements.filter(a => a.party === id)
  if (!list.length) return null
  const rows = list.map(a => {
    const long = agreementLong(s, a)
    const left = a.open ? (a.term === 'pledge' ? 'until you declare' : a.term === 'jointWar' ? 'until peace' : 'while it lasts') : `${plural(Math.max(0, a.until - s.turn), 'turn')} left`
    const missed = (a.missed ?? 0) > 0 ? h('small', { class: 'unfilled' }, `unfilled ${plural(a.missed ?? 0, 'turn')}: broken at ${C.diplomacy.table.missedBreak}`) : null
    const breaks = bindsYou(a) && a.term !== 'agent'
    const end = a.term === 'floor' ? null : button(a.term === 'agent' ? 'Call home' : breaks ? 'End early' : 'Let them off', () => {
      app.dispatch({ t: 'endAgreement', agreement: a.id }, a.term === 'agent' ? 'Your agent is coming home' : breaks ? 'Ended early: a break' : 'Ended')
    }, 'small ghost')
    return h('div', { class: 'ledger-row term' },
      h('span', { class: 'what' }, icon(long.icon, 'pill'), h('span', { class: 'term-text' }, long.text, h('small', {}, left), missed)),
      end)
  })
  const any = list.some(a => bindsYou(a) && a.term !== 'agent' && a.term !== 'floor')
  return section('In force', h('div', { class: 'ledger' }, rows), any ? h('p', { class: 'temper' }, `Ending early what you are bound by is a break: ${C.diplomacy.agreement.brokenWeight} with them for ${C.diplomacy.agreement.brokenTurns} turns, and good faith down ${-C.diplomacy.goodFaith.broken}.`) : null)
}

// ---- the table ---------------------------------------------------------------------------------------

/** The word under the balance: how far the deal is from a yes. */
function balanceWord(w: Weighing): string {
  if (w.empty) return 'nothing yet'
  if (w.problem) return 'not this'
  if (w.ok) return w.gives > 0 && w.gets >= w.need * 1.5 ? 'generous' : 'they would take it'
  return w.need > 0 && w.gets >= w.need * 0.8 ? 'nearly' : 'far off'
}

function balanceMeter(w: Weighing): HTMLElement {
  const at = balance(w)
  const knob = h('i', { class: 'knob' + (w.ok ? ' yes' : '') })
  knob.style.setProperty('--at', at.toFixed(4))
  const tick = h('i', { class: 'tick' })
  tick.style.setProperty('--at', '0.5')
  const word = balanceWord(w)
  return h('div', { class: 'standing balance', role: 'img', 'aria-label': `The balance: ${word}.` },
    h('span', { class: 'track' }, tick, knob),
    h('span', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, 'they want more'), h('b', { class: w.ok ? 'yes' : '' }, word), h('span', {}, 'generous')))
}

/** One pair of minus and plus round a figure a player dials. */
function stepper(label: string, onStep: (by: number) => void): HTMLElement {
  return h('span', { class: 'stepper' },
    h('button', { type: 'button', 'aria-label': `Less: ${label}`, onClick: (e: Event) => { e.stopPropagation(); onStep(-1) } }, '−'),
    h('span', { class: 'fig' }, label),
    h('button', { type: 'button', 'aria-label': `More: ${label}`, onClick: (e: Event) => { e.stopPropagation(); onStep(1) } }, '+'))
}

function termRow(app: App, s: GameState, id: PartyId, deal: Deal, side: Side, index: number, w: Weighing): HTMLElement {
  const t = deal[side][index]
  const lines = termLines(s, id, t, side)
  const worth = termWorth(s, id, t, side)
  const bad = w.problem && w.problem.side === side && w.problem.index === index
  const redraw = () => app.renderSheet()
  const steps: HTMLElement[] = []
  const dial = (key: 'amount' | 'price', step: number, least: number, label: string) => steps.push(stepper(label, by => { t[key] = Math.max(least, (t[key] ?? 0) + by * step); redraw() }))
  if (t.kind === 'gold') dial('amount', St().gold, St().gold, `${fmt(t.amount ?? 0)} gold`)
  if (t.kind === 'tribute') dial('amount', St().tribute, St().tribute, `${t.amount} a turn`)
  if (t.kind === 'goods') dial('amount', St().goods, St().goods, `${t.amount}`)
  if (t.kind === 'purchase') { dial('amount', St().purchase, St().purchase, `${t.amount} a turn`); dial('price', St().price, 1, `${t.price} gold each`) }
  const net = worth.gets - worth.gives
  const toThem = net === 0 ? null : h('span', { class: 'to-them ' + (net > 0 ? 'gain' : 'loss'), 'aria-label': `Worth ${net > 0 ? 'plus' : 'minus'} ${Math.abs(Math.round(net))} gold to them` }, `${net > 0 ? '+' : '−'}${fmt(Math.abs(Math.round(net)))}`)
  return h('div', { class: 'term-row' + (bad ? ' bad' : '') },
    h('span', { class: 'term-pic' }, icon(termIcon(t), 'tile')),
    h('div', { class: 'term-main' },
      h('div', { class: 'term-title' }, lines.title),
      h('div', { class: 'term-sub' }, bad ? w.problem!.words : lines.sub),
      steps.length ? h('div', { class: 'term-steps' }, steps) : null),
    h('div', { class: 'term-side' },
      h('button', { class: 'term-x', type: 'button', 'aria-label': `Take out ${lines.title}`, onClick: () => { deal[side].splice(index, 1); redraw() } }, '×'),
      toThem))
}

/** The table, mockup 4. */
export function tableSheet(app: App, s: GameState, id: PartyId): HTMLElement {
  const info = partyInfo(s, id)
  if (!info || info.kind !== 'charter') return app.renderQueue()
  const deal = draftFor(id)
  const w = weigh(s, id, deal)
  const panel = h('div', { class: 'panel table' },
    h('div', { class: 'sheet-head hero' },
      button('‹', () => app.back(), 'back'),
      partyBadge(s, id, 'large'),
      h('div', { class: 'sheet-title' },
        h('div', { class: 'h' }, `An offer to ${info.name}`),
        h('div', { class: 'says' }, `“${reply(s, id, deal)}”`))))
  if (!C.flags.diplomacyTable) { panel.append(h('p', { class: 'muted' }, 'The table is not in this build yet. The game runs without it.')); return panel }
  if (!hasMet(s, id)) { panel.append(h('p', { class: 'muted' }, 'You have not met them yet, so there is no one to put an offer to.')); return panel }
  // at war: how it stands, and whether they will make peace on the player's terms
  const war = warOn() ? warWith(s, partyOf(id).n) : null
  if (war) {
    const won = concedes(s, partyOf(id).n)
    panel.append(h('div', { class: 'war-box slim' },
      h('div', { class: 'who' }, war.aim ? `At war, to ${aimWords(s, war.aim, 'you')}` : 'At war, with no aim named'),
      warMeter(war),
      h('p', { class: 'weighing' }, won ? 'They make peace on your terms: what you went to war for costs them nothing more.' : war.by === 'them' && war.theirAim && war.theirAim.kind !== 'stand' ? `They went to war to ${aimWords(s, war.theirAim, 'them')}. Give them that and they make peace; anything less costs more until the war turns.` : `A truce is worth ${C.diplomacy.table.trucePoint} gold to them for each point of the meter your way, and costs you as much for each point theirs.`)))
  }
  // an ultimatum of theirs is waiting: what would settle it here in the gold's place
  const settles = tableSettles(s, id, w.gets, w.gives)
  if (settles) panel.append(h('div', { class: 'war-box slim ultimatum' },
    h('div', { class: 'who' }, `Their ultimatum asks ${fmt(settles.asked)} gold`),
    h('p', { class: 'weighing' }, settles.ok ? `This deal is worth ${fmt(settles.worth)} gold more to them than it costs them. It settles the matter in the gold's place.`
      : `A deal worth that much more to them than it costs them settles it in the gold's place: goods they want, passage, a line. ${w.empty ? 'Nothing is on the table yet.' : `This one is worth ${fmt(Math.max(0, settles.worth))}.`}`)))
  panel.append(balanceMeter(w))
  // in words, not arithmetic (decision 279)
  const wants = (WANT_WORDS.find(([at]) => w.factor <= at) ?? WANT_WORDS[WANT_WORDS.length - 1])[1]
  panel.append(h('p', { class: 'weighing' }, w.empty ? `They say yes to a deal worth ${wants}, and ask less as they come to trust you.`
    : w.gives > 0 ? `It is worth ${fmt(Math.round(w.gets))} gold to them and costs them ${fmt(Math.round(w.gives))}. They say yes once it is worth ${fmt(Math.ceil(w.need))}, ${wants}.`
    : `It is worth ${fmt(Math.round(w.gets))} gold to them and costs them nothing.`))
  const group = (title: string, side: Side) => {
    const rows = deal[side].map((_, i) => termRow(app, s, id, deal, side, i, w))
    return section(title, ...rows, h('button', { class: 'add-term', type: 'button', onClick: () => app.open({ kind: 'term', party: id, side }) }, '+ Add a term'))
  }
  panel.append(group('You give', 'give'), group('You ask', 'ask'), group('Both agree', 'both'))
  // what a truce hands back that the terms do not name: said, so nothing changes hands unseen
  const back = handedBack(s, id, deal)
  if (back.toThem.length || back.toYou.length) {
    const row = (st: { name: string }, mine: boolean) => h('div', { class: 'term-row returns' },
      h('span', { class: 'term-pic' }, icon('keys', 'tile')),
      h('div', { class: 'term-main' }, h('div', { class: 'term-title' }, mine ? `${st.name} comes back to you` : `${st.name} goes back to them`),
        h('div', { class: 'term-sub' }, mine ? 'They hold it for the peace. A truce returns it unless you hand it over.' : 'You hold it for the peace. A truce returns it unless you ask for it: add it under You ask.')))
    panel.append(section('With the peace', ...back.toYou.map(st => row(st, true)), ...back.toThem.map(st => row(st, false))))
  }
  const t = tip(s, id, deal)
  if (t && !w.problem) {
    panel.append(h('div', { class: 'tip' }, h('span', {}, /^Take out/.test(t.label) ? `They would say yes without ${t.label.replace(/^Take out /, '')}.` : `They would say yes with ${t.label.replace(/^Add /, '')} more from you.`),
      button(t.label, () => { setDraft(id, t.deal); app.renderSheet() }, 'small')))
  } else if (t && w.problem) {
    panel.append(h('div', { class: 'tip' }, h('span', {}, w.problem.words), button(t.label, () => { setDraft(id, t.deal); app.renderSheet() }, 'small')))
  }
  panel.append(h('div', { class: 'table-acts' },
    button('Propose', () => {
      if (w.empty) { app.toast('There is nothing on the table yet.'); return }
      if (app.dispatch({ t: 'propose', party: id, deal }, `${info.name} agreed`)) { setDraft(id, null); app.back() }
    }, 'primary' + (w.ok ? '' : ' wont')),
    button('Clear', () => { setDraft(id, null); app.renderSheet() }, '')))
  return panel
}

// ---- adding a term -----------------------------------------------------------------------------------

interface Pick { term: Term; title: string; sub: string; problem: string | null }

/** Every term that could go on one side of the table with a party, each ready to add with sensible
 *  figures, and each that cannot be added saying why in their words. */
function picks(s: GameState, id: PartyId, side: Side): Pick[] {
  const ch = s.charters[partyOf(id).n]
  const out: Pick[] = []
  const add = (term: Term, only = false) => {
    const problem = termProblem(s, id, term, side)
    if (only && problem) return
    const l = termLines(s, id, term, side)
    out.push({ term, title: l.title, sub: l.sub, problem })
  }
  const kinds = (Object.keys(TERM_SIDES) as TermKind[]).filter(k => TERM_SIDES[k].includes(side))
  const round = (n: number, step: number) => Math.max(step, Math.floor(n / step) * step)
  for (const kind of kinds) {
    if (kind === 'gold') add({ kind, amount: side === 'give' ? round(Math.min(100, s.charters[0].gold), St().gold) : round(Math.min(100, purseOf(s, ch)), St().gold) })
    else if (kind === 'tribute') add({ kind, amount: St().tribute })
    else if (kind === 'goods') {
      const mine = s.settlements.filter(x => x.owner === 0)
      const goods = side === 'give' ? GOODS.filter(g => g !== 'food' && g !== 'gold' && mine.reduce((a, st) => a + st.stock[g], 0) >= St().goods) : livesBy(ch.id).filter(g => canSend(s, ch, g) >= 1)
      for (const g of goods) {
        const most = side === 'give' ? mine.reduce((a, st) => a + st.stock[g], 0) : canSend(s, ch, g)
        add({ kind, good: g, amount: side === 'give' ? round(Math.min(20, most), St().goods) : Math.min(20, most) }, true)
      }
    } else if (kind === 'purchase') {
      const mine = s.settlements.filter(x => x.owner === 0)
      const goods = side === 'give' ? GOODS.filter(g => C.market.goods[g].traded && g !== 'food' && g !== 'gold' && mine.reduce((a, st) => a + (st.lastProduced[g] ?? 0) + st.stock[g], 0) >= St().purchase) : livesBy(ch.id).filter(g => canSend(s, ch, g, true) >= 1)
      for (const g of goods) add({ kind, good: g, amount: side === 'give' ? St().purchase : Math.min(St().purchase, canSend(s, ch, g, true)), price: side === 'give' ? sellPrice(s, g) : sellPrice(s, g) + 1 }, true)
    } else if (kind === 'cede') {
      const list = side === 'give' ? s.settlements.filter(x => x.owner === 0 && x.tile !== s.charters[0].landing) : s.settlements.filter(x => x.owner === ch.id && x.seen)
      for (const st of list) add({ kind, settlement: st.id })
    } else if (kind === 'jointWar') {
      for (const x of livingRivals(s)) if (x.id !== ch.id && hasMet(s, charterParty(x.id))) add({ kind, against: x.id })
    } else add({ kind })
  }
  return out
}

/** Add a term: a list for one side of the table, each a tap. */
export function termSheet(app: App, s: GameState, id: PartyId, side: Side): HTMLElement {
  const info = partyInfo(s, id)
  if (!info) return app.renderQueue()
  const deal = draftFor(id)
  const title = side === 'give' ? 'Something you give' : side === 'ask' ? 'Something you ask' : 'Something both agree'
  const panel = h('div', { class: 'panel table term-pick' },
    h('div', { class: 'sheet-head hero' },
      button('‹', () => app.back(), 'back'),
      h('span', { class: 'hero-pic' }, icon('scales', 'hero')),
      h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, title), h('div', { class: 'muted sub' }, `At the table with ${info.name}. Amounts and prices can be changed once a term is on it.`))))
  const all = picks(s, id, side).filter(p => !deal[side].some(t => t.kind === p.term.kind && t.good === p.term.good && t.settlement === p.term.settlement && t.against === p.term.against))
  const can = all.filter(p => !p.problem), cannot = all.filter(p => p.problem)
  const rowOf = (p: Pick) => h('button', { class: 'term-row pick' + (p.problem ? ' off' : ''), type: 'button', 'aria-disabled': p.problem ? 'true' : null, onClick: () => {
    if (p.problem) { app.toast(p.problem); return }
    deal[side].push({ ...p.term })
    app.back()
  } },
    h('span', { class: 'term-pic' }, icon(termIcon(p.term), 'tile')),
    h('span', { class: 'term-main' }, h('span', { class: 'term-title' }, p.title), h('span', { class: 'term-sub' }, p.problem ? `“${p.problem}”` : p.sub)))
  // the terms there is one of first, then goods once, then goods every turn, each under its own heading
  const plain = can.filter(p => p.term.kind !== 'goods' && p.term.kind !== 'purchase')
  const once = can.filter(p => p.term.kind === 'goods'), every = can.filter(p => p.term.kind === 'purchase')
  if (plain.length) panel.append(h('div', { class: 'term-list' }, plain.map(rowOf)))
  if (once.length) panel.append(section(side === 'give' ? 'Goods from your stores, once' : 'Goods of theirs, once', h('div', { class: 'term-list' }, once.map(rowOf))))
  if (every.length) panel.append(section(side === 'give' ? 'A standing purchase: they buy, every turn' : 'A standing purchase: they sell, every turn', h('div', { class: 'term-list' }, every.map(rowOf))))
  if (!can.length) panel.append(h('p', { class: 'muted' }, 'Nothing more can go here now.'))
  if (cannot.length) panel.append(section('Not now', h('div', { class: 'term-list' }, cannot.map(rowOf))))
  return panel
}

// ---- word that is waiting ----------------------------------------------------------------------------

/** Word from a party that is waiting for an answer, as it stands on the party's own sheet: what
 *  they said, how long is left, what silence means, and the answers, each with what it does. */
export function wordBox(app: App, s: GameState, m: Message): HTMLElement | null {
  const card = wordCard(s, m)
  if (!card) return null
  const left = Math.max(1, m.until - s.turn)
  return h('div', { class: 'word-box' },
    h('div', { class: 'word-title' }, card.title),
    h('p', { class: 'word-said' }, `“${card.words}”`),
    h('p', { class: 'word-left' }, `${left === 1 ? 'This turn to answer.' : `${left} turns to answer.`} ${card.silence}`),
    h('div', { class: 'card-actions answers' }, card.choices.map((c, i) =>
      h('button', { class: 'answer', type: 'button', onClick: () => app.dispatch({ t: 'answerWord', message: m.id, choice: i }, c.label) }, h('b', {}, c.label), h('span', {}, c.hint))),
      m.kind === 'offer' && m.deal ? button('Change it at the table', () => app.openTable(m.party, m.deal), 'small ghost') : null,
      m.kind === 'ultimatum' ? button('Offer something else at the table', () => app.openTable(m.party), 'small ghost') : null))
}

/** The word waiting from a party, if any, for its sheet. */
export function waitingWord(app: App, s: GameState, id: PartyId): HTMLElement | null {
  const m = openMessage(s, id)
  return m ? wordBox(app, s, m) : null
}

// ---- an agent's report ---------------------------------------------------------------------------------

/** What an agent living with a rival reports: where they mean to found, what they can field, what
 *  they are short of, what is wearing on them and how soon, and what they make of the others. */
export function agentSection(s: GameState, id: PartyId): HTMLElement | null {
  const r = agentReport(s, id)
  if (!r) return null
  const item = (pic: IconName, text: string) => h('div', { class: 'report-line' }, icon(pic, 'pill'), h('span', {}, text))
  return section('Your agent reports',
    h('div', { class: 'report' },
      item('keys', r.founding), item('cannon', r.arming), item(r.shortOf, r.short),
      r.wearing.map(x => item('scales', x)), r.others.map(x => item('banner', x))),
    h('p', { class: 'temper' }, `Living there ${plural(s.turn - r.since, 'turn')}. With an agent they take a deal a tenth easier, and war comes with two turns of warning, not one.`))
}

// ---- what the others have agreed among themselves ------------------------------------------------------

/** What the rivals have agreed among themselves, for who you know: lines, pacts and wars between
 *  them, each with how long it has to run. A charter not yet met is not named. */
export function betweenSection(s: GameState): HTMLElement | null {
  const list = diplomacyOf(s).between
  if (!list.length) return null
  const name = (id: number) => hasMet(s, charterParty(id)) ? s.charters[id].name : 'a charter not yet met'
  const known = list.filter(d => hasMet(s, charterParty(d.a)) || hasMet(s, charterParty(d.b)))
  if (!known.length) return null
  const rows = known.map(d => {
    const what = d.term === 'line' ? 'a line between them' : d.term === 'pact' ? (d.againstYou ? 'a defence pact, and they name you as the reason' : 'a defence pact') : 'at war with each other'
    const first = name(d.a)
    const view = d.term === 'war' ? rivalView(s, d.a, d.b).lines.filter(l => l.weight < 0 && !/At war/.test(l.text)).sort((x, y) => x.weight - y.weight)[0] : undefined
    return h('div', { class: 'ledger-row term between' + (d.term === 'war' ? ' war' : d.againstYou ? ' against' : '') },
      h('span', { class: 'what' }, icon(d.term === 'line' ? 'boundary' : d.term === 'pact' ? 'shield' : 'swords', 'pill'),
        h('span', { class: 'term-text' }, `${first.charAt(0).toUpperCase()}${first.slice(1)} and ${name(d.b)}: ${what}`, view && hasMet(s, charterParty(d.a)) && hasMet(s, charterParty(d.b)) ? h('small', {}, `${view.text}.`) : null)),
      h('span', { class: 'lasts' }, `${plural(Math.max(0, d.until - s.turn), 'turn')}`))
  })
  return section('What the others have agreed among themselves', h('div', { class: 'ledger' }, rows))
}

export { muted }
