// War on a phone: declaring it with an aim, the war meter, a siege on the map, and the sheet for a
// settlement that has fallen. Build brief "diplomacy and conquest" (docs/builds), section 8, and its
// mockup 5.
//
// Like the rest of diplomacy it is pulled, not pushed: the aim is chosen from a party's sheet, the
// meter stands on that sheet and in who you know, and only what cannot wait is a card: a settlement
// asking for terms, a settlement fallen, word of peace. The meter is a sum that can be read: under
// it are the last things that moved it, each with what it was worth.

import type { GameState, PartyId, WarAim, Settlement, War } from '../sim/state'
import { C } from '../sim/constants'
import { partyInfo } from '../sim/diplomacy'
import { charterParty, partyOf, agreementsWith, bindsYou, diplomacyOf, agreementName } from '../sim/ledger'
import { pactPartners } from '../sim/between'
import { warWith, aimWords, aimMet, concedes, holderOf, holdOf, turnsToTerms, besiegerOf, asksTerms, onTheCoast, keptPeople, freedTo, companyCutOf, soldiersAt } from '../sim/war'
import { aimChoices, payMost, declareProblem, yourTerms } from '../sim/conquest'
import type { Scene } from '../render/scene'
import { h, button, muted, fmt, plural, clear } from './dom'
import { icon, type IconName } from './icons'
import { section } from './sheets'
import { partyBadge, partyColour } from './diplomacy'
import type { App } from './app'
import { crewMark } from './crew'
import { gatesAtRisk } from '../sim/company'

/** A mark on the meter as it is written: "+5", "−5", with a true minus. */
const mark = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`

const AIM_ICON: Record<WarAim['kind'], IconName> = { take: 'aimTake', coast: 'aimCoast', pay: 'aimPay', raiding: 'aimRaiding', stand: 'shield' }

/** An aim as a sentence begins it: "To take Carrick". */
function aimTitle(s: GameState, aim: WarAim, whose: 'you' | 'them'): string {
  const w = aimWords(s, aim, whose)
  return `To ${w}`
}

// ---- the war meter -------------------------------------------------------------------------------------

/** The word for where a war stands, as the player reads it. */
export function meterWord(w: War): string {
  const M = C.war.meter
  return w.meter >= M.peaceAt ? 'won' : w.meter >= 2 ? 'going your way' : w.meter > -2 ? 'even' : w.meter > M.truceAt ? 'going their way' : 'lost'
}

/** The war meter: a track from their way to yours with a knob where the war stands, a tick at each
 *  mark where a rule acts (they offer a truce, they make peace on your terms), and the word for it
 *  under the middle. It says the same to a screen reader in one label. */
export function warMeter(w: War): HTMLElement {
  const M = C.war.meter
  const at = (cls: string, v: number) => { const el = h('i', { class: cls }); el.style.setProperty('--at', ((Math.max(-M.most, Math.min(M.most, v)) + M.most) / (2 * M.most)).toFixed(4)); return el }
  const shown = Math.round(w.meter * 10) / 10
  const word = meterWord(w)
  return h('div', { class: 'standing war-meter', role: 'img', 'aria-label': `The war meter: ${word}, ${shown > 0 ? 'plus ' : shown < 0 ? 'minus ' : ''}${Math.abs(shown)} on a scale from minus ${M.most} to plus ${M.most}.` },
    h('span', { class: 'track' }, at('tick', M.truceAt), at('tick', 0), at('tick', M.peaceAt), at('knob', w.meter)),
    h('span', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, 'their way'), h('b', {}, `${word}, ${mark(shown)}`), h('span', {}, 'your way')))
}

/** The war with a party in one line and a meter, for its card in who you know. */
export function warLine(s: GameState, id: PartyId): HTMLElement | null {
  const w = warWith(s, partyOf(id).n)
  if (!w) return null
  return h('span', { class: 'kn-war' },
    h('span', { class: 'kn-aim' }, icon(w.aim ? AIM_ICON[w.aim.kind] : 'swords', 'pill'), w.aim ? `At war, to ${aimWords(s, w.aim, 'you')}` : 'At war, with no aim named'),
    warMeter(w))
}

/** What stands under siege or in someone else's hands in a war, a line each. */
function warPlaces(app: App, s: GameState, id: number): HTMLElement[] {
  const out: HTMLElement[] = []
  const ch = s.charters[id]
  const row = (pic: IconName, text: string, sub: string, act?: HTMLElement) => h('div', { class: 'ledger-row term' },
    h('span', { class: 'what' }, icon(pic, 'pill'), h('span', { class: 'term-text' }, text, h('small', {}, sub))), act ?? null)
  for (const st of s.settlements) {
    if (st.owner === id && st.occupied?.by === 0) {
      const waiting = diplomacyOf(s).falls.includes(st.id)
      out.push(row('keys', waiting ? `${st.name} has fallen` : `You hold ${st.name} for the peace`, waiting ? 'What happens to its people is yours to decide' : 'It is still theirs, and comes to you or goes back in the terms',
        waiting ? button('Decide', () => app.open({ kind: 'fall', settlement: st.id }), 'small') : undefined))
    } else if (st.owner === id && besiegerOf(s, st) === 0) {
      const asks = asksTerms(s, st) === 0
      out.push(row('siege', asks ? `${st.name} asks for terms` : `Your siege of ${st.name}`, asks ? 'Yours without a fight while the siege stands' : `It asks for terms in ${plural(turnsToTerms(st), 'turn')}`,
        asks ? button('Take it', () => app.dispatch({ t: 'takeSurrender', settlement: st.id }, `${st.name} taken`), 'small') : undefined))
    } else if (st.owner === 0 && st.occupied?.by === id) {
      out.push(row('keys', `${ch.name} hold ${st.name}`, 'It is still yours, works for no one, and comes back with the peace or by storm'))
    } else if (st.owner === 0 && besiegerOf(s, st) === id) {
      out.push(row('siege', `${st.name} is besieged`, `It holds for ${turnsToTerms(st) === 1 ? 'one more turn' : `${turnsToTerms(st)} more turns`}`))
    }
  }
  return out
}

/** The war with a party, at the head of its sheet: what each side is fighting for, the meter, what
 *  moved it, what is under siege or held, and the two things to do about it. */
export function warSection(app: App, s: GameState, id: PartyId): HTMLElement | null {
  const n = partyOf(id).n
  const w = warWith(s, n)
  if (!w) return null
  const M = C.war.meter
  const ch = s.charters[n]
  const met = w.aim ? aimMet(s, n, 'you') : false
  const won = concedes(s, n)
  const aimRow = (pic: IconName, who: string, text: string, sub: string, cls = '') => h('div', { class: 'war-aim' + cls },
    h('span', { class: 'term-pic' }, icon(pic, 'tile')),
    h('div', { class: 'term-main' }, h('div', { class: 'who' }, who), h('div', { class: 'term-title' }, text), h('div', { class: 'term-sub' }, sub)))
  const box = h('div', { class: 'war-box' },
    h('div', { class: 'word-title' }, `At war since turn ${w.since}`),
    w.aim
      ? aimRow(AIM_ICON[w.aim.kind], 'Your aim', aimTitle(s, w.aim, 'you'), met ? 'Met. They will make peace on your terms.' : w.aim.kind === 'take' || w.aim.kind === 'coast' ? `Met on the ground, or won at ${mark(M.peaceAt)} on the meter.` : `Won at ${mark(M.peaceAt)} on the meter.`, met ? ' met' : '')
      : aimRow('swords', 'Your aim', 'None named yet', `Name one, and they make peace on your terms when it is met or the meter reaches ${mark(M.peaceAt)}.`),
    w.theirAim ? aimRow(AIM_ICON[w.theirAim.kind], 'Their aim', aimTitle(s, w.theirAim, 'them'), w.theirAim.kind === 'stand' ? 'They make peace when their partner does.' : `They ask for peace when they have it, and offer a truce at ${mark(M.truceAt)} on the meter.`) : null,
    warMeter(w),
    h('p', { class: 'weighing' }, won ? 'They will make peace on your terms now.' : `At ${mark(M.peaceAt)} they make peace on your terms. At ${mark(M.truceAt)}, or with ${M.lostSettlements} settlements lost, they offer a truce.`))
  const events = [...w.events].reverse()
  if (events.length) box.append(h('div', { class: 'ledger war-events' }, events.map(e => h('div', { class: 'ledger-row' },
    h('span', { class: 'what' }, e.text),
    h('b', { class: e.by > 0 ? 'gain' : 'loss', 'aria-label': `${e.by > 0 ? 'plus' : 'minus'} ${Math.abs(e.by)}` }, `${e.by > 0 ? '+' : '−'}${Math.abs(Math.round(e.by * 100) / 100)}`),
    h('span', { class: 'lasts' }, e.turn === s.turn ? 'this turn' : `turn ${e.turn}`)))))
  else box.append(h('p', { class: 'temper' }, 'Nothing has moved it yet. A fight, a ship, a blockade and a settlement held each do.'))
  const places = warPlaces(app, s, n)
  if (places.length) box.append(h('div', { class: 'ledger war-places' }, places))
  box.append(h('div', { class: 'war-acts' },
    button(won ? 'Make peace on your terms' : 'Offer peace', () => app.openTable(id, won ? yourTerms(s, n) : { give: [], ask: [], both: [{ kind: 'truce' }] }), 'primary'),
    w.aim ? null : button('Name your aim', () => app.open({ kind: 'war', party: id }))))
  void ch
  return box
}

// ---- declaring war, or naming an aim -------------------------------------------------------------------

/** The sum being dialled for "make them pay", one a party, kept while the sheet is open. */
const sums = new Map<PartyId, number>()

/** What an aim would take, in one line under its name. */
function aimSub(s: GameState, id: number, aim: WarAim): string {
  const M = C.war.meter
  switch (aim.kind) {
    case 'take': { const st = s.settlements[aim.settlement]; return `${plural(Math.round(st.seen?.pop ?? st.abstractPop), 'person', 'people')}${st.buildings.works ? `, works of tier ${st.buildings.works}` : ', no works'}. Met when you hold it.` }
    case 'coast': { const near = onTheCoast(s, id, aim.settlement); return `${near.map(x => x.name).join(' and ')} ${near.length === 1 ? 'stands' : 'stand'} within ${C.war.aims.coastRadius} tiles of it. Met when none of theirs does.` }
    case 'pay': return `Up to ${fmt(payMost(s, id))} gold, ${C.war.aims.payPerPerson} for each of their people. Won at ${mark(M.peaceAt)} on the war meter.`
    case 'raiding': return `They keep their raiders home for ${C.diplomacy.table.turns.recall} turns at the peace. Won at ${mark(M.peaceAt)} on the war meter.`
    case 'stand': return ''
  }
}

/** Declare war, mockup 3's fourth action: name what it is for. Each aim is one tap, which declares
 *  with it; the toast carries Undo, as any action's does. In a war that began without an aim (an
 *  attack, a pact called on, theirs) the same sheet names one. */
export function aimSheet(app: App, s: GameState, id: PartyId): HTMLElement {
  const info = partyInfo(s, id)
  if (!info || info.kind !== 'charter') return app.renderQueue()
  const n = partyOf(id).n
  const war = warWith(s, n)
  const naming = !!war
  const panel = h('div', { class: 'panel war-aims' },
    h('div', { class: 'sheet-head hero' },
      button('‹', () => app.back(), 'back'),
      partyBadge(s, id, 'large'),
      h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, naming ? `Your aim against ${info.name}` : `War on ${info.name}`), h('div', { class: 'muted sub' }, 'What is it for?'))))
  const problem = naming ? (war!.aim ? 'This war has its aim already.' : null) : declareProblem(s, id)
  if (problem) { panel.append(h('p', { class: 'muted' }, problem)); return panel }
  const M = C.war.meter
  panel.append(h('p', { class: 'weighing' }, `They make peace on your terms when your aim is met, or when the war meter reaches ${mark(M.peaceAt)}.`))
  if (!naming) {
    // what declaring costs, said before it is done: what it breaks, and who it brings in
    const broken = agreementsWith(s, id).find(a => a.term === 'passage' && a.by !== 'you') ?? agreementsWith(s, id).find(a => bindsYou(a) && a.term !== 'agent' && a.term !== 'floor')
    const partners = pactPartners(s, n).filter(p => s.charters[p].relation !== 'war').map(p => s.charters[p].name)
    const costs: string[] = []
    if (broken) costs.push(`Declaring breaks ${agreementName(broken)}: ${C.diplomacy.agreement.brokenWeight} with them for ${C.diplomacy.agreement.brokenTurns} turns, and good faith down ${-C.diplomacy.goodFaith.broken}.`)
    if (partners.length) costs.push(`${partners.join(' and ')} ${partners.length === 1 ? 'has' : 'have'} a defence pact with them, and will join the war.`)
    if (costs.length) panel.append(h('p', { class: 'warned' }, costs.join(' ')))
  }
  const go = (aim: WarAim) => {
    const done = naming ? app.dispatch({ t: 'nameAim', party: id, aim }, 'Aim named') : app.dispatch({ t: 'declareWar', party: id, aim }, `War declared on ${info.name}`)
    if (done) { sums.delete(id); app.back() }
  }
  const rows: HTMLElement[] = []
  for (const aim of aimChoices(s, n)) {
    if (aim.kind === 'pay') {
      const most = payMost(s, n), step = C.war.aims.payStep
      const gold = Math.max(step, Math.min(most, sums.get(id) ?? aim.gold))
      const dial = (by: number) => { sums.set(id, Math.max(step, Math.min(most, gold + by * step))); app.renderSheet() }
      rows.push(h('div', { class: 'term-row aim' },
        h('span', { class: 'term-pic' }, icon('aimPay', 'tile')),
        h('div', { class: 'term-main' },
          h('div', { class: 'term-title' }, `To make them pay ${fmt(gold)} gold`),
          h('div', { class: 'term-sub' }, aimSub(s, n, aim)),
          h('div', { class: 'term-steps' },
            h('span', { class: 'stepper' },
              h('button', { type: 'button', 'aria-label': 'Less gold', onClick: () => dial(-1) }, '−'),
              h('span', { class: 'fig' }, `${fmt(gold)} gold`),
              h('button', { type: 'button', 'aria-label': 'More gold', onClick: () => dial(1) }, '+')),
            button(naming ? 'Name it' : 'Declare', () => go({ kind: 'pay', gold }), 'small danger')))))
      continue
    }
    rows.push(h('button', { class: 'term-row pick aim', type: 'button', onClick: () => go(aim) },
      h('span', { class: 'term-pic' }, icon(AIM_ICON[aim.kind], 'tile')),
      h('span', { class: 'term-main' }, h('span', { class: 'term-title' }, aimTitle(s, aim, 'you')), h('span', { class: 'term-sub' }, aimSub(s, n, aim)))))
  }
  panel.append(h('div', { class: 'term-list' }, rows))
  panel.append(h('p', { class: 'mt-note' }, naming ? 'An aim, once named, stands until the peace.' : 'Declaring is one tap on an aim. It can be undone until the turn ends.'))
  return panel
}

// ---- a settlement falls --------------------------------------------------------------------------------

/** A settlement has fallen, mockup 5: whose it was and who is inside, their question, and the three
 *  things that can happen to them, each with one line saying what it does. The camera frames the
 *  place above the sheet. Put away, the card in the queue carries the same three. */
export function fallSheet(app: App, s: GameState, settlement: number): HTMLElement {
  const st = s.settlements[settlement]
  const waiting = !!st && diplomacyOf(s).falls.includes(settlement) && st.occupied?.by === 0 && st.owner > 0
  if (!st || !waiting) return app.renderQueue()
  const id = charterParty(st.owner)
  const info = partyInfo(s, id)!
  const F = C.war.fall
  const pop = Math.round(st.abstractPop)
  const kept = keptPeople(st)
  const to = freedTo(s, st)
  const cut = companyCutOf(s, st)
  const choose = (choice: 'keep' | 'free' | 'hold', label: string) => { if (app.dispatch({ t: 'fall', settlement, choice }, label) && app.sheet.kind === 'fall') app.closeSheet() }
  const head = h('div', { class: 'fall-head' },
    partyBadge(s, id, 'huge'),
    h('div', { class: 'fall-who' },
      h('div', { class: 'name' }, `${st.name} has fallen`),
      h('div', { class: 'role' }, h('i', { class: 'swatch' }), `${info.name}'s settlement`),
      h('div', { class: 'where' }, `${plural(pop, 'person', 'people')} inside · ${info.speaker} answers for them`)))
  head.style.setProperty('--party', partyColour(info))
  const answer = (label: string, effect: string, choice: 'keep' | 'free' | 'hold', done: string) =>
    h('button', { class: 'answer', type: 'button', onClick: () => choose(choice, done) }, h('b', {}, label), h('span', {}, effect))
  return h('div', { class: 'panel meeting fall' },
    head,
    h('p', { class: 'mt-words' }, '“You have the gates. What happens to us?”'),
    h('div', { class: 'mt-answers' },
      answer('Keep them', `${kept === 1 ? 'One of them joins' : `${kept} of them join`} you, bitter for ${F.bitterTurns} turns: half output, and a garrison of one armed unit, or they rise.`, 'keep', `${st.name} kept`),
      answer('Let them go', `${to ? `They walk to ${to.name}.` : 'They go home with their charter.'} You keep the buildings and the store, and the others think better of you.`, 'free', 'Its people let go'),
      answer('Hold it for the peace', 'Occupy it. It counts toward your aim and can be handed back in the terms.', 'hold', `${st.name} held for the peace`)),
    h('p', { class: 'mt-note' }, `Everyone you know has heard of this.${cut ? ` The Company takes a quarter of the store, ${fmt(cut)} gold, unless you only hold it.` : ''}`))
}

// ---- sieges and what is held, on the map -----------------------------------------------------------

/** A mark over a settlement on the map: that it is besieged and for how long, that it asks for
 *  terms, that it has fallen or is held, or that its people are bitter. A strip of DOM over the
 *  map, as the stack counts are, because the map draws no text; it follows the camera from the
 *  renderer's frame hook. */
export interface SiegeMarks {
  rebuild(s: GameState): void
  place(): void
}

/** What a settlement's mark says, or null where it has none. Only what the player can know: their
 *  own settlements, and others' once seen. */
export function siegeMark(s: GameState, st: Settlement): { text: string; cls: string; hold: number | null } | null {
  if (st.owner !== 0 && !st.seen) return null
  const holder = holderOf(st)
  const by = besiegerOf(s, st)
  const mine = st.owner === 0
  if (st.owner > 0 && st.occupied?.by === 0) return { text: diplomacyOf(s).falls.includes(st.id) ? 'Fallen' : 'Held for the peace', cls: 'yours', hold: null }
  if (mine && st.occupied && st.occupied.by > 0) return { text: `Held by ${s.charters[st.occupied.by].name.replace(/^The /, '').split(' ')[0]}`, cls: 'theirs', hold: null }
  if (by !== null && holder !== 0 && by === 0) return asksTerms(s, st) === 0 ? { text: 'Asks for terms', cls: 'yours', hold: 0 } : { text: `Siege · ${plural(turnsToTerms(st), 'turn')}`, cls: 'yours', hold: holdOf(st) }
  if (by !== null && holder === 0) return { text: `Besieged · ${plural(turnsToTerms(st), 'turn')}`, cls: 'theirs', hold: holdOf(st) }
  if (mine && st.bitter && st.bitter.until > s.turn) {
    const none = soldiersAt(s, 0, st.tile).length < C.war.fall.garrison
    // once the charter is torn up, a wave that lands near it finds its gates open (section 10)
    if (none && gatesAtRisk(s).includes(st)) return { text: 'Gates would open', cls: 'theirs', hold: null }
    return { text: none ? 'Bitter · no garrison' : `Bitter · ${plural(st.bitter.until - s.turn, 'turn')}`, cls: none ? 'theirs' : 'bitter', hold: null }
  }
  return null
}

export function mountSiegeMarks(root: HTMLElement, scene: Scene): SiegeMarks {
  const layer = h('div', { id: 'sieges' })
  root.append(layer)
  let marks: { x: number; z: number; el: HTMLElement }[] = []
  const place = () => {
    for (const m of marks) {
      const [sx, sy] = scene.cam.worldToScreen(m.x, m.z)
      const on = sx > -80 && sy > -40 && sx < scene.cam.width + 80 && sy < scene.cam.height + 40
      m.el.style.display = on ? '' : 'none'
      if (on) m.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`
    }
  }
  const rebuild = (s: GameState) => {
    clear(layer)
    marks = []
    if (!C.flags.diplomacy || !C.flags.diplomacyWar) return
    const w = s.world.width
    for (const st of s.settlements) {
      const m = siegeMark(s, st)
      if (!m) continue
      const bar = m.hold === null ? null : h('i', { class: 'hold' })
      if (bar) bar.style.setProperty('--hold', m.hold!.toFixed(3))
      const el = h('div', { class: `siege-mark ${m.cls}` }, h('span', {}, icon(m.hold === null ? 'keys' : 'siege', 'inline'), m.text), bar)
      layer.append(el)
      marks.push({ x: (st.tile % w) + 0.5, z: Math.floor(st.tile / w) + 0.08, el })
    }
    // a settlement of the Crew: what is planned against it, that it pays, or that it is hostile
    for (const p of s.predecessors) {
      const m = crewMark(s, p)
      if (!m) continue
      // under the settlement, where a raid's odds, shown above it, do not cover it
      const el = h('div', { class: `siege-mark below ${m.cls}` }, h('span', {}, icon(m.text === 'Pays tribute' ? 'purse' : 'swords', 'inline'), m.text))
      layer.append(el)
      marks.push({ x: (p.tile % w) + 0.5, z: Math.floor(p.tile / w) + 0.98, el })
    }
    place()
  }
  return { rebuild, place }
}

export { muted }
