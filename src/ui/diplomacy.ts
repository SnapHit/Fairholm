// Diplomacy's sheets: the first meeting, who you know, a party's sheet and a gift. Build brief
// "diplomacy and conquest" (docs/builds), section 6, and its mockups 1 to 3 and 6.
//
// Diplomacy is pulled, not pushed: these are sheets the player opens. Only what has a deadline
// comes to the queue: a first meeting, a rival's warning, and word that waits for an answer. The
// table, where a deal is built, is src/ui/table.ts. Every feeling has a reason that can be read: a party's sheet
// is its standing as a meter and, under it, the ledger the meter is the sum of.
//
// The paintings are loaded only when a sheet first shows them (public/portraits, packed by
// scripts/pack-portraits.py): the speaker half-length at the head of a meeting, and a round crop of
// the head as the party's badge in lists and on cards.

import type { GameState, PartyId, GoodId, PredecessorSettlement } from '../sim/state'
import { C } from '../sim/constants'
import {
  partyInfo, allParties, knowledgeOf, ledger, standing, standingWord, giftProblem, giftNeeded, giftWorth, giftWeight,
  type PartyInfo, type LedgerEntry,
} from '../sim/diplomacy'
import { diplomacyOf, recordOf, agreementsWith, hasMet, partyOf, crewParty, charterParty, COMPANY, AGREED, openMessage } from '../sim/ledger'
import { demandTime, demandWords, demandChoices, countersMissing, pledgers, pledgeStops, wardensToField, bitterAndOpen, isPledgedShip } from '../sim/company'
import type { Action } from '../sim/actions'
import { termProblem } from '../sim/table'
import { declareProblem } from '../sim/conquest'
import { warSection, warLine } from './war'
import { agreementLong, inForceSection, waitingWord, agentSection, betweenSection, draftFor } from './table'
import { meetingScript, storyHeard, storyLine, storyParts, storyLeft, storyOpen } from '../sim/meetings'
import { sellPrice } from '../sim/market'
import { BUILD } from '../render/look'
import { h, button, muted, fmt, plural } from './dom'
import { icon } from './icons'
import { goodMark } from './pictures'
import { GOOD_WORDS } from './selectors'
import { section } from './sheets'
import type { App } from './app'

/** A party's colour, for the ring round its badge and the light behind its portrait: a charter's
 *  own, the first ship's people's ring colour from the map, the Company's gold. */
export function partyColour(info: PartyInfo): string {
  return info.colour ?? (info.kind === 'crew' ? BUILD.predecessorRing : 'var(--company)')
}

/** The speaker, painted half-length: the head of a first meeting. Decorative; the name is beside it. */
function portrait(info: PartyInfo): HTMLElement {
  return h('img', { class: 'portrait', src: `portraits/${info.portrait}.webp`, alt: '', decoding: 'async', draggable: 'false' })
}

/** A party's badge: a round crop of its speaker's head, ringed in its colour. For a party seen and
 *  not yet met, a blank banner. */
export function partyBadge(s: GameState, id: PartyId, cls = '', speaking = false): HTMLElement {
  const info = partyInfo(s, id)
  // at a first meeting the speaker is in front of the player, so their face is shown before they are met
  const met = info && (speaking || hasMet(s, id))
  const el = h('span', { class: 'badge' + (cls ? ' ' + cls : '') + (met ? '' : ' blank'), 'aria-hidden': 'true' })
  if (!info || !met) { el.append(icon('banner', 'pill')); return el }
  el.style.setProperty('--party', partyColour(info))
  el.append(h('img', { src: `portraits/${info.portrait}-badge.webp`, alt: '', decoding: 'async', draggable: 'false' }))
  return el
}

/** Standing as a meter: a track from hostile to close with a knob where the party stands, and the
 *  word for it under the middle. It says the same to a screen reader in one label. */
export function standingMeter(s: GameState, id: PartyId): HTMLElement {
  const value = standing(s, id)
  const word = standingWord(s, id, value)
  const M = C.diplomacy.meter
  const at = (cls: string, v: number) => { const el = h('i', { class: cls }); el.style.setProperty('--at', ((Math.max(-M, Math.min(M, v)) + M) / (2 * M)).toFixed(4)); return el }
  const knob = at('knob', value)
  // a tick where a rule acts (art direction brief section 11a, rule 2): where a rival turns tense
  // and where it declares; where a Crew settlement turns hostile, comes to trust, and is close
  const kind = partyOf(id).kind
  const marks = kind === 'charter' ? [C.diplomacy.rival.warAt, C.diplomacy.rival.tenseAt] : kind === 'crew' ? [C.diplomacy.crew.hostileAt, C.diplomacy.crew.trustingAt, C.diplomacy.crew.closeAt] : []
  return h('div', { class: 'standing', role: 'img', 'aria-label': `Standing: ${word}, ${value > 0 ? 'plus ' : value < 0 ? 'minus ' : ''}${Math.abs(value)} on a scale from minus ${M} to plus ${M}.` },
    h('span', { class: 'track' }, marks.map(m => at('tick', m)), knob),
    h('span', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, 'hostile'), h('b', {}, icon('standing', 'inline'), ' ', word), h('span', {}, 'close')))
}

/** The chip beside a party's name: a charter's relation (peace, tense, war), the Crew's standing
 *  word, and for the Company whether a demand is open. */
function stateChip(s: GameState, info: PartyInfo): HTMLElement {
  if (info.kind === 'charter') {
    const ch = s.charters[partyOf(info.id).n]
    // a charter that has lost its last settlement here has gone home
    const word = ch.fell ? 'fell' : recordOf(s, info.id).gone !== null ? 'gone' : ch.relation
    return h('span', { class: `state-chip ${word}` }, word.charAt(0).toUpperCase() + word.slice(1))
  }
  if (info.kind === 'crew') {
    const word = standingWord(s, info.id)
    return h('span', { class: `state-chip ${word}` }, word.charAt(0).toUpperCase() + word.slice(1))
  }
  return h('span', { class: 'state-chip ' + (s.company.demand ? 'tense' : 'peace') }, s.company.demand ? 'A demand' : `${Math.round(s.company.charge * 100)}% charge`)
}


const goodWord = (g: GoodId) => GOOD_WORDS[g].toLowerCase()

// ---- the first meeting -----------------------------------------------------------------------------

/** The head of a sheet somebody speaks on: them, painted, in their colour, who they are and where. */
function speakerBand(info: PartyInfo, who: { speaker: string; who: string; where: string }): HTMLElement {
  const band = h('div', { class: 'mt-band' },
    h('span', { class: 'mt-portrait' }, portrait(info)),
    h('div', { class: 'mt-who' },
      h('div', { class: 'name' }, who.speaker),
      h('div', { class: 'role' }, h('i', { class: 'swatch' }), who.who),
      h('div', { class: 'where' }, who.where)))
  band.style.setProperty('--party', partyColour(info))
  return band
}

/** A part of the first ship's story, by whoever told it, in their words, straight after it was asked for. */
export function toldSheet(app: App, s: GameState, id: PartyId, part: number): HTMLElement {
  const info = partyInfo(s, id)
  const p = s.predecessors[partyOf(id).n]
  if (!info || !p) return app.renderQueue()
  return h('div', { class: 'panel meeting' },
    speakerBand(info, { speaker: info.speaker, who: 'Speaker, the Crew', where: `At ${p.name}` }),
    h('p', { class: 'mt-about' }, `The first ship's story, part ${part + 1} of ${storyParts(s)}. Each settlement of the Crew holds its own.`),
    h('p', { class: 'mt-words' }, `“${storyLine(s, part, p)}”`),
    h('div', { class: 'find-foot' }, button('Back to the map', () => app.closeSheet(), 'ghost')))
}

/** A first meeting, mockup 1: the speaker painted half-length in their colour, who they are and
 *  where they were met, their words, and two or three answers, each with one line saying what it
 *  does. It must be answered before the turn ends; the sheet can be put away, and the card at the
 *  top of the queue carries the same answers. */
export function meetingSheet(app: App, s: GameState, id: PartyId): HTMLElement {
  const info = partyInfo(s, id)
  const script = diplomacyOf(s).meeting === id ? meetingScript(s, id) : null
  if (!info || !script) return app.renderQueue()
  return h('div', { class: 'panel meeting' },
    speakerBand(info, script),
    h('p', { class: 'mt-about' }, script.about),
    h('p', { class: 'mt-words' }, `“${script.words}”`),
    h('div', { class: 'mt-answers' }, script.answers.map((a, i) =>
      h('button', { class: 'answer', type: 'button', onClick: () => app.answerMeeting(i) }, h('b', {}, a.label), h('span', {}, a.effect)))),
    h('p', { class: 'mt-note' }, 'A first meeting is answered before the turn ends.'))
}

// ---- the assessor's demand ---------------------------------------------------------------------------

/** The Company's demand, as its assessor brings it (build brief "diplomacy and conquest", sections
 *  10 and 12): painted half-length as a first meeting's speaker is, his words, and the answers one
 *  under the other, each with one line saying what it does: Accept, the two counter-offers where
 *  each can be made, and Refuse. A counter that cannot be made is not offered, and says why below.
 *  The card in the queue carries the same answers. */
export function assessorSheet(app: App, s: GameState): HTMLElement {
  const info = partyInfo(s, COMPANY)!
  const band = h('div', { class: 'mt-band' },
    h('span', { class: 'mt-portrait' }, portrait(info)),
    h('div', { class: 'mt-who' },
      h('div', { class: 'name' }, 'The assessor'),
      h('div', { class: 'role' }, h('i', { class: 'swatch' }), 'The Company, for this coast'),
      h('div', { class: 'where' }, demandTime(s))))
  band.style.setProperty('--party', partyColour(info))
  const answer = (c: { label: string; hint?: string; action: unknown }) => h('button', { class: 'answer', type: 'button', onClick: () => {
    const open = (c.action as { counter?: string }).counter === 'time'
    // time bought leaves the demand open, and the sheet says what is left; any other answer ends it
    if (app.dispatch(c.action as Action, demandDone(c.action)) && !open) app.closeSheet()
  } }, h('b', {}, c.label), c.hint ? h('span', {}, c.hint) : null)
  const missing = countersMissing(s)
  return h('div', { class: 'panel meeting demand' },
    band,
    h('p', { class: 'mt-words' }, `“${demandWords(s)}”`),
    h('div', { class: 'mt-answers' }, demandChoices(s).map(answer)),
    missing.length ? h('p', { class: 'mt-note left' }, missing.join(' ')) : null,
    h('p', { class: 'mt-note' }, 'Silence is acceptance.'))
}

/** What an answer to the demand is called once given, for the toast that carries its Undo. */
export function demandDone(action: unknown): string {
  const a = action as { accept?: boolean; counter?: string }
  return a.counter === 'goods' ? 'Part paid in goods' : a.counter === 'time' ? 'Time bought' : a.accept ? 'Demand accepted' : 'Demand refused'
}

/** What diplomacy pays out when the charter is torn up, on the declaration's sheet: ships that
 *  are pledged and how much of the fleet they stop, the wardens of settlements that joined, and
 *  any kept settlement that would open its gates. Before the declaration it says what would come;
 *  after, what did. Null where there is nothing to say. */
export function standsWithYou(s: GameState): HTMLElement | null {
  const d = s.declaration
  const declared = !!d?.declared
  const rows: HTMLElement[] = []
  const row = (lead: HTMLElement, title: string, sub: string, cls = '') => h('div', { class: 'stands-row' + (cls ? ' ' + cls : '') }, lead, h('span', { class: 'kn-main' }, h('span', { class: 'kn-name' }, title), h('span', { class: 'kn-sub' }, sub)))
  if (declared) {
    for (const p of d!.pledged ?? []) {
      const ch = s.charters[p.charter]
      const here = s.units.some(u => u.owner === ch.id && isPledgedShip(u))
      rows.push(row(partyBadge(s, charterParty(ch.id)), `${ch.name} kept the pledge`, `${p.units === 1 ? 'One of the fleet' : `${p.units} of the fleet`} never sailed.${here ? ' Its ships lie off the Landing.' : ''}`))
    }
    if (!d!.pledged?.length && d!.intervened !== null && s.charters[d!.intervened]) rows.push(row(partyBadge(s, charterParty(d!.intervened)), `${s.charters[d!.intervened].name} came unasked`, 'Their ships stand between you and the Company.'))
    for (const st of s.settlements) {
      if (st.owner !== 0 || st.crewOf?.fielded === undefined) continue
      const mineNow = s.units.filter(u => u.owner === 0 && u.home === st.id && (u.kind === 'warden' || u.kind === 'mountedWarden')).length
      rows.push(row(partyBadge(s, crewParty(st.crewOf.crew)), `${st.name} sent its wardens`, mineNow ? `${plural(mineNow, 'warden')} in the field, yours to move.` : 'They have been beaten, and are home again.'))
    }
    if (!d!.pledged?.length && d!.intervened === null && !d!.won && !d!.lost) rows.push(h('p', { class: 'muted' }, `Nobody pledged their ships. A charter at peace with you may still send them as the war goes on: ${Math.min(100, Math.round(100 * d!.interventionProgress / C.military.interventionGrievance))} per cent of the grievance that would bring one.`))
  } else {
    const fleet = Math.max(3, Math.round(s.company.fleetStrength))
    pledgers(s).forEach((ch, k) => {
      const n = pledgeStops(fleet, k)
      rows.push(row(partyBadge(s, charterParty(ch.id)), `${ch.name} has pledged its ships`, `They put out the day you declare: ${n === 1 ? 'one' : n} of the fleet's ${fleet} would never sail.`))
    })
    for (const w of wardensToField(s)) rows.push(row(partyBadge(s, crewParty(w.st.crewOf!.crew)), `${w.st.name} would send its wardens`, `${w.n === 1 ? (w.mounted ? 'One mounted warden' : 'One warden') : `${w.n} ${w.mounted ? 'mounted wardens' : 'wardens'}`}, yours to move from the day you declare.`))
    if (!pledgers(s).length) rows.push(h('p', { class: 'muted' }, 'Nobody has pledged their ships. A charter that stands well with you may offer to, late in the game, or can be asked at the table.'))
  }
  // a kept settlement with nobody under arms inside: its gates would open to a wave
  for (const st of s.settlements) {
    if (!bitterAndOpen(s, st)) continue
    rows.push(row(h('span', { class: 'badge blank', 'aria-hidden': 'true' }, icon('keys', 'pill')), `${st.name} would open its gates`, `Its people are bitter and nobody under arms is inside. A wave that lands within ${C.company.gates.reach} tiles takes it without a fight.`, 'warn'))
  }
  if (!rows.length) return null
  return section(declared ? 'Who stands with you' : 'Who would stand with you', ...rows)
}

// ---- who you know ------------------------------------------------------------------------------------

function agreementsLine(s: GameState, id: PartyId): HTMLElement | null {
  const list = agreementsWith(s, id)
  if (!list.length) return null
  return h('div', { class: 'kn-terms' }, list.map(a => {
    const long = agreementLong(s, a)
    const what = a.term === 'purchase' ? `${a.good}, ${a.amount} a turn` : a.term === 'floor' ? `${a.good} kept above ${a.price}` : a.term === 'recall' && a.by ? (a.by === 'you' ? 'your raiders kept home' : 'their raiders kept home') : a.term === 'passage' ? (a.by === 'you' ? 'passage for them' : 'passage for you') : AGREED[a.term]
    return h('span', {}, icon(long.icon, 'pill'), a.open ? what : `${what}, ${plural(Math.max(0, a.until - s.turn), 'turn')}`)
  }))
}

function knownCard(app: App, s: GameState, id: PartyId): HTMLElement | null {
  const info = partyInfo(s, id)
  const known = knowledgeOf(s, id)
  if (!info || known === 'unknown') return null
  const open = () => app.open(info.kind === 'crew' ? { kind: 'predecessor', id: partyOf(id).n } : { kind: 'party', party: id })
  // a settlement of the Crew that joined, or was taken, is one of the player's now
  const was = info.kind === 'crew' ? s.predecessors[partyOf(id).n]?.gone : undefined
  if (was) return h('button', { class: 'known gone', type: 'button', onClick: open },
    partyBadge(s, id),
    h('span', { class: 'kn-main' }, h('span', { class: 'kn-top' }, h('span', { class: 'kn-name' }, info.name), h('span', { class: 'state-chip gone' }, was.how === 'joined' ? 'Joined you' : 'Taken')),
      h('span', { class: 'kn-sub' }, was.how === 'joined' ? `Its people chose to join you on turn ${was.turn}` : `You took it on turn ${was.turn}`)))
  if (known === 'glimpsed') {
    const waiting = diplomacyOf(s).meeting === id
    return h('button', { class: 'known blank', type: 'button', onClick: waiting ? () => app.open({ kind: 'meeting', party: id }) : open },
      partyBadge(s, id),
      h('span', { class: 'kn-main' },
        h('span', { class: 'kn-name' }, info.kind === 'crew' ? info.name : 'A charter not yet met'),
        h('span', { class: 'kn-sub' }, waiting ? 'They are waiting for your answer.' : 'Seen, and not yet met. They will speak when your people next see theirs.')))
  }
  const gone = info.kind === 'charter' && recordOf(s, id).gone !== null
  const sub = gone ? 'It lost its last settlement here, and has gone home' : info.kind === 'charter' ? `${info.speaker}, director` : info.kind === 'crew' ? `${info.speaker}, speaker` : 'Its assessor for this coast'
  if (gone) return h('button', { class: 'known gone', type: 'button', onClick: open },
    partyBadge(s, id),
    h('span', { class: 'kn-main' }, h('span', { class: 'kn-top' }, h('span', { class: 'kn-name' }, info.name), stateChip(s, info)), h('span', { class: 'kn-sub' }, sub)))
  return h('button', { class: 'known', type: 'button', onClick: open },
    partyBadge(s, id),
    h('span', { class: 'kn-main' },
      h('span', { class: 'kn-top' }, h('span', { class: 'kn-name' }, info.name), stateChip(s, info)),
      h('span', { class: 'kn-sub' }, sub),
      standingMeter(s, id),
      // a war with them: what it is for, and how it stands
      info.kind === 'charter' && C.flags.diplomacyWar ? warLine(s, id) : null,
      agreementsLine(s, id),
      openMessage(s, id) ? h('span', { class: 'kn-word' }, 'Word from them is waiting for your answer.') : null))
}

/** Who you know, mockup 2: every party met, as its badge, name, standing and agreements in force;
 *  those seen and not yet met as blank banners. It takes the place of "The other charters". What the
 *  others have agreed among themselves joins it with the table (phase 2). */
export function knownSheet(app: App, s: GameState): HTMLElement {
  const ids = allParties(s)
  const of = (kind: PartyInfo['kind']) => ids.filter(id => partyOf(id).kind === kind).map(id => knownCard(app, s, id)).filter((x): x is HTMLElement => x !== null)
  const charters = of('charter'), crew = of('crew'), company = of('company')
  const met = ids.filter(id => hasMet(s, id)).length
  const glimpsed = ids.filter(id => knowledgeOf(s, id) === 'glimpsed').length
  const atWar = s.charters.filter(c => !c.player && !c.fell && c.relation === 'war').length
  const count = ['No one', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
  const sub = [`${count[met] ?? met} met`, glimpsed ? `${(count[glimpsed] ?? String(glimpsed)).toLowerCase()} seen, not yet met` : '', atWar ? `${(count[atWar] ?? String(atWar)).toLowerCase()} at war` : ''].filter(Boolean).join(' · ')
  const panel = h('div', { class: 'panel known-sheet' },
    h('div', { class: 'sheet-head hero' },
      button('‹', () => app.back(), 'back'),
      h('span', { class: 'hero-pic' }, icon('seal', 'hero')),
      h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, 'Who you know'), h('div', { class: 'muted sub' }, sub))))
  if (!C.flags.diplomacy) { panel.append(h('p', { class: 'muted' }, 'Meetings and standing are not in this build yet. The game runs without them.')); return panel }
  if (!charters.length && !crew.length && !company.length) {
    panel.append(h('p', { class: 'muted' }, 'No one yet. The first time your people see another settlement, a ship or someone on the road, they will speak, and you will answer.'))
    return panel
  }
  if (charters.length) panel.append(section('Charters', ...charters))
  if (crew.length) panel.append(section('The predecessors', ...crew))
  if (company.length) panel.append(section('The Company', ...company))
  const between = C.flags.diplomacyTable ? betweenSection(s) : null
  if (between) panel.append(between)
  return panel
}

// ---- a party's sheet -----------------------------------------------------------------------------------

/** One line of a ledger: what they remember, what it is worth to them, and how long it lasts. */
function ledgerRow(s: GameState, l: LedgerEntry): HTMLElement {
  const sign = l.weight > 0 ? '+' : '−'
  return h('div', { class: 'ledger-row' },
    h('span', { class: 'what' }, l.text, l.doubled ? h('small', {}, 'They weigh this double') : null),
    h('b', { class: l.weight > 0 ? 'gain' : 'loss', 'aria-label': `${l.weight > 0 ? 'plus' : 'minus'} ${Math.abs(l.weight)}` }, `${sign}${Math.abs(l.weight)}`),
    h('span', { class: 'lasts' }, l.until === null ? 'while it lasts' : `fades in ${plural(Math.max(1, l.until - s.turn), 'turn')}`))
}

/** The ledger as a section, newest first, or a line saying there is nothing in it yet. */
export function ledgerSection(s: GameState, id: PartyId): HTMLElement {
  const lines = ledger(s, id)
  return section('Why they feel this way', lines.length ? h('div', { class: 'ledger' }, lines.map(l => ledgerRow(s, l))) : muted('Nothing yet. They have no reason to feel one way or the other.'))
}

/** Good faith, one record across every party: agreements kept, of those that have ended. */
export function goodFaithLine(s: GameState): HTMLElement {
  const d = diplomacyOf(s)
  const ended = d.kept + d.broken
  const words = ended === 0 ? 'Good faith: no agreement has run its length yet' : `Good faith: you have kept ${d.kept} of ${plural(ended, 'agreement')}`
  return h('div', { class: 'faith' }, icon('seal', 'pill'), h('span', {}, words))
}

function goodChips(goods: GoodId[]): HTMLElement {
  return h('div', { class: 'chips' }, goods.map(g => h('span', { class: 'chip good-chip' }, goodMark(g, 'pill'), h('span', { class: 'word' }, goodWord(g)))))
}

/** An action that arrives with a later phase of the build: shown, and plainly not yet. */
function soon(app: App, label: string, what: string, cls = ''): HTMLElement {
  const b = h('button', { class: 'btn soon' + (cls ? ' ' + cls : ''), type: 'button', 'aria-disabled': 'true', onClick: () => app.toast(`${what} is not in this build yet.`) }, h('span', {}, label), h('small', {}, 'not yet'))
  return b
}

/** What can be done with another charter: an offer, a gift, an agent, and war or peace. */
function partyActs(app: App, s: GameState, id: PartyId): HTMLElement {
  const problem = giftProblem(s, id)
  const hasAgent = recordOf(s, id).agent !== null
  const agentTerm = { kind: 'agent' as const }
  const agentWhy = termProblem(s, id, agentTerm, 'give')
  return h('div', { class: 'party-acts' },
    C.flags.diplomacyTable ? button('Make an offer', () => app.openTable(id), 'primary') : soon(app, 'Make an offer', 'Making an offer'),
    button('Send a gift', () => { if (problem) app.toast(problem); else app.open({ kind: 'gift', party: id }) }, C.flags.diplomacyTable ? '' : 'primary'),
    !C.flags.diplomacyTable || !C.flags.diplomacyAgents ? soon(app, 'Place an agent', 'Placing an agent with a charter')
      : hasAgent ? button('Call your agent home', () => { const a = agreementsWith(s, id).find(x => x.term === 'agent'); if (a) app.dispatch({ t: 'endAgreement', agreement: a.id }, 'Your agent is coming home') })
      : button('Place an agent', () => { if (agentWhy) app.toast(agentWhy); else app.openTable(id, { give: [...draftFor(id).give.filter(x => x.kind !== 'agent'), agentTerm], ask: draftFor(id).ask, both: draftFor(id).both }) }),
    !C.flags.diplomacyWar ? soon(app, 'Declare war', 'Declaring war with an aim', 'danger')
      : s.charters[partyOf(id).n].relation === 'war' ? button('Offer peace', () => app.openTable(id, { give: [], ask: [], both: [{ kind: 'truce' }] }))
      : button('Declare war', () => { const why = declareProblem(s, id); if (why) app.toast(why); else app.open({ kind: 'war', party: id }) }, 'danger'))
}

/** What was agreed with a party this turn, at the head of their sheet, in their speaker's voice: the table
 *  shut on a deal well haggled for and nothing said it had gone through (decision 354). */
function agreedNow(s: GameState, id: PartyId): HTMLElement | null {
  const info = partyInfo(s, id)
  if (!info) return null
  const heads = [`${info.name} agreed: `, `You took ${info.name}'s offer: `]
  const d = [...s.dispatch].reverse().find(x => x.turn === s.turn && x.kind === 'rival' && heads.some(t => x.text.startsWith(t)))
  if (!d) return null
  const what = d.text.slice(heads.find(t => d.text.startsWith(t))!.length)
  return h('div', { class: 'agreed-box' }, icon('tick', 'tile'), h('div', {}, h('b', {}, '“Agreed.”'), h('span', {}, what.charAt(0).toUpperCase() + what.slice(1))))
}

/** A party's sheet, mockup 3: face, standing, the ledger, agreements in force, what it wants and
 *  lives by, and four actions. Gifts are here now; offers, agents and war arrive with their phases
 *  and show as not yet until then. A settlement of the Crew has its own sheet (the predecessor
 *  sheet in src/ui/sheets.ts, which renderSheet sends a Crew party to), sharing the parts of this one. */
export function partySheet(app: App, s: GameState, id: PartyId): HTMLElement {
  const info = partyInfo(s, id)
  if (!info) return app.renderQueue()
  const met = hasMet(s, id)
  const sub = info.kind === 'charter' ? `${info.speaker}, director` : 'Its assessor for this coast'
  const panel = h('div', { class: 'panel party' },
    h('div', { class: 'sheet-head hero' },
      button('‹', () => app.back(), 'back'),
      partyBadge(s, id, 'large'),
      h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, met ? info.name : 'A charter not yet met'), h('div', { class: 'muted sub' }, met ? sub : 'Seen, and not yet met'), met ? stateChip(s, info) : null)))
  if (!met) {
    const waiting = diplomacyOf(s).meeting === id
    panel.append(h('p', { class: 'muted' }, waiting ? 'They are waiting for your answer.' : 'They will speak when your people next see theirs. Until then there is no one to send word to.'))
    if (waiting) panel.append(button('Hear them', () => app.open({ kind: 'meeting', party: id }), 'primary'))
    return panel
  }
  if (info.kind === 'charter' && recordOf(s, id).gone !== null) {
    panel.append(h('p', { class: 'muted' }, `${info.name} lost its last settlement on this coast on turn ${recordOf(s, id).gone}. Its ships and people have gone home, and there is no one here to deal with.`), ledgerSection(s, id))
    return panel
  }
  const agreed = agreedNow(s, id)
  if (agreed) panel.append(agreed)
  panel.append(standingMeter(s, id))
  // a war with them stands at the head of the sheet: what it is for, how it goes, and how to end it
  const war = info.kind === 'charter' && C.flags.diplomacyWar ? warSection(app, s, id) : null
  if (war) panel.append(war)
  // a rival that has given warning says so here too, with what would hold it back
  if (info.kind === 'charter' && recordOf(s, id).warned !== null && s.charters[partyOf(id).n].relation !== 'war') {
    const certain = s.charters[partyOf(id).n].suspicion >= C.rivals.warAt
    panel.append(h('p', { class: 'warned' }, certain
      ? 'They will be at war with you very soon. They hold the raids on their ships to be yours, and nothing sent now will change that.'
      : `They will be at war with you very soon unless their standing rises above ${C.diplomacy.rival.warAt}, the first mark on the meter. A gift may do it, or a deal at the table: an agreement in force is worth +${C.diplomacy.agreement.inForce}.`))
  }
  // word from them that is waiting comes first: it has a deadline
  const word = C.flags.diplomacyTable ? waitingWord(app, s, id) : null
  if (word) panel.append(word)
  // what can be done with them, before what there is to read about them: it stood at the foot of the sheet,
  // half under the bar, and a tester thought it cut off (decision 354)
  if (info.kind === 'charter') panel.append(partyActs(app, s, id))
  panel.append(goodFaithLine(s), ledgerSection(s, id))
  const report = agentSection(s, id)
  if (report) panel.append(report)
  const terms = inForceSection(app, s, id)
  if (terms) panel.append(terms)
  panel.append(h('div', { class: 'two' },
    section('They want', goodChips(info.wants), h('p', { class: 'temper' }, info.wantsMost)),
    info.livesBy.length ? section('They live by', goodChips(info.livesBy), h('p', { class: 'temper' }, `Moved most by ${info.movedBy.charAt(0).toLowerCase()}${info.movedBy.slice(1)}`))
      : section('Moved most by', h('p', { class: 'temper' }, info.movedBy))))
  const problem = giftProblem(s, id)
  if (info.kind === 'company') {
    const owed = Math.round(diplomacyOf(s).owed)
    if (owed > 0) panel.append(h('p', { class: 'warned' }, `It is owed ${fmt(owed)} gold of its cut of what you took. That comes out of your next payment.`))
    panel.append(h('p', { class: 'muted' }, problem ?? ''))
    if (s.company.demand) panel.append(button('Its demand', () => app.open({ kind: 'demand' }), 'primary'))
    return panel
  }
  return panel
}

// ---- the Crew settlement's sheet: the parts it adds to the predecessor sheet --------------------

/** The head of a Crew settlement's sheet once it has been met: the speaker's badge, the
 *  settlement's name, who speaks for it, and its standing word. */
export function crewHead(app: App, s: GameState, p: PredecessorSettlement, title: HTMLElement | string, aside: HTMLElement | null): HTMLElement {
  const id = crewParty(p.id)
  const info = partyInfo(s, id)!
  return h('div', { class: 'sheet-head hero' },
    button('‹', () => app.back(), 'back'),
    partyBadge(s, id, 'large'),
    h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, title), h('div', { class: 'muted sub' }, `${info.speaker}, speaker · the Crew`), stateChip(s, info)),
    aside ? h('div', { class: 'aside' }, aside) : null)
}

/** Their story so far: how much of the first ship's story has been heard from anyone, what this
 *  settlement has told, and the asking. Mockup 6. */
export function storySection(app: App, s: GameState, p: PredecessorSettlement): HTMLElement {
  const id = crewParty(p.id)
  const heard = storyHeard(s)
  const mine = heard.filter(x => x.by.id === p.id)
  const left = storyLeft(s, p)
  const trusting = standing(s, id) >= C.diplomacy.crew.trustingAt
  const open = storyOpen(s, p, trusting)
  const ask = open ? button(mine.length ? 'And then what happened?' : 'What happened here?', () => app.dispatch({ t: 'askStory', crew: p.id }, 'They told you their part'), 'small') : null
  // with nothing told yet the count and the asking share a line, so the two roads sit higher (mockup 6)
  const box = h('div', { class: 'story' },
    h('div', { class: 'story-line' }, h('div', { class: 'faith' }, icon('word', 'pill'), h('span', {}, `Their story: ${heard.length} of ${plural(storyParts(s), 'part')} heard`)), mine.length ? null : ask),
    mine.map(x => h('p', { class: 'told' }, `“${x.text}”`)))
  if (ask && mine.length) box.append(ask)
  else if (left > 0 && mine.length) box.append(muted('They will tell more to someone they trust.'))
  return box
}

// ---- a gift ------------------------------------------------------------------------------------------

/** Send a gift: gold from the purse, or goods from whichever store holds most of them. Each choice
 *  says what it would be remembered as now, so nothing is sent that changes nothing. */
export function giftSheet(app: App, s: GameState, id: PartyId): HTMLElement {
  const info = partyInfo(s, id)
  if (!info) return app.renderQueue()
  const G = C.diplomacy.gift
  const who = info.kind === 'crew' ? `${info.speaker} of ${info.name}` : info.name
  const panel = h('div', { class: 'panel gift' },
    h('div', { class: 'sheet-head hero' },
      button('‹', () => app.back(), 'back'),
      partyBadge(s, id, 'large'),
      h('div', { class: 'sheet-title' }, h('div', { class: 'h' }, `A gift for ${who}`), h('div', { class: 'muted sub' }, `Remembered for ${G.turns} turns`))))
  const problem = giftProblem(s, id)
  if (problem) { panel.append(h('p', { class: 'muted' }, problem)); return panel }
  const each = giftNeeded(s, id, 1)
  panel.append(h('p', { class: 'muted' }, each === G.per
    ? `Every ${G.per} gold's worth is one point of standing, up to ${G.most} in one gift. A second gift within ${G.turns} turns counts half.`
    : `They have had a gift from you lately, so it now takes ${each} gold's worth for each point. That eases ${G.turns} turns after each gift.`))
  const give = (gift: { gold?: number; good?: GoodId; amount?: number; settlement?: number }, label: string) => { if (app.dispatch({ t: 'gift', party: id, gift }, label)) app.back() }
  const plus = (w: number) => h('b', { class: 'gain' }, `+${w}`)
  const purse = s.charters[0].gold
  const gold = G.offered.map(w => {
    const need = giftNeeded(s, id, w)
    const can = need <= purse
    return h('div', { class: 'line gift-row' + (can ? ' tappable' : ' off'), onClick: can ? () => give({ gold: need }, `Sent ${need} gold`) : undefined },
      h('span', { class: 'l' }, icon('coin', 'pill'), ` ${fmt(need)} gold`, can ? null : muted(' · not in the purse')), h('span', { class: 'r' }, plus(w)))
  })
  panel.append(section('Gold', ...gold))
  // goods: for each good some store holds enough of to be remembered, the store that holds most
  const rows: { g: GoodId; wanted: boolean; amount: number; weight: number; from: { id: number; name: string } }[] = []
  for (const g of Object.keys(GOOD_WORDS) as GoodId[]) {
    if (g === 'food' || g === 'gold') continue
    const st = s.settlements.filter(x => x.owner === 0).sort((a, b) => b.stock[g] - a.stock[g])[0]
    if (!st || st.stock[g] <= 0) continue
    const unit = giftWorth(s, id, { good: g, amount: 1 })
    if (unit <= 0) continue
    // the most whole points the store could buy, and just enough of the good for that
    const weight = giftWeight(s, id, unit * st.stock[g])
    if (weight < 1) continue
    const amount = Math.ceil(giftNeeded(s, id, weight) / unit)
    rows.push({ g, wanted: info.wants.includes(g), amount, weight, from: { id: st.id, name: st.name } })
  }
  rows.sort((a, b) => Number(b.wanted) - Number(a.wanted) || sellPrice(s, b.g) - sellPrice(s, a.g))
  panel.append(section('Goods', ...(rows.length ? rows.slice(0, 6).map(r =>
    h('div', { class: 'line gift-row tappable', onClick: () => give({ good: r.g, amount: r.amount, settlement: r.from.id }, `Sent ${r.amount} ${goodWord(r.g)}`) },
      h('span', { class: 'l' }, goodMark(r.g, 'pill'), ` ${fmt(r.amount)} ${goodWord(r.g)} `, muted(`from ${r.from.name}`), r.wanted ? h('small', { class: 'wanted' }, 'they want this') : null),
      h('span', { class: 'r' }, plus(r.weight))))
    : [muted(`No store holds ${each} gold's worth of any one good.`)])))
  return panel
}
