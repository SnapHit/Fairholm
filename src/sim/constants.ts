// THE single named constants block. Every number from every brief lives here and nothing else
// holds any. Each group names the brief and section it came from. Everything here is a starting
// value; nothing has been tuned by playing. Set the feel constants, verify by playing, then leave
// them alone while changing other things. Never tune a constant to fix a turn-order bug in turn.ts.

import type { GoodId, TerrainId, ForestId, PrimeId, TileGood, BuildingLine, Difficulty, MapSize, LandShape, Standing, HullKind } from './state'

// Two: the opening changed from three offered landing sites to a lander at sea in fog, which
// changed the world (splashdowns in place of anchorages and landing sites), the units (the lander
// and its passengers) and the fleet's waves. Saves from one are turned away with a plain message.
export const SCHEMA_VERSION = 2
// Worldgen three: the lander sails six tiles a turn and sees three, so the splashdowns moved nearer
// the coast and to where land lies in the most directions. The same seed now puts every charter
// somewhere else, so a save from worldgen two would regenerate the wrong world under its deltas.
export const WORLDGEN_VERSION = 3

export interface GoodParams {
  open: number
  floor: number
  ceiling: number
  volumeToShift: number        // cumulative units sold that move the price down by one
  recovery: number             // pressure removed per turn when little is sold
  drift: number                // per-turn movement of the baseline, signed
  spread: number               // the Company sells at price + spread
  traded: boolean
  predecessor: boolean         // manufactured goods the predecessors will buy
}

export interface DifficultyBundle {
  startingColonists: number
  openingCharge: number
  chargeRise: number
  turnsBetweenDemands: number
  fleetMultiplier: number
  unresolvedThreshold: number
  rivalExpansion: number
  rivalsMayDeclare: boolean
  alarmSensitivity: number
  wordPerValue: number
  recoveryRate: number
  /** Grievance needed per head for full resolve, as a multiple of the base: generous terms give
   *  the declaration sooner, punitive later but still within the game (DECISIONS.md 153). */
  resolveNeed: number
}

export const C = {
  // -------------------------------------------------------------------------------------------
  // Session, map and economy brief sections 2 to 4
  // -------------------------------------------------------------------------------------------
  session: {
    turnsPerYear: 12,
    turnsPerSeason: 3,
    sizes: {
      small: { w: 40, h: 26, turns: 300 },
      standard: { w: 56, h: 36, turns: 480 },
      large: { w: 72, h: 48, turns: 660 },
      massive: { w: 92, h: 60, turns: 900 },
    } as Record<MapSize, { w: number; h: number; turns: number }>,
    /** The one per-size pace factor (DECISIONS.md 153). The early milestones are the same number of
     *  turns on every size, and the economy's rates are per turn, so they need no scaling; but the
     *  eras that are fractions of the game, the declaration above all, must come at the same
     *  fraction on a 660 turn map as on a 300 turn one. Resolve needs this much more grievance per
     *  head by size, and the fleet grows this much more slowly with it. Less than the game's length
     *  over the small game's, because a bigger map carries more settlements and more people and
     *  they take longer to bring round by themselves. Measured, not derived. */
    pace: { small: 1, standard: 1.15, large: 1.6, massive: 2.1 } as Record<MapSize, number>,
    landFraction: { continent: 0.47, coast: 0.42, archipelago: 0.36 } as Record<LandShape, number>,
    dispatchCap: 400,
    intentDefault: 'You owe the Company for your passage. You intend to stop owing them.',
    /** How far back in the dispatch a run of spoilage looks for its own line of the turn before. */
    spoilageLookBack: 60,
  },

  // -------------------------------------------------------------------------------------------
  // Colonists and labour brief
  // -------------------------------------------------------------------------------------------
  labour: {
    granaryThreshold: 100,     // section 3, surplus food that converts to a colonist; 160 in the brief, see DECISIONS.md 152
    /** Food per colonist per turn. One, down from the brief's two (DECISIONS.md 152): the brief's
     *  own derivation has a settlement of eight with four on the ground banking five or six food a
     *  turn, which at two a head and three a tile is impossible, and at one a head is what three
     *  on food and the settlement's own tile give. Food is a pressure, not a wall. */
    eats: 1,
    firstPassageWord: 20,      // section 3 has 30; 20 so the first lot consigned pays the first passage, DECISIONS.md 152
    passageWordStep: 8,
    goldPassageBase: 60,       // gold buys passage at a price that rises with the count
    goldPassageStep: 15,
    agentOfficeWord: 1.5,      // section 3
    baseBuildingOutput: 3,     // per worker per turn at tier one
    standingPenalty: { debtor: 2, contracted: 1, free: 0, master: 0 } as Record<Standing, number>,
    masterMultiplier: 2,       // section 6, doubled in speciality
    workersPerBuilding: 2,     // section 8
    tierMultiplier: [0, 1, 2, 3],   // section 8, tiers multiply output rather than adding slots
    clerkFirstAt: 8,           // section 9
    clerkEvery: 6,
    educationCycle: [0, 12, 20, 30],   // section 7, by school tier
    starvationTurns: 3,        // turns of deficit before a colonist is lost (decided, see DECISIONS.md)
    predecessorSkills: ['flax', 'hemp', 'madder', 'bloom'] as TileGood[],
  },

  // -------------------------------------------------------------------------------------------
  // Remaining systems proposal section 3, the Company market
  // -------------------------------------------------------------------------------------------
  market: {
    lotSize: 25,
    /** The least a settlement's standing orders send at a time. A whole lot until 24 December 2026: with
     *  twenty kept back, a crop grown three a turn was first sold fifteen turns on, and once the ship
     *  had gone the purse stood still for nine turns in the middle world (DECISIONS.md 337). */
    standingLot: 10,
    rivalCoupling: 0.3,        // rival charters brief section 4
    demandFirstTurn: 36,       // the first demand arrives a little earlier than the interval
    demandAcceleration: 0.92,  // each interval shrinks by this factor
    demandDeadline: 4,         // turns to answer
    embargoGrievanceBurst: 40,
    consignmentOfficeThreshold: 60,   // surplus above this is sold automatically
    /** The surplus threshold a new settlement's orders are inferred with. Half the base storage,
     *  so the rule can fire before the store is full (DECISIONS.md 151): at the old forty, equal to
     *  the base storage, a standing order waiting for a full lot above it could never sell. */
    defaultSurplusThreshold: 10,
    /** When the store is full the surplus rule sells what is above the threshold short of a lot,
     *  but never a dribble smaller than this: the rest is the spoilage card's to say. */
    fullStoreMinSale: 5,
    /** Dumping by standing order is never silent. When the player's own automatic sales account for
     *  at least this share of a good's fall below its baseline, and the fall is at least this share
     *  of the baseline (never under one price point), a loss card says so until the price recovers or
     *  the orders change. RISKS.md risk seven. */
    dumpingAlertShare: 0.5,
    dumpingAlertDrop: 0.25,
    dumpingAlertMinPoints: 2,
    smugglerRate: 0.5,         // consignment office after the declaration or under blockade
    freightLossPerTile: 0.004, // the third soft pressure: distance from the Landing
    freightLossMax: 0.25,
    crossingTurns: { short: 2, standard: 3, long: 5 },   // payment lag, months each way
    priceJitter: 0.04,         // play randomness on displayed price movement, fraction
    /** volumeToShift is the units of a good that move its price one point, and it is half what the
     *  proposal's table gave (DECISIONS.md 157): at the old numbers a lot of twenty five never
     *  moved a refined good's price a visible point, and the dumping lesson was never taught by
     *  one sale. At these a single lot of linen shows the fall. recovery, the pressure a quiet turn
     *  takes off, is doubled with it, so that a settlement selling what two workers make holds its
     *  price and only a colony that sends more than that walks it down. */
    goods: {
      food:        { open: 2,  floor: 1, ceiling: 3,  volumeToShift: 40,  recovery: 6,   drift: 0,     spread: 2,  traded: false, predecessor: false },
      timber:      { open: 2,  floor: 1, ceiling: 4,  volumeToShift: 100, recovery: 6,   drift: 0,     spread: 2,  traded: true,  predecessor: false },
      gold:        { open: 22, floor: 2, ceiling: 24, volumeToShift: 20,  recovery: 0,   drift: 0,     spread: 6,  traded: true,  predecessor: false },
      horses:      { open: 6,  floor: 2, ceiling: 14, volumeToShift: 45,  recovery: 4,   drift: 0,     spread: 4,  traded: true,  predecessor: true },
      ore:         { open: 3,  floor: 1, ceiling: 6,  volumeToShift: 75, recovery: 6,   drift: 0,     spread: 2,  traded: true,  predecessor: false },
      metal:       { open: 7,  floor: 2, ceiling: 12, volumeToShift: 55, recovery: 4,   drift: 0,     spread: 3,  traded: true,  predecessor: true },
      tooling:     { open: 4,  floor: 2, ceiling: 14, volumeToShift: 50, recovery: 4,   drift: 0.012, spread: 5,  traded: true,  predecessor: true },
      arms:        { open: 5,  floor: 3, ceiling: 24, volumeToShift: 45,  recovery: 4,   drift: 0.018, spread: 5,  traded: true,  predecessor: true },
      flax:        { open: 3,  floor: 1, ceiling: 7,  volumeToShift: 60, recovery: 2,   drift: 0,     spread: 2,  traded: true,  predecessor: false },
      linen:       { open: 11, floor: 3, ceiling: 22, volumeToShift: 45,  recovery: 6,   drift: 0,     spread: 4,  traded: true,  predecessor: true },
      hemp:        { open: 4,  floor: 1, ceiling: 7,  volumeToShift: 60, recovery: 2,   drift: 0,     spread: 2,  traded: true,  predecessor: false },
      cordage:     { open: 9,  floor: 3, ceiling: 22, volumeToShift: 45,  recovery: 6,   drift: 0,     spread: 4,  traded: true,  predecessor: true },
      madder:      { open: 5,  floor: 1, ceiling: 7,  volumeToShift: 60, recovery: 2,   drift: 0,     spread: 2,  traded: true,  predecessor: false },
      dye:         { open: 14, floor: 3, ceiling: 22, volumeToShift: 45,  recovery: 6,   drift: 0,     spread: 4,  traded: true,  predecessor: true },
      bloom:       { open: 6,  floor: 2, ceiling: 9,  volumeToShift: 55, recovery: 4,   drift: 0,     spread: 3,  traded: true,  predecessor: false },
      attar:       { open: 15, floor: 5, ceiling: 26, volumeToShift: 40,  recovery: 4,   drift: 0,     spread: 5,  traded: true,  predecessor: true },
      cores:       { open: 18, floor: 6, ceiling: 34, volumeToShift: 35,  recovery: 4,   drift: 0,     spread: 6,  traded: true,  predecessor: true },
      instruments: { open: 12, floor: 8, ceiling: 40, volumeToShift: 30,  recovery: 2,   drift: 0.04,  spread: 6,  traded: true,  predecessor: false },
    } as Record<GoodId, GoodParams>,
  },

  // -------------------------------------------------------------------------------------------
  // Remaining systems proposal sections 1 and 2, grievance and signatories
  // -------------------------------------------------------------------------------------------
  grievance: {
    perWorker: 3,
    pressMultiplier: 1.5,
    bulletinMultiplier: 2,
    maxPerSettlement: 12,
    perPopulationForResolve: 150,   // 250 in the proposal, see DECISIONS.md 153
    declarationGate: 0.60,
    bonusAt50: 1,              // extra output per producing worker once resolve crosses 50%
    bonusAt100: 1,             // again at 100%
    unresolvedPenalty: 1,      // flat output penalty per worker when unresolved exceeds the threshold
    decayPerTurn: 0.004,       // fraction of accumulated grievance lost per turn with no civic work
    // the first name comes sooner than the rest: at three hundred, and three a turn from one pair of
    // hands, a tester reckoned it a hundred turns away and stopped (decision 357)
    signatoryFirst: 120,
    signatoryFirstCost: 300,
    signatoryStep: 250,
    signatoryVoiceBonus: 0.5,  // signatory 11
    signatoryPassageDiscount: 0.5,   // signatory 12
  },

  // -------------------------------------------------------------------------------------------
  // Military and revolution brief
  // -------------------------------------------------------------------------------------------
  military: {
    exchanges: 3,              // section 4
    fortMultipliers: [1, 1.5, 2.25, 3],     // section 7
    garrisonCapacity: [2, 3, 5, 8],
    batterySlots: [0, 1, 2, 3],
    units: {                   // section 3
      // two tiles a turn on foot, with nothing to carry: at one, both testers of phase 3 said it dragged
      // (decision 339)
      colonist:  { attack: 0, defence: 1, moves: 2 },
      militia:   { attack: 3, defence: 3, moves: 1, arms: 15 },
      outrider:  { attack: 5, defence: 5, moves: 3, horses: 10 },
      battery:   { attackSettlement: 10, attackOpen: 2, defenceSettlement: 8, defenceOpen: 2, moves: 1, arms: 30 },
      improver:  { attack: 0, defence: 1, moves: 1, tooling: 10 },
      hauler:    { attack: 0, defence: 1, moves: 2, horses: 4, capacity: 120 },
    },
    qualityStep: 2,            // section 3, raw to hardened to sworn
    company: { regulars: 8, horse: 10, siegeAttack: 12, siegeOpen: 3, siegeDefenceSettlement: 8 },
    terrainDefence: { grassland: 1, plains: 1, downs: 1.1, marsh: 1.2, highland: 1.4, mountain: 1.7, dry: 1, water: 1 } as Record<TerrainId, number>,
    forestDefence: 1.3,
    riverDefence: 1.15,
    breachThreshold: 5,        // section 11, turns of adjacency before a tier falls, per settlement
    /** A sacked settlement is left alone for this many turns; the Company marches on (decision 20
     *  and 154). And the share of its store left after a sack. */
    sackCooldown: 12,
    sackFraction: 0.5,
    approachTurns: 3,          // section 10
    /** How far the recall fleet's landers motor in a turn, in tiles. Not the player's lander's
     *  speed: at six a turn a three turn approach would splash down eighteen tiles out, which on
     *  a small map is off the edge or over land. One, so they come down three tiles offshore. */
    approachMoves: 1,
    /** A wave comes ashore within this many tiles of one of the player's settlements. */
    landingRadius: 2,
    declarationWindow: 6,
    fleetBase: 4,              // units before any grievance
    fleetPerGrievance: 0.0025, // units per point of cumulative national grievance, times difficulty; 0.004 before DECISIONS.md 155
    fleetMaxUnits: 60,
    waveSize: 5,
    waveInterval: 5,
    promotionChance: 0.3,      // section 8
    interventionGrievance: 360,    // section 12, wartime grievance that buys a rival's ships; 1200 before DECISIONS.md 155
    fleetComposition: { regulars: 0.55, horse: 0.25, siegeTrain: 0.2 },
  },

  // -------------------------------------------------------------------------------------------
  // Rival charters brief section 8, hulls and raiding
  // -------------------------------------------------------------------------------------------
  naval: {
    hulls: {
      // the lighter's speed was 2; the owner asked for 3 on 21 November 2026 (DECISIONS.md 191)
      lighter: { speed: 3, guns: 0, capacity: 100, cost: { timber: 40, cordage: 0 }, wharfTier: 1 },
      trader:  { speed: 3, guns: 2, capacity: 300, cost: { timber: 90, cordage: 20 }, wharfTier: 2 },
      raider:  { speed: 5, guns: 4, capacity: 100, cost: { timber: 70, cordage: 25, arms: 10 }, wharfTier: 2 },
      cutter:  { speed: 4, guns: 7, capacity: 80,  cost: { timber: 110, cordage: 30, arms: 20 }, wharfTier: 3 },
    },
    damagePerLostRound: 1,     // lost speed and capacity fraction per lost exchange
    raidCargoFraction: 0.6,    // cargo transferred on a successful raid
    rivalRaidChancePerTurn: 0.03,
    repairPerTurn: 1,
    /** A raider hunts a ship of the player's with cargo; with none to hunt it lies off a coast this many
     *  turns and then goes home. Until 21 November 2026 one sat on an empty lighter for eighty turns
     *  (DECISIONS.md 197). */
    raiderLoiterTurns: 12,
    /** A ship with cargo is at risk from a raider this many of the raider's turns of sailing away:
     *  then, and only then, the raider is a card and stops turns running on. */
    raiderReachTurns: 2,
    /** A raider this close to a settlement of the player's, and in sight, is written to the dispatch. */
    raiderSightedWithin: 5,
    /** Coastal batteries fire on adjacent hostile ships automatically, military brief section 11.
     *  Each battery standing on a settlement's tile fires once a turn at each hostile armed ship on
     *  the water beside it: a hit does one round's damage, as a lost exchange does. A damaged
     *  battery hits less often. A hull founders by the naval rule; the Company's landing craft,
     *  which has no hull entry, is driven off after this many hits. */
    batteryFire: { hit: 0.5, damagedHit: 0.25, companyShipEndurance: 4 },
  },

  // -------------------------------------------------------------------------------------------
  // Units under standing orders, queue brief section 4 and rival charters brief section 8
  // -------------------------------------------------------------------------------------------
  orders: {
    /** How near a hostile armed unit has to be, in tiles, for a haul route's avoid or escort
     *  posture to stop the hauler. */
    hostileRadius: 3,
    /** The least surplus a ship or an offer rule moves at once. It was the literal 10 in
     *  src/sim/orders.ts and src/sim/predecessors.ts until 21 November 2026; same value. */
    surplusMinimum: 10,
    /** The least frame carried at once to another settlement that asked for it, unless it is the last of
     *  what is wanted or no more is being made (decision 338). */
    frameLot: 5,
    /** Another settlement is offered as the one to make the frame only where all of it would be there
     *  within this many turns. */
    frameWithin: 24,
    /** And is offered before the settlement's own shop only where that would be this many times longer
     *  about it, or could not do it at all. */
    frameSooner: 2,
    /** A settlement asked to feed another (decision 352) sends so much that it lasts this many turns
     *  past the turns on the road, no less than this at once unless the other is nearly out, and keeps
     *  this many turns of what it is itself short of. */
    foodAhead: 5,
    foodLot: 4,
    foodKeeps: 4,
    /** A ship told to explore nearby keeps to water within this many tiles of a settlement of the
     *  player's (or of where it was told, before there is one), sweeping the coast round home
     *  rather than sailing off one way (DECISIONS.md 200). */
    exploreNearRange: 10,
    /** How many of the nearest places to look from it tries a way to, each turn. */
    exploreNearTries: 8,
  },

  // -------------------------------------------------------------------------------------------
  // What is not working, and what is going to waste: src/sim/problems.ts, DECISIONS.md 192
  // -------------------------------------------------------------------------------------------
  problems: {
    /** A stalled building left by the player is quiet for this many turns, whatever could be done. */
    leftFor: 8,
    /** A worker making a building's input can be moved into that building when this many turns of
     *  their work there are already held. */
    inputTurns: 10,
    /** A haul circuit that has gone round this many times without moving anything is said to. */
    emptyHaulLaps: 2,
    /** The instruments a starved imported machine's card offers to buy, in turns of its running. */
    instrumentsTurns: 10,
    /** Who is asked to move for other work: somebody at their own trade only where nobody else can be
     *  spared, and somebody the player put where they are by hand, in the last this many turns, only
     *  after them (decision 351). Each is taken off a score whose steps are five hundred to a thousand. */
    tradeKeeps: 4000,
    placedKeeps: 9000,
    placedFor: 24,
    /** Goods spoiling this many turns running: the card offers storage before consigning by hand
     *  again, so a fix made every turn gives way to the one that ends it (DECISIONS.md 194). */
    storageFirstAfter: 3,
    /** A settlement this small with nothing it could usefully build is not asked to fill its build
     *  order (decision 197). */
    buildEmptyFrom: 4,
  },

  // -------------------------------------------------------------------------------------------
  // Turn, queue and standing orders brief
  // -------------------------------------------------------------------------------------------
  queue: {
    shown: 8,                  // section 7
    paces: { light: 5, normal: 8, all: 999 },   // section 12
    persistenceBoost: 0.15,    // rank gained per turn a condition has persisted
    opportunityReturns: 1,     // section 8, an opportunity returns once more before lapsing
    // turns a settlement just founded has to itself before anything it could do better is brought up, or
    // anybody is asked to found another. It was when its standing orders were gone over (section 3), which
    // is said now the turn after they first sell something (decision 353)
    reviewOrdersAfter: 4,
    typeWeight: [0, 1000, 800, 400, 200, 100],
  },

  // -------------------------------------------------------------------------------------------
  // Buildings, remaining systems proposal section 4
  // -------------------------------------------------------------------------------------------
  buildings: {
    costs: [null, { frame: 30, tooling: 0 }, { frame: 80, tooling: 25 }, { frame: 180, tooling: 90 }],
    popGate: [0, 0, 5, 9],
    storage: [40, 80, 200, 400],   // capacity per good with no building, granary, warehouse, depot
    importedMachineGold: 400,      // buy-or-build: gold now
    importedInstrumentsPerTurn: 1, // running cost
    importedFailBase: 0.01,        // chance per turn of failure, rising each year
    importedFailPerYear: 0.01,
    lines: {
      carpenter:   { tiers: 2, input: 'timber', output: 'frame', names: ["Carpenter's shop", 'Sawmill', ''] },
      smelter:     { tiers: 3, input: 'ore', output: 'metal', names: ['Smelter', 'Foundry', 'Ironworks'] },
      toolworks:   { tiers: 2, input: 'metal', output: 'tooling', names: ['Toolworks', 'Manufactory', ''] },
      armoury:     { tiers: 3, input: 'metal', output: 'arms', names: ['Armoury', 'Magazine', 'Arsenal'] },
      linenWorks:  { tiers: 3, input: 'flax', output: 'linen', names: ['Linen shop', 'Linen works', 'Linen mill'] },
      ropeWorks:   { tiers: 3, input: 'hemp', output: 'cordage', names: ['Rope shop', 'Rope works', 'Rope mill'] },
      dyeWorks:    { tiers: 3, input: 'madder', output: 'dye', names: ['Dye shop', 'Dye works', 'Dye house'] },
      still:       { tiers: 3, input: 'bloom', output: 'attar', names: ['Still', 'Distillery', 'Attar works'] },
      finishing:   { tiers: 2, input: 'attar', output: 'cores', names: ['Finishing house', 'Finishing works', ''], secondInput: 'metal' },
      meeting:     { tiers: 1, input: null, output: null, names: ['Meeting house', '', ''] },
      press:       { tiers: 2, input: null, output: null, names: ['Press', 'Bulletin', ''] },
      school:      { tiers: 3, input: null, output: null, names: ['School', 'Academy', 'Institute'] },
      storage:     { tiers: 3, input: null, output: null, names: ['Granary', 'Warehouse', 'Depot'] },
      stable:      { tiers: 1, input: null, output: null, names: ['Stable', '', ''] },
      wharf:       { tiers: 3, input: null, output: null, names: ['Wharf', 'Drydock', 'Shipyard'] },
      works:       { tiers: 3, input: null, output: null, names: ['Palisade', 'Redoubt', 'Bastion'] },
      agentOffice: { tiers: 1, input: null, output: null, names: ["Agent's office", '', ''] },
      consignment: { tiers: 1, input: null, output: null, names: ['Consignment office', '', ''] },
    } as Record<BuildingLine, { tiers: number; input: GoodId | null; output: GoodId | 'frame' | null; names: [string, string, string]; secondInput?: GoodId }>,
    stableHorseBonus: 2,       // extra horses bred per turn
    horseBreedBase: 0.05,      // fraction of held horses that breed each turn
  },

  // -------------------------------------------------------------------------------------------
  // Terrain and yields, remaining systems proposal section 6. Base yields run 2 to 4.
  // -------------------------------------------------------------------------------------------
  terrain: {
    yields: {
      grassland: { food: 3, horses: 2, bloom: 1 },
      plains:    { food: 3, flax: 2, madder: 2 },
      downs:     { food: 1, hemp: 3, madder: 1, horses: 3, bloom: 2 },
      marsh:     { food: 1, ore: 1, bloom: 2 },
      highland:  { food: 1, ore: 3 },
      mountain:  { ore: 4 },
      dry:       { food: 1 },
      water:     { food: 3 },
    } as Record<TerrainId, Partial<Record<TileGood, number>>>,
    forestTimber: { lightWoodland: 2, deepTimber: 4, highlandForest: 3, coastalScrub: 2 } as Record<ForestId, number>,
    forestClearsTo: { lightWoodland: 'plains', deepTimber: 'grassland', highlandForest: 'highland', coastalScrub: 'downs' } as Record<ForestId, TerrainId>,
    forestFoodCap: 1,          // a forested tile yields little food until cleared
    clearingTimber: 30,        // one-off timber from clearing
    ploughBonus: 1,            // +1 to the primary yield on cleared land
    minorRiverBonus: 1,
    majorRiverBonus: 2,
    primeMultiply: 2,
    primeFlat: 2,
    workingsOre: 1,
    masterMultiply: 2,         // a master of a good doubles its yield
    goldYield: 3,              // per turn from a seam while the reserve lasts
    goldReserve: { min: 120, max: 400 },
    primes: {
      richSoil:    { good: 'food',   kind: 'multiply' },
      pasture:     { good: 'horses', kind: 'flat' },
      stand:       { good: 'timber', kind: 'flat' },
      lode:        { good: 'ore',    kind: 'multiply' },
      seam:        { good: 'gold',   kind: 'flat' },
      flaxField:   { good: 'flax',   kind: 'multiply' },
      hempField:   { good: 'hemp',   kind: 'flat' },
      madderBed:   { good: 'madder', kind: 'multiply' },
      bloomMeadow: { good: 'bloom',  kind: 'multiply' },
      shoal:       { good: 'food',   kind: 'flat' },
    } as Record<PrimeId, { good: TileGood; kind: 'multiply' | 'flat' }>,
    moveCost: { grassland: 1, plains: 1, downs: 1, marsh: 2, highland: 2, mountain: 3, dry: 1, water: 99 } as Record<TerrainId, number>,
    forestMoveCost: 1,         // added
    roadMoveCost: 0.5,
    /** Planning only: a step on the diagonal is reckoned this much dearer than one straight, so of
     *  two ways equally long the straighter is planned. A lander sent due south sails due south
     *  rather than zigzagging into water nobody has seen and finding the coast there. */
    diagonalTieBreak: 1e-6,
    improveTurns: { road: 2, clear: 4, plough: 3 },
  },

  // -------------------------------------------------------------------------------------------
  // World generation, session brief section 8 and military brief section 9
  // -------------------------------------------------------------------------------------------
  worldgen: {
    /** Tries before a world is accepted with its problem recorded. Twenty four, up from twelve: with
     *  the lander seeing three tiles a splashdown needs nine tiles of clear water square, and a
     *  small archipelago can take eighteen tries to fit four charters. A try costs a few
     *  milliseconds on a small map. */
    maxAttempts: 24,
    noiseOctaves: 4,
    noiseScale: 0.11,
    edgeFalloff: 0.18,         // fraction of each edge pushed toward water
    mountainThreshold: 0.78,
    highlandThreshold: 0.62,
    forestChance: 0.42,
    primeChance: 0.08,
    goldChance: 0.25,          // of dry and mountain tiles that carry a seam
    workingsChance: 0.015,
    riversPerThousandTiles: 5,
    majorRiverFraction: 0.35,
    charterSeparation: { small: 9, standard: 13, large: 17, massive: 22 } as Record<MapSize, number>,
    predecessorsPerThousandTiles: 4,
    predecessorTerritory: 8,   // tiles
    landingReach: 2,           // radius checked for food, timber and water
    minReachableChains: 2,
    minPredecessorsReachable: 2,
    /** The smallest landmass a charter's lander is sent toward, in tiles. */
    homeLandmassMin: 40,
    /** How many moves a heading from a splashdown has to sight land in to count, session brief
     *  section 8: "within the first one or two moves". */
    sightedWithinMoves: 2,
    /** How many of the player's splashdowns a placement tries before settling for less, because one
     *  drawn in the wrong place can crowd the rivals out when another would not. */
    splashdownDraws: 12,
    /** A rival's splashdown may come this many tiles nearer its coast, and see land a tile nearer,
     *  than the player's, where a tight map has no other room for all four charters. Only ever used
     *  when the strict rule places fewer than four. */
    rivalSplashdownGive: 1,
  },

  // -------------------------------------------------------------------------------------------
  // The lander and the voyage. Setting brief section 7, onboarding brief section 2, session brief
  // section 8. The lander is the first ship and the opening is sailing it to a coast of your own
  // choosing.
  // -------------------------------------------------------------------------------------------
  lander: {
    /** How far the lander sails in a turn, in tiles. Six: the opening turns are for choosing
     *  ground, not for reaching it, so one move crosses the open water and each move after it
     *  runs a good stretch of coast. Rivals' landers sail at the same speed. The boat it leaves
     *  behind is a lighter and sails at a lighter's speed; the drop is meant. */
    moves: 6,
    /** How far the splashdown lies from the nearest coast with food, timber and fresh water, in
     *  tiles of open water. The near end is out of sight of all land with a tile to spare
     *  (sight plus two); the far end is near enough that one move straight at the coast brings it
     *  a tile inside sight (moves plus sight, less one). Session brief section 8. */
    splashdown: { near: 5, far: 8 },
    /** How far the lander sees, in tiles. Three, so a move of six reveals a swathe seven tiles
     *  wide and each one is worth making. */
    sight: 3,
    /** What it can carry besides its people. The starting stores fit with room over. */
    capacity: 400,
    /** The boat it carries, which survives founding as the player's first ship. */
    boat: 'lighter' as HullKind,
    /** How many turns after coming down a lander steams. The map draws the plume for these. */
    steamTurns: 2,
    /** The first settlement's default name. */
    firstName: 'The Landing',
    /** How the machine sails a lander, for the rival charters and the tests: it looks this many
     *  turns of sailing out for a site, gives a coast that can feed a settlement this much more
     *  than its ring is worth, and takes this much off for every turn of sailing to it. */
    autopilot: { reachTurns: 3, viableBonus: 15, sailPenaltyPerTurn: 3 },
  },

  // -------------------------------------------------------------------------------------------
  // The machine that plays a whole game, src/sim/policy.ts. Three policies: lazy does what the
  // cards suggest and no more, competent plays a sensible game and is what the pace is tuned to,
  // strong plays a sharp one. The difficulty of the game is what these three feel like; the
  // reachability tables in DECISIONS.md are measured with them. Nothing here touches play.
  // -------------------------------------------------------------------------------------------
  autopilot: {
    policies: {
      lazy: {
        civicAtPop: 5,           // staff the meeting house once a settlement is this big
        civicWorkers: 2,         // with this many: the card says what a meeting house is for
        foodSurplus: 0,          // aim for this much food over what is eaten, in units a turn
        settleAtPop: 7,          // send a settler out once a settlement is this big
        settlements: { small: 2, standard: 2, large: 2, massive: 2 } as Record<MapSize, number>,
        sendAtPop: 99,           // a settlement this big sends its children to a smaller one
        acceptChargeTo: 1,       // accept the Company's demands while the charge is below this
        buyToolingGold: Infinity,   // buy tooling for a build when gold is above this
        buyPassageGold: Infinity,   // buy a passage when gold is above this many times its price
        musterShare: 0,          // declare once this share of the fleet is matched by armed units
        declareBy: 0,            // or by this fraction of the game, if the gate is open
        batteries: 0,            // batteries wanted at the landing before declaring
        worksTier: 1,            // works wanted at the landing before declaring
        armsStock: 0,            // arms held at the landing before declaring, bought if not made
        musterFrom: 1,           // begin buying arms and raising works at this fraction of the game
        tierTwoAtPop: 99,        // raise the main building to tier two at this population
      },
      competent: {
        civicAtPop: 4, civicWorkers: 2, foodSurplus: 3, settleAtPop: 5,
        settlements: { small: 5, standard: 9, large: 14, massive: 18 } as Record<MapSize, number>,
        sendAtPop: 12, acceptChargeTo: 0.35, buyToolingGold: 100, buyPassageGold: 4, musterShare: 0.5, declareBy: 0.85,
        batteries: 3, worksTier: 3, armsStock: 160, musterFrom: 0.45, tierTwoAtPop: 5,
      },
      strong: {
        // sharper, not wider: the gate is a share of everyone, so a strong player keeps the colony
        // compact and civic rather than sprawling, and does not buy people it must then bring round
        civicAtPop: 3, civicWorkers: 2, foodSurplus: 4, settleAtPop: 4,
        settlements: { small: 5, standard: 8, large: 12, massive: 16 } as Record<MapSize, number>,
        sendAtPop: 10, acceptChargeTo: 0.3, buyToolingGold: 80, buyPassageGold: 4, musterShare: 0.7, declareBy: 0.8,
        batteries: 3, worksTier: 3, armsStock: 220, musterFrom: 0.4, tierTwoAtPop: 5,
      },
    },
    /** A settler looks for ground this far from the settlement that sends it, in tiles. */
    settleRange: { min: 3, max: 6 },
    /** How the competent and strong machines deal with the other charters (src/sim/policy.ts,
     *  build brief "diplomacy and conquest", phase 2). A colonist goes out to look for them
     *  `scoutAfter` turns after the founding, once there are `scoutSettlements` settlements and
     *  the first holds `scoutAtPop` (so the looking costs the colony's first season nothing), for
     *  at most `scoutFor` of the game. A standing purchase is taken only of a good the colony makes
     *  `makesOver` times the amount of each turn, and `keepTurns` turns of it are kept back from
     *  the Company. No offer is taken that asks more than `goldShare` of the purse. Every
     *  `dealEvery` turns it puts a deal of its own to each charter at peace, with at most
     *  `sweetener` gold on top. It takes one pledge of ships, and only when the purse holds
     *  `pledgePurse` times its price. */
    diplomacy: { scoutAfter: 10, scoutAtPop: 4, scoutSettlements: 2, scoutFor: 0.4, makesOver: 1, keepTurns: 2, goldShare: 0.5, dealEvery: 12, sweetener: 60, pledgePurse: 3 },
    /** How the competent and strong machines go to war with another charter (src/sim/policy.ts,
     *  build brief "diplomacy and conquest", phase 3). Between `from` and `until` of the game, with
     *  `settlements` of its own and no war on, it declares on a charter that is tense toward it or
     *  has a settlement within `crowds` tiles of one of its own, to take the weakest settlement of
     *  theirs it has seen within `reach` tiles that is not their first, where a settlement of its
     *  own with `base` people stands within that reach by land to march from, and only where that
     *  breaks nothing it has agreed. It raises `units` militia, buying arms while gold stays above `gold`,
     *  sits down before the place, and storms only at `storm` odds or better. A fall's people are
     *  kept by the strong machine and let go by the competent one. In any war it garrisons what the
     *  other side makes for, takes peace on its own terms the moment they are conceded, and pays
     *  theirs where that is no more than `goldShare` of the purse. */
    conquest: { from: 0.12, until: 0.36, scoutUntil: 0.3, settlements: 2, crowds: 6, reach: 8, base: 5, units: 2, gold: 100, storm: 0.6, goldShare: 0.5 },
    /** The two machine players of the Crew's test (src/sim/policy.ts, build brief "diplomacy and
     *  conquest", section 9), each the competent policy and one stance. The taker raises one
     *  mounted unit `after` turns from the founding, buying what it lacks while gold stays above
     *  `gold`, and raids, takes and demands tribute where its odds are `odds` or better. The trader
     *  sends a gift worth `gift` points to each settlement it has met while gold stays above
     *  `gold`, places an agent, offers its surplus to any within reach, and takes a guide and
     *  protection where they are to be had. */
    crew: { after: 12, gold: 80, odds: 0.6, gift: 2 },
    /** How the competent and strong machines answer the assessor (build brief "diplomacy and
     *  conquest", section 10). Where they would accept, they pay part in goods until `goodsUntil`
     *  of the game: after that too little is left to consign for the lower charge to earn the goods
     *  back. Where the charge has gone as high as they will bear, they buy time when the purse
     *  holds `timePurse` times its price, and refuse when it runs out. */
    company: { goodsUntil: 0.5, timePurse: 4 },
    /** A coastal site is worth this much more than an inland one: it can consign by itself. */
    coastalSiteBonus: 10,
    /** A site within this many tiles of a rival's settlement is left alone. */
    rivalClearance: 4,
    /** A site nobody has seen yet scores this much less than one in known ground. */
    unseenSitePenalty: 5,
    /** For the player's second settlement, ground that gives something the first does not counts
     *  this much more, where a good on it gives at least this much a turn (decision 319). */
    differentBonus: 8,
    differentYield: 2,
    /** A sally is made at these odds or better: against a siege train, and against anything else. */
    sallyOdds: { siege: 0.45, other: 0.55 },
    /** A good standing below this share of its baseline is held by a rule of its own, and sold
     *  again once it stands at this share. */
    holdBelow: 0.7,
    sellAgainAt: 0.9,
    /** Gold kept in hand when buying the tooling a build in progress is waiting on. */
    toolingFloat: 40,
    /** Buy arms for the muster only while gold stays above this, a lot at a time. */
    armsGold: 120,
    armsLot: 10,
  },

  // -------------------------------------------------------------------------------------------
  // Founding. Session brief section 8: anywhere but mountain and water, and two settlements'
  // centres at least this far apart in every direction, anyone's, so no two rings share a tile.
  // -------------------------------------------------------------------------------------------
  founding: {
    spacing: 3,
    /** A settlement this big can send someone out to found: the competent machine player's
     *  `settleAtPop`. The card that says so, and Send them out on the idle card (DECISIONS.md 195). */
    fromPeople: 5,
    /** The places to found that the map rings while a sent-out colonist is chosen, and how far apart. */
    ringed: 3,
    ringSpread: 3,
    /** How many of its people a settlement offers to send, whoever is least missed first (350). */
    offered: 3,
  },

  // -------------------------------------------------------------------------------------------
  // Fog of war. Ground is hidden until seen and then stays revealed; other charters' units are
  // seen only within sight. Art direction brief section 10a.
  // -------------------------------------------------------------------------------------------
  fog: {
    /** How far each thing sees, in tiles (Chebyshev). A settlement sees its ring and a tile past
     *  it. A unit on foot sees the tiles around it. A rider and a ship see further. */
    sight: { settlement: 2, colonist: 1, outrider: 2, hull: 2, default: 1 },
  },

  // -------------------------------------------------------------------------------------------
  // The predecessors, remaining systems proposal section 5
  // -------------------------------------------------------------------------------------------
  predecessors: {
    transactionCap: 600,
    strongPremium: 1.8,
    minorPremium: 1.25,
    basePriceFraction: 0.9,    // of the Company price, before premiums; no charge is paid
    haulerBonus: 1.1,          // haulers get better terms than boats
    wealthPerTrade: 0.02,      // wealth rises as you trade with them
    wealthPriceCap: 0.5,       // wealth can lift prices by up to this fraction
    alarmPerTileTaken: 0.04,
    /** A player settlement within this many tiles of theirs counts as a tile taken, every turn. */
    crowdingReach: 3,
    alarmDecay: 0.01,
    alarmRefuse: 0.5,          // above this they refuse to trade
    alarmClose: 0.85,          // above this they close to you entirely
    agentAlarmRelief: 0.5,
    agentTermsBonus: 1.1,
    preferenceRotateEvery: 24, // turns
    haggleSuccess: 0.5,
    haggleGain: 0.15,
    giftChance: 0.25,
    giftAmount: 20,
    /** Barter, remaining systems proposal section 5: they trade in kind as well as coin. Their crop
     *  accrues to their store each turn up to a cap; a good taken in kind is reckoned at the
     *  Company's buy price over this bonus, so goods for goods beats buying them with the gold. The
     *  rest of an offer's value, when their store runs short, is paid in gold (DECISIONS.md 160). */
    storePerTurn: 3,
    storeCap: 150,
    barterBonus: 1.25,
    /** The surplus rule's offer destination reaches a people this many tiles from the settlement. */
    offerReach: 6,
  },

  // -------------------------------------------------------------------------------------------
  // Rival charters brief
  // -------------------------------------------------------------------------------------------
  rivals: {
    count: 3,
    /** Progress per turn toward a rival's next settlement, before the drag. The drag is the same
     *  shape as the player's three soft pressures (DECISIONS.md 15 and 149): one for every
     *  settlement held, as the resolve fraction; one for every person, as the overhead of
     *  administering them; one for every tile a rival's settlements lie, on average, from its
     *  landing, as freight loss. Progress each turn is expansionBase * terms / drag. */
    expansionBase: 0.03,
    expansionPerSettlement: 1.0,
    expansionPerPop: 0.02,
    expansionPerTile: 0.05,
    /** A backstop only, all rivals together. The drag sets the number of settlements a rival holds;
     *  the cap is set above where the curve reaches by the end of a game on standard terms, and
     *  tests/rivals.test.ts checks that it did not bind. */
    settlementCap: { small: 12, standard: 16, large: 22, massive: 30 } as Record<MapSize, number>,
    popGrowthPerTurn: 0.06,
    strengthPerTurn: 0.08,
    marketFootprintPerPop: 0.8,   // units of a good sold per population point per turn
    crowdingRadius: 6,         // 4 before DECISIONS.md 156: rivals settle four tiles from the player, so four never crowded
    crowdingRelationPerTurn: 0.02,
    /** A rival's lander makes for a site at least this far from any other charter's settlement and
     *  from the player's lander, so a rival as fast as the player does not come ashore on top of
     *  them. Wider than the crowding radius, so a first landing never starts out crowded. */
    landingClearance: 6,
    /** And this far from the player's lander while it is at sea: the voyage band's far edge and two,
     *  so the coast the player's splashdown was measured against, and can sight in the first moves,
     *  is not taken on the first turn. Relaxed to landingClearance where it leaves nothing in reach. */
    playerLanderClearance: 10,
    suspicionPerRaid: 0.2,
    /** Undercutting their trade, rival charters brief section 5: a good a rival lives by, standing
     *  below this share of its baseline in the Company's book because of what the player has sent,
     *  adds this much suspicion a turn to that rival, as far as tense and no further: war needs
     *  proof. Each rival lives by a third of the shared goods, so a colony that dumps one good
     *  wears on one rival first (DECISIONS.md 156). */
    undercutBelow: 0.75,
    suspicionPerUndercut: 0.012,
    tenseAt: 0.4,
    warAt: 1.0,
    colours: ['#7a1f2b', '#2b2f6e', '#2e2e2e'],   // deep crimson, indigo, charcoal
    names: ['Harrow Charter', 'Vane and Marlow', 'The Sable Company'],
  },

  // -------------------------------------------------------------------------------------------
  // Diplomacy: the build brief "diplomacy and conquest" (docs/builds), section 6 unless said.
  // Starting points with their reasons, not tuned at the table (TUNING.md).
  // -------------------------------------------------------------------------------------------
  diplomacy: {
    /** Standing is the sum of a party's ledger, shown on a meter from minus this to plus this. */
    meter: 10,
    /** Rivals: peace above tenseAt, tense at or below it; a rival declares at warAt, and gives
     *  this many turns' warning first. */
    rival: { tenseAt: -3, warAt: -8, warningTurns: 1, warningWithAgent: 2 },
    /** The Crew, per settlement: close at or above closeAt, trusting from trustingAt, hostile at or
     *  below hostileAt, wary between. */
    crew: { closeAt: 8, trustingAt: 2, hostileAt: -5 },
    /** The meter's word for a charter or the Company, each from its standing up (DECISIONS.md 211). */
    words: [[-10, 'hostile'], [-4, 'cold'], [-2, 'cool'], [0, 'even'], [2, 'warm'], [5, 'friendly'], [8, 'close']] as [number, string][],
    /** Good faith: kept between min and max; an agreement that runs its length kept adds `kept`,
     *  one broken adds `broken`; every party that has met you carries a line worth this share of
     *  it, rounded toward nought. Only an agreement that bound the player counts as kept, and with
     *  any one party at most one in `keptEvery` turns (DECISIONS.md 221). */
    goodFaith: { min: -10, max: 10, kept: 1, broken: -2, share: 0.5, keptEvery: 24 },
    /** A line a party is moved most by counts this many times. */
    moved: 2,
    /** Gifts: one worth `per` gold (the gold passage's base price, the price of a person) is worth
     *  +1 for `turns` turns; each further gift to the same party within `turns` is worth `halving`
     *  of the one before; goods count at the Company's sell price, and at `wanted` times that when
     *  the party wants them. No one gift is remembered as more than `most` (DECISIONS.md 212), and
     *  the gift sheet offers gold for each of `offered`. */
    gift: { per: 60, turns: 24, halving: 0.5, wanted: 1.25, most: 3, offered: [1, 2, 3] },
    /** What wears on a rival while it goes on, replacing the old chance each turn (DECISIONS.md
     *  209). Crowding adds `crowding` a turn for every pair of settlements within
     *  C.rivals.crowdingRadius, up to `crowdingMost`; undercutting a good the rival lives by adds
     *  `undercut` a turn, up to `undercutMost`; either mends by `mend` a turn once it stops. The old
     *  chance of 0.02 a pair a turn came to tense after fifty turns on average; 0.05 a turn reaches
     *  the two and a half that rounds to -3 in fifty. `faster` is "half as fast again", for the
     *  first meeting's blunt answers. */
    wear: { crowding: 0.05, crowdingMost: 3, undercut: 0.075, undercutMost: 2, mend: 0.03, faster: 1.5 },
    /** Raids laid at the player's door: this much standing lost at C.rivals.tenseAt of suspicion,
     *  so suspicion alone turns a rival tense exactly where it used to. */
    suspicionAtTense: 3,
    /** At war, while it lasts. */
    warWeight: -4,
    /** An agreement in force is worth this with its party, to at most `inForceMost` however many
     *  there are (DECISIONS.md 221); one broken costs `brokenWeight` for `brokenTurns` turns
     *  (section 7, keeping and breaking). */
    agreement: { inForce: 2, inForceMost: 4, brokenWeight: -4, brokenTurns: 48 },
    /** A line: neither founds within `radius` tiles of the other's settlements, for `turns`. */
    line: { radius: 6, turns: 48 },
    /** Raiders recalled both ways, for this long. */
    recallTurns: 24,
    /** First meetings, section 12: what each answer is worth and for how long, how long its other
     *  effect lasts, and how far maps and a story lift the fog. */
    answers: {
      /** How long a promise of an offer stays open where the player has nothing they want yet. It
       *  lapsed in silence after `within` until 24 December 2026 (DECISIONS.md 310). */
      offerOpen: 48,
      harrowAgreed: { weight: 2, turns: 24 }, harrowBlunt: { weight: -1, turns: 24 }, harrowTrade: { weight: 1, turns: 12, within: 3 },
      vaneFriends: { weight: 1, turns: 24, within: 2 }, vaneBlunt: { turns: 24 }, vaneMaps: { weight: 1, turns: 12 },
      sableAgreed: { weight: 2, turns: 24 }, sableBlunt: { turns: 24, factor: 2 },
      crewCharter: { weight: 1, turns: 24, calm: 0.75, calmTurns: 48 },
    },
    /** Maps shown lift the fog this far round each of a charter's settlements (the sight of a
     *  settlement and two); a Crew settlement asked what happened lifts it this far round itself. */
    mapsRadius: 4,
    storyFog: 5,
    /** The first ship's story has this many parts before settlements tell their own. */
    storyParts: 8,
    /** How a Crew settlement weighs ground: one point for every `tilesPerPoint` tiles of theirs
     *  worked or settlements hard against them, up to `groundMost`; an agent living there is +1;
     *  a trade is remembered as `trade` for `tradeTurns`. */
    crewGround: { tilesPerPoint: 2, groundMost: 3 },
    crewAgent: 1,
    crewTrade: { weight: 1, turns: 24 },
    /** What the Crew make of the player's dealings with the Company, which they weigh double: a
     *  demand accepted or refused, each for `turns`. And the Company's own ledger: a demand
     *  accepted or refused, consignments on their way to it, a good it has struck from the charter. */
    crewCompany: { accepted: -1, refused: 1, turns: 24 },
    company: { accepted: 1, refused: -2, turns: 24, consigning: 1, embargo: -1, declared: -10 },
    /** The three directors, by charter, and the face each is painted with (public/portraits). */
    directors: ['Ruth Calder', 'Tobias Marlow', 'Ines Varga'],
    portraits: ['harrow', 'vane-marlow', 'sable'],
    /** What each rival wants most, for a gift's worth and its sheet: Harrow room and the means to
     *  work it, Vane and Marlow goods to trade on, Sable what fits out a ship (DECISIONS.md 212). */
    rivalWants: [['tooling', 'horses'], ['linen', 'timber'], ['cordage', 'arms']] as GoodId[][],
    /** The Crew's speakers, by the settlement's index (section 9). */
    speakers: ['Wren', 'Hal', 'Isa', 'Oren', 'Bett', 'Corin', 'Dace', 'Elin', 'Fen', 'Gale', 'Hollis', 'Ives', 'Juno', 'Kit', 'Lark', 'Marlo', 'Nell', 'Orrin', 'Pim', 'Quill'],

    // ---- the table, section 7 (phase 2). Starting worths, each derived in the brief so that a term
    // is worth about what it costs the giver. Not tuned at the table (TUNING.md) ----
    table: {
      /** A party takes a deal when what it gets is worth at least what it gives times
       *  (`base` less `perStanding` for each point of standing, less `agent` with an agent living
       *  there), and never less than `least`: at +6 an even deal, at -3 thirty per cent over. */
      factor: { base: 1.2, perStanding: 0.03, agent: 0.1, least: 0.7 },
      /** Default lengths, in turns. A truce is the 48 turns peace begins with. */
      turns: { line: 48, passage: 24, purchase: 24, tribute: 24, recall: 24, pact: 48, truce: 48 },
      /** An agreement with no end of its own (an agent, a pledge, a joint war) is kept as running
       *  to this turn: far past any game, and a number a save can hold. */
      forever: 1000000,
      /** What each term is worth in gold. A line: to Harrow so much a turn, to others less (a turn
       *  of a line is about a tile a rival might have founded on). Passage a turn. A standing
       *  purchase: `contract` a turn to Vane and Marlow on top of its margin. Maps: for each tile
       *  shown, to at most `mapsMost`. An agent, to the host. A recall: to Sable a turn, to others.
       *  A defence pact: a turn for each settlement the other holds. A joint war: so much for each
       *  point of the war it adds, reckoned at `jointWarPoints` until the war meter (phase 3) says
       *  how many. A settlement: for each person in it, plus its buildings at what they cost
       *  (`frame` and `tooling` in gold). A pledge. Goods they want count `wanted` times. */
      worth: {
        lineHarrow: 15, line: 5, passage: 2, contract: 3, map: 1, mapsMost: 200, agent: 40, recallSable: 10, recall: 4,
        pact: 3, jointWarPoint: 20, jointWarPoints: 5, cedePerson: 150, frame: 3, tooling: 8, pledge: 400, wanted: 1.25,
      },
      /** A truce is worth to a rival at war what the war is costing it: `trucePoint` for each point
       *  of the war meter the player's way, and a point more for every `wearyEvery` turns the war
       *  has run; that much against, where the meter is theirs (section 8, DECISIONS.md 232). With
       *  the war meter switched off it is reckoned as phase 2 had it: for each armed unit the
       *  player fields beyond the war parties it can field itself (its strength over
       *  `strengthPerParty`). */
      trucePoint: 20, strengthPerParty: 4, wearyEvery: 12,
      /** What the player's side of a deal is reckoned at, for the machine players and the offer
       *  cards: an agreement in force is +2 standing, which gifts price at 60 gold a point. */
      goodwill: 120,
      /** A rival's purse, for what it can pay: it gathers `income` gold a turn for each of its
       *  people, up to `perPop` each. And the most of a good it lives by that it can send at once,
       *  or each turn under a purchase, for each of its people. */
      purse: { income: 0.5, perPop: 40 },
      goods: { perPop: 6, perPopATurn: 0.5 },
      /** The table's steps for the things a player dials: goods, gold, a price. */
      steps: { goods: 5, gold: 20, price: 1, purchase: 5, purchaseMost: 20, tribute: 5 },
      /** A standing purchase or tribute unfilled this many turns running is a problem card; on the
       *  turn after, it is broken. */
      missedCard: 3, missedBreak: 4,
      /** Passage: an armed unit of the player's on a rival's ground without it wears on them this
       *  much a turn, to at most `most`, and mends at `mend` once it leaves. */
      trespass: { rate: 0.1, most: 2, mend: 0.05 },
      /** A raider of the player's this near a rival's settlement or ship has been seen by them. */
      raiderSeenWithin: 4,
      /** A settlement handed over by treaty: one colonist for every so many of its abstract people,
       *  and never fewer than one. */
      cedePeople: 2,
    },
    /** Word from the rivals, section 7. Deadlines are `deadline` turns; a demand refused, or met
     *  with silence, costs `refused`; an accusation comes at most once in `again` turns and the
     *  same demand once in `demandAgain`.
     *  A bluff called and found empty costs the accuser `bluff` with everyone. A rival that has
     *  met the player makes an offer every `offerEvery` turns (`offerAfterNo` after one declined
     *  or left to lapse) while it stands at `offerAt` or better; after `pledgeAfter` of the game one that stands at `pledgeAt` offers its ships. A
     *  price is kept up for `floorTurns` (a year, as the demand says: twelve turns) and ground is
     *  left alone for `pullBackTurns`. */
    word: {
      deadline: 3, refused: { weight: -3, turns: 24 }, again: 24, demandAgain: 60, bluff: { weight: -1, turns: 24 },
      offerEvery: 36, offerAfterNo: 48, offerAt: 0, pledgeAfter: 1 / 3, pledgeAt: 5, floorTurns: 12, pullBackTurns: 24,
      /** A demand to pull back names the tiles worked nearest them, and no more than this many. */
      pullBackMost: 3,
      /** An offer to buy: this share of what the player makes of the good each turn, at up to this
       *  much over what the Company pays. */
      purchaseShare: 0.6, purchasePremium: 1.1,
      /** What an offer's card adds to its rank in the queue: enough to stand above what is idle
       *  or stuck, so a chance with three turns to run is not folded beneath them. */
      offerRank: 350,
    },
    /** The rivals' dealings with each other, section 7. Each pair talks every `talkEvery` turns.
     *  What wears between them: crowding as with the player; Sable's raiders on the others' ships,
     *  `raiding` a turn to `raidingMost`; and the largest of them, by `bigger`. One declares on
     *  another at `warAt`; a war between them lasts `warTurns` and drains `warDrain` of strength a
     *  turn from each. The pact against a player who takes too much: `taken` settlements within
     *  `within` turns, or `share` of all the settlements on the map, for `turns`. A partner in a
     *  defence pact wears `pactDrain` of strength a turn off whoever is at war with the other. */
    between: {
      talkEvery: 12, tenseAt: -3, warAt: -8, raiding: 0.03, raidingMost: 3, bigger: -1, warTurns: 36, warDrain: 0.05,
      coalition: { taken: 2, within: 48, share: 1 / 3, turns: 48 }, pactDrain: 0.1,
    },
    /** An ultimatum before war (section 7, settled 13 December 2026). Where a broken agreement
     *  would take a charter to war, it sends word instead, with `deadline` turns to answer. The
     *  price is what a war to make the player pay would ask (C.war.rival.payPerPerson a head,
     *  between twice that and payMost). Paid, standing is put `above` its declaring mark and the
     *  matter is closed; for a line crossed, the tiles worked inside it are left alone for
     *  `lineTurns` as well. */
    ultimatum: { deadline: 6, above: 1, lineTurns: 24 },
    /** A rival plans its next founding once its progress toward it passes this share, so an agent
     *  has something to report. */
    planAt: 0.5,
  },

  // -------------------------------------------------------------------------------------------
  // War and conquest: the build brief "diplomacy and conquest" (docs/builds), section 8, phase 3.
  // Starting points with their reasons, not tuned at the table (TUNING.md).
  // -------------------------------------------------------------------------------------------
  war: {
    /** The war meter runs from minus `most` to `most`, the player's way up. A fight won or lost is
     *  `fight`; a ship taken or sunk `ship`; each turn the player blockades one of their settlements
     *  `blockade`, to `blockadeMost` a war; a settlement held `settlement`; a raid of theirs that
     *  succeeds `raid`. They make peace on the player's terms at `peaceAt`, and offer a truce, each
     *  keeping what it holds, at `truceAt` or once they have lost `lostSettlements`. Five is about
     *  five fights' net, or a settlement and two fights: a short war that went one way. `events` is
     *  how many of the things that moved it are kept to be read. */
    meter: { most: 10, fight: 1, ship: 2, blockade: 0.5, blockadeMost: 3, settlement: 3, raid: 1, peaceAt: 5, truceAt: -5, lostSettlements: 2, events: 8 },
    /** Aims. Pushed off a coast: none of theirs within `coastRadius` tiles of the settlement named
     *  (a line's reach). Made to pay: up to `payPerPerson` gold for each of their abstract people, the
     *  price of a passage, in steps of `payStep`. */
    aims: { coastRadius: 6, payPerPerson: 60, payStep: 20 },
    /** A settlement is besieged while `units` of the attacker's armed land units stand beside it,
     *  or one and a flagged armed ship blockading it. Each turn its hold falls by one part in
     *  (`base` plus `perTier` for each tier of works): four turns open, eight behind tier two. Left
     *  alone it comes back at the same rate. */
    siege: { units: 2, base: 4, perTier: 2 },
    /** When a settlement falls. Kept: one colonist of free standing for every `peoplePer` of its
     *  abstract people, bitter for `bitterTurns`, making `bitterOutput` of what they would, with
     *  `garrison` armed units needed; `riseAfter` turns without and it rises. Let go: every party
     *  met thinks `freed` the better of the player for `freedTurns`. Everyone met hears of a
     *  conquest, `heard` for `heardTurns`, but a party at war with the one conquered, `heardFoe`.
     *  The Company takes `cut` of the store's worth at its own price. A rival's store is abstract
     *  until it falls: `storePerPerson` of each good it lives by for each of its people. */
    fall: { peoplePer: 2, bitterTurns: 48, bitterOutput: 0.5, garrison: 1, riseAfter: 3, freed: 1, freedTurns: 24, heard: -2, heardTurns: 48, heardFoe: 1, cut: 0.25, storePerPerson: 6 },
    /** A settlement ceded at the peace that the player already occupies costs its charter this
     *  share of what it is worth at the table: most of the loss is already taken. */
    occupiedShare: 0.25,
    /** How a rival fights (DECISIONS.md 231). It storms a garrisoned settlement only at `stormOdds`
     *  or better and otherwise sits down before it. Made to pay, it asks `payPerPerson` gold for
     *  each of the player's people, in tens, and never more than `payMost`. It offers a truce once a
     *  war has run `weary` turns with nothing settled, and asks again every `askEvery` turns. A
     *  rival whose own aim is met asks for peace on its terms at once. Its meter has turned, and it
     *  offers a truce in a war it began, once the player stands at `turnedAt`. */
    rival: { stormOdds: 0.5, payPerPerson: 30, payMost: 600, weary: 36, askEvery: 6, turnedAt: 3 },
    /** A charter at war beside the player (a joint war, or a defence pact called on) adds `perTurn`
     *  to the player's meter each turn, to at most one point for each war party it can field and
     *  never more than `most`. What joining a war is worth at the table is this, at the table's
     *  price for a point: the player's joining theirs is reckoned at one point for each armed land
     *  unit the player fields, to `joinMost`. */
    beside: { perTurn: 0.25, most: 3, joinMost: 5 },
  },

  // -------------------------------------------------------------------------------------------
  // The Crew, take or trade: the build brief "diplomacy and conquest" (docs/builds), section 9,
  // phase 4. Starting points with their reasons. The hoard, the bounty, the trade premium and the
  // joining conditions were tuned once at the phase's gate against two machine players
  // (DECISIONS.md, TUNING.md); nothing here has been tuned by a person at the table.
  // -------------------------------------------------------------------------------------------
  crew: {
    /** Each settlement's people, and the cores and attar it never shipped to the Company: worked
     *  out from its id and tile, so worldgen is untouched and a loaded game reads the same numbers
     *  as a new one. At open prices a hoard is about 1,000 to 2,000 gold: a raid on one settlement
     *  should pay about what trading with it pays over the first third of a small game. */
    pop: { min: 6, max: 12 },
    hoard: { cores: { min: 40, max: 80 }, attar: { min: 20, max: 40 } },
    /** The Company's bounty on every core taken from them, paid at once: about half the open
     *  price. While one was paid in the last `bountyTurns`, the player's own people's grievance
     *  gathers at `bountyGrievance`: it is hard to resent the Company while doing its work. */
    bounty: 8,
    bountyTurns: 24,
    bountyGrievance: 0.75,
    /** Wardens: `base` and `perAlarm` for each whole point of alarm, rounded down, of militia
     *  strength; mounted, and of an outrider's, at a settlement whose speaker leads them (madder)
     *  or once `mountedAt` stand. The one who fights is stronger by `beside` for each other still
     *  standing. One beaten is back on their feet after `regroup` turns. */
    wardens: { base: 1, perAlarm: 3, mountedAt: 3, beside: 0.25, regroup: 6 },
    /** A raid carries off `share` of the hoard that is left. The settlement raided fortifies: a
     *  wall of `works` tiers, and its wardens hardened. */
    raid: { share: 0.5, works: 1 },
    /** Taken: one colonist for every `peoplePer` of its people, bitter as any kept settlement. */
    take: { peoplePer: 2 },
    /** What taking costs. Every Crew settlement hears: `weight` for `turns` with each, alarm up
     *  `alarm`. The settlement itself remembers it as `struck`, and neither trades nor teaches
     *  while it does. Charters and the Company hear of a settlement taken as of any conquest. */
    heard: { weight: -3, turns: 96, alarm: 0.3, struck: -6 },
    /** Tribute: demanded with an armed unit beside them, and paid where a raid by that unit would
     *  win at `yieldAt` or better. Their crop at their store rate and `cores` a turn from the hoard
     *  while it lasts, for as long as their alarm stays above C.predecessors.alarmRefuse. A demand
     *  met puts their alarm to at least `alarmTo`; each turn of tribute raises every Crew
     *  settlement's alarm by `alarm`; and with no armed unit of the player's within `within` tiles
     *  the fear fades by `fade` a turn. */
    tribute: { cores: 2, alarm: 0.01, yieldAt: 0.5, alarmTo: 0.7, fade: 0.03, within: 2 },
    /** A hostile settlement's wardens ride against the player's worked ground within `reach`
     *  tiles every `every` turns: improvements undone, and the tile lost for `season` turns. A tile
     *  is safe while an armed unit of the player's, or a warden posted, stands in its settlement. */
    outlying: { reach: 3, every: 8, season: 6 },
    /** Trade premiums: this much more for each point of standing above nought, to at most `most`,
     *  on top of C.predecessors.wealthPriceCap. */
    premium: { perPoint: 0.05, most: 0.4 },
    /** A standing purchase: they buy one good of the player's each turn for `turns`, at their plain
     *  price with the premium standing has earned, filled from the stores like a charter's.
     *  As much each turn as `gold` buys at that price, in steps of `step` and never fewer: one
     *  purchase a settlement. About what the mockup's "60 gold a turn" has. */
    purchase: { gold: 60, turns: 24, step: 1 },
    /** A guide lifts the fog `radius` tiles round each of the `sites` best stretches of ground to
     *  found on within `reach` tiles of them, and along the way there. It costs `gold`, a gift's
     *  price for a point, or nothing where a gift is still remembered. */
    guide: { reach: 8, sites: 3, radius: 2, gold: 60 },
    /** Protection: a warden posted at a settlement of the player's within `reach` tiles, for
     *  `turns`, paid in their crop at their store rate each turn. Its people resist `resist` times
     *  as hard with a warden among them. Unpaid `unpaid` turns running, the warden goes home. */
    protection: { reach: 6, turns: 24, resist: 2, unpaid: 3 },
    /** Joining: asked when standing is `standing` or better, an agent has lived there
     *  `agentShare` of the game's length (the brief's ten turns, tuned at the gate: DECISIONS.md), alarm is below `alarm`, and no Crew settlement has been taken, raided or made
     *  to pay in the last `quiet` turns. Its people come of free standing, one for every
     *  `peoplePer`, `masters` of them masters of its crop. Asked again `askEvery` turns after a
     *  "not yet". The Company then asks `gold`, or `charge` on its charge. */
    joining: { standing: 6, agentShare: 0.125, alarm: 0.2, quiet: 96, peoplePer: 1, masters: 2, askEvery: 24, gold: 200, charge: 0.05 },
  },

  // -------------------------------------------------------------------------------------------
  // The Company and the declaration: the build brief "diplomacy and conquest" (docs/builds),
  // section 10, phase 5. Starting points with their reasons, not tuned at the table (TUNING.md).
  // -------------------------------------------------------------------------------------------
  company: {
    /** A demand countered in goods: `worth` gold's worth from the stores at the Company's price
     *  takes `share` of the rise off. Two hundred gold is what a joined settlement's due is, and
     *  a little over three people's passage. */
    goods: { worth: 200, share: 0.5 },
    /** A demand countered with time: the deadline moves `turns` for `gold`, once a demand. Sixty
     *  gold is a passage's base price, the price of a person; twelve turns is a year. */
    time: { gold: 60, turns: 12 },
    /** Goods the assessor does not take in part payment: what a colony cannot spare. */
    keeps: ['food', 'tooling', 'arms', 'instruments', 'horses'] as GoodId[],
    /** At the declaration a charter that pledged its ships sends them: `share` of the recall fleet
     *  never sails for the first, and each further pledge kept counts `halving` of the one before
     *  (the first figure is what a rival's ships were always worth, C.military's intervention).
     *  `ships` of its hulls lie off the Landing until the war is over. */
    pledge: { share: 0.4, halving: 0.5, ships: 2 },
    /** A bitter settlement kept with no garrison opens its gates to the first wave that lands
     *  within `reach` tiles of it: a line's reach. */
    gates: { reach: 6 },
  },

  // -------------------------------------------------------------------------------------------
  // Difficulty brief section 3. Difficulty changes the terms, never the rules.
  // -------------------------------------------------------------------------------------------
  difficulty: {
    generous: { startingColonists: 5, openingCharge: 0.03, chargeRise: 0.02, turnsBetweenDemands: 50, fleetMultiplier: 0.6, unresolvedThreshold: 8, rivalExpansion: 0.7, rivalsMayDeclare: false, alarmSensitivity: 0.7, wordPerValue: 8,  recoveryRate: 1.3, resolveNeed: 0.85 },
    standard: { startingColonists: 3, openingCharge: 0.05, chargeRise: 0.03, turnsBetweenDemands: 40, fleetMultiplier: 1.0, unresolvedThreshold: 6, rivalExpansion: 1.0, rivalsMayDeclare: false, alarmSensitivity: 1.0, wordPerValue: 10, recoveryRate: 1.0, resolveNeed: 1.0 },
    hard:     { startingColonists: 3, openingCharge: 0.08, chargeRise: 0.04, turnsBetweenDemands: 32, fleetMultiplier: 1.5, unresolvedThreshold: 5, rivalExpansion: 1.3, rivalsMayDeclare: true,  alarmSensitivity: 1.3, wordPerValue: 13, recoveryRate: 0.8, resolveNeed: 1.15 },
    punitive: { startingColonists: 2, openingCharge: 0.12, chargeRise: 0.05, turnsBetweenDemands: 25, fleetMultiplier: 2.2, unresolvedThreshold: 4, rivalExpansion: 1.6, rivalsMayDeclare: true,  alarmSensitivity: 1.6, wordPerValue: 16, recoveryRate: 0.6, resolveNeed: 1.3 },
  } as Record<Difficulty, DifficultyBundle>,

  // -------------------------------------------------------------------------------------------
  // Onboarding brief: starting position and unlock backstops
  // -------------------------------------------------------------------------------------------
  onboarding: {
    startingGold: 40,
    startingStock: { food: 20, timber: 10, tooling: 8, arms: 0 } as Partial<Record<GoodId, number>>,
    unlockBackstop: { market: 12, refining: 30, orders: 60, grievance: 90, predecessors: 90, rivals: 140, signatories: 140, military: 140, fleet: 220 },
    marketUnlockValue: 30,     // the Company market appears when surplus worth this much is held
    refiningUnlockCrop: 20,    // a refinery appears when this much of its crop is held
    grievanceUnlockPop: 6,
  },

  // -------------------------------------------------------------------------------------------
  // The first forty turns (docs/builds/first-forty-turns.md, DECISIONS.md 289 on): the ring that
  // leads the lander, how the first people begin, the ladder of goals and what is held back
  // -------------------------------------------------------------------------------------------
  guide: {
    /** What makes a shore a good first home, and how the shores beside the lander are ranked: forest
     *  on this many tiles, this much food for three people and the centre, and on top of the ring's
     *  own worth so much a forest tile up to a few, so much for fresh water, and a heavy charge for
     *  no forest at all. */
    // `draws` is how many worlds a new game may draw before it takes one with no such shore in reach (358)
    home: { forest: 1, food: 8, forestCounted: 3, perForest: 3, freshWater: 4, noForest: 20, draws: 8 },
    /** The first settlement's people begin with this many in the carpenter's shop while there is
     *  timber to work, one of them cutting it, and food this far ahead of what is eaten. */
    firstCarpenters: 2,
    /** Fed with food to spare: this much more grown than eaten each turn. */
    foodSpare: 1,
    /** How many buildings the first choice offers. */
    firstBuildings: 3,
    /** The first cargo is a hold of this much of one good the settlement does not need. */
    cargo: 25,
    /** The settlement the tenth goal grows the first one to. */
    growTo: 8,
    /** The opening is led by the orange button until the first this many goals are met, the last
     *  of them a second settlement; after that the bar is End turn's again (DECISIONS.md 291). */
    openingRungs: 9,
    /** The settlement's own screen is asked for this many turns after founding, so that it is the
     *  fourth new thing and not the third, and is taken as seen after this many whatever was opened. */
    lookAfter: 6,
    lookBy: 30,
    /** A neighbour sighted before the first building is chosen waits this many turns at most. */
    meetingWaits: 8,
    /** A fix that puts someone in a workshop is offered only where what the workshop works would
     *  last this many turns with them in it (DECISIONS.md 294). */
    adviceTurns: 6,
    /** A step's words on the orange button: past this many letters the button opens the card. */
    buttonChars: 34,
    /** The goal's card ranks above anything idle or merely possible and below anything stuck: the
     *  queue's weight for an opportunity plus this (C.queue.typeWeight). */
    cardRank: 250,
    /** And one past the opening above anything idle, by this much: what the line at the top asks for
     *  is what the queue begins with (357). It is the orange button for this many turns, and one let
     *  stand for this many gives way to the next goal there is something to do about. */
    aimRank: 130,
    /** A better building is a goal only where the frame for it is no further off than this many turns. */
    betterWithin: 20,
    aimAsks: 3,
    aimPatience: 8,
    /** The buildings a settlement is founded with: more than this standing means one was built. */
    foundedWith: 3,
    /** A second settlement is asked for once the first building stands, or this many turns after
     *  founding where none ever does. */
    secondBy: 20,
    /** The first signatory is a goal once the charter has this many people. */
    causePeople: 12,
    /** And never sooner than this many turns after founding: the ship's sleepers and its hold are
     *  the news of the first turns, and a second place is the news after them (decision 321). */
    secondAfter: 7,
    /** Somebody sent to look for ground with forest looks for this many turns, and then the best bare
     *  ground they have seen will do (decision 335). */
    lookFor: 8,
    /** The most of the purse a suggested building's tooling may take. */
    advicePurse: 0.5,
    /** Old places found that make the goal of finding out what happened here. */
    findPlaces: 4,
    /** Ground marked at an old place, a field or an adit, counts this much more toward founding
     *  beside it: whoever marked it means to use it (DECISIONS.md 336). More than any difference there
     *  is between two rings, since at twelve the ring went elsewhere (350). */
    markedBonus: 60,
    /** Ore worth a goal: a tile that gives this much, which marsh does not. */
    oreWorth: 3,
    /** Horses kept back from a first cargo, to breed. */
    cargoStud: 20,
  },

  // -------------------------------------------------------------------------------------------
  // The ship overhead (docs/builds/first-forty-turns.md section 6, DECISIONS.md 312 to 314):
  // the vessel that brought the player stays a year after the first founding, with a hold that pays
  // the turn it is filled and the rest of the passengers asleep aboard
  // -------------------------------------------------------------------------------------------
  ship: {
    /** How long it stays after the first founding: a year. */
    stays: 12,
    /** It says it is leaving this many turns ahead. */
    warns: 3,
    /** How many are still asleep aboard when the lander comes down, by the charter's terms. */
    sleepers: { generous: 4, standard: 3, hard: 2, punitive: 1 } as Record<Difficulty, number>,
    /** How many of them are offered at once. */
    shown: 3,
    /** The first can be woken this many turns after founding, and the next this many turns after the
     *  last: the ship keeps one cradle warm at a time. */
    firstWake: 1,
    thaw: 3,
    /** Somebody can be woken while the Landing grows this much more food than it eats. */
    wakeFood: 1,
    /** What is sent to the hold is paid this many turns on: at the end of the turn it is sent. */
    holdPays: 1,
    /** A hold is small: each unit sent to it presses on its price as this many sent the long way. */
    holdWeight: 2,
    /** The ship takes food as well, down to this much kept back, and timber past what the build
     *  under way still needs and this many turns of the carpenters' work. */
    keepFood: 10,
    keepTimberTurns: 3,
    /** The least worth sending, the first cargo included, and the most at once. */
    cargo: 10,
    /** The first cargo is asked for this many turns after founding, and the hold does not ask again
     *  for this many turns after something was sent. */
    cargoAfter: 2,
    rest: 2,
    /** The frame the lander's own decking comes to, which goes into the first building. */
    landerFrame: 12,
    /** Where the ship's cards stand among the things that are merely possible: the leaving first,
     *  then who to wake, then the hold, then a passage. */
    rank: { leaving: 4, wake: 3, hold: 2, passage: 1 },
    /** Once a passage has been paid for, the next is not offered for this many turns: it stood on the
     *  orange button at once again, dearer, and was pressed until the purse was empty (356). */
    passageRest: 4,
  },

  // -------------------------------------------------------------------------------------------
  // People (docs/builds/first-forty-turns.md section 6, DECISIONS.md 315): names, faces, trades
  // -------------------------------------------------------------------------------------------
  people: {
    /** What a trade adds to what its holder makes at that work, each turn, whatever their standing. */
    tradeBonus: 1,
    /** A farmhand is put to something else while the place already grows this many times what one eats to spare. */
    fedEnough: 4,
    /** How often each trade comes among people at large. */
    tradeWeights: { farmhand: 3, forester: 2, joiner: 2, grower: 3, weaver: 1, ropemaker: 1, dyer: 1, distiller: 1, stockman: 1, miner: 1, smelter: 1, toolmaker: 1 },
  },

  // -------------------------------------------------------------------------------------------
  // The old places: docs/builds/first-forty-turns.md section 7, setting brief section 10,
  // src/sim/finds.ts. Starting points, none of them played at a table (decisions 323 to 333)
  // -------------------------------------------------------------------------------------------
  finds: {
    /** How many lie on a map of each size: about ten on a small one, more on a bigger. */
    count: { small: 10, standard: 13, large: 16, massive: 20 } as Record<MapSize, number>,
    /** A short walk from the first settlement: this many tiles at least and at most, for the two
     *  that are laid there, and a third in this share of worlds. */
    near: { min: 3, max: 6, count: 2, third: 0.5 },
    /** On the shore where the boat will pass. The boat the lander carried, sent exploring from the
     *  first settlement, is sailed ahead for `routeTurns` turns on what is known at the founding, and
     *  the first shore find is laid where it will first come into the boat's sight on one of
     *  `firstTurns`, the earliest listed that has room. The boat turns aside for it and lies
     *  alongside the turn after: the fifth turn for choice, late enough that the first building and
     *  the boat have had their turns, soon enough to be found within six. Two more come into its
     *  sight later, from turn `laterFrom`. Where its course has no room, the bands: within so many
     *  tiles of sailing from the first settlement (a lighter sails three a turn). */
    shore: { routeTurns: 18, firstTurns: [4, 3, 5, 2, 1], laterFrom: 8, first: { min: 3, max: 8 }, rest: { min: 5, max: 16 } },
    /** No two closer than this, none this close to any settlement, anyone's, and the rest at least
     *  this far from the first settlement. */
    spacing: 4,
    clear: 3,
    far: 7,
    /** And this far from the shore another charter's lander, still at sea, is making for. */
    clearOfLanders: 5,
    /** How far somebody told to explore goes out of their way to an old place they can see. */
    lookRange: 7,
    /** The card of an old place somebody stands beside ranks just above the goal's own card. */
    cardRank: 260,
    /** What the Crew, a charter and the Company make of what was done: points on their ledgers,
     *  and for how many turns. */
    remembered: 48,
    /** The first landing: its timbers, which come as frame, and its hull panel, or a marker. */
    landing: { frame: 12, metal: 4, taken: -1, honoured: 1 },
    /** A wrecked freight lander: what is loose; what three turns' stripping brings, which the
     *  Company marks against whoever did it; or what the Company pays for word of it. */
    wreck: { loose: { tooling: 4 }, strip: { turns: 3, metal: 8, tooling: 6, company: -1 }, report: { gold: 50, company: 1 } },
    /** A shut core works: its last core and the copper of its still, or the door barred again. */
    coreworks: { cores: 1, metal: 6, taken: -2, left: 2 },
    /** A field gone to seed: what one gathering brings. Marked instead it is Bloom ground. */
    bloomfield: { bloom: 12 },
    /** A cold camp: what Harrow Charter makes of its walker taken in, or brought back. Three points
     *  worse is its tense mark by itself (C.diplomacy.rival.tenseAt). */
    camp: { taken: -3, home: 2 },
    /** An old adit: what comes out, the chance in ten of a fall, and how long a fall lays somebody up. */
    adit: { ore: 8, gold: 2, fallInTen: 3, laidUp: 3 },
    /** A cairn and a journal: how far round it the country is shown, or the shore. */
    cairn: { country: 5, coast: 9 },
  },

  // -------------------------------------------------------------------------------------------
  // Feel brief: gesture, level of detail, audio
  // -------------------------------------------------------------------------------------------
  feel: {
    holdMs: 250,               // section 4
    holdCancelPx: 14,          // moving beyond this cancels the hold and becomes a pan
    tapMaxMs: 260,             // architecture brief section 10
    tapMaxPx: 8,
    doubleTapMs: 300,
    tileTapFloor: 44,          // below this many pixels a tile, tiles are not tappable
    /** A hold shows a route, and nothing commits until the finger lifts, so a hold reaches tiles
     *  below the tap floor: down to this many pixels a tile, the overview zoom, where the route and
     *  its numbered turn ends can still be read. A slightly wrong tile shows in the route and is put
     *  right by sliding. Below it a hold is a tap. */
    routeHoldFloor: 16,
    /** The margin a chosen unit or a plotted route is kept inside the free map by, in pixels: a
     *  thumb's half width, so what the camera keeps in view is not half under the card. */
    routeEndHitPx: 22,
    /** Movement is one gesture (feel brief section 4, DECISIONS.md 163): press and hold the
     *  destination, the route shows, slide to re-aim, let go to move. An attack commits on release
     *  only once its odds have been on the screen this long, so sliding across an enemy on the way
     *  somewhere else never fires. */
    attackDwellMs: 500,
    /** Holding this near an edge of the visible map scrolls it that way, at up to this many pixels
     *  a frame at the edge itself, so a destination off the screen is reachable in one gesture. */
    edgeScrollPx: 48,
    edgeScrollSpeed: 14,
    /** The short vibration that marks the hold engaging, where the device supports it. */
    holdVibrateMs: 12,
    lodCull: 40,               // section 2, hysteretic
    lodRestore: 48,
    zoom: { fit: 0, overview: 16, working: 44, detail: 72, min: 6, max: 110 },
    momentumDecay: 0.95,       // per frame; a flick glides on for about a second (decision 284)
    velocitySmoothing: 0.5,    // the share of the last velocity a new move keeps, so a flick reads its last few moves
    momentumStop: 0.02,
    rubberBand: 0.35,
    openingOverhang: 4,        // tiles the camera may pass the map's edge while the lander is at sea
    settleRefineDelayMs: 120,
    dprMoving: 1,
    dprSettled: 2.5,
    audio: {
      fadeInMs: 2000,          // section 6
      crossfadeMs: 2000,
      preloadAt: 0.66,         // fraction of the current track at which the next begins preloading
      defaultVolume: 0.7,
      tracks: [
        '01-echoes-of-the-unmapped.mp3',
        '02-echoes-of-the-unmapped-ii.mp3',
        '03-pendulum-of-glass.mp3',
        '04-marginalia.mp3',
      ],
    },
    // The sounds of things happening. Build brief "the first forty turns", section 8; the feel
    // brief's section 6 as amended 24 December 2026. Measured by scripts/sounds.mjs, never yet heard
    // by a person: TUNING.md says what to listen for. 300 to DECISIONS.md 308
    sound: {
      /** Samples a second the voices are worked out at. Nothing here lives above 12 kHz. */
      rate: 32000,
      /** Takes of each sound kept ready. One is chosen that was not the last one played. */
      takes: 3,
      /** Where the level begins, 0 to 1, as the music's does. The trims below are set against it. */
      defaultVolume: 0.7,
      /** Below this a voice is cut away: no phone gives it and it costs headroom. Hz. */
      floorHz: 110,
      /** How far a struck thing's partials stray in weight from one blow to the next, as a fraction. */
      strayPartial: 0.3,
      /** How far a take strays in speed, as a fraction, and in level, in decibels, each time it plays. */
      strayRate: 0.03,
      strayDb: 1.5,
      /** How many sounds may be heard at once. One more than this and the oldest is faded out. */
      mostAtOnce: 4,
      fadeOutMs: 40,
      /** The same sound is not begun twice within this long, however fast the taps come. */
      sameAgainMs: 90,
      /** A sound asked for while the voices are still loading, or the context still waking, is
       *  played if they are ready within this long, and dropped if not: a late sound is a wrong one. */
      lateMs: 300,
      /** With nothing played for this long the context is put to rest, so an idle game holds no
       *  audio hardware awake. The next sound wakes it. */
      restAfterMs: 20000,
      /** The loudest the sum of everything may be, in decibels under full scale. */
      ceilingDb: -4,
      /** How loud each sound is, in decibels, at the default level. Set by scripts/sounds.mjs so
       *  that each is heard over an ordinary passage of the music from a phone's speaker and no
       *  louder: what is heard most often is quietest. */
      trim: {
        choose: -18, hold: -12, walk: -19, oars: -17, lander: -23, found: -15, work: -18, build: -19, finished: -15,
        cargo: -17, coins: -24, fall: -17, arrive: -18, word: -15, find: -18, turn: -22, shot: -17,
      },
      /** The one room every sound stands in. Its early returns as [milliseconds, gain]; then a tail
       *  that dies by 60 dB in `rt60` seconds, dull from `tailHz` down. `send` is how much of each
       *  sound goes to it. */
      room: {
        seed: 1788,
        seconds: 0.55,
        early: [[9, 0.5], [14, 0.38], [21, 0.3], [29, 0.24], [41, 0.16]],
        tailFromMs: 18,
        rt60: 0.42,
        tailHz: 4200,
        tail: 0.6,
        send: 0.22,
      },
      /** What a turn brought, as one small phrase: at most `most` sounds, the first `leadMs` after
       *  the turn ends, each beginning `gapMs` after the one before has said what it is (`saysMs`,
       *  below), and all begun within `withinMs`. */
      phrase: { most: 3, leadMs: 60, gapMs: 90, withinMs: 1500 },
      /** How long each sound takes to say what it is, in milliseconds: the next in a phrase waits
       *  this long and the gap. Shorter than the sound, whose tail may lie under the next. */
      saysMs: {
        choose: 90, hold: 260, walk: 800, oars: 1100, lander: 900, found: 1000, work: 220, build: 560, finished: 620,
        cargo: 620, coins: 380, fall: 560, arrive: 950, word: 560, find: 600, turn: 520, shot: 300,
      },
      /** While turns run on by themselves the wave at each turn's end is this much quieter, in
       *  decibels, and is left out unless this long has passed since the last one, in milliseconds,
       *  so a run of quiet turns is water at its own pace and never a beat. */
      runWaveDb: -5,
      runWaveEveryMs: 2600,
      /** A turn's coins are heard only when the purse grew by this much or more, in gold. */
      coinsFrom: 20,
      /** A price that fell by this fraction or more in a turn is heard. */
      fallFrom: 0.04,
    },
    // What a turn brought, seen on the map and at the top when it happens, and then still. Build
    // brief "the first forty turns", section 8. Nothing here has been watched on a phone by its
    // owner: TUNING.md says what to look for. 340 to 348 in DECISIONS.md
    moments: {
      /** Everything a turn brought has begun and ended within this long, in milliseconds. A turn that
       *  brought more is played closer together, never longer. */
      withinMs: 1500,
      /** The least a moment is ever pressed to, as a share of its own length. */
      pressTo: 0.6,
      /** A place this near the edge of the map that is free of the bars, in pixels, is in view. */
      inViewPx: 24,
      /** A building going up in its frame's place. How long, in milliseconds; when in that, as
       *  shares, the walls climb from the ground to the ridge; when the frame behind them goes;
       *  when anything else new in the place goes up after it, and how long each of those takes;
       *  when the hammer is heard, in milliseconds; and how soon the next moment may begin. */
      built: {
        ms: 1150, riseFrom: 0.05, riseTo: 0.66, goneFrom: 0.6, goneTo: 0.8, othersFrom: 0.34, othersTo: 0.97, othersLong: 0.4,
        soundMs: 120, nextMs: 650,
      },
      /** The lander that takes cargo: how large it is drawn against the one that carried the
       *  settlement's people, and how much larger as it nears the eye; how many tiles off the place
       *  it lies, at the least and the most; how far its shadow slides from under it, in tiles, and
       *  how dark that is. And its steam, which is the picture: how many puffs make the cloud; how
       *  far it billows either way and up and down the screen, in tiles; how large a puff grows; how
       *  far the wind carries it; how long the last puff waits behind the first, as a share; how
       *  thick it is; and the colours of its lit side and its shaded one. */
      craft: {
        scale: 0.72, grow: 0.35, off: [2, 3] as [number, number], shadowSlide: 1.5, shadow: 0.36,
        steam: { puffs: 34, reach: [1.0, 0.44] as [number, number], puff: 0.78, wind: [0.2, -0.06] as [number, number], stagger: 0.5, thick: 0.92, lit: '#f7f3ea', shade: '#aebbc0' },
      },
      /** Cargo going up to the ship overhead. How long; when the first steam is thick enough to
       *  hide where the lander came from, and the lander is there in it; how far toward the eye the
       *  cloud then settles, to its waterline, in tiles; when it begins to lift
       *  and when it is out past the top of the picture; when the cloud has billowed all the way
       *  out, and when it begins to thin; when the steam is heard, in milliseconds; and how soon
       *  the next moment may begin. */
      cargoUp: { ms: 1500, cloudBy: 0.1, thereFrom: 0.13, steamLow: 0.34, liftFrom: 0.4, outBy: 0.72, grownBy: 0.8, thinFrom: 0.66, soundMs: 100, nextMs: 500 },
      /** A freight lander coming down, once the ship has gone. How long; when its shadow has come
       *  and the lander enters at the top; when it is on the water, where the steam bursts, and how
       *  far toward the eye of the hull's middle that is, in tiles; when the cloud has billowed all the way out, and when it begins to thin; when the lander has
       *  gone behind it; when it is heard; and how soon the next may begin. */
      freight: { ms: 1500, downFrom: 0.12, downTo: 0.5, steamLow: 0.3, grownBy: 0.95, thinFrom: 0.82, goneAt: 0.78, soundMs: 560, nextMs: 500 },
      /** Somebody walking up from the shore. How long; how long a walk is wanted, the furthest
       *  off the place a shore is looked for, the least walk worth showing and where they stop, in
       *  tiles from the middle of the place; how high over the water ground is dry, and how far
       *  clear of a building they keep; how large the figure is drawn against those who stand about
       *  the map, and how far over their feet their name goes, in tiles; when they have come up out of the water and when they go in among the
       *  buildings, as shares; the rise and fall of a step, in tiles, and how many steps a tile;
       *  how far behind the one before each walks, in milliseconds; how many are ever shown
       *  walking at once; when their boots are heard; and how soon the next moment may begin. */
      walk: { ms: 1300, from: 1.2, far: 1.9, least: 0.6, to: 0.36, dry: 0.012, clear: 0.06, figure: 1.3, nameAt: 0.78, inTo: 0.1, outFrom: 0.9, step: 0.014, stepsATile: 4, behindMs: 260, most: 3, soundMs: 0, nextMs: 450 },
      /** The purse. How long the count runs up and down, in milliseconds, and in a run of turns;
       *  the least it must change to run at all; how many coins go to it and from how much gold,
       *  how long each is on its way, how far apart they set out, how high their way bows as a
       *  share of its length, and the gold from which the purse is heard. */
      purse: { upMs: 700, downMs: 300, runMs: 320, from: 2, coins: 4, coinsFrom: 10, coinMs: 520, coinGapMs: 80, bow: 0.16, soundFrom: 20 },
      /** The ship leaving: one light across the sky, and the one moment let run past `withinMs`.
       *  How long; how far outside the screen it sets out, and how low, as shares of the screen;
       *  how far along its way it turns upward, and how much it has risen by then; how much it
       *  slows as it goes away (one is an even pace); when it has come up to its brightest, and
       *  when it reaches the ship's mark and both go out, as shares; how long its tail is, as a
       *  share of its way; how small it is by the end; how much darker the map goes under it; and
       *  how far under the light its pool lies on the map, as a share of the screen's height. */
      light: { ms: 2400, outside: 0.06, fromY: 0.7, bend: 0.3, lift: 0.1, slowing: 1.6, inTo: 0.08, passAt: 0.9, tail: 0.42, far: 0.35, dark: 0.3, poolUnder: 0.05 },
    },
  },

  // -------------------------------------------------------------------------------------------
  // Art direction brief: palette, jitter, light
  // -------------------------------------------------------------------------------------------
  art: {
    subdivisions: 4,           // section 3, quads per tile edge
    jitter: 0.22,              // fraction of a subdivision cell
    blendRadius: 0.9,          // tiles, for vertex colour blending
    shoreBand: 0.35,
    sunElevation: 0.42,        // radians, low raking sun
    seasonHueShift: [0.0, 0.02, -0.05, -0.08],   // new green, deep summer, turn of the leaf, bare ground
    seasonSaturation: [1.05, 1.0, 0.9, 0.7],
    cloudScale: 0.045,
    cloudSpeed: 0.012,
    cloudStrength: 0.12,
    palette: {
      water: '#1e5f66', deepWater: '#153f48', shore: '#a8a07a',
      grassland: '#7fa24a', plains: '#b0a84e', downs: '#9ea65c', marsh: '#5f7f55',
      highland: '#9c8a5a', mountain: '#8a7f72', dry: '#c6a86b', snow: '#e8e2d2',
      lightWoodland: '#5f8a3c', deepTimber: '#3f6b32', highlandForest: '#4e6f3b', coastalScrub: '#7a8a48',
      river: '#2c7a80', road: '#cdbb8a',
      bloom: '#ff9a3c',        // the highest-saturation colour on the map, reserved for the headline export
      player: '#e9e2cc',       // bone
      sky: '#f0d9a5',
    },
  },

  // -------------------------------------------------------------------------------------------
  // Feature flags. A half-built system is switched off here, not removed.
  // -------------------------------------------------------------------------------------------
  flags: {
    settlement: true,
    market: true,
    labour: true,
    orders: true,
    grievance: true,
    signatories: true,
    predecessors: true,
    rivals: true,
    military: true,
    naval: true,
    fleet: true,
    audio: true,
    /** The sounds of things happening (src/ui/sound.ts). Off, nothing is loaded, no audio context is
     *  made and every call is a no-op; the music is untouched. */
    sound: true,
    /** What a turn brought, seen when it happens (src/ui/moments.ts): a building going up, cargo and
     *  the lander that takes it, somebody walking up from the shore, the purse counting, the ship's
     *  light. Off, every one is the plain change of picture it was, and the sounds stay in the
     *  turn's phrase. */
    moments: true,
    telemetry: true,
    onboarding: true,
    rivalDiplomacyOffers: false,   // no offers arrive; relations move by events only, build specification section 12
    /** Meetings, ledgers, good faith and gifts (src/sim/diplomacy.ts). Off, the rivals drift by
     *  chance as they did and nobody is met. */
    /** The ladder of goals and the next step (src/sim/goals.ts, src/sim/guide.ts): the goal line,
     *  the top card and the orange button. Off, the goal line is the charter's own, nothing is held
     *  back, the first cargo and the second settlement have the cards they had, and the game runs. */
    guide: true,
    /** The ship overhead (src/sim/ship.ts): its hold, its sleepers and its leaving. Off, nothing
     *  stays overhead after a founding, freight always takes the crossing, and the game runs. */
    ship: true,
    /** Names, faces and trades (src/sim/people.ts). Off, nobody is named, a trade adds nothing, and
     *  the game runs as it did. */
    people: true,
    /** The old places (src/sim/finds.ts). Off, none is laid, none already laid is drawn or opens,
     *  explorers pass them by, and the game runs. */
    finds: true,
    diplomacy: true,
    /** The deal table, word with a deadline and the rivals' dealings with each other, phase 2 of
     *  the diplomacy build (src/sim/table.ts, word.ts, between.ts). Off, the first meetings leave
     *  out the answers that promise an offer, a party's sheet shows the offer as not yet, nothing
     *  is proposed either way and the rivals agree nothing among themselves. */
    diplomacyTable: true,
    /** War aims, the war meter, sieges, what happens when a settlement falls, bitterness and
     *  risings, peace on terms and the Company's cut, phase 3 (src/sim/war.ts, conquest.ts). Off, a
     *  war has no aim and no meter, a settlement is taken empty the moment its last defender is
     *  beaten, as before this build, and the game runs. */
    diplomacyWar: true,
    /** Agents with rivals (phase 2). Off, no agent is placed and none reports. */
    diplomacyAgents: true,
    /** The Crew's two roads, phase 4 (src/sim/crew.ts): hoards, wardens, raids, taking, tribute,
     *  guides, protection, joining and the premiums that grow with standing. Off, a Crew settlement
     *  can be neither raided nor dealt with beyond the trade it always had, and the game runs. */
    diplomacyCrew: true,
    /** An ultimatum before war. Off, a break that takes a charter to its declaring mark is war
     *  after a turn's warning, as phases 1 to 3 had it. */
    diplomacyUltimatum: true,
    /** The Company and the declaration, phase 5 (src/sim/company.ts): the assessor's counter-offers
     *  to a demand, the cut and the bounty reported with his face, pledged ships coming at the
     *  declaration itself, joined settlements fielding their wardens, and a bitter settlement
     *  opening its gates to a wave. Off, a demand is accepted or refused and nothing more, a
     *  pledge waits for wartime grievance as phases 2 to 4 had it, and the game runs. */
    diplomacyCompany: true,
    fogOfWar: true,                // on since the fog opening, see DECISIONS.md
    massiveValidated: false,       // generated but unvalidated, section 12
  },
} as const

export type Constants = typeof C

export function difficultyOf(d: Difficulty): DifficultyBundle {
  return C.difficulty[d]
}
