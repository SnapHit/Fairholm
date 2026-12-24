// Diplomacy, phase 1 (docs/builds/diplomacy-and-conquest.md, section 6): contact and first meetings,
// ledgers and standing, good faith, gifts, the first ship's story, and a save from before any of it
// carried forward. Everything here goes through applyAction, as the interface does.

import { describe, it, expect } from 'vitest'
import { applyAction, createGame, lineCrossedAt } from '../src/sim/actions'
import { C } from '../src/sim/constants'
import { deriveQueue } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { makeUnit } from '../src/sim/units'
import { makeColonist } from '../src/sim/labour'
import { foundSettlement } from '../src/sim/settlement'
import { dist, isLand } from '../src/sim/worldgen'
import { policyTurn } from '../src/sim/policy'
import { toSave, fromSave, type SaveState } from '../src/io/save'
import { ledger, standing, standingWord, knowledgeOf, giftWeight, giftNeeded, giftWorth, partyInfo, allParties, speakerOf } from '../src/sim/diplomacy'
import { charterParty, crewParty, COMPANY, recordOf, diplomacyOf, hasMet, inForce, record, ensureDiplomacy } from '../src/sim/ledger'
import { meetingScript, storyHeard, storyParts, partsHeld } from '../src/sim/meetings'
import { sellPrice } from '../src/sim/market'
import type { GameState, PartyId } from '../src/sim/state'
import { arrived, playOpening } from './helpers'
import oldSave from './fixtures/save-schema2-main-d7ffd8f.json'

/** Any action at all, so that what is in sight is noticed: contact is noted after every action. */
const look = (s: GameState) => applyAction(s, { t: 'setPace', pace: s.settings.pace })
const endTurn = (s: GameState) => applyAction(s, { t: 'endTurn' })
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)

/** A game ashore in which every rival has founded. */
function ashore(seed: string): GameState {
  const s = arrived(seed, { size: 'small', difficulty: 'standard' }, 5)
  for (let i = 0; i < 40 && s.charters.slice(1).some(c => !s.settlements.some(x => x.owner === c.id)); i++) endTurn(s)
  return s
}

/** Put one of the player's colonists down where it sees a tile, as if it had walked there. */
function scoutAt(s: GameState, tile: number) {
  const w = s.world.width
  const near = s.world.tiles.map((_, i) => i).filter(i => dist(w, i, tile) === 1 && isLand(s.world.tiles[i]))[0] ?? tile
  const u = makeUnit(s, 0, 'colonist', near, makeColonist(s, 'free'))
  u.order = { kind: 'reserve' }
  s.units.push(u)
  return u
}

/** Meet a party: bring it into sight, and answer its first meeting by the answer at `choice`. */
function meet(s: GameState, id: PartyId, choice = 0) {
  const info = partyInfo(s, id)!
  const place = info.kind === 'crew' ? info.place! : s.settlements.find(x => x.owner === Number(id.split(':')[1]))!.tile
  const u = scoutAt(s, place)
  look(s)
  // one a turn, nearest first: end turns until this one is the meeting that is open
  for (let i = 0; i < 12 && diplomacyOf(s).meeting !== id; i++) {
    if (diplomacyOf(s).meeting !== null) applyAction(s, { t: 'answerMeeting', choice: 0 })
    else endTurn(s)
  }
  expect(diplomacyOf(s).meeting, `the meeting with ${id}`).toBe(id)
  applyAction(s, { t: 'answerMeeting', choice })
  s.units = s.units.filter(x => x !== u)
}

describe('contact and first meetings', () => {
  it('nobody is met at sea, and a party seen at sea is met once the first settlement has chosen its first building', () => {
    const s = createGame('meet-at-sea', { size: 'small' }, 5)
    const lander = s.units.find(u => u.owner === 0 && u.kind === 'lander')!
    // a rival's lander sails into sight
    const other = s.units.find(u => u.owner === 1 && u.kind === 'lander')!
    other.tile = lander.tile + 1
    look(s)
    expect(recordOf(s, charterParty(1)).sighted).toBe(s.turn)
    expect(knowledgeOf(s, charterParty(1))).toBe('glimpsed')
    expect(diplomacyOf(s).meeting).toBeNull()
    expect(deriveQueue(s, SYSTEMS).shown.some(g => g.group === 'firstMeeting')).toBe(false)
    other.tile = s.world.splashdowns[1]
    expect(playOpening(s)).toBeGreaterThan(0)
    expect(mine(s).length).toBe(1)
    // the settlement comes first: whoever was seen on the way in waits until its first building is
    // chosen (docs/builds/first-forty-turns.md section 5, DECISIONS.md 290)
    expect(diplomacyOf(s).meeting).toBeNull()
    expect(deriveQueue(s, SYSTEMS).shown[0].items[0].key).toBe('goal:building')
    applyAction(s, deriveQueue(s, SYSTEMS).shown[0].items[0].choices[0].action as never)
    // the nearest of those seen on the way in speaks first; the one seen at sea is among them
    expect(diplomacyOf(s).meeting).not.toBeNull()
    expect(recordOf(s, charterParty(1)).sighted).not.toBeNull()
    expect(deriveQueue(s, SYSTEMS).shown[0].group).toBe('firstMeeting')
  })

  it('meetings come one a turn, nearest first, and each is the top card with its answers', () => {
    const s = ashore('meet-order')
    const home = mine(s)[0]
    const w = s.world.width
    const rivals = s.charters.slice(1).map(c => ({ c, st: s.settlements.find(x => x.owner === c.id)! })).sort((a, b) => dist(w, a.st.tile, home.tile) - dist(w, b.st.tile, home.tile))
    // already met on the way in, on some seeds: begin from nobody met
    s.diplomacy = undefined
    ensureDiplomacy(s)
    for (const r of rivals) scoutAt(s, r.st.tile)
    look(s)
    expect(diplomacyOf(s).meeting).toBe(charterParty(rivals[0].c.id))
    const q = deriveQueue(s, SYSTEMS)
    expect(q.shown[0].group).toBe('firstMeeting')
    const card = q.shown[0].items[0]
    const script = meetingScript(s, charterParty(rivals[0].c.id))!
    expect(card.choices.map(c => c.label)).toEqual(script.answers.map(a => a.label))
    expect(card.choices.length).toBeGreaterThanOrEqual(2)
    expect(card.opens).toBe('meeting')
    // answered, the next waits for the next turn
    applyAction(s, card.choices[0].action as never)
    expect(hasMet(s, charterParty(rivals[0].c.id))).toBe(true)
    expect(diplomacyOf(s).meeting).toBeNull()
    endTurn(s)
    expect(diplomacyOf(s).meeting).toBe(charterParty(rivals[1].c.id))
    // an unanswered meeting stays open across a turn, and no other opens over it
    endTurn(s)
    expect(diplomacyOf(s).meeting).toBe(charterParty(rivals[1].c.id))
  })

  it('every party has a speaker with a face, and the first four of the Crew are Wren, Hal, Isa and Oren by crop', () => {
    const s = ashore('speakers')
    for (const id of allParties(s)) {
      const info = partyInfo(s, id)!
      expect(info.speaker.length, id).toBeGreaterThan(0)
      expect(info.portrait.length, id).toBeGreaterThan(0)
    }
    expect(s.predecessors.slice(0, 4).map(p => `${speakerOf(p)}:${p.teaches}`)).toEqual(['Wren:flax', 'Hal:hemp', 'Isa:madder', 'Oren:bloom'])
    expect(meetingScript(s, crewParty(3))!.words).toMatch(/Bloom/)
    expect(meetingScript(s, COMPANY)).toBeNull()
  })

  it("Harrow's first answer agrees a line and starts them warm; the second starts them cooler", () => {
    const a = ashore('harrow-line')
    meet(a, charterParty(1), 0)
    expect(inForce(a, charterParty(1), 'line')?.until).toBe(a.turn + C.diplomacy.line.turns)
    const lines = ledger(a, charterParty(1))
    expect(lines.find(l => l.key === 'meeting')?.weight).toBe(C.diplomacy.answers.harrowAgreed.weight)
    expect(lines.find(l => l.key === 'agreed:line')?.weight).toBe(C.diplomacy.agreement.inForce)
    expect(lines.find(l => l.key === 'agreed:line')?.until).toBeNull()
    const b = ashore('harrow-line')
    meet(b, charterParty(1), 1)
    expect(inForce(b, charterParty(1), 'line')).toBeUndefined()
    expect(ledger(b, charterParty(1)).find(l => l.key === 'meeting')?.weight).toBe(C.diplomacy.answers.harrowBlunt.weight)
  })

  it('the answers that promise an offer are there with the table, and left out without it', () => {
    const s = ashore('table-answers')
    const labels = (id: PartyId) => meetingScript(s, id)!.answers.map(a => a.label)
    expect(C.flags.diplomacyTable).toBe(true)
    expect(labels(charterParty(1))).toContain("Then let's trade.")
    expect(labels(charterParty(2))).toContain("Let's keep our prices friends.")
    expect(labels(charterParty(1)).length).toBe(3)
    expect(labels(charterParty(2)).length).toBe(3)
    expect(labels(charterParty(3)).length).toBe(3)
    const flags = C.flags as { diplomacyTable: boolean }
    flags.diplomacyTable = false
    try {
      expect(labels(charterParty(1))).not.toContain("Then let's trade.")
      expect(labels(charterParty(2))).not.toContain("Let's keep our prices friends.")
      expect(labels(charterParty(1)).length).toBe(2)
      expect(labels(charterParty(3)).length).toBe(3)
    } finally { flags.diplomacyTable = true }
  })

  it('maps shown lift the fog round their settlements, and a charter shown on a map is glimpsed, not met', () => {
    const s = ashore('maps')
    const sableHome = s.settlements.find(x => x.owner === 3)!
    const others = s.settlements.filter(x => x.owner === 1 || x.owner === 2)
    for (const st of others) { st.seen = null; s.world.tiles[st.tile].explored = false }
    s.diplomacy = undefined
    ensureDiplomacy(s)
    void sableHome
    meet(s, charterParty(3), 2)
    for (const c of [1, 2]) {
      const landing = s.settlements.find(x => x.owner === c && x.tile === s.charters[c].landing)!
      expect(s.world.tiles[landing.tile].explored).toBe(true)
      expect(landing.seen).not.toBeNull()
      expect(knowledgeOf(s, charterParty(c))).toBe('glimpsed')
      expect(recordOf(s, charterParty(c)).sighted).toBeNull()
    }
  })
})

describe('ledgers and standing', () => {
  it('crowding wears on a rival turn by turn until it is tense, with the reason on its ledger, and mends', () => {
    const s = ashore('crowding')
    const vane = s.settlements.find(x => x.owner === 2)!
    const w = s.world.width
    // a settlement of the player's four tiles from theirs
    const near = s.world.tiles.map((_, i) => i).find(i => dist(w, i, vane.tile) === 4 && isLand(s.world.tiles[i]) && s.world.tiles[i].terrain !== 'mountain' && !s.settlements.some(x => dist(w, x.tile, i) < 3))!
    const st = foundSettlement(s, near, 0, [makeColonist(s, 'free')], 'Crowder')
    const id = charterParty(2)
    expect(s.charters[2].relation).toBe('peace')
    let tenseOn = -1
    const start = s.turn
    for (let i = 0; i < 120 && tenseOn < 0; i++) { endTurn(s); if (s.charters[2].relation === 'tense') tenseOn = s.turn }
    // two and a half points of wear round to the three that make them tense
    const pairs = s.settlements.filter(x => x.owner === 0 && s.settlements.some(y => y.owner === 2 && dist(w, x.tile, y.tile) <= C.rivals.crowdingRadius)).length
    expect(tenseOn - start).toBeLessThanOrEqual(Math.ceil(2.5 / (C.diplomacy.wear.crowding * Math.max(1, pairs))) + 1)
    const line = ledger(s, id).find(l => l.key === 'crowding')!
    expect(line.text).toMatch(/crowds/)
    expect(line.until).toBeNull()
    expect(standing(s, id)).toBeLessThanOrEqual(C.diplomacy.rival.tenseAt)
    expect(s.dispatch.some(d => d.kind === 'rival' && /tense toward you/.test(d.text) && /crowds/.test(d.why ?? ''))).toBe(true)
    // gone, it mends
    s.settlements = s.settlements.filter(x => x !== st)
    for (const t of s.world.tiles) if (t.worked === st.id) t.worked = null
    for (let i = 0; i < 200 && s.charters[2].relation !== 'peace'; i++) endTurn(s)
    expect(s.charters[2].relation).toBe('peace')
  })

  it('a party weighs double what it is moved most by, and a line is forgotten on its turn', () => {
    const s = ashore('temper')
    for (const c of [1, 2]) { record(s, charterParty(c)).wear.crowding = 2; record(s, charterParty(c)).met = s.turn }
    const harrow = ledger(s, charterParty(1)).find(l => l.key === 'crowding')!
    const vane = ledger(s, charterParty(2)).find(l => l.key === 'crowding')!
    expect(harrow.weight).toBe(-4)
    expect(harrow.doubled).toBe(true)
    expect(vane.weight).toBe(-2)
    expect(vane.doubled).toBe(false)
    // suspicion at the old tense mark is worth three, and Sable weighs shipping double
    s.charters[2].suspicion = C.rivals.tenseAt
    s.charters[3].suspicion = C.rivals.tenseAt
    expect(ledger(s, charterParty(2)).find(l => l.key === 'raids')!.weight).toBe(-3)
    expect(ledger(s, charterParty(3)).find(l => l.key === 'raids')!.weight).toBe(-6)
    // a gift's line lasts its turns and no longer
    s.charters[0].gold = 500
    applyAction(s, { t: 'gift', party: charterParty(2), gift: { gold: 60 } })
    const gift = ledger(s, charterParty(2)).find(l => l.kind === 'gift')!
    expect(gift.until).toBe(s.turn + C.diplomacy.gift.turns)
    for (let i = 0; i < C.diplomacy.gift.turns; i++) endTurn(s)
    expect(ledger(s, charterParty(2)).some(l => l.kind === 'gift')).toBe(false)
  })

  it('a rival at its worst gives a turn of warning, with a gift offered where one would hold it back, and then declares', () => {
    const s = ashore('warning')
    const id = charterParty(1)
    meet(s, id, 1)
    s.charters[0].gold = 1000
    record(s, id).lines.push({ key: 'test', text: 'A test of patience', weight: -9, kind: 'word', since: s.turn, until: s.turn + 99 })
    endTurn(s)
    expect(recordOf(s, id).warned).toBe(s.turn)
    expect(s.charters[1].relation).toBe('tense')
    const card = deriveQueue(s, SYSTEMS).shown.flatMap(g => g.items).find(it => it.key === 'warning:1')!
    expect(card.title).toMatch(/will be at war with you next turn/)
    // the card opens the table, where a deal may still stop it (phase 2)
    expect(card.opens).toBe('table')
    // a gift that lifts them above the mark is offered, and taking it ends the warning
    const t = structuredClone(s)
    expect(card.choices.length).toBe(1)
    applyAction(t, card.choices[0].action as never)
    expect(standing(t, id)).toBeGreaterThan(C.diplomacy.rival.warAt)
    endTurn(t)
    expect(t.charters[1].relation).toBe('tense')
    expect(recordOf(t, id).warned).toBeNull()
    expect(deriveQueue(t, SYSTEMS).shown.flatMap(g => g.items).some(it => it.key === 'warning:1')).toBe(false)
    // left alone, they declare, and say why
    endTurn(s)
    expect(s.charters[1].relation).toBe('war')
    expect(s.dispatch.some(d => d.kind === 'war' && /Harrow Charter have declared war/.test(d.text))).toBe(true)
    expect(ledger(s, id).find(l => l.key === 'war')?.weight).toBe(C.diplomacy.warWeight)
  })

  it('the standing words are the brief\'s for the Crew and a scale of seven for a charter', () => {
    const s = ashore('words')
    expect([8, 7, 2, 1, -4, -5].map(v => standingWord(s, crewParty(0), v))).toEqual(['close', 'trusting', 'trusting', 'wary', 'wary', 'hostile'])
    expect([-9, -4, -3, -1, 0, 2, 5, 8].map(v => standingWord(s, charterParty(1), v))).toEqual(['hostile', 'cold', 'cold', 'cool', 'even', 'warm', 'friendly', 'close'])
  })

  it('the Crew remember the Company answered, twice over, and the Company keeps its own ledger', () => {
    const s = ashore('company')
    meet(s, crewParty(0), 1)
    expect(hasMet(s, COMPANY)).toBe(false)
    s.company.demand = { turnOffered: s.turn, rise: 0.03, good: 'timber' }
    endTurn(s)
    expect(hasMet(s, COMPANY)).toBe(true)
    applyAction(s, { t: 'answerDemand', accept: false })
    expect(ledger(s, crewParty(0)).find(l => l.key === 'company')!.weight).toBe(C.diplomacy.crewCompany.refused * C.diplomacy.moved)
    expect(ledger(s, COMPANY).find(l => l.key === 'demand')!.weight).toBe(C.diplomacy.company.refused * C.diplomacy.moved)
    expect(ledger(s, COMPANY).some(l => l.key === 'embargo')).toBe(true)
  })
})

describe('good faith', () => {
  it('an agreement kept to its end adds one, and every party met weighs half of good faith', () => {
    const s = ashore('faith-kept')
    meet(s, charterParty(3), 0)
    meet(s, charterParty(2), 1)
    expect(inForce(s, charterParty(3), 'recall')).toBeDefined()
    for (let i = 0; i <= C.diplomacy.recallTurns; i++) endTurn(s)
    expect(inForce(s, charterParty(3), 'recall')).toBeUndefined()
    expect(diplomacyOf(s).goodFaith).toBe(1)
    expect(diplomacyOf(s).kept).toBe(1)
    // half of one rounds toward nought: no line yet. At two it is one, with everyone met
    expect(ledger(s, charterParty(2)).some(l => l.key === 'faith')).toBe(false)
    ensureDiplomacy(s).goodFaith = 2
    expect(ledger(s, charterParty(2)).find(l => l.key === 'faith')!.weight).toBe(1)
    expect(ledger(s, charterParty(1)).some(l => l.key === 'faith')).toBe(false)   // not met
    ensureDiplomacy(s).goodFaith = -3
    expect(ledger(s, charterParty(3)).find(l => l.key === 'faith')!.weight).toBe(-1)
  })

  it('a rival that agreed to recall its raiders sends none while tense', () => {
    const s = ashore('recall')
    meet(s, charterParty(3), 0)
    for (const c of [1, 2]) s.charters[c].relation = 'peace'
    record(s, charterParty(3)).lines.push({ key: 'test', text: 'A test of patience', weight: -8, kind: 'word', since: s.turn, until: s.turn + 99 })
    for (let i = 0; i < 20; i++) { endTurn(s); expect(s.units.some(u => u.owner === 3 && u.kind === 'raider')).toBe(false) }
    expect(s.charters[3].relation).toBe('tense')
  })

  it('founding inside a line breaks it: the charter remembers, twice over for Harrow, and good faith falls by two', () => {
    const s = ashore('faith-broken')
    const id = charterParty(1)
    meet(s, id, 0)
    const harrow = s.settlements.find(x => x.owner === 1)!
    const w = s.world.width
    const inside = s.world.tiles.map((_, i) => i).find(i => dist(w, i, harrow.tile) === 4 && isLand(s.world.tiles[i]) && s.world.tiles[i].terrain !== 'mountain' && !s.settlements.some(x => dist(w, x.tile, i) < 3) && !s.predecessors.some(p => dist(w, p.tile, i) < 3))!
    expect(lineCrossedAt(s, inside)?.id).toBe(1)
    const u = makeUnit(s, 0, 'colonist', inside, makeColonist(s, 'free'))
    s.units.push(u)
    applyAction(s, { t: 'found', unit: u.id })
    expect(inForce(s, id, 'line')).toBeUndefined()
    expect(diplomacyOf(s).goodFaith).toBe(C.diplomacy.goodFaith.broken)
    expect(diplomacyOf(s).broken).toBe(1)
    const broke = ledger(s, id).find(l => l.key === 'broke:line')!
    expect(broke.weight).toBe(C.diplomacy.agreement.brokenWeight * C.diplomacy.moved)
    expect(broke.until).toBe(s.turn + C.diplomacy.agreement.brokenTurns)
    expect(ledger(s, id).find(l => l.key === 'faith')!.weight).toBe(-1)
    // and a rival under a line founds nothing within it
    const t = ashore('faith-kept-by-them')
    meet(t, id, 0)
    for (let i = 0; i < C.diplomacy.line.turns - 2; i++) endTurn(t)
    for (const theirs of t.settlements.filter(x => x.owner === 1)) for (const ours of mine(t)) expect(dist(t.world.width, theirs.tile, ours.tile)).toBeGreaterThan(C.diplomacy.line.radius)
  })
})

describe('gifts', () => {
  it('sixty gold is worth one point for twenty-four turns, and each further gift is worth half the one before', () => {
    const s = ashore('gifts')
    const id = charterParty(2)
    meet(s, id, 1)
    s.charters[0].gold = 1000
    const before = standing(s, id)
    expect(giftWeight(s, id, 60)).toBe(1)
    expect(giftWeight(s, id, 150)).toBe(2)
    expect(giftWeight(s, id, 59)).toBe(0)
    expect(giftWeight(s, id, 6000)).toBe(C.diplomacy.gift.most)
    applyAction(s, { t: 'gift', party: id, gift: { gold: 150 } })
    expect(s.charters[0].gold).toBe(850)
    expect(standing(s, id)).toBe(before + 2)
    const line = ledger(s, id).find(l => l.kind === 'gift')!
    expect(line.text).toBe('A gift of 150 gold')
    expect(line.until).toBe(s.turn + 24)
    // the next is worth half: 120 for one point
    expect(giftNeeded(s, id, 1)).toBe(120)
    expect(giftWeight(s, id, 119)).toBe(0)
    expect(() => applyAction(s, { t: 'gift', party: id, gift: { gold: 100 } })).toThrow(/Too small/)
    expect(s.charters[0].gold).toBe(850)
    applyAction(s, { t: 'gift', party: id, gift: { gold: 120 } })
    expect(standing(s, id)).toBe(before + 3)
    expect(giftNeeded(s, id, 1)).toBe(240)
    // once the first two are forgotten, a gift is worth what it was
    for (let i = 0; i < 24; i++) endTurn(s)
    expect(giftNeeded(s, id, 1)).toBe(60)
  })

  it('goods count at the Company price, and a quarter more where the party wants them', () => {
    const s = ashore('gift-goods')
    const id = charterParty(2)
    meet(s, id, 1)
    const home = mine(s)[0]
    home.stock.linen = 100
    home.stock.ore = 100
    expect(partyInfo(s, id)!.wants).toContain('linen')
    expect(giftWorth(s, id, { good: 'linen', amount: 10 })).toBeCloseTo(10 * sellPrice(s, 'linen') * 1.25)
    expect(giftWorth(s, id, { good: 'ore', amount: 10 })).toBeCloseTo(10 * sellPrice(s, 'ore'))
    const n = Math.ceil(60 / (sellPrice(s, 'linen') * 1.25))
    applyAction(s, { t: 'gift', party: id, gift: { good: 'linen', amount: n, settlement: home.id } })
    expect(home.stock.linen).toBe(100 - n)
    expect(ledger(s, id).find(l => l.kind === 'gift')!.text).toBe(`A gift of ${n} linen`)
    expect(() => applyAction(s, { t: 'gift', party: id, gift: { good: 'linen', amount: 500, settlement: home.id } })).toThrow(/not that much/)
  })

  it('nobody unmet takes a gift, the Company takes none, and what the Crew are given they have', () => {
    const s = ashore('gift-who')
    s.charters[0].gold = 500
    expect(() => applyAction(s, { t: 'gift', party: charterParty(1), gift: { gold: 60 } })).toThrow(/not met/)
    record(s, COMPANY).met = s.turn
    expect(() => applyAction(s, { t: 'gift', party: COMPANY, gift: { gold: 60 } })).toThrow(/takes no gifts/)
    meet(s, crewParty(1), 0)
    const p = s.predecessors[1]
    const home = mine(s)[0]
    home.stock.tooling = 50
    const had = p.store?.tooling ?? 0
    applyAction(s, { t: 'gift', party: crewParty(1), gift: { good: 'tooling', amount: 30, settlement: home.id } })
    expect(p.store!.tooling).toBe(had + 30)
    expect(s.charters[0].gold).toBe(500)
  })
})

describe("the Crew's first answers and the first ship's story", () => {
  it('the first answer slows their alarm, the second brings a gift of their crop, the third their part of the story', () => {
    const a = ashore('crew-answers')
    meet(a, crewParty(0), 0)
    expect(ledger(a, crewParty(0)).find(l => l.key === 'meeting')!.weight).toBe(1)
    expect(recordOf(a, crewParty(0)).marks.calm).toBe(a.turn + C.diplomacy.answers.crewCharter.calmTurns)
    const b = ashore('crew-answers')
    const before = mine(b).reduce((n, st) => n + st.stock.flax, 0)
    meet(b, crewParty(0), 1)
    expect(mine(b).reduce((n, st) => n + st.stock.flax, 0)).toBe(before + C.predecessors.giftAmount)
    const c = ashore('crew-answers')
    meet(c, crewParty(0), 2)
    expect(storyHeard(c).map(x => x.part)).toEqual([0])
    expect(c.dispatch.some(d => /Wren of .*: "The ones who stepped off the ship/.test(d.text))).toBe(true)
    const p = c.predecessors[0], w = c.world.width
    for (let i = 0; i < c.world.tiles.length; i++) if (dist(w, i, p.tile) <= C.diplomacy.storyFog) expect(c.world.tiles[i].explored).toBe(true)
  })

  it('the story is told in the order asked, a part a settlement, and the whole of it can be heard on a small map', () => {
    const s = ashore('story')
    expect(s.predecessors.length).toBe(4)
    expect(storyParts(s)).toBe(8)
    expect(partsHeld(s)).toBe(2)
    for (const p of [2, 0, 3, 1]) meet(s, crewParty(p), 0)
    for (const p of [2, 0, 3, 1]) applyAction(s, { t: 'askStory', crew: p })
    expect(storyHeard(s).map(x => x.by.id)).toEqual([2, 0, 3, 1])
    // a second part is for someone they trust
    expect(() => applyAction(s, { t: 'askStory', crew: 2 })).toThrow(/trust/)
    s.charters[0].gold = 5000
    for (const p of [2, 0, 3, 1]) {
      applyAction(s, { t: 'gift', party: crewParty(p), gift: { gold: 180 } })
      expect(standingWord(s, crewParty(p))).toBe('trusting')
      applyAction(s, { t: 'askStory', crew: p })
    }
    expect(storyHeard(s).length).toBe(8)
    expect(storyHeard(s)[7].text).toMatch(/We kept every core/)
    expect(() => applyAction(s, { t: 'askStory', crew: 0 })).toThrow(/told you/)
  })

  it('a settlement that comes to trust the player tells its part unasked', () => {
    const s = ashore('story-unasked')
    meet(s, crewParty(1), 0)
    s.charters[0].gold = 500
    applyAction(s, { t: 'gift', party: crewParty(1), gift: { gold: 60 } })
    expect(standing(s, crewParty(1))).toBeGreaterThanOrEqual(C.diplomacy.crew.trustingAt)
    expect(storyHeard(s).length).toBe(0)
    endTurn(s)
    expect(storyHeard(s).map(x => x.by.id)).toEqual([1])
  })
})

describe('saves', () => {
  it('diplomacy survives a save and a load', () => {
    const s = ashore('save-diplomacy')
    meet(s, charterParty(1), 0)
    s.charters[0].gold = 500
    applyAction(s, { t: 'gift', party: charterParty(1), gift: { gold: 60 } })
    const back = fromSave(JSON.parse(JSON.stringify(toSave(s))), 9)
    expect(back.diplomacy).toEqual(s.diplomacy)
    expect(ledger(back, charterParty(1))).toEqual(ledger(s, charterParty(1)))
    expect(back.schemaVersion).toBe(2)
  })

  it('a schema 2 save written by the build before diplomacy loads, plays on, and meets those it had seen at their next sighting', () => {
    const save = oldSave as unknown as SaveState
    expect(save.schemaVersion).toBe(2)
    expect('diplomacy' in save).toBe(false)
    const s = fromSave(JSON.parse(JSON.stringify(save)), 9)
    expect(s.turn).toBe(110)
    expect(s.diplomacy).toBeDefined()
    // three rivals seen and two of the first ship's settlements scouted, none of them met
    const seen = allParties(s).filter(id => knowledgeOf(s, id) === 'glimpsed')
    expect(seen.length).toBeGreaterThanOrEqual(4)
    expect(allParties(s).some(id => hasMet(s, id))).toBe(false)
    expect(diplomacyOf(s).meeting).toBeNull()
    // whoever is in sight is met with the meeting, a turn each; the rest wait for a sighting
    const met: PartyId[] = []
    for (let i = 0; i < 40; i++) {
      const open = diplomacyOf(s).meeting
      if (open) { expect(knowledgeOf(s, open)).toBe('glimpsed'); met.push(open) }
      policyTurn(s, 'competent')
      endTurn(s)
      expect(s.dispatch.filter(d => /system failed this turn/.test(d.text)).map(d => d.text)).toEqual([])
    }
    expect(met.length).toBeGreaterThanOrEqual(1)
    for (const id of met) expect(hasMet(s, id)).toBe(true)
    expect(s.turn).toBe(150)
    // and it saves again as schema 2, with what it now knows
    const again = toSave(s)
    expect(again.schemaVersion).toBe(2)
    expect(fromSave(JSON.parse(JSON.stringify(again)), 9).diplomacy).toEqual(s.diplomacy)
  })
})

describe('behind its flag', () => {
  it('with diplomacy off nobody is met, nothing is asked, and the game runs as it did', () => {
    const flags = C.flags as { diplomacy: boolean }
    flags.diplomacy = false
    try {
      const s = ashore('flag-off')
      for (const c of s.charters.slice(1)) scoutAt(s, s.settlements.find(x => x.owner === c.id)!.tile)
      for (let i = 0; i < 60; i++) { policyTurn(s, 'competent'); endTurn(s) }
      expect(diplomacyOf(s).meeting).toBeNull()
      expect(allParties(s).some(id => hasMet(s, id) || recordOf(s, id).sighted !== null)).toBe(false)
      expect(deriveQueue(s, SYSTEMS).shown.some(g => g.group === 'firstMeeting' || g.group === 'warning')).toBe(false)
      expect(() => applyAction(s, { t: 'gift', party: charterParty(1), gift: { gold: 1 } })).toThrow()
      expect(s.dispatch.filter(d => /system failed this turn/.test(d.text))).toEqual([])
    } finally { flags.diplomacy = true }
  })
})
