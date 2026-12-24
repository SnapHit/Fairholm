// Word from the rivals: what cannot wait arrives as a card with a deadline, at most one open a
// party, and each says what silence means. Demands, accusations, offers, and a call on a defence
// pact. Build brief "diplomacy and conquest" (docs/builds), section 7, with section 12's lines for
// the voice: plain, warm, short, modern. Phase 2 of six.
//
// A message is state, like the Company's demand: it is sent in the turn, kept until it is answered
// or its time runs out, and the queue's card is derived from it. Everything else diplomacy does is
// pulled: a sheet the player opens.
//
// This is also where the turn's other dealings are run, after the ledgers have been brought up to
// date (src/sim/diplomacy.ts): a rival's purse, an agent sent home, a raider seen, the rivals'
// dealings with each other (src/sim/between.ts).

import type { GameState, TurnContext, PartyId, Message, Deal, Charter, GoodId, QueueItem, QueueChoice } from './state'
import { GOODS } from './state'
import type { System } from './turn'
import { C } from './constants'
import { sellPrice } from './market'
import { pressures, livesBy } from './rivals'
import { dist } from './worldgen'
import { isHull } from './units'
import { syncWorkedTiles } from './settlement'
import { defaultJob, tileYield } from './labour'
import { firstName } from './people'
import {
  charterParty, partyOf, hasMet, recordOf, record, ensureDiplomacy, diplomacyOf, agree, inForce, agreementsWith, breakAgreement,
  remember, mark, marked, sendMessage, closeMessage, hasCard,
} from './ledger'
import { partyInfo, standing } from './diplomacy'
import { weigh, strike, worthToYou, termName, truceWorth, acceptanceFactor, canSend, purseOf, shortOf, agentHome, warEnds, termTurns } from './table'
import { betweenTurn, livingRivals, goToWar, dealBetween } from './between'
import { warOn, warWith, beginWar, aimWords } from './war'
import { returnsWords, rivalAim } from './conquest'
import { payUltimatum, refuseUltimatum } from './ultimatum'
import { COMPANY } from './ledger'
import { crewJoins, joiningPeople, hoardOf } from './crew'

const Wd = () => C.diplomacy.word
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const temper = (ch: Charter) => (ch.id - 1) % C.rivals.count
const held = (s: GameState, g: GoodId) => mine(s).reduce((a, st) => a + st.stock[g], 0)

// ---- what they say, and what each answer does -------------------------------------------------------

export interface WordChoice { label: string; hint: string }
export interface WordCard {
  title: string
  short: string
  words: string
  choices: WordChoice[]
  /** What silence means, in a few words. */
  silence: string
}

/** A deal in plain sentences, from the player's side: who sends what, and what both agree. */
export function dealWords(s: GameState, deal: Deal): string {
  const out: string[] = []
  const say = (t: Deal['give'][number], side: 'give' | 'ask') => {
    const you = side === 'give', turns = termTurns(t)
    switch (t.kind) {
      case 'purchase': return `${you ? 'They buy' : 'They sell you'} ${t.amount} ${t.good} a turn at ${t.price} gold each, for ${turns} turns`
      case 'gold': return `${you ? 'You pay' : 'They pay'} ${t.amount} gold`
      case 'tribute': return `${you ? 'You pay' : 'They pay'} ${t.amount} gold a turn for ${turns} turns`
      case 'goods': return `${you ? 'You send' : 'They send'} ${t.amount} ${t.good}`
      case 'pledge': return 'Their ships come between you and the Company when you declare'
      case 'cede': return `${termName(s, t, side)} is ${you ? 'theirs' : 'yours'} for good`
      case 'recall': return `${you ? 'You keep your raiders out of their waters' : 'They keep their raiders out of yours'} for ${turns} turns`
      default: return `${you ? 'You give' : 'They give'} ${termName(s, t, side)}${turns ? ` for ${turns} turns` : ''}`
    }
  }
  for (const t of deal.give) out.push(say(t, 'give'))
  for (const t of deal.ask) out.push(say(t, 'ask'))
  for (const t of deal.both) out.push(t.kind === 'truce' ? (warOn() ? `The war ends, with a truce for ${termTurns(t)} turns` : 'The war ends, each keeping what it holds') : t.kind === 'jointWar' ? `You go to war with ${t.against !== undefined ? s.charters[t.against]?.name ?? 'them' : 'them'}` : `Both agree ${termName(s, t, 'both')}`)
  return out.join('. ') + '.'
}

/** Who works the tiles a neighbour wants left, and for what: "3 tiles" did not say whether they were the
 *  settlement's timber or its grass (decision 354). */
function workedThere(s: GameState, tiles: number[]): string {
  const by = s.settlements.filter(st => st.owner === 0).flatMap(st => st.colonists.filter(c => c.job.kind === 'tile' && tiles.includes(c.job.tile)))
  if (!by.length) return ''
  const makes = new Map<string, number>()
  for (const c of by) if (c.job.kind === 'tile') makes.set(c.job.good, (makes.get(c.job.good) ?? 0) + tileYield(s, c.job.tile, c.job.good, c))
  const names = by.slice(0, 3).map(c => c.name ? firstName(c) : 'somebody')
  const who = by.length > 3 ? `${names.join(', ')} and ${by.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
  const what = [...makes].map(([g, n]) => `${n} ${g}`)
  return `${who} ${by.length === 1 ? 'works' : 'work'} there, for ${what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0]} a turn. `
}

/** A message as its card reads it. */
export function wordCard(s: GameState, m: Message): WordCard | null {
  const info = partyInfo(s, m.party)
  if (!info) return null
  const R = Wd().refused
  const refuse: WordChoice = { label: 'Refuse', hint: `They hold it against you: ${R.weight} for ${R.turns} turns.` }
  const who = info.speaker
  switch (m.what) {
    case 'ultimatum': {
      // an ultimatum before war (section 7): a price, a deadline, and what silence means
      const ch = s.charters[partyOf(m.party).n]
      const gold = m.gold ?? 0
      const n = m.tiles?.length ?? 0
      const k = (ch.id - 1) % C.rivals.count
      const words = m.broke === 'line' ? (n ? `You founded inside our line. ${gold} gold, and your people off that ground, or we take it back ourselves.` : `You founded inside our line. ${gold} gold, or we take that ground back ourselves.`)
        : m.broke === 'purchase' || m.broke === 'floor' || m.broke === 'tribute' ? `You signed, and then you stopped. ${gold} gold squares the books. Otherwise we collect it another way.`
        : m.broke === 'recall' ? `Your raider was in our waters after you gave your word. ${gold} gold, or our ships stop being polite.`
        : k === 0 ? `You broke what we agreed. ${gold} gold puts it right. Say nothing, and we come for it.`
        : `You broke what we agreed. ${gold} gold makes it right. Say nothing, and we come for it.`
      const aim = aimWords(s, rivalAim(s, ch), 'them')
      const can = gold <= s.charters[0].gold
      const pay: WordChoice = { label: `Pay ${gold} gold`, hint: `It stops short of war, and the matter is closed. The break still counts with them and in your good faith.${n ? ` The ${n === 1 ? 'tile' : `${n} tiles`} you work inside their line ${n === 1 ? 'is' : 'are'} left alone for ${C.diplomacy.ultimatum.lineTurns} turns.` : ''}` }
      const no: WordChoice = { label: 'Refuse', hint: `They go to war with you, to ${aim}.` }
      return {
        title: `${who} sends an ultimatum`, short: 'An ultimatum', words,
        // a payment the purse cannot make is not offered: the table may take goods for it
        choices: can ? [pay, no] : [no],
        silence: can ? 'Silence is a refusal, and war.' : `Silence is a refusal, and war. Your purse holds ${Math.floor(s.charters[0].gold)} gold: the table may take goods for the rest.`,
      }
    }
    case 'join': {
      const p = s.predecessors[partyOf(m.party).n]
      const n = p ? joiningPeople(p) : 0
      return {
        title: `${info.name} asks to join you`, short: 'Asking to join',
        words: `We have talked it over, all of us. We would sooner be with you than beside you. Will you have us?`,
        choices: [
          { label: 'Welcome them', hint: `${info.name} is yours: ${n} people of free standing, ${C.crew.joining.masters} of them masters of ${p?.teaches ?? 'their crop'}, its teaching kept, and its hoard of ${p ? hoardOf(p).cores : 0} cores. The Company will ask ${C.crew.joining.gold} gold or ${Math.round(C.crew.joining.charge * 100)} points on its charge.` },
          { label: 'Not yet', hint: `They stay as they are, and ask again in ${C.crew.joining.askEvery} turns if it all still holds.` },
        ],
        silence: 'Silence is not yet.',
      }
    }
    case 'joinDue': {
      const gold = m.gold ?? C.crew.joining.gold
      const points = Math.round(C.crew.joining.charge * 100)
      const can = gold <= s.charters[0].gold
      const pay: WordChoice = { label: `Pay ${gold} gold`, hint: 'Paid once, and the charge stays where it is.' }
      const charge: WordChoice = { label: `Take ${points} points on the charge`, hint: `The Company's charge on everything you consign rises from ${Math.round(s.company.charge * 100)} to ${Math.round(s.company.charge * 100) + points} per cent.` }
      return {
        title: 'The Company wants its due for the people who joined you', short: "The Company's due",
        words: `Those people came out on our charter, and by our books they still owe. Their debt is yours now. ${gold} gold, or ${points} points on your charge.`,
        choices: can ? [pay, charge] : [charge],
        silence: `Silence is ${points} points on the charge.`,
      }
    }
    case 'pullBack': {
      const n = m.tiles?.length ?? 0
      const harrow = partyOf(m.party).n % C.rivals.count === 1
      return {
        title: `${who} wants your people pulled back`, short: 'A demand',
        words: harrow ? `Your people are working ${n === 1 ? 'a tile' : `${n} tiles`} inside our line. Pull them back.` : `Your people are working ${n === 1 ? 'a tile' : `${n} tiles`} hard against ours. Pull them back.`,
        choices: [{ label: 'Pull them back', hint: `${workedThere(s, m.tiles ?? [])}${n === 1 ? 'That tile is' : `Those ${n} tiles are`} left unworked for ${Wd().pullBackTurns} turns, and the crowding eases.` }, refuse],
        silence: 'Silence is a refusal.',
      }
    }
    case 'floor': return {
      title: `${who} wants your ${m.good} price kept up`, short: 'A demand',
      words: `You've been selling ${m.good} under our price. Keep it above ${m.price} for a year and we'll do the same.`,
      choices: [{ label: 'Agree', hint: `No ${m.good} of yours is consigned while the Company pays ${m.price} or less, for ${Wd().floorTurns} turns. What the stores cannot keep spoils.` }, refuse],
      silence: 'Silence is a refusal.',
    }
    case 'raids': return {
      title: `${who} accuses you of raiding`, short: 'An accusation',
      words: 'Our ships were hit by a raider without colours, and it came from your side of the coast.',
      choices: [
        { label: 'Deny it', hint: `Their suspicion halves. If a raider of yours is seen in their waters within ${Wd().again} turns, it is war.` },
        { label: 'Recall our raiders', hint: `You keep your raiders out of their waters for ${C.diplomacy.table.turns.recall} turns, and their suspicion is gone.` },
        { label: 'Prove it', hint: `If no raider of yours has been seen by them in ${Wd().again} turns, their suspicion is gone and everyone thinks the less of them. If one has, it is war.` },
      ],
      silence: 'Silence is a denial.',
    }
    case 'pact': {
      const foe = s.charters[m.against ?? 0]?.name ?? 'Another charter'
      return {
        title: `${who} calls on your pact`, short: 'A pact called on',
        words: `${foe} have attacked us. Our pact says you stand with us. Do you?`,
        choices: [
          { label: 'Stand with them', hint: `You are at war with ${foe}.` },
          { label: 'Break the pact', hint: `The pact is broken: ${C.diplomacy.agreement.brokenWeight} with them for ${C.diplomacy.agreement.brokenTurns} turns, and good faith down ${-C.diplomacy.goodFaith.broken}.` },
        ],
        silence: 'Silence breaks the pact.',
      }
    }
  }
  // offers
  const deal = m.deal ?? { give: [], ask: [], both: [] }
  const t = deal.give[0] ?? deal.ask[0] ?? deal.both[0]
  let words = ''
  let title = `${who} has an offer`
  if (m.what === 'purchase' && deal.give[0]) {
    const p = deal.give[0]
    words = `We'd buy ${p.amount} ${p.good} a turn from you at ${p.price} gold each, for ${termTurns(p)} turns. Straight books, and no Company charge.`
    title = `${who} would buy your ${p.good}`
  } else if (m.what === 'swap' && deal.give[0] && deal.ask[0]) {
    words = `We have ${deal.ask[0].amount} ${deal.ask[0].good} we can spare. We'd take ${deal.give[0].amount} ${deal.give[0].good} for it.`
    title = `${who} offers a swap`
  } else if (m.what === 'peace') {
    // peace on terms: the player's, where their aim is met or the war has gone their way; or the
    // charter's own, where it has what it went to war for (build brief section 8)
    const w = warWith(s, partyOf(m.party).n)
    const name = (i: number | undefined) => i !== undefined ? s.settlements[i]?.name ?? 'it' : 'it'
    const back = returnsWords(s, partyOf(m.party).n, deal)
    if (m.terms === 'theirs') {
      const aim = w?.theirAim
      const gold = deal.give.find(x => x.kind === 'gold')?.amount ?? 0
      words = aim?.kind === 'take' ? `We have ${name(aim.settlement)}, and we are keeping it. Sign, and this is over.`
        : aim?.kind === 'pay' ? (gold ? `${gold} gold, and this is over.` : 'Sign, and this is over.')
        : aim?.kind === 'raiding' ? 'Keep your raiders out of our waters, and this is over.'
        : 'Sign, and this is over.'
      title = `${who} names terms for peace`
    } else {
      const aim = w?.aim
      const gold = deal.ask.find(x => x.kind === 'gold')?.amount ?? 0
      words = aim?.kind === 'take' ? `You have ${name(aim.settlement)}. Keep it, and let that be the end of this.`
        : aim?.kind === 'coast' ? `We'll leave the coast by ${name(aim.settlement)} to you. Let that be the end of this.`
        : aim?.kind === 'pay' ? (gold ? `Enough. ${gold} gold, and let that be the end of this.` : 'Enough. Let that be the end of this.')
        : aim?.kind === 'raiding' ? 'Enough. Our raiders stay home. Let that be the end of this.'
        : 'Enough. Let that be the end of this.'
      title = `${who} asks for peace on your terms`
    }
    return {
      title, short: 'Peace offered', words,
      choices: [{ label: 'Accept', hint: `${dealWords(s, deal)}${back ? ` ${back}` : ''}` }, { label: 'Fight on', hint: `The war goes on. They ask again in ${C.war.rival.askEvery} turns, if things stand as they do.` }],
      silence: 'Silence fights on.',
    }
  } else if (m.what === 'truce') {
    const back = warOn() ? returnsWords(s, partyOf(m.party).n, deal) : ''
    words = 'This war is costing us both. A truce, each keeping what it holds.'
    title = `${who} offers a truce`
    if (warOn()) return {
      title, short: 'A truce offered', words,
      choices: [{ label: 'Accept', hint: `${dealWords(s, deal)}${back ? ` ${back}` : ''}` }, { label: 'Fight on', hint: 'The war goes on.' }],
      silence: 'Silence fights on.',
    }
  } else if (m.what === 'pledge') {
    const gold = deal.give.find(x => x.kind === 'gold')?.amount ?? 0
    words = `When you tear up your charter, our ships could be in the Company's way. For ${gold} gold, they will be.`
    title = `${who} offers a pledge of ships`
  } else if (m.what === 'jointWar') {
    const foe = s.charters[m.against ?? 0]?.name ?? 'them'
    const gold = deal.ask.find(x => x.kind === 'gold')?.amount ?? 0
    words = gold ? `We are at war with ${foe}. Join us, and there is ${gold} gold in it for you.` : `We are at war with ${foe}. Join us.`
    title = `${who} asks you to join a war`
  } else if (t) {
    words = 'We have something to put to you.'
  }
  return {
    title, short: 'An offer', words,
    choices: [{ label: 'Accept', hint: dealWords(s, deal) }, { label: 'Decline', hint: 'Nothing changes.' }],
    silence: 'Silence declines.',
  }
}

/** Refuse a demand, in words or by silence. */
function refuse(s: GameState, m: Message, ctx: TurnContext, silent: boolean) {
  const info = partyInfo(s, m.party)!
  const R = Wd().refused
  remember(s, m.party, `refused:${m.what}`, m.what === 'floor' ? `You would not keep your ${m.good} price up` : 'You would not pull your people back', R.weight, R.turns, m.what === 'floor' ? 'prices' : 'ground')
  ctx.log({ kind: 'rival', text: silent ? `${info.name} had no answer from you, and took it as a refusal.` : `You refused ${info.name}.`, why: `A demand refused is remembered: ${R.weight} for ${R.turns} turns. Silence is a refusal.` })
}

function toWar(s: GameState, ch: Charter, ctx: TurnContext, text: string, why: string) {
  ch.relation = 'war'
  record(s, charterParty(ch.id)).warned = null
  ctx.log({ kind: 'war', text, why })
  warEnds(s, charterParty(ch.id), ctx)
}

function deny(s: GameState, m: Message, ctx: TurnContext, silent: boolean) {
  const ch = s.charters[partyOf(m.party).n]
  ch.suspicion = ch.suspicion / 2
  mark(s, m.party, 'denied', Wd().again)
  ctx.log({ kind: 'rival', text: silent ? `${ch.name} had no answer to their accusation, and took it as a denial.` : `You denied ${ch.name}'s accusation.`, why: `Their suspicion halves. If a raider of yours is seen in their waters within ${Wd().again} turns, it is war.` })
}

/** Answer word that is waiting, by the place of the answer among those its card offers. */
export function answerWord(s: GameState, messageId: number, choice: number, ctx: TurnContext) {
  const m = diplomacyOf(s).messages.find(x => x.id === messageId)
  if (!m) throw new Error('That has been answered, or its time ran out.')
  const card = wordCard(s, m)
  if (!card || !card.choices[choice]) throw new Error('That is not one of the answers.')
  const ch = s.charters[partyOf(m.party).n]
  const info = partyInfo(s, m.party)!
  const id = m.party
  const label = card.choices[choice].label
  if (m.what === 'ultimatum') {
    if (label.startsWith('Pay')) payUltimatum(s, m, ctx)
    else refuseUltimatum(s, m, ctx, false)
    return
  }
  if (m.what === 'join') {
    const p = s.predecessors[partyOf(id).n]
    closeMessage(s, m.id)
    if (choice === 0 && p && !p.gone) crewJoins(s, p, ctx)
    else { mark(s, id, 'joinAsked', C.crew.joining.askEvery); ctx.log({ kind: 'predecessor', text: `You told ${info.name} not yet.`, why: `They stay as they are, and ask again in ${C.crew.joining.askEvery} turns if it all still holds.`, tile: p?.tile }) }
    return
  }
  if (m.what === 'joinDue') {
    companyDue(s, m, label.startsWith('Pay'), ctx, false)
    return
  }
  switch (m.what) {
    case 'pullBack': {
      if (choice === 0) {
        const tiles = m.tiles ?? []
        record(s, id).pulled = { tiles, until: s.turn + Wd().pullBackTurns }
        for (const st of mine(s)) {
          const moved = st.colonists.filter(c => c.job.kind === 'tile' && tiles.includes(c.job.tile))
          for (const c of moved) c.job = { kind: 'idle' }
          syncWorkedTiles(s)
          for (const c of moved) { c.job = defaultJob(s, st); syncWorkedTiles(s) }
        }
        const r = record(s, id)
        r.wear.crowding = Math.max(0, (r.wear.crowding ?? 0) - C.diplomacy.agreement.inForce)
        mark(s, id, 'pulledBack', Wd().pullBackTurns)
        ctx.log({ kind: 'rival', text: `You pulled your people back from ${info.name}'s ground: ${tiles.length === 1 ? 'a tile is' : `${tiles.length} tiles are`} left unworked for ${Wd().pullBackTurns} turns.`, why: 'Crowding stops wearing on them while your people stay back, and what has worn mends.' })
      } else refuse(s, m, ctx, false)
      break
    }
    case 'floor': {
      if (choice === 0) {
        agree(s, id, 'floor', Wd().floorTurns, { by: 'you', good: m.good, price: m.price })
        // what had worn on them eases at once: they have been heard
        { const r = record(s, id); if (r.wear.undercut) r.wear.undercut = r.wear.undercut / 2 }
        ctx.log({ kind: 'rival', text: `You agreed with ${info.name} to keep ${m.good} above ${m.price}. Nothing of it is consigned while the Company pays that or less, for ${Wd().floorTurns} turns.`, why: 'An agreement in force is worth +2 with its party, and kept to its end adds to your good faith.' })
      } else refuse(s, m, ctx, false)
      break
    }
    case 'raids': {
      if (choice === 0) deny(s, m, ctx, false)
      else if (choice === 1) {
        agree(s, id, 'recall', C.diplomacy.table.turns.recall, { by: 'you' })
        ch.suspicion = 0
        ctx.log({ kind: 'rival', text: `You agreed to keep your raiders out of ${ch.name}'s waters for ${C.diplomacy.table.turns.recall} turns. Their suspicion is gone.`, why: 'A raider of yours seen there while it runs breaks it.' })
      } else {
        const seen = recordOf(s, id).raiderSeen
        if (seen !== null && s.turn - seen < Wd().again) {
          toWar(s, ch, ctx, `${ch.name} proved it: a raider of yours was seen in their waters ${s.turn - seen} turns ago. They have declared war on you.`, 'You called on them to prove it, and they could.')
        } else {
          ch.suspicion = 0
          ensureDiplomacy(s).wears[`${ch.id}:bluff`] = s.turn + Wd().bluff.turns
          ctx.log({ kind: 'rival', text: `${ch.name} could not prove it. Their suspicion is gone, and every other charter thinks the less of them.`, why: `No raider of yours had been seen by them in ${Wd().again} turns. An accusation that fails costs the accuser ${Wd().bluff.weight} with everyone for ${Wd().bluff.turns} turns.` })
        }
      }
      break
    }
    case 'pact': {
      const foe = s.charters[m.against ?? 0]
      if (choice === 0 && foe) {
        if (foe.relation !== 'war' && warOn()) beginWar(s, foe.id, 'you')
        if (foe.relation !== 'war') toWar(s, foe, ctx, `You are at war with ${foe.name}, beside ${ch.name}.`, 'A defence pact: each joins the war if the other is attacked.')
        remember(s, id, 'stood', 'You stood with them when they were attacked', C.diplomacy.agreement.inForce, C.diplomacy.agreement.brokenTurns)
      } else {
        const a = inForce(s, id, 'pact')
        if (a) breakAgreement(s, a, 'You broke the pact when they called on it')
        ctx.log({ kind: 'rival', text: `You did not stand with ${ch.name}. The pact is broken, and your good faith is the worse for it.`, why: 'A defence pact binds each to join the war if the other is attacked.' })
      }
      break
    }
    default: {
      if (choice === 0 && m.deal) strike(s, id, m.deal, ctx, true)
      else { mark(s, id, 'offered', Wd().offerAfterNo); ctx.log({ kind: 'rival', text: `You declined ${info.name}'s offer.`, why: 'Declining an offer costs nothing.' }) }
    }
  }
  closeMessage(s, m.id)
}

/** The Company's due for a settlement of the Crew that joined: gold once, or points on its charge. */
function companyDue(s: GameState, m: Message, pay: boolean, ctx: TurnContext, silent: boolean) {
  const J = C.crew.joining
  const gold = m.gold ?? J.gold
  closeMessage(s, m.id)
  if (pay && gold <= s.charters[0].gold) {
    s.charters[0].gold -= gold
    ctx.log({ kind: 'company', party: COMPANY, text: `You paid the Company ${gold} gold for the people who joined you.`, why: 'By its books they still owed. Paid once, the charge stays where it is.' })
    return
  }
  s.company.charge = Math.min(1, s.company.charge + J.charge)
  ctx.log({ kind: 'company', party: COMPANY, text: `${silent ? 'The Company had no answer from you, and' : 'The Company'} put ${Math.round(J.charge * 100)} points on its charge, to ${Math.round(s.company.charge * 100)} per cent, for the people who joined you.`, why: 'By its books they still owed, and their debt is yours now.' })
}

/** A message whose time has run out: silence is the answer its card said it was. */
function silence(s: GameState, m: Message, ctx: TurnContext) {
  if (m.what === 'ultimatum') { refuseUltimatum(s, m, ctx, true); return }
  if (m.what === 'join') { mark(s, m.party, 'joinAsked', C.crew.joining.askEvery); closeMessage(s, m.id); return }
  if (m.what === 'joinDue') { companyDue(s, m, false, ctx, true); return }
  if (m.kind === 'demand') refuse(s, m, ctx, true)
  else if (m.kind === 'accusation') deny(s, m, ctx, true)
  else if (m.kind === 'call') {
    const a = inForce(s, m.party, 'pact')
    if (a) breakAgreement(s, a, 'You did not answer when they called on the pact')
    ctx.log({ kind: 'rival', text: `${partyInfo(s, m.party)?.name ?? 'They'} had no answer when they called on the pact. It is broken, and your good faith is the worse for it.`, why: 'Silence breaks a pact that is called on.' })
  } else { mark(s, m.party, 'offered', Wd().offerAfterNo); ctx.log({ kind: 'rival', text: `The offer from ${partyInfo(s, m.party)?.name ?? 'them'} has lapsed.`, why: 'Silence declines an offer, and costs nothing.' }) }
  closeMessage(s, m.id)
}

// ---- what they send -----------------------------------------------------------------------------

/** The tiles the player works within a line's reach of a charter's settlements, the nearest to
 *  them first, and no more than a demand asks for at once. */
function workedInside(s: GameState, ch: Charter): number[] {
  const w = s.world.width
  const own = s.settlements.filter(x => x.owner === ch.id)
  if (!own.length) return []
  const near = (tile: number) => Math.min(...own.map(x => dist(w, x.tile, tile)))
  const out: number[] = []
  for (const st of mine(s)) for (const c of st.colonists) {
    if (c.job.kind !== 'tile') continue
    if (near(c.job.tile) <= C.diplomacy.line.radius) out.push(c.job.tile)
  }
  return out.sort((a, b) => near(a) - near(b) || a - b).slice(0, Wd().pullBackMost)
}

/** A demand, when a ledger line of theirs is at its worst: crowding, or undercutting. */
function demand(s: GameState, ch: Charter): boolean {
  const id = charterParty(ch.id)
  const r = recordOf(s, id)
  const Wr = C.diplomacy.wear
  if ((r.wear.crowding ?? 0) >= Wr.crowdingMost - 1e-6 && !marked(s, id, 'demanded:pullBack') && !(r.pulled && r.pulled.until > s.turn)) {
    const tiles = workedInside(s, ch)
    if (tiles.length && sendMessage(s, id, { kind: 'demand', what: 'pullBack', tiles })) { mark(s, id, 'demanded:pullBack', Wd().demandAgain); return true }
  }
  if ((r.wear.undercut ?? 0) >= Wr.undercutMost - 1e-6 && !marked(s, id, 'demanded:floor')) {
    const g = pressures(s, ch.id).undercut[0]
    if (g && !agreementsWith(s, id).some(a => a.term === 'floor' && a.good === g)) {
      const price = Math.ceil(s.market.tables[0][g].baseline * C.rivals.undercutBelow)
      if (sendMessage(s, id, { kind: 'demand', what: 'floor', good: g, price })) { mark(s, id, 'demanded:floor', Wd().demandAgain); return true }
    }
  }
  return false
}

/** An accusation, when raids laid at the player's door reach where a rival turns tense. */
function accuse(s: GameState, ch: Charter): boolean {
  const id = charterParty(ch.id)
  if (ch.suspicion < C.rivals.tenseAt || marked(s, id, 'accused') || inForce(s, id, 'recall')) return false
  if (!sendMessage(s, id, { kind: 'accusation', what: 'raids' })) return false
  mark(s, id, 'accused', Wd().again)
  return true
}

const round = (n: number, step: number) => Math.floor(n / step) * step

/** The goods of the player's a rival might buy or swap for: what is traded and held in some
 *  quantity, never food or what a colony keeps for itself, what they want first. */
function buyable(s: GameState, ch: Charter): GoodId[] {
  const wanted = (g: GoodId) => C.diplomacy.rivalWants[temper(ch)].includes(g) || shortOf(s, ch) === g
  return GOODS.filter(g => C.market.goods[g].traded && !['food', 'tooling', 'arms', 'instruments', 'gold', 'cores', 'attar', 'bloom'].includes(g) && held(s, g) >= C.diplomacy.table.steps.purchase * 2)
    .sort((a, b) => Number(wanted(b)) - Number(wanted(a)) || held(s, b) * sellPrice(s, b) - held(s, a) * sellPrice(s, a))
}

/** A standing purchase a rival would offer: a good the player makes every turn, a share of what is
 *  made, at the most it would pay by its own reckoning and no more than a share over the Company's
 *  price. Null where it could not better what the Company pays after its charge. */
export function purchaseOffer(s: GameState, ch: Charter): Deal | null {
  const id = charterParty(ch.id)
  const St = C.diplomacy.table.steps
  for (const g of buyable(s, ch)) {
    if (agreementsWith(s, id).some(a => a.term === 'purchase' && a.good === g)) continue
    const made = mine(s).reduce((a, st) => a + (st.lastProduced[g] ?? 0), 0)
    const amount = Math.min(St.purchaseMost, round(made * Wd().purchaseShare, St.purchase))
    if (amount < St.purchase) continue
    const top = Math.round(sellPrice(s, g) * Wd().purchasePremium)
    for (let price = top; price >= 1; price--) {
      const deal: Deal = { give: [{ kind: 'purchase', good: g, amount, price }], ask: [], both: [] }
      if (!weigh(s, id, deal).ok) continue
      if (price <= sellPrice(s, g) * (1 - s.company.charge)) break
      return deal
    }
  }
  return null
}

/** A swap a rival would offer: what it can spare of something it lives by, for something of the
 *  player's. Null where it has nothing worth the player's while. */
export function swapOffer(s: GameState, ch: Charter): Deal | null {
  const id = charterParty(ch.id)
  const St = C.diplomacy.table.steps
  const theirs = livesBy(ch.id).filter(g => canSend(s, ch, g) > 0).sort((a, b) => held(s, a) - held(s, b) || sellPrice(s, b) - sellPrice(s, a))
  for (const want of buyable(s, ch)) for (const g of theirs) {
    if (g === want) continue
    const x = Math.max(St.goods, Math.min(20, round(held(s, want) / 3, St.goods)))
    const give = { kind: 'goods' as const, good: want, amount: x }
    const worth = weigh(s, id, { give: [give], ask: [], both: [] })
    const y = Math.min(canSend(s, ch, g), Math.floor(worth.gets / acceptanceFactor(s, id) / Math.max(1, sellPrice(s, g))))
    if (y < 1) continue
    const deal: Deal = { give: [give], ask: [{ kind: 'goods', good: g, amount: y }], both: [] }
    if (weigh(s, id, deal).ok && worthToYou(s, id, deal) > 0) return deal
  }
  return null
}

/** An offer, when one is due: a truce while at war; after a third of the game, a pledge of ships
 *  from a rival that stands well with the player; otherwise a standing purchase or a swap, turn
 *  about, Vane and Marlow beginning with the purchase. */
function offer(s: GameState, ch: Charter): boolean {
  const id = charterParty(ch.id)
  const r = recordOf(s, id)
  const promised = marked(s, id, 'offerDue')
  if (!promised && marked(s, id, 'offered')) return false
  // nothing unasked in the first while after a meeting: the first offer is asked for, or waited for
  if (!promised && ch.relation !== 'war' && r.met !== null && s.turn - r.met < Wd().offerEvery) return false
  const send = (what: Message['what'], deal: Deal) => {
    if (!sendMessage(s, id, { kind: 'offer', what, deal })) return false
    mark(s, id, 'offered', Wd().offerEvery)
    delete record(s, id).marks['offerDue']
    record(s, id).offers++
    return true
  }
  // with the war meter, a charter at war sends word of peace by its own rules (src/sim/conquest.ts)
  if (ch.relation === 'war') return !warOn() && truceWorth(s, ch) >= 0 ? send('truce', { give: [], ask: [], both: [{ kind: 'truce' }] }) : false
  const st = standing(s, id)
  if (st < Wd().offerAt && !promised) return false
  const turns = s.settings.turns || C.session.sizes[s.settings.size].turns
  if (s.turn >= turns * Wd().pledgeAfter && st >= Wd().pledgeAt && !inForce(s, id, 'pledge') && !s.declaration?.declared && !marked(s, id, 'pledgeOffered')) {
    const gold = Math.ceil(C.diplomacy.table.worth.pledge * acceptanceFactor(s, id) / 10) * 10
    if (send('pledge', { give: [{ kind: 'gold', amount: gold }], ask: [{ kind: 'pledge' }], both: [] })) { mark(s, id, 'pledgeOffered', C.diplomacy.table.forever); return true }
  }
  const purchaseFirst = (temper(ch) === 1) === (r.offers % 2 === 0)
  const first = purchaseFirst ? purchaseOffer(s, ch) : swapOffer(s, ch)
  if (first) return send(purchaseFirst ? 'purchase' : 'swap', first)
  const second = purchaseFirst ? swapOffer(s, ch) : purchaseOffer(s, ch)
  if (second) return send(purchaseFirst ? 'swap' : 'purchase', second)
  return false
}

// ---- the turn ---------------------------------------------------------------------------------------

/** Whether one of the player's raiders is in a rival's waters now: near one of its settlements or
 *  its ships. */
function raiderInWaters(s: GameState, ch: Charter): boolean {
  const w = s.world.width, near = C.diplomacy.table.raiderSeenWithin
  const raiders = s.units.filter(u => u.owner === 0 && u.kind === 'raider')
  if (!raiders.length) return false
  const marks = [...s.settlements.filter(x => x.owner === ch.id).map(x => x.tile), ...s.units.filter(u => u.owner === ch.id && isHull(u.kind)).map(u => u.tile)]
  return raiders.some(u => marks.some(t => dist(w, u.tile, t) <= near))
}

export const wordSystem: System = {
  id: 'word',
  enabled: () => C.flags.diplomacy && C.flags.diplomacyTable,
  resolve(s: GameState, ctx: TurnContext) {
    const d = ensureDiplomacy(s)
    const P = C.diplomacy.table.purse
    const rivals = livingRivals(s)
    for (const ch of rivals) {
      const id = charterParty(ch.id)
      const pop = s.settlements.filter(x => x.owner === ch.id).reduce((a, st) => a + st.abstractPop, 0)
      ch.gold = Math.min(pop * P.perPop, ch.gold + pop * P.income)
      // at war, what stood between them has fallen, and an agent is on the way home; tense, the
      // agent is sent home
      if (ch.relation === 'war' && (agreementsWith(s, id).some(a => a.term !== 'truce') || recordOf(s, id).agent)) warEnds(s, id, ctx)
      else if (ch.relation === 'tense' && recordOf(s, id).agent) agentHome(s, id, ctx, 'Agents are sent home when a charter turns tense.')
      // a raider of the player's seen in their waters
      if (raiderInWaters(s, ch)) {
        record(s, id).raiderSeen = s.turn
        const recall = agreementsWith(s, id).find(a => a.term === 'recall' && (a.by ?? 'both') !== 'them')
        if (marked(s, id, 'denied') && ch.relation !== 'war') {
          delete record(s, id).marks['denied']
          ch.relation = 'war'
          record(s, id).warned = null
          ctx.log({ kind: 'war', text: `${ch.name} caught a raider of yours in their waters after you denied it. They have declared war on you.`, why: `A denial holds for ${Wd().again} turns, unless a raider of yours is seen.` })
          warEnds(s, id, ctx)
        } else if (recall) {
          breakAgreement(s, recall, 'Your raider was seen in their waters')
          ctx.log({ kind: 'rival', text: `A raider of yours was seen in ${ch.name}'s waters. The recall you agreed is broken, and your good faith is the worse for it.`, why: `You agreed to keep your raiders ${C.diplomacy.table.raiderSeenWithin} tiles clear of their settlements and ships.` })
        }
      }
      // ground the player was asked to leave alone is theirs to work again when the time is up
      const r = recordOf(s, id)
      if (r.pulled && r.pulled.until <= s.turn) record(s, id).pulled = null
    }
    // word whose time has run out
    for (const m of [...d.messages]) {
      // word from the Crew or the Company keeps its own time
      if (partyOf(m.party).kind !== 'charter') {
        const p = partyOf(m.party).kind === 'crew' ? s.predecessors[partyOf(m.party).n] : null
        if (m.party !== COMPANY && (!p || p.gone)) closeMessage(s, m.id)
        else if (s.turn >= m.until) silence(s, m, ctx)
        continue
      }
      const ch = partyOf(m.party).kind === 'charter' ? s.charters[partyOf(m.party).n] : null
      const peace = m.what === 'truce' || m.what === 'peace'
      const gone = !ch || ch.fell || (ch.relation === 'war' && !peace) || (ch.relation !== 'war' && peace)
      if (gone) closeMessage(s, m.id)
      else if (s.turn >= m.until) silence(s, m, ctx)
    }
    betweenTurn(s, ctx)
    // a rival bound to the player by a defence pact fights whoever is at war with the player
    for (const p of rivals) {
      if (!inForce(s, charterParty(p.id), 'pact')) continue
      for (const foe of rivals) {
        if (foe.id === p.id || foe.relation !== 'war') continue
        if (!dealBetween(s, p.id, foe.id, 'war')) goToWar(s, p.id, foe.id, ctx)
        foe.strength = Math.max(1, foe.strength - C.diplomacy.between.pactDrain)
      }
    }
    // new word: an accusation before a demand before an offer, and one card a party
    for (const ch of rivals) {
      const id = charterParty(ch.id)
      if (!hasMet(s, id) || hasCard(s, id) || !mine(s).length) continue
      if (ch.relation === 'war') { offer(s, ch); continue }
      if (accuse(s, ch)) continue
      if (demand(s, ch)) continue
      offer(s, ch)
    }
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    for (const m of diplomacyOf(s).messages) {
      const card = wordCard(s, m)
      if (!card) continue
      const left = Math.max(1, m.until - s.turn)
      const choices: QueueChoice[] = card.choices.map((c, i) => ({ label: c.label, hint: c.hint, action: { t: 'answerWord', message: m.id, choice: i } }))
      const crew = partyOf(m.party).kind === 'crew'
      out.push({
        key: `word:${m.id}`, group: m.what === 'join' ? 'crewJoin' : m.what === 'joinDue' ? 'companyDue' : m.kind === 'ultimatum' ? 'ultimatum' : m.kind === 'offer' ? 'offer' : m.kind === 'accusation' ? 'accusation' : m.kind === 'call' ? 'pactCall' : 'rivalDemand',
        type: m.kind === 'offer' ? 5 : 2, title: card.title, short: card.short,
        body: `“${card.words}” ${left === 1 ? 'This turn to answer.' : `${left} turns to answer.`} ${card.silence}`,
        // an offer is a chance, and ranked above what is merely idle or stuck: it has three turns
        party: m.party, tile: partyInfo(s, m.party)?.place ?? undefined, magnitude: m.kind === 'offer' ? C.diplomacy.word.offerRank : m.kind === 'ultimatum' ? 25 : 15, since: m.since, choices,
        opens: crew ? 'predecessor' : m.kind === 'ultimatum' ? 'table' : m.kind === 'offer' ? 'table' : 'party',
      })
    }
    return out
  },
}
