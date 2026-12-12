// First meetings: what each party says the first time the player's people see theirs, the two or
// three answers, and what each answer does. And the first ship's story, which the Crew's settlements
// tell part by part. Build brief "diplomacy and conquest" section 6 for the rules, section 12 for the
// lines, which set the voice: plain, warm, short, modern.
//
// The Crew are the first ship's people: the same people as the player, a few generations earlier,
// under a worse charter. They have speakers, settlements, councils and wardens, and every word here
// keeps them that.

import type { GameState, TurnContext, PartyId, PredecessorSettlement, GoodId } from './state'
import { C } from './constants'
import { dist } from './worldgen'
import { COMPANY, partyOf, ensureDiplomacy, diplomacyOf, recordOf, record, remember, mark, agree } from './ledger'

export interface MeetingAnswer {
  label: string
  /** One line saying what it does. */
  effect: string
  apply(s: GameState, ctx: TurnContext): void
  /** An answer that promises an offer waits for the table (C.flags.diplomacyTable). */
  needsTable?: boolean
}

export interface MeetingScript {
  party: PartyId
  speaker: string
  /** "Director, Harrow Charter"; "Speaker, the Crew". */
  who: string
  /** How the dispatch says who was met: "Ruth Calder, director of Harrow Charter". */
  met: string
  /** "Met at Harrow Landing". */
  where: string
  words: string
  answers: MeetingAnswer[]
}

/** Which way a tile lies from another, in a word. */
function bearing(w: number, from: number, to: number): string {
  const dx = (to % w) - (from % w), dz = Math.floor(to / w) - Math.floor(from / w)
  return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : (dz > 0 ? 'south' : 'north')
}

/** Lift the fog round a tile, as a map shown or a story told does. */
function liftFog(s: GameState, tile: number, radius: number) {
  const w = s.world.width, h = s.world.height
  const x0 = tile % w, z0 = Math.floor(tile / w)
  for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
    const x = x0 + dx, z = z0 + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    s.world.tiles[z * w + x].explored = true
  }
}

/** A charter's settlements put on the player's map as they stand, with the ground round each. They
 *  are marked as seen the turn before, not this one: a settlement on a map has been shown, not
 *  sighted, and its charter is still to be met when the player's own people see it. */
function showSettlements(s: GameState, charter: number, only?: number) {
  for (const st of s.settlements) {
    if (st.owner !== charter || (only !== undefined && st.tile !== only)) continue
    liftFog(s, st.tile, C.diplomacy.mapsRadius)
    if (!st.seen || st.seen.turn < s.turn - 1) st.seen = { turn: s.turn - 1, pop: st.abstractPop, buildings: { ...st.buildings } }
  }
}

/** The first ship's story, in the order it is told (section 12). */
const STORY = [
  'The ones who stepped off the ship had never met the ones who stepped on. A hundred years is four generations.',
  "It was a cook who found Bloom, looking for anything that would make the rations taste of something. The oil burned cleaner than anything we'd brought.",
  'The first cores came out of the stills by accident. Then on purpose. Then the Company wanted nothing else.',
  'The first cores went home in eight months instead of a hundred years. Everyone here can tell you what that felt like. None of us were there.',
  "The charter said a share of every core shipped went against our debt. Every year the share got smaller and the debt got bigger. You'll know how that goes.",
  'One season we kept the cores. Nobody decided it. The stills ran, and nobody carried the crates down to the ships.',
  'The Company sent a ship to ask why. We gave it food and water and nothing else, and it went home. That was the last time we answered.',
  "We kept every core we didn't send. They're still here, most of them. Now you know that too.",
]

/** How many parts there are to hear on this map: the story's eight, or one a settlement where there
 *  are more settlements than that. */
export function storyParts(s: GameState): number {
  return Math.max(C.diplomacy.storyParts, s.predecessors.length)
}

/** How many parts one settlement holds: one, or more on a map with fewer settlements than the
 *  story has parts, so the whole of it can be heard on a small map (DECISIONS.md 213). */
export function partsHeld(s: GameState): number {
  return Math.max(1, Math.ceil(C.diplomacy.storyParts / Math.max(1, s.predecessors.length)))
}

/** How many parts a settlement has still to tell. */
export function storyLeft(s: GameState, p: PredecessorSettlement): number {
  if (diplomacyOf(s).story >= storyParts(s)) return 0
  return Math.max(0, partsHeld(s) - recordOf(s, `crew:${p.id}`).told.length)
}

/** The words of a part: the first eight in the order met, and past them a settlement's own. */
export function storyLine(s: GameState, part: number, p: PredecessorSettlement): string {
  if (part < STORY.length) return STORY[part]
  const n = s.predecessors.length
  const older = s.predecessors[(p.id + n - 1) % n]
  return `${p.name} was founded by people who walked out of ${older.name} when the stills there went quiet.`
}

/** Every part heard so far, in the order told, with who told it. */
export function storyHeard(s: GameState): { part: number; by: PredecessorSettlement; text: string }[] {
  const out: { part: number; by: PredecessorSettlement; text: string }[] = []
  for (const p of s.predecessors) for (const part of recordOf(s, `crew:${p.id}`).told) out.push({ part, by: p, text: storyLine(s, part, p) })
  return out.sort((a, b) => a.part - b.part)
}

/** A settlement tells its next part: the next of the story not yet told by anyone. Returns whether
 *  it had one to tell. */
export function tellStory(s: GameState, p: PredecessorSettlement, ctx: TurnContext): boolean {
  if (storyLeft(s, p) === 0) return false
  const d = ensureDiplomacy(s)
  const part = d.story++
  record(s, `crew:${p.id}`).told.push(part)
  const names = C.diplomacy.speakers
  ctx.log({ kind: 'predecessor', text: `${names[p.id % names.length]} of ${p.name}: "${storyLine(s, part, p)}"`, why: `Part ${part + 1} of ${storyParts(s)} of the first ship's story. Each settlement of the Crew holds its own.`, tile: p.tile })
  return true
}

/** The player's settlement nearest a tile, for a gift to be carried to. */
function nearestOwn(s: GameState, tile: number) {
  const mine = s.settlements.filter(x => x.owner === 0)
  if (!mine.length) return null
  return mine.reduce((a, b) => dist(s.world.width, a.tile, tile) <= dist(s.world.width, b.tile, tile) ? a : b)
}

const GOOD_WORD: Partial<Record<GoodId, string>> = { bloom: 'Bloom' }

/** What a party says at a first meeting, and the answers the player can give. Null for a party with
 *  no meeting of its own: the Company is met at its first demand, and speaks through it. */
export function meetingScript(s: GameState, id: PartyId): MeetingScript | null {
  const { kind, n } = partyOf(id)
  const A = C.diplomacy.answers
  const table = C.flags.diplomacyTable
  const usable = (answers: MeetingAnswer[]) => answers.filter(a => table || !a.needsTable)
  const at = recordOf(s, id).at
  if (kind === 'company' || id === COMPANY) return null
  if (kind === 'charter') {
    const ch = s.charters[n]
    if (!ch || ch.player) return null
    const k = (n - 1) % C.rivals.count
    const speaker = C.diplomacy.directors[k]
    const theirs = s.settlements.filter(x => x.owner === n)
    const seenAt = at !== null ? theirs.find(x => x.tile === at) : undefined
    const where = seenAt ? `Met at ${seenAt.name}` : at !== null && s.world.tiles[at].terrain === 'water' ? 'Met on the water' : 'Met on the road'
    const home = s.settlements.find(x => x.owner === 0)
    const place = theirs[0]?.tile ?? at ?? ch.landing
    const direction = home ? bearing(s.world.width, home.tile, place) : 'north'
    const base = { party: id, speaker, who: `Director, ${ch.name}`, met: `${speaker}, director of ${ch.name}`, where }
    if (k === 0) return {
      ...base,
      words: `Ruth Calder, Harrow Charter. We came down ${direction} of you, on the same terms and the same debt. This coast is big enough if we each keep to our side.`,
      answers: usable([
        {
          label: 'Agreed, each to our side.', effect: `A line for ${C.diplomacy.line.turns} turns: neither founds within ${C.diplomacy.line.radius} tiles of the other. They start warm.`,
          apply: (s) => { agree(s, id, 'line', C.diplomacy.line.turns); remember(s, id, 'meeting', 'You agreed to keep to your side', A.harrowAgreed.weight, A.harrowAgreed.turns) },
        },
        {
          label: "We'll settle where the ground is good.", effect: `No line. They start cooler, and crowding wears on them faster for ${A.harrowBlunt.turns} turns.`,
          apply: (s) => { remember(s, id, 'meeting', "You said you'd settle where the ground is good", A.harrowBlunt.weight, A.harrowBlunt.turns); mark(s, id, 'crowdingFaster', A.harrowBlunt.turns) },
        },
        {
          label: "Then let's trade.", effect: `Their first offer comes within ${A.harrowTrade.within} turns.`, needsTable: true,
          apply: (s) => { remember(s, id, 'meeting', 'You asked to trade', A.harrowTrade.weight, A.harrowTrade.turns); mark(s, id, 'offerDue', A.harrowTrade.within) },
        },
      ]),
    }
    if (k === 1) return {
      ...base,
      words: 'Tobias Marlow, Vane and Marlow. We buy, we sell, and we keep our books straight. If your prices and ours can be friends, so can we.',
      answers: usable([
        {
          label: "Let's keep our prices friends.", effect: `They offer a standing purchase within ${A.vaneFriends.within} turns.`, needsTable: true,
          apply: (s) => { remember(s, id, 'meeting', 'You said your prices could be friends', A.vaneFriends.weight, A.vaneFriends.turns); mark(s, id, 'offerDue', A.vaneFriends.within) },
        },
        {
          label: "We'll sell where it pays.", effect: `Undercutting wears on them faster for ${A.vaneBlunt.turns} turns.`,
          apply: (s) => { mark(s, id, 'undercutFaster', A.vaneBlunt.turns) },
        },
        {
          label: "Show us your maps and we'll show you ours.", effect: 'Maps exchanged now: their settlements and the ground round them. They start a little warm.',
          apply: (s) => { showSettlements(s, n); remember(s, id, 'meeting', 'You shared your maps', A.vaneMaps.weight, A.vaneMaps.turns) },
        },
      ]),
    }
    return {
      ...base,
      words: "Ines Varga, the Sable Company. Our ships work this water. Keep your raiders off them and we'll keep ours off yours.",
      answers: usable([
        {
          label: "Agreed. No raiders in each other's waters.", effect: `Raiders recalled both ways for ${C.diplomacy.recallTurns} turns. They start warm.`,
          apply: (s) => {
            agree(s, id, 'recall', C.diplomacy.recallTurns)
            remember(s, id, 'meeting', 'You agreed to keep raiders home', A.sableAgreed.weight, A.sableAgreed.turns)
            // theirs already at sea go home
            s.units = s.units.filter(u => !(u.owner === n && u.kind === 'raider'))
          },
        },
        {
          label: 'Our ships go where they please.', effect: `Suspicion counts double with them for ${A.sableBlunt.turns} turns.`,
          apply: (s) => { mark(s, id, 'suspicionDouble', A.sableBlunt.turns) },
        },
        {
          label: 'Who else is on this water?', effect: 'She shows you where the other charters came ashore.',
          apply: (s) => { for (const other of s.charters) if (!other.player && other.id !== n) showSettlements(s, other.id, other.landing) },
        },
      ]),
    }
  }
  const p = s.predecessors[n]
  if (!p) return null
  const names = C.diplomacy.speakers
  const speaker = names[p.id % names.length]
  const words: Record<PredecessorSettlement['teaches'], string> = {
    flax: "You came down in a Company lander. We heard it come in. We stopped answering the Company a long time ago, and we don't mean to start.",
    hemp: "That was a Company lander. Everyone a day's walk from here heard it. What does the Company want with us now?",
    madder: "I lead the wardens here, so I'll be plain. You came in a Company lander. We don't answer to the Company, and we won't answer to you.",
    bloom: "You'll have come about the Bloom. Everyone from the Company comes about the Bloom. Sit down first.",
  }
  const crop = p.teaches as GoodId
  const cropWord = GOOD_WORD[crop] ?? crop
  const to = nearestOwn(s, p.tile)
  return {
    party: id, speaker, who: 'Speaker, the Crew', met: `${speaker}, who speaks for ${p.name}`, where: `Met at ${p.name}`, words: words[p.teaches],
    answers: [
      {
        label: "We came on its charter. We're not here for it.", effect: `Their alarm from your ground nearby rises more slowly for ${A.crewCharter.calmTurns} turns. They start a little warm.`,
        apply: (s) => { remember(s, id, 'meeting', 'You said you are not here for the Company', A.crewCharter.weight, A.crewCharter.turns); mark(s, id, 'calm', A.crewCharter.calmTurns) },
      },
      {
        label: "We'd like to trade.", effect: `They name what they want most, and give a first gift of ${C.predecessors.giftAmount} ${cropWord}${to ? ` to ${to.name}` : ''}.`,
        apply: (s, ctx) => {
          const dest = nearestOwn(s, p.tile)
          if (dest) dest.stock[crop] += C.predecessors.giftAmount
          p.scouted = true
          s.charters[0].unlocked.predecessors = true
          ctx.log({ kind: 'predecessor', text: `${speaker} of ${p.name} says they want ${p.strong} most${dest ? `, and sent ${C.predecessors.giftAmount} ${crop} to ${dest.name} as a first gift` : ''}.`, why: 'They pay a premium for what they want most, and no Company charge is paid on trade with them.', tile: p.tile, settlement: dest?.id })
        },
      },
      {
        label: 'What happened here?', effect: `Their part of the first ship's story, and the fog lifts ${C.diplomacy.storyFog} tiles around them.`,
        apply: (s, ctx) => { tellStory(s, p, ctx); liftFog(s, p.tile, C.diplomacy.storyFog) },
      },
    ],
  }
}

/** Answer the first meeting that is open, by the place of the answer among those offered. The party
 *  is met from now: its ledger shows, and it weighs the player's good faith. */
export function answerMeeting(s: GameState, choice: number, ctx: TurnContext) {
  const d = ensureDiplomacy(s)
  const id = d.meeting
  if (id === null) throw new Error('No one is waiting for an answer.')
  const script = meetingScript(s, id)
  const answer = script?.answers[choice]
  if (!script || !answer) throw new Error('That is not one of the answers.')
  const r = record(s, id)
  r.met = s.turn
  r.answer = choice
  d.meeting = null
  ctx.log({ kind: partyOf(id).kind === 'crew' ? 'predecessor' : 'rival', text: `You met ${script.met}. You answered: "${answer.label}"`, why: answer.effect, tile: r.at ?? undefined })
  answer.apply(s, ctx)
}

/** Whether a settlement would tell its next part if asked now: its first to anyone it has met, a
 *  further one only once it trusts the player. Standing is passed in by the caller that has it. */
export function storyOpen(s: GameState, p: PredecessorSettlement, trusting?: boolean): boolean {
  const r = recordOf(s, `crew:${p.id}`)
  if (r.met === null || storyLeft(s, p) === 0) return false
  return r.told.length === 0 || trusting === true
}
