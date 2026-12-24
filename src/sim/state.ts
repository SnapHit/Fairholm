// Fairholm state definitions. One plain-data object, serialisable at any instant.
// No class instances, no Maps keyed by object identity, no functions, no DOM references.
// See build-specification section 3. Nothing in /sim imports from /render, /ui or window.

// ---------------------------------------------------------------------------------------------
// Goods. Eighteen tradeable goods per the naming brief section 4. Frame is NOT one of them; it is
// an internal construction accumulator held on the settlement as `frame`.
// ---------------------------------------------------------------------------------------------
export type GoodId =
  | 'food' | 'timber' | 'gold' | 'horses'
  | 'ore' | 'metal' | 'tooling' | 'arms'
  | 'flax' | 'linen'
  | 'hemp' | 'cordage'
  | 'madder' | 'dye'
  | 'bloom' | 'attar' | 'cores'
  | 'instruments'

export const GOODS: GoodId[] = [
  'food', 'timber', 'gold', 'horses',
  'ore', 'metal', 'tooling', 'arms',
  'flax', 'linen', 'hemp', 'cordage', 'madder', 'dye',
  'bloom', 'attar', 'cores',
  'instruments',
]

/** Goods a tile can yield when worked. */
export type TileGood = 'food' | 'timber' | 'ore' | 'gold' | 'horses' | 'flax' | 'hemp' | 'madder' | 'bloom'

// ---------------------------------------------------------------------------------------------
// Terrain. Eight base types and four forested variants, remaining systems proposal section 6.
// ---------------------------------------------------------------------------------------------
export type TerrainId = 'grassland' | 'plains' | 'downs' | 'marsh' | 'highland' | 'mountain' | 'dry' | 'water'
export type ForestId = 'lightWoodland' | 'deepTimber' | 'highlandForest' | 'coastalScrub'

/** Prime resources. Some multiply the yield, some add a flat amount. */
export type PrimeId =
  | 'richSoil'      // food x2
  | 'pasture'       // horses +2
  | 'stand'         // timber +2 (forested only)
  | 'lode'          // ore x2
  | 'seam'          // gold: the tile carries a hidden reserve
  | 'flaxField'     // flax x2
  | 'hempField'     // hemp +2
  | 'madderBed'     // madder x2
  | 'bloomMeadow'   // bloom x2
  | 'shoal'         // food +2 on water

export interface Tile {
  terrain: TerrainId
  forest: ForestId | null
  river: 0 | 1 | 2
  road: boolean
  improved: boolean
  prime: PrimeId | null
  goldReserve: number          // hidden, generated, depletes
  owner: number | null         // charter index
  worked: number | null        // settlement index
  workings: boolean            // old workings: visual history and a small ore bonus
  explored: boolean            // whether the player has seen this tile
}

/** The subset of Tile that play can change and a save therefore records. */
export type TileDelta = Partial<Pick<Tile, 'forest' | 'road' | 'improved' | 'goldReserve' | 'owner' | 'worked' | 'workings' | 'explored'>>

export interface RiverSegment {
  tiles: number[]              // tile indices from source to mouth
  major: boolean
}

// ---------------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------------
export type Standing = 'debtor' | 'contracted' | 'free' | 'master'
export const STANDINGS: Standing[] = ['debtor', 'contracted', 'free', 'master']

/** What a master can be a master of. The four predecessor-only specialities are the crops. */
export type Speciality = TileGood | BuildingLine

export type Job =
  | { kind: 'tile'; tile: number; good: TileGood }
  | { kind: 'building'; line: BuildingLine }
  | { kind: 'idle' }

export interface Colonist {
  id: number
  standing: Standing
  speciality: Speciality | null
  job: Job
  arrived: number              // turn
  /** Who they are (src/sim/people.ts, 315): a name, the face they are painted with, by its place
   *  in the table of faces, and what they did before, which adds one to what they make at that work.
   *  All three absent in a game saved before 24 December 2026, and given when it is loaded, worked
   *  out from the seed and the order of their numbers so that they never change. A child who came of
   *  age here has no trade. */
  name?: string
  face?: number
  trade?: TradeId | null
  /** The turn the player last put them where they are themselves, rather than a card's fix: whoever a
   *  card asks to move is somebody else while there is anybody else (decision 351). */
  placed?: number
}

/** What somebody did before they signed (src/sim/people.ts). */
export type TradeId = 'farmhand' | 'forester' | 'joiner' | 'grower' | 'weaver' | 'ropemaker' | 'dyer' | 'distiller' | 'stockman' | 'miner' | 'smelter' | 'toolmaker'

/** The ship that brought the player, still overhead for a year after the first founding
 *  (src/sim/ship.ts, 312). */
export interface Ship {
  /** The turn it leaves. */
  until: number
  /** Who is still asleep aboard, in the order they are offered. */
  asleep: Colonist[]
  /** Who has been woken and comes down at the start of the next turn. */
  coming: Colonist[]
  /** The turn somebody was last woken, and how many have been. */
  woke: number | null
  woken: number
  /** The turn something was last sent up to its hold. */
  sent: number | null
  /** The turn it left, once it has, and how many went home asleep. */
  left?: number
  lost?: number
}

// ---------------------------------------------------------------------------------------------
// Buildings. Each line has up to three tiers. Tier 0 means absent.
// ---------------------------------------------------------------------------------------------
export type BuildingLine =
  | 'carpenter' | 'smelter' | 'toolworks' | 'armoury'
  | 'linenWorks' | 'ropeWorks' | 'dyeWorks'
  | 'still' | 'finishing'
  | 'meeting' | 'press' | 'school' | 'storage' | 'stable' | 'wharf' | 'works'
  | 'agentOffice' | 'consignment'

export const BUILDING_LINES: BuildingLine[] = [
  'carpenter', 'smelter', 'toolworks', 'armoury',
  'linenWorks', 'ropeWorks', 'dyeWorks',
  'still', 'finishing',
  'meeting', 'press', 'school', 'storage', 'stable', 'wharf', 'works',
  'agentOffice', 'consignment',
]

/** A build identifier is a line plus the tier it raises to, or an imported machine at tier 3. */
export interface BuildId {
  line: BuildingLine
  tier: 1 | 2 | 3
  imported?: boolean
}

export interface BuildProgress {
  id: BuildId
  frame: number                // Frame applied so far
  tooling: number              // Tooling applied so far
  /** The settlement of the player's that makes the frame for it and carries it over, where another was
   *  asked to (decision 338). It goes with the building: the next is asked for again. */
  from?: number
}

export interface ImportedMachine {
  boughtTurn: number
  starved: number              // consecutive turns without Instruments
}

// ---------------------------------------------------------------------------------------------
// Standing orders, turn queue brief section 3
// ---------------------------------------------------------------------------------------------
export type Purpose = 'food' | 'timber' | 'ore' | 'gold' | 'horses' | 'flax' | 'hemp' | 'madder' | 'bloom' | 'industry' | 'civic'

export type SurplusDestination =
  | { kind: 'consign' }
  | { kind: 'hold' }
  | { kind: 'ship'; settlement: number }
  | { kind: 'offer'; predecessor: number }
  | { kind: 'ask' }

export type GrowthRule =
  | { kind: 'keep' }
  | { kind: 'send'; settlement: number }
  | { kind: 'ask' }

/** A surplus rule for one good, overriding the settlement's: its own destination, and its own
 *  threshold when it has one. Queue brief section 3 and the settlement screen brief section 4,
 *  where tapping a good offers consign, hold or send for that good (DECISIONS.md 159). */
export interface GoodRule {
  threshold?: number
  destination: SurplusDestination
}

export interface StandingOrders {
  purpose: Purpose | 'ask'
  surplus: { threshold: number; destination: SurplusDestination }
  /** Per-good rules over the settlement's surplus rule. Absent in saves from before this. */
  goods?: Partial<Record<GoodId, GoodRule>>
  growth: GrowthRule
  reviewed: boolean            // the one-tap founding review has been done
}

// ---------------------------------------------------------------------------------------------
// Settlements
// ---------------------------------------------------------------------------------------------
export interface Settlement {
  id: number
  name: string
  tile: number
  owner: number                // charter index
  founded: number              // turn
  colonists: Colonist[]
  stock: Record<GoodId, number>
  frame: number                // internal construction accumulator
  foodStore: number            // surplus food banked toward growth
  hunger: number               // consecutive turns of food deficit
  buildings: Record<BuildingLine, number>   // tier held, 0 if absent
  imported: Partial<Record<BuildingLine, ImportedMachine>>
  buildQueue: BuildId[]
  building: BuildProgress | null
  /** The workshop its ground gave it at its founding, and what it finished last: for the map, which
   *  shows what the player had built before what they were given (decision 341). */
  given?: BuildingLine
  lastBuilt?: BuildingLine
  /** The settlement of the player's asked to send this one the food it is short of, each turn it is
   *  (decision 352). */
  fedBy?: number
  orders: StandingOrders
  grievance: number            // accumulated, for resolve
  resolve: number              // 0..1, stored so it can decay
  education: { colonist: number; turnsLeft: number } | null
  conditions: Record<string, number>  // condition key -> turn it began. The only stored queue input
  lastProduced: Partial<Record<GoodId, number>>   // for the sheet and the dispatch
  /** Rival settlements carry an abstract size instead of colonists. */
  abstractPop: number
  nameChosen: boolean
  /** What the player last saw of a settlement that is not theirs, for the map to draw it as it was
   *  seen rather than as it is. Null until seen. The player's own are always in sight. */
  seen: { turn: number; pop: number; buildings: Record<BuildingLine, number> } | null
  /** How much longer a settlement under siege will hold, from one down to nought, where it asks for
   *  terms. Absent while it has never been besieged, which reads as one (src/sim/war.ts). */
  hold?: number
  /** Held for the peace: occupied by another charter (nought is the player) without being taken.
   *  It stays its owner's, works for no one, and is settled in the terms. */
  occupied?: { by: number; since: number }
  /** Kept after it fell: its people did not choose their new charter. Half output and a garrison
   *  needed until the turn it ends; `idle` counts the turns running it has had none. `from` is the
   *  charter it was taken from and goes back to if it rises. */
  bitter?: { until: number; from: number; idle: number; crew?: number }
  /** A warden of the Crew posted here, for their crop each turn (build brief "diplomacy and
   *  conquest", section 9): from which of their settlements, and since when. */
  warden?: { crew: number; since: number }
  /** It was a settlement of the Crew: which one, and whether its people joined or were taken. One
   *  that joined keeps how many wardens it had, and whether they ride and are hardened; `fielded`
   *  is the turn they became the player's units, at the declaration. */
  crewOf?: { crew: number; how: 'joined' | 'taken'; wardens?: number; mounted?: boolean; hardened?: boolean; fielded?: number }
}

// ---------------------------------------------------------------------------------------------
// Units. Equipment defines the unit, not a type, per military brief section 1.
// ---------------------------------------------------------------------------------------------
/** `warden` and `mountedWarden` are the Crew's defenders, fielded as the player's units by a
 *  settlement that joined, at the declaration (build brief "diplomacy and conquest", section 10).
 *  Of militia strength and an outrider's; nobody equips one and no colonist is inside. */
export type LandKind = 'colonist' | 'militia' | 'outrider' | 'battery' | 'damagedBattery' | 'improver' | 'hauler' | 'warden' | 'mountedWarden'
export type HullKind = 'lighter' | 'trader' | 'raider' | 'cutter'
export type CompanyKind = 'regulars' | 'horse' | 'siegeTrain' | 'damagedSiegeTrain' | 'companyShip'
/** The lander: the first ship, a heavy capsule that splashes down in open sea, sails where boats
 *  go, and is consumed founding the first settlement. Setting brief section 7. */
export type UnitKind = LandKind | HullKind | CompanyKind | 'lander'
export type Quality = 'raw' | 'hardened' | 'sworn'

export type UnitOrder =
  /** With `until: 'site'`, a colonist looking for ground: it explores until good ground for a
   *  settlement is seen within a walk, then stops for the player (DECISIONS.md 195). */
  | { kind: 'explore'; until?: 'site' }
  /** With `job`, somebody on their way to live at another settlement of the player's, for that work there
   *  while it has a place free (decision 350). */
  | { kind: 'goto'; tile: number; job?: Job }
  | { kind: 'garrison'; settlement: number }
  | { kind: 'patrol'; tiles: number[]; next: number }
  | { kind: 'haul'; stops: HaulStop[]; next: number; risk: 'avoid' | 'run' | 'escort'; empty?: number }
  | { kind: 'improve'; tasks: ImproveTask[] }
  | { kind: 'reserve' }
  | { kind: 'screen'; settlement: number }

export interface HaulStop {
  settlement: number
  load: Partial<Record<GoodId, number>>     // take up to this much
  unload: Partial<Record<GoodId, number>>   // leave up to this much, or 'all' when the amount is large
}

export interface ImproveTask {
  tile: number
  task: 'road' | 'clear' | 'plough'
}

export interface Unit {
  id: number
  owner: number
  kind: UnitKind
  tile: number
  quality: Quality
  moves: number                // remaining this turn
  cargo: Partial<Record<GoodId, number>>
  colonist: Colonist | null    // the body inside a land unit, returned when disbanded
  order: UnitOrder | null
  path: number[]
  damage: number               // hulls: lost speed and capacity
  progress: number             // improver work done on current task; breach progress for siege trains
  since: Record<string, number>
  flagged: boolean             // raiders: false means unflagged and unattributed
  aboard: Colonist[]           // the lander's passengers; empty for everything else
  /** A warden: the settlement of the player's, once the Crew's, that fielded it and that it goes
   *  home to. A charter's hull: the turn it came to lie off the Landing under a pledge. */
  home?: number
  pledged?: number
}

// ---------------------------------------------------------------------------------------------
// Charters. Index 0 is always the player.
// ---------------------------------------------------------------------------------------------
export type Relation = 'peace' | 'tense' | 'war'
export type SignatoryCategory = 'trade' | 'land' | 'arms' | 'voice'

export interface Charter {
  id: number
  name: string
  colour: string               // hex
  player: boolean
  gold: number
  word: number
  passages: number             // passages already brought
  lastPassage?: number         // the turn one was last paid for in gold
  grievance: number            // national pool, spent on signatories
  grievanceTotal: number       // cumulative, scales the fleet
  signatories: number[]        // indices into the twelve, in order recruited
  signatoryTarget: SignatoryCategory
  relation: Relation           // with the player (ignored for the player)
  suspicion: number            // unattributed raiding, moves relation toward tense
  strength: number             // rivals: abstract military strength
  expansion: number            // rivals: progress toward the next settlement
  declared: boolean
  independent: boolean
  fell: boolean                // rival lost its war and reverted to its Company
  landing: number              // the first settlement's tile once founded; the splashdown before that
  charge: number               // its own Company's charge on consignments
  unlocked: Record<string, boolean>   // onboarding: which systems have been introduced
  explained: Record<string, boolean>  // onboarding: one sentence, once
}

// ---------------------------------------------------------------------------------------------
// The predecessors, remaining systems proposal section 5
// ---------------------------------------------------------------------------------------------
export interface PredecessorSettlement {
  id: number
  name: string
  tile: number
  territory: number[]
  teaches: 'flax' | 'hemp' | 'madder' | 'bloom'
  taught: boolean
  strong: GoodId
  minor: [GoodId, GoodId]
  lastBought: GoodId | null
  wealth: number
  alarm: number                // 0..1
  agent: boolean
  scouted: boolean
  closed: boolean
  haggled: boolean             // one haggle per visit
  gifts: number
  /** What they have to give in kind: the crop they grow, which accrues each turn to a cap, and
   *  what they have taken in trade. Absent in saves from before barter (DECISIONS.md 160). */
  store?: Partial<Record<GoodId, number>>
  /** The turn one of the player's units or settlements last had this settlement in sight, for
   *  contact (src/sim/diplomacy.ts). Absent in saves from before diplomacy, and until seen. */
  seenTurn?: number
  // ---- the Crew: take or trade (build brief "diplomacy and conquest", section 9). All optional:
  // a save from before them reads each as its default, and people and hoard are worked out from
  // the settlement's id and tile until something changes them (src/sim/crew.ts) ----
  /** Its people, once something has changed their number. */
  pop?: number
  /** What is left of the cores and attar it never shipped, once any has been taken. */
  hoard?: { cores: number; attar: number }
  /** Its wall: a tier of works, once it has fortified. */
  works?: number
  /** Its wardens are hardened: after a raid, or armed by a charter. */
  hardened?: boolean
  /** Wardens beaten and not yet back on their feet, and the turn the last was beaten. */
  beaten?: { n: number; since: number }
  /** What the player means to do here, set from its sheet: a hold on it with an armed unit raids
   *  it or sets about taking it, and does neither while nothing is planned. */
  intent?: 'raid' | 'take'
  /** The turn the player's agent came to live here. */
  agentSince?: number
  /** How many times it has been raided. */
  raids?: number
  /** The last thing the player did to it by force, for its sheet. */
  last?: { turn: number; what: 'raid' | 'take' | 'tribute' | 'refused'; cores: number; attar: number; bounty: number }
  /** It is no longer a settlement of the Crew: taken, or joined, on a turn, and which settlement
   *  of the player's it became. */
  gone?: { how: 'taken' | 'joined'; turn: number; settlement: number }
  /** The charter that armed its wardens. */
  armedBy?: number
  /** The turn its wardens last raided the player's outlying ground. */
  rode?: number
}

// ---------------------------------------------------------------------------------------------
// Diplomacy, build brief "diplomacy and conquest" section 6. Every power on the map is a party:
// a rival charter ('charter:1'), one settlement of the first ship's people, who call themselves
// the Crew ('crew:0'), or the Company ('company'). Each keeps a ledger about the player.
// ---------------------------------------------------------------------------------------------
export type PartyId = string

/** What a ledger line is about, which is what a party's temperament weighs double. */
export type LedgerKind = 'ground' | 'prices' | 'shipping' | 'company' | 'revenue' | 'faith' | 'gift' | 'word'

/** One thing a party remembers about the player: why, how much, and until when. */
export interface LedgerLine {
  /** Which memory this is, so the same one is replaced, not stacked: 'meeting', 'gift:17'. */
  key: string
  text: string
  /** Before the party's temperament doubles it. */
  weight: number
  kind: LedgerKind
  since: number
  /** The turn it is forgotten. Lines that hold "while it lasts" are derived, never stored. */
  until: number
}

/** What is kept about one party. Everything is optional or defaulted, so later phases add fields. */
export interface PartyRecord {
  /** The turn the player's people last saw theirs while unmet, and where: a meeting follows. */
  sighted: number | null
  at: number | null
  /** The turn of the first meeting's answer, and which answer it was. */
  met: number | null
  answer: number | null
  lines: LedgerLine[]
  /** What wears on them while it goes on, and mends when it stops: crowding, undercutting. */
  wear: Record<string, number>
  /** Effects with an end: the name of the effect and the turn it ends. */
  marks: Record<string, number>
  /** The turns of the gifts still remembered, for the halving. */
  gifts: number[]
  /** A rival: the turn it gave warning of war. */
  warned: number | null
  /** A Crew settlement: the parts of the first ship's story it has told. */
  told: number[]
  /** A rival: the colonist of the player's who lives with it as an agent, and since when. */
  agent: { colonist: Colonist; since: number } | null
  /** A rival: the turn one of the player's raiders was last seen in its waters. */
  raiderSeen: number | null
  /** A rival: how many offers it has made, which sets what it offers next. */
  offers: number
  /** A rival: where it means to found next, once it has made up its mind. */
  plan: number | null
  /** A rival: how much of the map the player had seen when maps were last exchanged. */
  maps: number
  /** A rival: tiles of the player's it asked to be left alone, and until when. */
  pulled: { tiles: number[]; until: number } | null
  /** A rival: the turn it lost its last settlement here and went home. */
  gone: number | null
}

/** The terms that hold over time once agreed. A line and a recall can come from a first meeting;
 *  the table (build brief section 7) makes all of them. `floor` is a price kept above a mark, which
 *  a rival's demand asks for. What is done once (a swap, gold, maps, a settlement handed over) is
 *  done when the deal is struck and leaves no agreement behind. */
export type AgreementTerm = 'line' | 'recall' | 'passage' | 'purchase' | 'tribute' | 'pact' | 'jointWar' | 'truce' | 'agent' | 'pledge' | 'floor' | 'protection' | 'crewTribute'

/** An agreement in force. */
export interface Agreement {
  id: number
  party: PartyId
  term: AgreementTerm
  since: number
  /** The turn it has run its length, kept. */
  until: number
  /** Who is bound by it: the player, the party, or both. Absent in agreements from before the
   *  table, which bound both. For a purchase and for tribute, the one bound is the one who sends:
   *  `you` sells the good, or pays the tribute. */
  by?: 'you' | 'them' | 'both'
  /** A purchase or a floor: the good, how much a turn, and the price for each. Tribute: `amount`
   *  is the gold a turn. Tribute under threat from the Crew: `amount` counts the cores paid so far. */
  good?: GoodId
  amount?: number
  price?: number
  /** A joint war: the charter both are at war with. */
  against?: number
  /** A purchase or tribute: turns running it has gone unfilled. */
  missed?: number
  /** It runs until something ends it (an agent, a pledge, a joint war), not to a turn. */
  open?: boolean
  /** Protection: the settlement of the player's a warden of the Crew is posted at. */
  settlement?: number
}

/** One term on the table. `give` terms are what the player gives and `ask` terms what the player
 *  asks; a term both are bound by (a line, a pact, a truce, maps, a joint war) sits under `both`. */
export type TermKind = 'line' | 'passage' | 'purchase' | 'goods' | 'gold' | 'tribute' | 'maps' | 'agent' | 'recall' | 'pact' | 'jointWar' | 'truce' | 'cede' | 'pledge'

export interface Term {
  kind: TermKind
  /** Goods and purchases: the good, and how much (a turn, for a purchase). Gold and tribute: the
   *  gold (a turn, for tribute). */
  good?: GoodId
  amount?: number
  /** A purchase: the gold for each. */
  price?: number
  /** How long it runs, where it runs. */
  turns?: number
  /** Cede: the settlement handed over. An agent: the settlement the colonist leaves. */
  settlement?: number
  /** A joint war: the charter it is against. */
  against?: number
}

export interface Deal { give: Term[]; ask: Term[]; both: Term[] }

/** Word from a party that cannot wait: a card with a deadline, at most one open a party. */
export type MessageKind = 'demand' | 'accusation' | 'offer' | 'call' | 'ultimatum'

export interface Message {
  id: number
  party: PartyId
  kind: MessageKind
  /** Which of its kind: a demand to pull back or to keep a price up; an offer of a purchase, a
   *  swap, a truce, a pledge or a joint war; a call on a defence pact. */
  what: 'pullBack' | 'floor' | 'raids' | 'purchase' | 'swap' | 'truce' | 'pledge' | 'jointWar' | 'pact' | 'peace' | 'ultimatum' | 'join' | 'joinDue'
  since: number
  /** The last turn it can be answered on. Silence then is the answer the card says it is. */
  until: number
  deal?: Deal
  good?: GoodId
  price?: number
  tiles?: number[]
  against?: number
  /** An offer of peace: whose terms it is on. */
  terms?: 'yours' | 'theirs'
  /** An ultimatum: the gold it asks, the agreement whose breaking brought it, and what its sender
   *  goes to war for if it is refused. The Company's due when a Crew settlement joins: the gold. */
  gold?: number
  broke?: AgreementTerm
  aim?: WarAim
}

/** What two rivals have agreed between themselves, or that they are at war. */
export interface RivalDeal {
  a: number
  b: number
  term: 'line' | 'pact' | 'war'
  since: number
  until: number
  /** A pact signed because of what the player has taken. */
  againstYou?: boolean
}

/** What a war is for. The player names one when declaring, and a rival that declares names its own:
 *  take a named settlement; push them off a stretch of coast (none of theirs within reach of a named
 *  settlement of the declarer's); make them pay a sum; end their raiding; or stand with an ally,
 *  which a charter brought in by a pact fights for. Build brief section 8. */
export type WarAim =
  | { kind: 'take'; settlement: number }
  | { kind: 'coast'; settlement: number }
  | { kind: 'pay'; gold: number }
  | { kind: 'raiding' }
  | { kind: 'stand'; with: number }

/** One thing that moved a war's meter: what happened, and by how much, as the player reads it. */
export interface WarEvent { turn: number; text: string; by: number }

/** A war between the player and one charter. The meter runs from minus ten to ten and is the
 *  player's side of it: up is the player's way. */
export interface War {
  since: number
  by: 'you' | 'them'
  /** The player's aim, once named, and theirs. */
  aim: WarAim | null
  theirAim: WarAim | null
  meter: number
  /** How much of the meter a blockade, and a charter fighting beside the player, have added. */
  blockade: number
  beside: number
  /** Settlements of theirs that have fallen in this war. */
  lost: number
  /** The last things that moved the meter, newest last. */
  events: WarEvent[]
}

export interface Diplomacy {
  parties: Record<PartyId, PartyRecord>
  /** One record across every party: agreements kept and broken (section 6, good faith). */
  goodFaith: number
  kept: number
  broken: number
  /** The party whose first meeting is open and must be answered, and the turn the last one opened. */
  meeting: PartyId | null
  meetingTurn: number
  agreements: Agreement[]
  nextAgreement: number
  /** How many parts of the first ship's story have been told, in the order they were. */
  story: number
  /** Word that waits for an answer (section 7). */
  messages: Message[]
  nextMessage: number
  /** What the rivals have agreed among themselves, and what wears between each pair of them,
   *  keyed 'a-b:what'. */
  between: RivalDeal[]
  wears: Record<string, number>
  /** The turns on which the player took a settlement by force: what a pact against them counts. */
  captures: number[]
  /** The wars the player is in, by the charter's index (section 8). */
  wars: Record<string, War>
  /** Settlements that have fallen to the player and wait for a choice about their people. */
  falls: number[]
  /** What the Company is still owed of its cut of a conquest, charged against the next payment. */
  owed: number
  /** The turn the Company last paid a bounty on cores taken from the Crew, and the turn the player
   *  last raided, took or demanded tribute of a Crew settlement (section 9). Null until then. */
  bounty: number | null
  struck: number | null
}

// ---------------------------------------------------------------------------------------------
// Market, remaining systems proposal section 3
// ---------------------------------------------------------------------------------------------
export interface PriceEntry {
  price: number
  baseline: number             // drift anchor
  pressure: number             // cumulative volume pressure; price = baseline - pressure / volumeToShift
  soldThisTurn: number
  /** The part of the pressure the player's own standing orders put there: the consignment office
   *  and the surplus rule selling by themselves. Recovers in step with the pressure. What the
   *  dumping card reads, so a price the player's own automation walked down is never silent. */
  autoPressure: number
}

export type PriceTable = Record<GoodId, PriceEntry>

export interface Market {
  tables: PriceTable[]         // indexed by charter
}

/** `cut` is what the Company's charge took of it, and `hold` marks one the ship overhead pays, for the
 *  line that says it landed. Both absent in a payment from before 24 December 2026. */
export interface Payment { due: number; gold: number; word: number; cut?: number; hold?: boolean }

/** On the road between two of the player's settlements: a good, or frame made at one for what is going
 *  up at the other (decision 338). */
export interface Transit { to: number; good: GoodId | 'frame'; amount: number; due: number }

/** `extended` is the turns of time bought from the assessor, once a demand (section 10 of the
 *  build brief "diplomacy and conquest"). Absent in a demand from before it, which reads as none. */
export interface Demand { turnOffered: number; rise: number; good: GoodId; extended?: number }

// ---------------------------------------------------------------------------------------------
// The recall fleet and the declaration, military brief sections 10 and 11
// ---------------------------------------------------------------------------------------------
export interface FleetUnit { kind: CompanyKind; quality: Quality }

export interface Wave {
  id: number
  units: FleetUnit[]
  /** The coastal land tile it will come ashore on, chosen by rng.play from the coast within two
   *  tiles of a player settlement. Known to the simulation from the first turn and to the player
   *  only by what the narrowing rules out. */
  target: number
  /** Where its landers are now: a water tile, moving in from the splashdown over three turns. */
  at: number
  turnsToLand: number          // 3, 2, 1, then lands at 0
  landed: boolean
  excluded: number[]           // coast tiles ruled out so far, for the narrowing display
}

export interface Declaration {
  declared: boolean
  turnDeclared: number | null
  waves: Wave[]
  interventionProgress: number
  nextWaveId: number
  won: boolean
  lost: boolean
  intervened: number | null    // charter index of the intervening rival
  /** The charters whose pledged ships came, in the order they did, and how many of the fleet's
   *  units each kept from sailing. Absent in a declaration from before pledges paid out. */
  pledged?: { charter: number; units: number }[]
}

// ---------------------------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------------------------
/** `goal` is a goal of the ladder met (src/sim/guide.ts): one line, led by a tick. */
export type DispatchKind = 'event' | 'market' | 'growth' | 'build' | 'loss' | 'company' | 'rival' | 'predecessor' | 'war' | 'resolved' | 'note' | 'goal'

export interface DispatchEntry {
  turn: number
  kind: DispatchKind
  text: string
  why?: string                 // the cause, for the "why" affordance
  settlement?: number
  tile?: number
  /** Whose face the line is shown with, where it is somebody's doing: the assessor's on the
   *  Company's cut and its bounty, a director's on ships sent, a speaker's on wardens fielded. */
  party?: PartyId
  /** On a line about spoilage: the turn its run of losses began and what has been lost in it, so a
   *  loss that comes every turn is one line that grows and not one line a turn (DECISIONS.md 297). */
  run?: { since: number; lost: Partial<Record<GoodId, number>> }
  /** On a line about one person: the face they are painted with (src/sim/people.ts). */
  face?: number
}

// ---------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------
export type MapSize = 'small' | 'standard' | 'large' | 'massive'
export type LandShape = 'continent' | 'coast' | 'archipelago'
export type Difficulty = 'generous' | 'standard' | 'hard' | 'punitive'
export type Pace = 'light' | 'normal' | 'all'

export interface Settings {
  size: MapSize
  shape: LandShape
  landArea: number             // 0.3 .. 0.6, fraction of tiles that are land
  roughness: number            // 0..1
  temperature: number          // 0..1
  moisture: number             // 0..1
  abundance: number            // 0..1, resource abundance
  predecessorDensity: number   // 0..1
  crossing: 'short' | 'standard' | 'long'
  difficulty: Difficulty
  turns: number                // total turns, defaults from size
  pace: Pace
  audio: { on: boolean; muted: boolean; volume: number; track: number }
  /** The sounds of things happening: their switch and their level, beside the music's and saved
   *  with it (src/ui/sound.ts). Absent in saves made before they existed, which reads as on, at
   *  `C.feel.sound.defaultVolume`. */
  sound?: { on: boolean; volume: number }
  firstGame: boolean
  /** Whether turns run on by themselves while nothing new needs the player (src/ui/turns.ts,
   *  DECISIONS.md 190). Absent in saves made before it existed, which reads as on. */
  autoTurns?: boolean
}

// ---------------------------------------------------------------------------------------------
// Randomness, build specification section 8. Plain arrays so the state stays serialisable.
// ---------------------------------------------------------------------------------------------
export type RngState = [number, number, number, number]

// ---------------------------------------------------------------------------------------------
// The state object
// ---------------------------------------------------------------------------------------------
export interface GameState {
  schemaVersion: number
  worldgenVersion: number
  seed: string
  settings: Settings
  turn: number                 // 1 = the first month, at sea; the voyage counts from here

  world: {
    width: number
    height: number
    tiles: Tile[]              // flat, index = y * width + x
    rivers: RiverSegment[]
    splashdowns: number[]      // where each charter's lander came down, by charter index; open sea
  }

  charters: Charter[]          // index 0 is always the player
  settlements: Settlement[]
  units: Unit[]
  predecessors: PredecessorSettlement[]

  market: Market
  company: {
    charge: number             // current percentage, 0..1
    nextDemandTurn: number
    demand: Demand | null      // an open demand awaiting an answer
    embargoed: GoodId[]
    embargoShield: number      // demands blocked by a signatory
    fleetStrength: number      // visible at all times
    fleetPool: FleetUnit[] | null
    payments: Payment[]        // consigned, in transit, not yet paid
    demandsAccepted: number
  }

  declaration: Declaration | null

  dispatch: DispatchEntry[]    // capped ring buffer
  intent: string               // the persistent objective line
  flags: Record<string, boolean>

  rng: { world: RngState; play: RngState }
  nextId: number
  telemetry: {
    firstConsignment: number | null
    secondSettlement: number | null
    foldOpened: number | null
    founded: number | null      // the turn the first settlement was founded; turns at sea is this less one
  }
  /** Queue bookkeeping that must survive a turn: opportunities that have appeared once. */
  opportunitiesShown: Record<string, number>
  /** The goals of the ladder that have been met, and the turn each was (src/sim/guide.ts). The goal
   *  the player is on is never stored: it is the first not here that the state leaves open. Absent
   *  in a game saved before 24 December 2026, and worked out from the state when it is loaded. */
  goals?: Record<string, number>
  /** The ship overhead, from the first founding until it leaves, and after. Absent before the first
   *  founding, and for good in a game that had founded before 24 December 2026 (src/sim/ship.ts). */
  ship?: Ship
  /** How many people have been given each face so far, by the face's place in the table
   *  (src/sim/people.ts). Absent in a game saved before names, and counted when it is loaded. */
  people?: number[]
  /** Who has put their name down at home for a passage paid in gold, for the player to choose from as
   *  they chose who to wake (src/sim/ship.ts, 356). Absent until the purse can first pay for one. */
  applicants?: Colonist[]
  /** Undo support: id of the last action applied this turn, for the dispatch. */
  actionsThisTurn: number
  /** Goods on the road between settlements under a surplus rule, orders.ts */
  transits: Transit[]
  /** Who the player has met and what each remembers. Absent in saves from before diplomacy;
   *  `fromSave` fills it (src/sim/ledger.ts, `ensureDiplomacy`). */
  diplomacy?: Diplomacy
  /** The old places laid over the country and what has been done at each (src/sim/finds.ts). Absent
   *  before the first settlement is founded and in a game saved before them, which is given its own
   *  on ground nobody has seen at the first action after it loads. */
  finds?: Finds
}

/** An old place the first ship's people left: which painting, where, and what has become of it.
 *  Whether it has been seen is the fog's to say (its tile explored); `seen` is only the turn that
 *  was first noticed, so it is said once. */
export type FindKind = 'landing' | 'wreck' | 'coreworks' | 'bloomfield' | 'camp' | 'adit' | 'cairn'
export interface Find {
  id: number
  kind: FindKind
  tile: number
  seen?: number
  /** The turn somebody of the player's first stood beside it and its sheet came up. */
  opened?: number
  /** The turn the player left it for now: quiet until they come back to it. */
  left?: number
  /** What was chosen, and when: one of its choices, or 'built' for one a settlement was founded over. */
  done?: { turn: number; choice: string }
}
export interface Finds {
  /** The first settlement's tile, which the stream that laid them was seeded with. */
  from: number
  places: Find[]
}

export interface TurnContext {
  rngPlay: RngState
  log: (e: Omit<DispatchEntry, 'turn'>) => void
}

// ---------------------------------------------------------------------------------------------
// Queue items are derived, never stored. See queue brief section 10.
// ---------------------------------------------------------------------------------------------
export type QueueType = 1 | 2 | 3 | 4 | 5

export interface QueueChoice {
  label: string
  action: unknown              // an Action, typed loosely here to avoid a cycle
  hint?: string
  /** Where the choice is a person: the face they are painted with, and what they did before. */
  face?: number
  note?: string
}

export interface QueueItem {
  key: string                  // unique condition key, stable across turns
  group: string                // items sharing a group collapse into one
  type: QueueType
  title: string
  body: string
  explain?: string             // one sentence, shown the first time a system appears
  settlement?: number
  unit?: number
  tile?: number
  /** The party a diplomacy card is about. */
  party?: PartyId
  magnitude: number
  since: number                // turn the condition began
  choices: QueueChoice[]
  opens?: 'settlement' | 'unit' | 'market' | 'demand' | 'signatories' | 'predecessor' | 'declaration' | 'orders' | 'build' | 'school' | 'meeting' | 'party' | 'table' | 'fall' | 'find'
  /** A few words for the queue bar where the title would not fit: a problem's short form. */
  short?: string
  /** On the card of the goal the player is on (src/sim/guide.ts): the words for the orange button,
   *  and what it does where that is not simply the first choice. `show` is where to hold, which the
   *  map rings and no button ever does for the player; `choose` puts the choices up to pick from. */
  step?: { label: string; show?: { unit: number; tile: number; say: string }; choose?: boolean }
}

export interface QueueGroup {
  group: string
  type: QueueType
  title: string
  body: string
  explain?: string
  items: QueueItem[]
  rank: number
  since: number
}

export interface DerivedQueue {
  shown: QueueGroup[]
  folded: QueueGroup[]
  crisis: boolean
}

/** Helpers that do not allocate. */
export function tileIndex(s: GameState, x: number, y: number): number {
  return y * s.world.width + x
}
export function tileXY(s: GameState, i: number): [number, number] {
  return [i % s.world.width, Math.floor(i / s.world.width)]
}
export function emptyStock(): Record<GoodId, number> {
  const r = {} as Record<GoodId, number>
  for (const g of GOODS) r[g] = 0
  return r
}
export function emptyBuildings(): Record<BuildingLine, number> {
  const r = {} as Record<BuildingLine, number>
  for (const b of BUILDING_LINES) r[b] = 0
  return r
}
