// The glossary. Onboarding brief section 5: every noun in the interface is a tappable term that
// opens two sentences and the current state. Nothing is taught in advance; the glossary is where
// the player goes when a word in the queue is unfamiliar.

import type { GameState, GoodId } from '../sim/state'
import { C } from '../sim/constants'
import { sellPrice, buyPrice } from '../sim/market'
import { passageCost, population } from '../sim/labour'
import { SEASON_NAMES, season, year } from '../sim/turn'
import { fmt } from './dom'

export interface Term { title: string; text: string; state?: (s: GameState) => string }

const GOODS: Record<GoodId, [string, string]> = {
  food: ['Food', `Everyone eats ${C.labour.eats === 1 ? 'one' : 'two'} a turn, and what is banked raises a child of the place at ${C.labour.granaryThreshold}. The ship overhead buys what can be spared; once it has gone, food is not worth the crossing.`],
  timber: ['Timber', 'Cut from forest and turned into frame by the carpenter, which every building needs. Sells for little.'],
  gold: ['Gold', 'Dug from seams that run out. It sells high, then the seam is gone and the tile is old workings.'],
  horses: ['Horses', 'Grazed on grassland and bred in a stable. They mount outriders, who fight harder and move further, and they pull haulers.'],
  ore: ['Ore', 'Rock with iron in it, mined from hills and highland. A smelter turns it into metal, which tools and arms are made from.'],
  metal: ['Metal', 'Refined ore. It branches into tooling at the toolworks and arms at the armoury, and cores need it too.'],
  tooling: ['Tooling', 'Tools, needed by every building and by improvers. The Company raises its price a little every year.'],
  arms: ['Arms', 'What makes a colonist a militia, or a battery. The price climbs every year whether you buy or not.'],
  flax: ['Flax', 'A blue-flowered crop, grown for the fibre in its stalks. A linen shop turns it into linen, which the Company pays far more for.'],
  linen: ['Linen', 'Cloth made from flax. The Company pays well for it, and the Crew will trade for it.'],
  hemp: ['Hemp', 'A tall crop, grown for its tough fibre. A rope shop turns it into cordage, which the Company pays far more for.'],
  cordage: ['Cordage', 'Rope made from hemp. The Company buys it for its own ships, and the Crew will trade for it.'],
  madder: ['Madder', 'A plant grown for its red roots. A dye shop turns them into red dye, which the Company pays far more for.'],
  dye: ['Dye', 'Red dye made from madder roots. The Company pays well for it, and the Crew will trade for it.'],
  bloom: ['Bloom', 'The flower the Company sent you for, which grows nowhere but here. A still turns it into attar, and attar becomes cores.'],
  attar: ['Attar', 'Oil distilled from Bloom. A finishing house turns it into cores, with metal.'],
  cores: ['Cores', 'The thing the whole crossing runs on, made from attar and metal. The Company wants them above all else.'],
  instruments: ['Instruments', 'Made only across the sea. Imported machines eat one a turn and the price only climbs.'],
}

/** What a good is and what it is for, in two sentences: its glossary entry, its own sheet and the
 *  sheet of a tile that makes it say the same thing (decision 287). */
export function goodAbout(g: GoodId): string { return GOODS[g][1] }

/** Why somebody is out on the ground bringing this in, in one line, for the settlement's own screen.
 *  Food and timber say it themselves (decision 287). */
export const GROWN_FOR: Partial<Record<GoodId, string>> = {
  flax: 'Flax becomes linen, which sells for far more.',
  hemp: 'Hemp becomes cordage, which sells for far more.',
  madder: 'Madder roots become red dye, which sells for far more.',
  bloom: 'Bloom becomes attar, and attar becomes cores.',
  ore: 'Ore becomes metal, for tools and arms.',
  gold: 'Gold sells high, until the seam runs out.',
  horses: 'Horses mount outriders and pull haulers.',
}

export const TERMS: Record<string, Term> = {
  ship: { title: 'The ship overhead', text: 'The ship that brought you stays a year after you found. Until it leaves, what you send up to its hold is paid at the end of the turn, food and timber as well as crops, and the people still asleep aboard can be woken one at a time, whenever your first settlement grows more food than it eats. Whoever is still asleep when it leaves goes home with it.', state: s => {
    const ship = s.ship
    if (!ship) return 'No ship is overhead.'
    if (ship.left !== undefined) return `It left on turn ${ship.left}${ship.lost ? `, with ${ship.lost} still asleep aboard` : ''}. Freight is paid when it has crossed, and new people come by Word, by gold or by food banked.`
    const left = Math.max(0, ship.until - s.turn), n = ship.asleep.length
    return `It leaves in ${left} turn${left === 1 ? '' : 's'}. ${n === 0 ? 'Nobody is left asleep aboard.' : n === 1 ? 'One is still asleep aboard.' : `${n} are still asleep aboard.`}`
  } },
  turn: { title: 'Turn', text: 'A turn is a month. Twelve make a year and every three the season turns.', state: s => `Turn ${s.turn} of ${s.settings.turns}, year ${year(s.turn)}, ${SEASON_NAMES[season(s.turn)]}.` },
  queue: { title: 'The queue', text: 'The queue is everything that needs a decision this turn, ranked. Losses first, then what the Company wants, then what is stuck, then what is idle, then chances.', state: s => `Pace is ${s.settings.pace}.` },
  fold: { title: 'The fold', text: 'When more needs attention than fits, the rest folds beneath. Losses and Company matters never fold.' },
  charter: { title: 'The charter', text: 'The charter is the Company paper that financed your crossing. It sets the charge on everything you send home, and it is what you will one day tear up.', state: s => `The charge is ${Math.round(s.company.charge * 100)} per cent.` },
  company: { title: 'The Company', text: 'The Company sent you, buys what you consign, and sells what you cannot make. It also sends demands, and a recall fleet when you declare.', state: s => `Fleet strength ${Math.round(s.company.fleetStrength)}. ${s.company.embargoed.length ? 'Embargoed: ' + s.company.embargoed.join(', ') + '.' : 'No embargoes.'}` },
  charge: { title: 'The charge', text: 'The Company keeps a share of every consignment. Each demand you accept raises it.', state: s => `${Math.round(s.company.charge * 100)} per cent.` },
  consign: { title: 'Consign', text: 'Consigning sends goods to the Company market in lots of twenty-five. Each lot moves the price, so a dump walks it down while you watch.', state: s => `Payment arrives ${C.market.crossingTurns[s.settings.crossing]} turns after the ship leaves.` },
  word: { title: 'Word', text: 'Word is reputation at home. Consigning earns it, and when enough has gathered a colonist takes passage to join you.', state: s => `${fmt(s.charters[0].word)} Word held; next passage needs ${passageCost(s)}.` },
  passage: { title: 'Passage', text: 'A passage brings one colonist across. Each costs more Word than the last; gold can buy one outright.', state: s => `${s.charters[0].passages} passages so far.` },
  landing: { title: 'The Landing', text: 'Your first settlement, where the lander beached. Freight landers come down offshore of any coastal settlement you own; inland settlements haul to one, or build a consignment office.', state: s => s.settlements.find(x => x.owner === 0) ? `${s.settlements.find(x => x.owner === 0)!.name}.` : 'Not yet ashore.' },
  settlement: { title: 'Settlement', text: 'A settlement works the nine tiles around it and the buildings within. Every colonist in it has one job.', state: s => `${s.settlements.filter(x => x.owner === 0).length} of yours.` },
  colonist: { title: 'Colonist', text: `A person. Each works one tile or one building, or stands idle, and each eats ${C.labour.eats === 1 ? 'one' : 'two'} food a turn.`, state: s => `${s.settlements.filter(x => x.owner === 0).reduce((a, st) => a + population(st), 0)} across your settlements.` },
  debtor: { title: 'Debtor', text: 'A colonist working off the passage the Company paid. A debtor makes two less in a building than somebody free. A school raises them.', state: s => `${countStanding(s, 'debtor')} at present.` },
  contracted: { title: 'Contracted', text: 'A colonist under contract. They make one less in a building than somebody free. A school raises them.', state: s => `${countStanding(s, 'contracted')} at present.` },
  free: { title: 'Free', text: 'A colonist free of obligation, working at full output and able to learn a trade.', state: s => `${countStanding(s, 'free')} at present.` },
  master: { title: 'Master', text: 'A colonist who has mastered a trade, doubling output at it. Only masters can teach masters.', state: s => `${countStanding(s, 'master')} at present.` },
  school: { title: 'School', text: 'Schooling raises a colonist one standing. Tier one takes a long time, tier three much less.' },
  frame: { title: 'Frame', text: 'Frame is timber the carpenter has worked, counted toward the building under way. It is never traded.' },
  tier: { title: 'Tier', text: 'Each building line has three tiers. Each tier multiplies what its two workers can make.' },
  workers: { title: 'Workers', text: 'Two colonists fit in any building. Their standing sets their output, and the tier multiplies it.' },
  standingOrders: { title: 'Standing orders', text: 'Four rules a settlement follows by itself: what it is for, what to do with surplus, what to do with growth, and what to build. They never fight you. A unit has orders too: a haul circuit or a patrol, planned by tapping the map.' },
  purpose: { title: 'Purpose', text: 'What a settlement is for. New arrivals take jobs that serve it, after feeding themselves.' },
  surplus: { title: 'Surplus rule', text: 'What a settlement does with stock above a threshold: consign, hold, ship to another settlement, or offer to a predecessor people. Tap a good in the strip to give that good a rule of its own.' },
  growth: { title: 'Growth rule', text: 'What happens when food banks a new colonist: keep them, or send them to another settlement.' },
  grievance: { title: 'Grievance', text: 'Grievance is the settled anger at the Company, gathered at the meeting house and spread by the press. It buys signatories and, at sixty per cent resolve across your settlements, a declaration.', state: s => `${Math.round(s.charters[0].grievance)} unspent, ${Math.round(s.charters[0].grievanceTotal)} gathered in all.` },
  resolve: { title: 'Resolve', text: 'How settled a settlement is against the Company, from the grievance gathered per head. Above half it works harder; left unresolved it works worse.' },
  signatory: { title: 'Signatory', text: 'Twelve people of standing who will put their name to your cause for grievance. Each brings something real, and the first is the consignment office.', state: s => `${s.charters[0].signatories.length} of twelve.` },
  declaration: { title: 'The declaration', text: 'Tearing up the charter. The Company then sends a recall fleet, and the game is won when the fleet is spent.', state: s => s.declaration?.declared ? 'Declared.' : 'Not yet.' },
  fleet: { title: 'The recall fleet', text: 'The fleet the Company will send when you declare. It grows with every grievance you gather, so you know its size before you choose.', state: s => `Strength ${Math.round(s.company.fleetStrength)}.` },
  demand: { title: 'Demand', text: `The Company asks for a rise in the charge, and its assessor brings it. Accept and it rises; refuse and the Company embargoes a good, which gathers grievance. Or counter it: pay part in goods, ${C.company.goods.worth} gold's worth at the Company's price for half the rise, or buy time, ${C.company.time.turns} turns for ${C.company.time.gold} gold. Silence is acceptance.` },
  embargo: { title: 'Embargo', text: 'The Company will not buy an embargoed good. Three signatories lift the embargoes and block the next two.' },
  predecessor: { title: 'Predecessor people', text: 'The people of the first ship, here for generations before you under a worse charter. They call themselves the Crew. They buy manufactured goods in kind, teach the four crops, and each settlement has a speaker who remembers how you deal with it.', state: s => `${s.predecessors.length} settlements on the map.` },
  crew: { title: 'The Crew', text: 'What the people of the first ship call themselves, generations on: the crew of the ship that came before yours. Each of their settlements has a speaker, and its own view of you.', state: s => `${s.predecessors.length} settlements on the map.` },
  hoard: { title: 'Hoard', text: `The cores and attar a settlement of the Crew never shipped to the Company. A raid carries off half of what is left; a settlement that joins you, or is taken, brings the rest. The Company pays a bounty of ${C.crew.bounty} gold on every core taken from them.` },
  warden: { title: 'Wardens', text: `The Crew's own defenders: one to a settlement, and more as its alarm rises. A raid or a taking meets them first. A settlement that trusts you will post one with your people, paid in its crop. A settlement that joined you sends its wardens to stand with you the day you declare: yours to move, of militia strength, attack three and defence three. Beaten, a warden goes home.` },
  mountedWarden: { title: 'Mounted warden', text: `A warden of the Crew on horseback, sent by a settlement that joined you the day you declare. An outrider's strength: attack five, defence five, three moves. Beaten, they lose the horse and fight on on foot.` },
  // the Company and the declaration (build brief "diplomacy and conquest", section 10)
  assessor: { title: 'The assessor', text: `The Company's man for this coast, met at its first demand. He brings every demand after it, takes its cut of what you conquer, and pays its bounty on the Crew's cores. A demand can be countered: he takes ${C.company.goods.worth} gold's worth of goods from your stores for half the rise, or gives you ${C.company.time.turns} turns more for ${C.company.time.gold} gold, once a demand.` },
  pledge: { title: 'Pledge', text: `A charter's promise of ships against the Company, agreed at the table. It is kept the day you declare: the first pledge kept stops ${Math.round(C.company.pledge.share * 100)} per cent of the recall fleet from ever sailing, and each one after it half as much as the one before. Where nobody has pledged, a charter at peace with you may still come as the war goes on.` },
  tribute: { title: 'Tribute', text: `Demanded of a Crew settlement with an armed unit beside it: its crop and ${C.crew.tribute.cores} cores a turn, for as long as it is afraid of you. It is a declaration against that settlement, and every Crew settlement hears.` },
  bounty: { title: 'Bounty', text: `What the Company pays for every core taken from the Crew: ${C.crew.bounty} gold, at once. For ${C.crew.bountyTurns} turns after one is paid, your own people's grievance gathers at three quarters: it is hard to resent the Company while doing its work.` },
  ultimatum: { title: 'Ultimatum', text: `Where a broken agreement would take a charter to war, it sends an ultimatum first: a price in gold and ${C.diplomacy.ultimatum.deadline} turns to answer. Pay, and it stops short of war. Refuse or say nothing, and the war begins.` },
  agent: { title: 'Agent', text: 'A colonist stationed with a predecessor people. Better terms, slower alarm, and a say in who they trade with.' },
  // war and conquest (build brief "diplomacy and conquest", section 8)
  siege: { title: 'Siege', text: `A settlement is besieged while ${C.war.siege.units === 2 ? 'two' : C.war.siege.units} armed units of an enemy stand beside it, or one and a flagged armed ship on the water there. Its hold runs down each turn, ${C.war.siege.base} turns in the open and ${C.war.siege.perTier} more for each tier of works, and then it asks for terms. It can be stormed at any time: hold on it to see the odds.`, state: s => { const n = s.settlements.filter(st => st.hold !== undefined && st.hold < 1).length; return n ? `${n === 1 ? 'One settlement is' : `${n} settlements are`} losing or regaining its hold now.` : 'Nothing is besieged now.' } },
  besieged: { title: 'Besieged', text: `A settlement is besieged while ${C.war.siege.units === 2 ? 'two' : C.war.siege.units} armed units of an enemy stand beside it, or one and a flagged armed ship on the water there. Its hold runs down each turn, ${C.war.siege.base} turns in the open and ${C.war.siege.perTier} more for each tier of works, and then it asks for terms. Drive one of them off and the hold comes back.` },
  gates: { title: 'Open gates', text: `Once you have declared, a kept settlement whose people are still bitter, with no armed unit inside, opens its gates to the first wave of the Company's that lands within ${C.company.gates.reach} tiles. The Company takes it without a fight and gives it back to the charter it was taken from. A garrison of one keeps the gates shut.` },
  bitter: { title: 'Bitter', text: `The people of a settlement kept after it fell did not choose you. For ${C.war.fall.bitterTurns} turns they make half what they would and need an armed unit standing in the settlement. ${C.war.fall.riseAfter} turns without one and it rises, and is its old charter's again.`, state: s => { const n = s.settlements.filter(st => st.owner === 0 && st.bitter && st.bitter.until > s.turn).length; return n ? `${n === 1 ? 'One of your settlements is' : `${n} of your settlements are`} bitter.` : 'None of your settlements is bitter.' } },
  truce: { title: 'Truce', text: `A truce ends a war. Neither side attacks the other for ${C.diplomacy.table.turns.truce} turns, and each remembers it kept. What was held for the peace goes back unless the terms hand it over.` },
  alarm: { title: 'Alarm', text: 'How far a predecessor people have been pushed. Taking their ground raises it; an agent slows it.' },
  rival: { title: 'Rival charter', text: 'Three other charters landed on the same coast. They sell into the same market, and each remembers how you deal with it. Who you know, in the menu, says where you stand with each and why.', state: s => s.charters.slice(1).map(c => `${c.name}: ${c.relation}`).join('. ') + '.' },
  militia: { title: 'Militia', text: 'A colonist with fifteen arms. Attack three, defence three, one move. Beaten, they lose the arms and are a colonist again.' },
  outrider: { title: 'Outrider', text: 'A militia with ten horses. Attack five, defence five, three moves. Beaten, they lose the horses and are militia.' },
  battery: { title: 'Battery', text: 'Thirty arms on wheels. Strong against settlements, weak in the open. Damaged, it stays damaged.' },
  improver: { title: 'Improver', text: 'A colonist with ten tooling. Roads, clearing, ploughing. Signatory four doubles the pace.' },
  hauler: { title: 'Hauler', text: 'Four horses and a wagon. Carries a hundred and twenty between settlements, two moves, needs a road or open ground.' },
  quality: { title: 'Quality', text: 'Raw, hardened, sworn. Each step adds two to attack and defence. Fighting hardens; signatory eight swears militia in.' },
  works: { title: 'Works', text: 'Palisade, redoubt, bastion. Each multiplies the defence of the garrison, caps its size, and adds battery slots.' },
  hull: { title: 'Hull', text: 'A ship built at a wharf. Lighter, trader, raider, cutter. Speed decides who can catch whom.' },
  storage: { title: 'Storage', text: 'Each good spoils above the cap, except food. A storehouse raises the cap.' },
  spoilage: { title: 'Spoilage', text: 'Goods above the storage cap are lost at the end of the turn. Consign or haul first.' },
  imported: { title: 'Imported machine', text: 'A tier-three machine bought from across the sea for gold. It eats an instrument a turn and fails with age; starved, it works as tier two.' },
  dispatch: { title: 'The dispatch', text: 'What happened last turn, and why. Tap an entry for the cause.' },
  intent: { title: 'Objective', text: 'One line at the top saying what you are working toward. You can change it.' },
  season: { title: 'Season', text: 'Four a year, recolouring the map. Nothing else changes with the season.', state: s => SEASON_NAMES[season(s.turn)] + '.' },
  lander: { title: 'The lander', text: `The capsule that brought you down, and your first ship. It sails where boats go, ${C.lander.moves} tiles a turn. Beach it on the shore beside it to found the first settlement; it is consumed doing it, and the slower boat it carried stays on the water.` },
  fog: { title: 'Fog', text: 'Ground is hidden until one of your units or settlements has seen it, and then stays known. Other charters are seen only within your sight. The recall fleet is always seen.' },
  garrison: { title: 'Garrison', text: 'Units inside a settlement. The works multiply their defence; the works also cap how many fit.' },
  blockade: { title: 'Blockade', text: 'A hostile armed ship on the water beside a settlement stops its passages and consignments until it is driven off or leaves.' },
  difficulty: { title: 'The charter terms', text: 'Generous, standard, hard, punitive. They set the starting party, the charge and the fleet. They can be eased any time, never tightened.', state: s => `${s.settings.difficulty}.` },
}

for (const [g, [title, text]] of Object.entries(GOODS) as [GoodId, [string, string]][]) {
  TERMS[g] = {
    title, text,
    state: s => {
      const traded = C.market.goods[g].traded
      const held = s.settlements.filter(x => x.owner === 0).reduce((a, st) => a + st.stock[g], 0)
      return `${held} held. ${traded ? `Sells at ${sellPrice(s, g)}, buys at ${buyPrice(s, g)}.` : 'Not traded with the Company.'}`
    },
  }
}

// gold is the purse before it is anything dug up: the figure at the top opens this, and so does the word
// wherever it is written. It opened the good's own entry, "Dug from seams that run out. 0 held", beside
// forty coins (a tester, 24 December 2026)
TERMS.gold = {
  title: 'Gold',
  text: 'What you have to spend. The Company pays gold for what you send it, and gold buys passages for settlers, tooling and machines. Some ground has a seam of it to dig, until the seam runs out.',
  state: s => {
    const due = Math.round(s.company.payments.reduce((n, p) => n + p.gold, 0))
    return `${fmt(s.charters[0].gold)} gold${due > 0 ? `, and ${fmt(due)} on its way for cargo already sent` : ''}.`
  },
}

function countStanding(s: GameState, st: string): number {
  let n = 0
  for (const x of s.settlements) if (x.owner === 0) for (const c of x.colonists) if (c.standing === st) n++
  for (const u of s.units) if (u.owner === 0 && u.colonist && u.colonist.standing === st) n++
  return n
}

export function term(key: string): Term | null { return TERMS[key] ?? null }
