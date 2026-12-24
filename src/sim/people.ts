// People, not bodies. docs/builds/first-forty-turns.md section 6, 315 and 316 in DECISIONS.md.
//
// Everybody has a name, a face and a trade: what they did before they signed. The ship took anyone
// who would sign, so a first name and a surname need not come from the same place; but a name has to
// suit the face it is given, so each face has its own list of first names (art/source/settlers/
// prompts.md says who each face is), and nobody of seventy is given the name of somebody of twenty.
//
// - **Faces.** Twelve, in the order of `FACES`. Each new person gets the face used least so far, the
//   order among equals shuffled by the seed: so no face comes twice among the first twelve people of
//   a game, and after that the same face is as far apart as it can be. A child who comes of age here
//   is one of the three young faces
// - **Names.** The next unused first name of that face's list, shuffled by the seed, and the next
//   surname of one list shuffled by the seed. Nobody shares a whole name with anybody living
// - **Trades.** Worked out from the seed and how many came before. A trade adds `C.people.tradeBonus`
//   to what its holder makes at that work, whatever their standing (src/sim/labour.ts)
//
// All of it is worked out from the seed and the order people came in, and then kept on the person,
// so a game saved before names is given the same ones every time it is loaded (`namePeople`).
// Nothing here draws from either stream of the game's randomness.

import { C } from './constants'
import type { GameState, Colonist, TradeId, TileGood, BuildingLine } from './state'
import { seedRng, shuffle, next } from './rng'

/** One face: the name of its painting (public/settlers), whether it is young enough for a child who
 *  has just come of age, and the first names that suit it. */
export const FACES: readonly { id: string; young: boolean; names: readonly string[] }[] = [
  { id: 'plait', young: true, names: ['Tilda', 'Maeve', 'Isla', 'Nell', 'Bridie', 'Greta', 'Hazel', 'Orla'] },
  { id: 'moustache', young: false, names: ['Arjun', 'Harish', 'Sanjay', 'Vikram', 'Imran', 'Dev', 'Rohan', 'Anil'] },
  { id: 'headscarf', young: false, names: ['Amara', 'Ngozi', 'Zola', 'Thandi', 'Adaeze', 'Imani', 'Folake', 'Makena'] },
  { id: 'beanie', young: true, names: ['Jun', 'Kenji', 'Minh', 'Tao', 'Hiro', 'Wei', 'Sang', 'Daichi'] },
  { id: 'shawl', young: false, names: ['Dolores', 'Estela', 'Carmela', 'Marta', 'Nita', 'Ysabel', 'Winona', 'Leila'] },
  { id: 'checks', young: false, names: ['Lars', 'Bram', 'Anders', 'Wes', 'Callum', 'Sven', 'Dougal', 'Henrik'] },
  { id: 'sheepskin', young: false, names: ['Mele', 'Losa', 'Tala', 'Moana', 'Sina', 'Ana', 'Lani', 'Kiri'] },
  { id: 'spectacles', young: false, names: ['Edmund', 'Walter', 'Cyril', 'Alistair', 'Ambrose', 'Leopold', 'Horace', 'Bernard'] },
  { id: 'neckerchief', young: false, names: ['Karim', 'Tariq', 'Samir', 'Farid', 'Yusuf', 'Nadim', 'Rami', 'Idris'] },
  { id: 'quilted', young: false, names: ['Margit', 'Agnes', 'Helga', 'Joan', 'Birgit', 'Dorothy', 'Wilma', 'Maud'] },
  { id: 'jumper', young: true, names: ['Kofi', 'Tunde', 'Jabari', 'Sipho', 'Emeka', 'Malik', 'Kwame', 'Dayo'] },
  { id: 'strawhat', young: false, names: ['Lucia', 'Marisol', 'Catalina', 'Rocio', 'Ximena', 'Beatriz', 'Pilar', 'Valeria'] },
]

/** Surnames, as mixed as the ship's list. Sixty one of them, a number that shares nothing with the
 *  ninety six first names, so a whole name does not come round again in any game that could be played. */
const SURNAMES: readonly string[] = [
  'Marsh', 'Okafor', 'Lindqvist', 'Tanaka', 'Reyes', 'Novak', 'Haddad', 'Brennan', 'Mbeki', 'Castellanos',
  'Whitlock', 'Nakamura', 'Petrov', 'Adeyemi', 'Oyelaran', 'Fonoti', 'Kaur', 'Rahman', 'Sorensen', 'Achterberg',
  'Ueda', 'Moreau', 'Dlamini', 'Yilmaz', 'Tupou', 'Ferreira', 'Kowalski', 'Abara', 'Thackeray', 'Iyer',
  'Halloran', 'Vasquez', 'Nyberg', 'Chen', 'Mansour', 'Aldous', 'Tran', 'Mwangi', 'Rossi', 'Pereira',
  'Quigley', 'Sato', 'Bjork', 'Nwosu', 'Farrow', 'Zamora', 'Hale', 'Park', 'Demir', 'Osei',
  'Leota', 'Varma', 'Stroud', 'Kimura', 'Aguilar', 'Rademaker', 'Toivonen', 'Bello', 'Ashdown', 'Sandoval',
  'Whelan',
]

/** A trade: what its holder is called, the work it helps at, and what that work makes, for the line
 *  that says what it adds. */
export interface Trade { id: TradeId; was: string; works: readonly (TileGood | BuildingLine)[]; makes: string; weight: number }

/** The trades. `weight` is how often each comes among people at large (`C.people.tradeWeights`). */
export const TRADES: Record<TradeId, Trade> = {
  farmhand: { id: 'farmhand', was: 'a farmhand', works: ['food'], makes: 'food', weight: C.people.tradeWeights.farmhand },
  forester: { id: 'forester', was: 'a forester', works: ['timber'], makes: 'timber', weight: C.people.tradeWeights.forester },
  joiner: { id: 'joiner', was: 'a joiner', works: ['carpenter'], makes: 'frame', weight: C.people.tradeWeights.joiner },
  grower: { id: 'grower', was: 'a market grower', works: ['flax', 'hemp', 'madder'], makes: 'flax, hemp or madder', weight: C.people.tradeWeights.grower },
  weaver: { id: 'weaver', was: 'a weaver', works: ['linenWorks'], makes: 'linen', weight: C.people.tradeWeights.weaver },
  ropemaker: { id: 'ropemaker', was: 'a ropemaker', works: ['ropeWorks'], makes: 'cordage', weight: C.people.tradeWeights.ropemaker },
  dyer: { id: 'dyer', was: 'a dyer', works: ['dyeWorks'], makes: 'dye', weight: C.people.tradeWeights.dyer },
  distiller: { id: 'distiller', was: 'a distiller', works: ['still'], makes: 'attar', weight: C.people.tradeWeights.distiller },
  stockman: { id: 'stockman', was: 'a stock hand', works: ['horses'], makes: 'horses', weight: C.people.tradeWeights.stockman },
  miner: { id: 'miner', was: 'a miner', works: ['ore'], makes: 'ore', weight: C.people.tradeWeights.miner },
  smelter: { id: 'smelter', was: 'a furnace hand', works: ['smelter'], makes: 'metal', weight: C.people.tradeWeights.smelter },
  toolmaker: { id: 'toolmaker', was: 'a toolmaker', works: ['toolworks'], makes: 'tooling', weight: C.people.tradeWeights.toolmaker },
}

const TRADE_IDS = Object.keys(TRADES) as TradeId[]

/** Whether somebody's trade is this work: a crop or a kind of ground worked, or a building's line. */
export function tradeHelps(c: Pick<Colonist, 'trade'> | null | undefined, work: TileGood | BuildingLine): boolean {
  return !!c && !!c.trade && C.flags.people && TRADES[c.trade].works.includes(work)
}

/** The trade of the person who came `nth`, worked out from the seed. */
function tradeFor(seed: string, nth: number): TradeId {
  const total = TRADE_IDS.reduce((n, id) => n + TRADES[id].weight, 0)
  let at = next(seedRng(`${seed}:trade:${nth}`)) * total
  for (const id of TRADE_IDS) { at -= TRADES[id].weight; if (at < 0) return id }
  return 'farmhand'
}

/** Everybody of the player's, wherever they are: at work, walking, aboard, living with a rival as
 *  an agent, asleep in the ship or on the way down from it, or with their name down for a passage. */
export function everybody(s: GameState): Colonist[] {
  const out: Colonist[] = []
  for (const st of s.settlements) for (const c of st.colonists) out.push(c)
  for (const u of s.units) { if (u.colonist) out.push(u.colonist); for (const c of u.aboard) out.push(c) }
  for (const p of Object.values(s.diplomacy?.parties ?? {})) if (p.agent) out.push(p.agent.colonist)
  if (s.ship) { for (const c of s.ship.asleep) out.push(c); for (const c of s.ship.coming) out.push(c) }
  for (const c of s.applicants ?? []) out.push(c)
  return out
}

/** Give somebody their name, face and trade, where they have none. `young` is a child who has come
 *  of age here: one of the young faces, and no trade. */
export function namePerson(s: GameState, c: Colonist, opts: { young?: boolean } = {}): Colonist {
  if (c.name !== undefined && c.face !== undefined) return c
  const uses = s.people ?? (s.people = FACES.map(() => 0))
  while (uses.length < FACES.length) uses.push(0)
  const nth = uses.reduce((n, x) => n + x, 0)
  // the face used least, the order among equals shuffled by the seed
  const order = shuffle(seedRng(`${s.seed}:faces`), FACES.map((_, i) => i))
  let face = -1
  for (const f of order) {
    if (opts.young && !FACES[f].young) continue
    if (face < 0 || uses[f] < uses[face]) face = f
  }
  const firsts = shuffle(seedRng(`${s.seed}:names:${FACES[face].id}`), [...FACES[face].names])
  const surnames = shuffle(seedRng(`${s.seed}:surnames`), [...SURNAMES])
  const first = firsts[uses[face] % firsts.length]
  const taken = new Set(everybody(s).map(x => x.name))
  let name = `${first} ${surnames[nth % surnames.length]}`
  for (let k = 1; taken.has(name) && k < surnames.length; k++) name = `${first} ${surnames[(nth + k) % surnames.length]}`
  c.name = name
  c.face = face
  if (c.trade === undefined) c.trade = opts.young ? null : tradeFor(s.seed, nth)
  uses[face]++
  return c
}

/** A game saved before names: everybody is given theirs, in the order of their numbers, so the same
 *  save is named the same way every time it is loaded. A game that has them already is left alone. */
export function namePeople(s: GameState) {
  if (!C.flags.people) return
  const unnamed = everybody(s).filter(c => c.name === undefined || c.face === undefined).sort((a, b) => a.id - b.id)
  for (const c of unnamed) namePerson(s, c)
}

/** What to call somebody: their name, or "a settler" where they have none (the flag is off). */
export function nameOf(c: Colonist): string {
  return c.name ?? 'A settler'
}

/** Their first name, for the second time they are spoken of in a sentence. */
export function firstName(c: Colonist): string {
  return c.name ? c.name.split(' ')[0] : 'They'
}

/** What they did before, as the end of a sentence: "was a weaver". Empty for a child of the place. */
export function tradeWords(c: Colonist): string {
  return c.trade ? `was ${TRADES[c.trade].was}` : 'grew up here'
}

/** The painting a face is shown with, by name (public/settlers), or null where they have none. */
export function faceId(face: number | undefined): string | null {
  return face !== undefined && FACES[face] ? FACES[face].id : null
}
