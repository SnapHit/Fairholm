# Tuning: symptom to constant

The lookup table for a tuning pass. Each entry is: the symptom you would observe while playing, the
likely cause, the constant to change, which direction, and what else that constant touches. All
constants are in `src/sim/constants.ts` under `C` unless a file is named; a few values that should be
in `C` are still literals in code and are called out as such.

Change one load-bearing constant at a time and play at least forty turns before the next. The last
section says which ones are load-bearing.

---

## The game feels too fast or too slow

The reachability tables in `DECISIONS.md` 158 are the reference: three machine policies
(`src/sim/policy.ts`) play whole games and `tests/pace.test.ts` prints where each milestone fell.
Run it after any change in this section, before and after, and read the table rather than guessing.
`PACE_SIZES=small PACE_POLICIES=competent PACE_SEEDS=3 npx vitest run tests/pace.test.ts` is one
map in a few seconds.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The turn count runs out with the story half told | Too few turns for the rates | `C.session.sizes[size].turns` | Raise | Nothing else; the fleet and drift are per turn, so a longer game faces a bigger fleet and dearer tooling |
| The declaration comes at the right time on one size and not another | The per-size pace factor | `C.session.pace[size]` | Raise for later, lower for sooner, that size only | The fleet's growth with grievance on that size, which is divided by the same factor |
| Generous and punitive reach the declaration on the same turn | Terms do not touch resolve | `C.difficulty.*.resolveNeed` | Spread them | Nothing else |
| Nothing changes for twenty turns at a time | Growth and Word too slow (see the next two sections) | `C.labour.granaryThreshold` | Lower | Births per turn, therefore resolve denominators, food demand, and the size gates at 5 and 9 |
| Everything happens at once in the first fifty turns | Unlock backstops too early | `C.onboarding.unlockBackstop.*` | Raise | Which cards appear when; nothing mechanical |
| Payments feel disconnected from the sale | Crossing lag | `C.market.crossingTurns[crossing]` | Lower | Word arrives with the gold, so immigration lags by the same amount |
| A busy turn takes more than a minute | Too many cards | `C.queue.paces.normal` | Lower | Only what is shown; the fold keeps the rest |

## The first forty turns lead badly

The opening (`DECISIONS.md` 289 to 299). All in `C.guide` unless named. Run
`npx vite-node scripts/first-forty.ts` before and after: it plays a hundred worlds three ways and
prints the table the build's gates are read from, and `tests/guide.test.ts` holds the phase 1 rows
over twenty worlds.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The ring sails past a good shore, or settles for a thin one | What counts as a good first home | `home.forest`, `home.food` | Raise to be choosier | How many moves the voyage takes; with none in reach the ring goes to the nearest land |
| The flag beside the lander is on the wrong shore | How the shores there are ranked | `home.perForest`, `home.freshWater`, `home.noForest` | Raise what should win | Only which shore is flagged |
| The first building takes too long | Too few hands in the shop at the start | `firstCarpenters` | Raise (two is the most a shop holds) | Fewer on a crop, so the first cargo is later |
| The first cargo takes too long | One hold is too much for one or two growers | `cargo` | Lower | Less gold and Word from it, so the first newcomer is later |
| The settlement screen is asked for too soon or too late | When the goal opens | `lookAfter` | Move it | At 5 or less it is a fourth kind of card by turn 5, which the gate forbids |
| The orange button stops leading too early, or never stops | How many goals are the opening | `openingRungs` | Nine ends it with the second settlement | While it leads, turns do not run on by themselves |
| A neighbour interrupts the first turns | How long a first meeting waits | `meetingWaits` | Raise | Nothing once the first building is chosen |
| A card staffs a workshop that is idle again in a few turns | How long its input must last | `adviceTurns` | Raise | Fewer one tap fixes offered; the card says nobody is spare instead |
| A step's words are cut on the button | Too long for one tap | `buttonChars` | Lower | The button opens the card instead of doing it |
| The second settlement is asked for before the first can spare anyone | It opens when the first building stands | `secondBy`, `C.founding.fromPeople` | Raise | The hand over comes later |

## The ship's year is too quick, too slow, or too generous

Everything here is in `C.ship` and `C.people` (`DECISIONS.md` 312 to 321). Run
`npx vite-node scripts/first-forty.ts` before and after, and the pace table for anything that brings
people sooner: twenty five people must not come before a quarter of the game.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The sleepers are all down before the ship is half gone, or the last is always lost | The cradle's pace | `ship.thaw`, `ship.firstWake` | Three turns and one put four down at 2, 5, 8 and 11 of twelve | With `stays`, how many can come at all |
| A place is crowded in the first year | Sleepers and starting people past the threshold | `ship.sleepers`, `C.difficulty.*.unresolvedThreshold` | Fewer sleepers | Generous is five and four against eight, which the second settlement brings back to eight |
| Twenty five people come too soon | Wakings too cheap | `ship.sleepers`; a waking counts as a passage for Word | Fewer | The pace table's pop25, whose floor is a quarter of the game |
| The first cargo's price does not fall, or falls to the floor | How hard a hold presses | `ship.holdWeight`, `C.market.goods.food.volumeToShift` | Two shows a fall on ten food or a lot of flax | How long the price takes to mend after the ship goes |
| The ship is sent timber the build wanted | Too little kept back | `ship.keepTimberTurns`, `ship.keepFood` | Raise | Fewer worlds with a cargo by turn 3 |
| The hold asks every turn | Its rest | `ship.rest`, `ship.cargo` | Raise | Gold in the first year |
| The first building is on top of the first arrival | The lander's decking | `ship.landerFrame` | Twelve puts it at turn 5 | At twenty it is turn 2 |
| A trade decides too much | Its bonus | `people.tradeBonus`, `people.tradeWeights` | One; a debtor joiner makes two frame where a debtor makes one | Every yield in the game a little |
| The second settlement comes on top of the sleepers | When it is asked for | `C.guide.secondAfter` | Seven | The hand over, which follows it |
| The goal says different ground and the mark is next door | How much different ground counts | `C.autopilot.differentBonus`, `differentYield` | Raise | How far the first walk is |

## The second settlement drags, or leans on the first too hard

One settlement making frame for another, and how fast people walk (`DECISIONS.md` 336 to 339). Run
`npx vite-node scripts/first-forty.ts` before and after. Its rows "turns of the first 41 with nothing
new" and "longest wait for something new" are the gate, and both sit on it.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The Landing never finishes anything of its own | Outposts ask it for frame too readily | `C.orders.frameSooner` | Raise | An outpost's first building comes later |
| An outpost is told to spend one pair of hands for thirty turns | The first settlement is offered too late, or not at all | `C.orders.frameSooner`, `frameWithin` | Lower the first, raise the second | The same |
| The dispatch fills with little loads of frame | How much is carried at once | `C.orders.frameLot` | Raise | The last of it comes a turn or two later |
| Money comes in dribbles, or stops once the ship has gone | How much a standing order sends and keeps | `C.market.standingLot`, `defaultSurplusThreshold` | Together | Prices, which small sales press as large ones do |
| The map feels small, or walking drags | How far people go on foot | `C.military.units.colonist.moves` | One was too slow for both testers | When the second settlement comes; a trader meets the Crew sooner than a taker does |
| A building left alone comes back too soon, or is forgotten | How long a stalled one stays quiet | `C.problems.leftFor` | Move it | Nothing else |

## The second year stops asking, or asks too much

What comes after the opening (`DECISIONS.md` 349 to 357). Run `npx vite-node scripts/first-forty.ts` before
and after: "turn of the last new goal" and the two rows of turns with nothing new are what these move.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The orange button nags for something the player has decided against | How long the goal has it | `C.guide.aimAsks` | Lower; at nought it is always End turn past the opening | The goal's card stays in the queue |
| The line at the top stands still | How long a goal let stand is kept | `C.guide.aimPatience` | Lower | Below about five a goal goes before its moment has come |
| The goal's card is under chores, or over what is stuck | Its place | `C.guide.aimRank` | Between the gaps in `C.queue.typeWeight` | What the bar leads with |
| A better building is asked for years before it can be had, or never | How near its frame must be | `C.guide.betterWithin` | Move it | What the second year's gold is for |
| The first name is far off, or comes with nobody trying | What it costs | `C.grievance.signatoryFirst` | 120 is about forty turns of one pair of hands | When the consignment office comes. The rest cost what they did |
| Nobody comes out for gold, or the purse is always empty | How long the next fare waits | `C.ship.passageRest` | At eight, two more of the first forty turns had nothing new in them | Pace: it is people |
| A place that is fed by another starves, or is sent carts of one | How much goes, how far ahead | `C.orders.foodAhead`, `foodLot`, `foodKeeps` | Raise the first for longer roads | How fast the feeder grows |
| Cards move somebody the player put where they are | How strongly they are kept | `C.problems.placedKeeps`, `placedFor`, `tradeKeeps` | Raise | Too high and a card has nobody to offer |
| The ring ignores a field the player marked | What the mark is worth | `C.guide.markedBonus` | Raise | Only grounds beside a marked place |

## The old places are not worth the walk, or too good to pass

The finds (`DECISIONS.md` 323 to 333). All in `C.finds`. Nothing here has been played at a
table, and the machine players pass every find by, so the pace table says nothing about them. Run
`npx vite-node scripts/first-forty.ts` before and after anything under `shore` or `near`: its rows
"something found within 6 turns of the boat going exploring" and "first old place reached" are the
gate.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The boat takes too long to come on the first one | The turn of its course it is laid for | `shore.firstTurns` | Put earlier turns first | Earlier than the fourth it is a card in the first five turns, beside the first building |
| The first find comes before the settlement has had its turns | The same | `shore.firstTurns` | Put later turns first | Past the fifth the gate of six turns is missed |
| Nothing is found after the first for a long while | The others are kept out of the boat's sight too long | `shore.laterFrom` | Lower | Two finds in the boat's first turns |
| The country feels empty, or littered | How many are laid | `count` | Move it | Past ten, more kinds are met a second time, with the shorter text |
| Nobody ever walks to the near ones | Too far for a look | `near.max` | Lower, not below `clear` | They may be seen from the settlement at once below three |
| Explorers wander off after things | How far they turn aside | `lookRange` | Lower | At nought they only stop at what they pass |
| Everybody takes the landing's timbers | Twelve frame is four turns of the shop on turn 5 | `landing.frame` | Lower | The first building's turn, which phase 2 tunes |
| Nobody takes the timbers | The Crew's memory of it outweighs them | `landing.taken`, `remembered` | Toward nought, or shorter | Two points with a marker and a plain answer is trusting from the first meeting |
| Nobody strips the wreck | Three turns without the boat is dear | `wreck.strip.turns`, `.metal`, `.tooling` | Fewer turns or more goods | Tooling this early buys a second tier sooner |
| Everybody reports the wreck | Fifty gold is most of a passage | `wreck.report.gold` | Lower | The first newcomer comes sooner with it |
| Everybody takes the walker in | A free settler outweighs Harrow | `camp.taken` | Further below nought | At minus three Harrow is tense by itself; lower risks war with crowding |
| Everybody goes into the adit | The odds are too kind, or the fall too light | `adit.fallInTen`, `adit.laidUp` | Raise | A boat laid up explores nothing |
| The field is always gathered | Twelve Bloom now beats ground nobody works | `bloomfield.bloom` | Lower | The price of Bloom, a little |
| A find's card will not go away, or goes too soon | It is an opportunity like any other | `C.queue.opportunityReturns` | Shared with every opportunity | Every other card of that type |

## A rival turns on you too soon, or never; a gift buys too much

Diplomacy, phase 1 (`DECISIONS.md` 208 to 215). All in `C.diplomacy`. A party's sheet shows every
line of its ledger with its weight, so read the sheet before touching a number.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| A neighbour is tense before the second settlement is up | Crowding wears too fast | `wear.crowding` | Lower | The rival column of the pace table; Harrow feels it double |
| Crowding never matters | The cap rounds below tense | `wear.crowdingMost` | Raise, with care | At 4, crowding alone brings Harrow to war (doubled, -8) |
| Selling one good makes an enemy of Vane and Marlow in a season | Undercutting wears too fast | `wear.undercut` | Lower | Only the rival that lives by the good |
| Harrow goes to war over ground and prices with no raid | The two caps reach its war mark | `wear.undercutMost` | Lower to 1 | Vane and Marlow then never turn tense from prices alone |
| A rival forgives the moment a settlement is gone | Mending too fast | `wear.mend` | Lower | How long tense lasts after the cause ends |
| Wars come from nowhere | The war mark is too near tense | `rival.warAt` | Lower (more negative) | The warning card; the gift that holds a rival back |
| A turn of warning is not enough to answer | Warning too short | `rival.warningTurns` | Raise | Phase 2 gives two with an agent |
| Standing is bought, not earned | Gifts too cheap or too large | `gift.per`, `gift.most` | Raise `per`, lower `most` | The warning card's gift |
| Nobody bothers with gifts | Too dear, or forgotten too soon | `gift.per`, `gift.turns` | Lower `per`, raise `turns` | `turns` is also the halving's memory |
| A broken line is shrugged off | Too light | `agreement.brokenWeight`, `goodFaith.broken` | More negative | With Harrow it is doubled: -8 is war |
| The Crew turn hostile over one field | Ground weighs too much | `crewGround.tilesPerPoint` | Raise | Nothing mechanical until phase 4 |
| The whole story is heard in ten turns | Trust comes too easily | `crew.trustingAt` | Raise | When a settlement tells its part unasked |

## A deal is too easy or impossible; the rivals write too often, or never

Diplomacy, phase 2 (`DECISIONS.md` 220 to 228). `C.diplomacy.table`, `C.diplomacy.word`,
`C.diplomacy.between`, and `C.autopilot.diplomacy` for the machines. The table shows what a deal is
worth to them term by term and the factor they want over it, so read the table before touching a
number. Nothing here has been tuned at the table.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Everyone says yes to an even deal | The factor is too low | `table.factor.base` | Raise | What every offer of theirs pays; the gold a tip asks |
| Standing hardly changes what they take | Too little a point | `table.factor.perStanding` | Raise | At 0.03 the whole meter is 0.6 of the factor |
| A friend gives things away | The floor is too low | `table.factor.least` | Raise | Only parties at +8 and better |
| A line costs nothing with Harrow | Worth three times its cost | `table.worth.lineHarrow` | Lower toward `line` | Harrow then signs fewer lines with the other rivals too |
| Passage and a recall are free standing | Too cheap to give | `agreement.inForceMost` | Lower | Every party's ceiling from agreements, now +4 |
| Good faith is +10 by the middle of a game | Kept agreements count too often | `goodFaith.keptEvery` | Raise | Half of it is a line on every ledger |
| A pledge is bought by everyone | Too cheap | `table.worth.pledge` | Raise | The offer they make of one after a third of the game |
| Standing purchases never beat the Company | The premium is too low | `word.purchasePremium` | Raise | Only what they offer; the table lets a player ask more |
| A missed delivery is war before it is noticed | Too few turns | `table.missedCard`, `table.missedBreak` | Raise both | With Vane and Marlow a break is doubled: -8 |
| A card from a rival every few turns | Offers too often | `word.offerEvery`, `word.offerAfterNo` | Raise | The queue test counts them (`tests/table.test.ts`) |
| The same demand again and again | Too soon | `word.demandAgain` | Raise | Undercutting and crowding both |
| A demand to pull back guts a settlement | Too many tiles | `word.pullBackMost` | Lower | |
| Three turns is not long enough to answer | Deadline | `word.deadline` | Raise | Every kind of word; the cards say the number |
| The rivals are always at war with each other | Their views fall too fast | `between.raiding`, `between.bigger` | Lower | How often one asks the player to join a war |
| The rivals never fight | The mark is too far | `between.warAt` | Raise toward 0 | |
| The others band together too readily | The trigger is too low | `between.coalition.taken`, `.share` | Raise | Phase 3, where captures become common |
| An agent is not worth a colonist | Too little off the factor | `table.factor.agent` | Raise | |
| Soldiers passing through start a war | Trespass wears too fast | `table.trespass.rate`, `.most` | Lower | Harrow weighs it double |
| The machines meet nobody | They look too late or too briefly | `autopilot.diplomacy.scoutSettlements`, `scoutFor` | Lower, raise | The pace table's second settlement, if the scout leaves before it |

## A war is over too soon, never ends, or costs nothing

Diplomacy, phase 3 (`DECISIONS.md` 229 to 235). `C.war`, and `C.autopilot.conquest` for the machines.
A party's sheet shows the war meter with the last things that moved it, and the table shows what a
truce is worth to them, so read those before touching a number. Nothing here has been tuned at the
table.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| One settlement and they give in | The peace mark is too near | `war.meter.peaceAt` | Raise | A settlement held is 3 of it; an aim met ends it whatever the meter |
| A war cannot be won without taking everything | The mark is too far, or fights count too little | `war.meter.peaceAt`, `war.meter.fight` | Lower, raise | The truce they offer at the same mark the other way |
| A siege is over before anyone can answer it | Too few turns | `war.siege.base` | Raise | The player's own settlements hold longer too |
| Works make a siege pointless | Too much a tier | `war.siege.perTier` | Lower | Tier 3 is ten turns |
| Sieges are never worth two units | Storming is too easy | `military.units.militia.defence` (the people's resistance) | Raise, with care | Every fight in the game |
| Keeping a settlement is always right | Bitterness is too light | `war.fall.bitterOutput`, `war.fall.bitterTurns` | Lower, raise | A settlement signed for at the peace is bitter too |
| Kept settlements rise before a unit can reach them | Too few turns | `war.fall.riseAfter` | Raise | The card counts the same number |
| Letting them go is never worth it | Too little thanks | `war.fall.freed`, `war.fall.freedTurns` | Raise | Every party met, the one conquered too |
| Two conquests and everyone is at war with you | Heard too loudly | `war.fall.heard` | Toward 0 | With the pact against you (`between.coalition`) |
| Nobody minds conquest | Heard too softly | `war.fall.heard`, `war.fall.heardTurns` | More negative, raise | |
| The Company's cut is not noticed | Too small a share, or the stores too thin | `war.fall.cut`, `war.fall.storePerPerson` | Raise | What a fallen settlement is worth taking |
| Holding for the peace is a free ransom | Handing back is worth too much | `war.occupiedShare` | Raise | What keeping one costs them falls as it rises |
| A rival that declares is bought off for pennies | Its aim is worth too little | `war.rival.payPerPerson` | Raise | What it asks when it wins |
| A rival's war never ends | It wearies too slowly | `war.rival.weary`, `diplomacy.table.wearyEvery` | Lower | 36 is three points at 12 turns each: keep them in step |
| A rival gives up the moment it loses a fight | Its meter turns too soon | `war.rival.turnedAt` | Raise | What a bare truce costs when they began it |
| Peace cards every turn | Asked too often | `war.rival.askEvery` | Raise | |
| A rival throws its soldiers away on a garrison | It storms at poor odds | `war.rival.stormOdds` | Raise | It then sits and besieges more |
| An ally wins the war alone | Adds too much | `war.beside.perTurn`, `war.beside.most` | Lower | What a joint war is worth at the table |
| The machines never go to war | The window or the reach is too narrow | `autopilot.conquest.until`, `.reach`, `.base` | Raise, raise, lower | The pace table: rerun it, with more than one seed |
| The machines lose outposts in their wars | They declare too far from a base | `autopilot.conquest.reach` | Lower | |

## Taking from the Crew pays too much or too little; trading with them does; they join too soon or never

Diplomacy, phase 4 (`DECISIONS.md` 239 to 248). `C.crew`, `C.diplomacy.ultimatum`, and
`C.autopilot.crew` for the two machine players. The brief allows four knobs for section 9's test:
the hoard, the bounty, the trade premium and the joining conditions. Rerun
`npx vitest run tests/crew.test.ts -t "take or trade"` after touching any of them
(`ROADS_SEEDS=roads1,roads2,roads3,roads4,roads5,roads6` for six worlds, `ROADS_SIZES=small` for
one size) and read its table: the taker should lead at a fifth and the trader from half.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| A raid is not worth the trip | Hoard, bounty | `C.crew.hoard`, `C.crew.bounty` | Raise | The bounty also quiets grievance for `bountyTurns`; a joined settlement brings the whole hoard |
| Raiding pays all game | A raid's share; how soon they regroup | `C.crew.raid.share`, `C.crew.wardens.regroup` | Lower the first, raise the second | |
| Every raid wins | Wardens too few or too weak | `C.crew.wardens.base`, `perAlarm`, `mountedAt`, `beside`; `C.crew.raid.works` | Raise | Taking fights each of them |
| Taking everything costs nothing | What the others remember | `C.crew.heard.weight`, `turns`, `alarm`, `struck` | Make more negative, lengthen | Two blows is hostile with all at -3; at -2 it takes three |
| Riders ruin a young colony | How often and how far | `C.crew.outlying.every`, `reach`, `season` | Raise, lower, lower | A settlement hostile by crowding rides too |
| Tribute is free gold | What they pay; how fast the fear fades | `C.crew.tribute.cores`, `fade`, `within` | Lower, raise, lower | `yieldAt` is the odds at which they pay at all |
| A bounty kills grievance | | `C.crew.bountyGrievance`, `bountyTurns` | Raise toward 1, shorten | The declaration comes later for a raider |
| Trade with them never matters | Premium, the purchase's size | `C.crew.premium.perPoint`, `most`; `C.crew.purchase.gold` | Raise | At 1.8 times the Company's price the trader led by turn 60 |
| They join before the player has built anything | Agent's time | `C.crew.joining.agentShare` | Raise | A share of the game's length, so it holds across sizes |
| They never join | Standing asked | `C.crew.joining.standing`, `alarm`, `quiet` | Lower, raise, shorten | Accepting a Company demand holds every one of them 2 down for 24 turns |
| Joining is too large a prize | People, masters | `C.crew.joining.peoplePer`, `masters` | Raise the first, lower the second | `C.crew.pop` sets how many there are to come |
| The Company's due is ignored | | `C.crew.joining.gold`, `charge` | Raise | |
| A guide shows too much | | `C.crew.guide.sites`, `radius`, `reach`, `gold` | Lower | |
| A warden makes a settlement untakeable | | `C.crew.protection.resist`, `turns`, `unpaid` | Lower | |
| An ultimatum is always paid, or never | The price | `C.war.rival.payPerPerson`, `payMost`, shared with a war's price | | `deadline` is the six turns; `above` how far a break made good holds them over the mark; `lineTurns` how long the tiles are left |
| The machine raider never rides, or rides at bad odds | | `C.autopilot.crew.after`, `gold`, `odds`, `gift` | | Only the `taker` and `trader` stances read these; the pace table does not |

## A demand is too easy to turn aside; the declaration pays out too much or too little

Diplomacy, phase 5 (`DECISIONS.md` 251 to 263). `C.company`, and `C.autopilot.company` for the
machine players. Rerun `tests/pace.test.ts` after touching any of them: the machines use both
counter-offers, and a pledge shows in the fleet column.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Nobody ever plainly accepts a demand | Goods buy too much off | `C.company.goods.worth`, `share` | Raise the first, lower the second | The machines pay in goods until `autopilot.company.goodsUntil` of the game |
| The assessor takes what the colony needs | | `C.company.keeps` | Add the good | He takes the demand's own good first |
| Time is always bought | Too cheap, too long | `C.company.time.gold`, `turns` | Raise, lower | Once a demand; allow more and the charge never rises |
| A pledge decides the war | Its share of the fleet | `C.company.pledge.share`, `halving` | Lower | The table prices a pledge at `C.diplomacy.table.worth.pledge`; the fallback's four tenths is a literal in `fleet.ts` |
| Joined wardens do not matter | One a settlement | `C.crew.wardens.base`, or what `crewJoins` records | Raise | It is also what a raid meets |
| Gates never open, or always do | Reach; how soon a kept settlement rises anyway | `C.company.gates.reach`, `C.war.fall.riseAfter` | | A longer `riseAfter` widens the window |

## The voyage is too long, too short, or lands on someone else

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Land is in sight from the splashdown, or on the first tile of the first move | Splashdown too near | `C.lander.splashdown.near` | Raise | Keep it at the sight and two or more; the generator's nothing in sight rule reads the sight |
| Two moves toward land and still nothing | Splashdown too far for the speed and sight | `C.lander.splashdown.far` | Lower | Keep it at the moves and the sight less one or less; validation refuses worlds that fail it |
| The coast is reached before any ground has been compared | Lander too fast | `C.lander.moves` | Lower | The band (both edges follow from it), the autopilot's reach, the rivals' speed, every pin |
| Each move shows too little ground | Sight too short | `C.lander.sight` | Raise | The band's near edge, the nothing in sight rule, what the opening shot shows |
| A move is over before the eye has followed it, or drags | Move drawn too fast or too slow | `MOVE.tileMs` in `src/render/look.ts` | Raise or lower | Every unit's drawn move, not only the lander's |
| A rival comes ashore on the coast the player was heading for | Rival berth too narrow | `C.rivals.playerLanderClearance` | Raise | Small maps run out of sites sooner and fall back to `landingClearance` |
| Small maps often fail to place four charters | Placement too strict | `C.worldgen.rivalSplashdownGive`, `maxAttempts` | Raise | Generation time on a failed seed |
| The recall fleet arrives too suddenly or too slowly | Approach length | `C.military.approachTurns`, `approachMoves` | Raise or lower | Not the lander: the fleet's landers have their own constant |

## Moving a unit feels slow, fiddly, or easy to get wrong

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The ring takes too long to fill before a route appears | Hold too long | `HOLD_MS` in `src/ui/theme.ts` | Lower | Pans that linger start to plot; feel brief section 8 says shorten this before anything else |
| Routes appear when the player meant to pan | Hold too short, or the pan threshold too wide | `HOLD_MS`, `C.feel.holdCancelPx` | Raise, lower | The same trade from the other side |
| A far tile cannot be held without zooming in | Hold floor too high | `C.feel.routeHoldFloor` | Lower | Below about 16 a slow unit's numbered turn ends overlap |
| A tap meant for the map commits the route | The end's hit area too wide at wide zoom | `C.feel.routeEndHitPx` | Lower, not below 22 | Below 22 the end is under the 44 point floor |
| The route is hard to see on light ground | Line or halo too thin | `--route-width`, `--route-halo-width` in `src/ui/theme.ts` | Raise | Nothing else |

## Choosing a unit misses, or the chosen one is hard to see

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| A small figure is hard to hit | Target too small | `TAP_MIN_PX` in `src/ui/theme.ts` | Raise | Every control's floor; next to a building behind it, more of the building chooses the unit |
| A tap on a faint edge of a picture goes through it | Too much of the picture counted as clear | `TAP.solid` in `src/render/look.ts` | Lower | A clear corner over a unit behind starts to hide it |
| The chosen unit is lost on pale ground or in haze | Outline too thin, or its dark band too faint | `SELECTION.outlinePx`, `outlineHaloPx`, `outlineHaloAlpha` | Raise | Thick outlines merge in a stack |
| The ring under a chosen hull is too big or too small | Ring sized from the picture's width | `SELECTION.ringShare`, `ringMin`, `ringMax` | Lower or raise | Every unit's ring |
| The frame loop runs too long after the opening | Steam rises too long | `ARRIVAL.steamSeconds`, `steamFadeSeconds` | Lower | The opening shot is still while the lines read |

## The settlement screen is cramped, slow to open, or hard to read

Settlement screen and layout brief, version 3, and `DECISIONS.md` 164 to 175. Every interface number
here is in `src/ui/theme.ts`; every render number is in `src/render/look.ts`. Rerun
`CHROMIUM=/opt/pw-browsers/chromium node scripts/settlement-view.mjs` after any change and look at
the pictures: its measures print the share of the height each part takes and what the ring costs.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The ring takes too much of a tall phone and the street too little | The ring may grow too wide | `--ring-max` | Lower | The tiles shrink with it; the town takes the height given up |
| On a short phone the body scrolls, or the ring shrinks below comfort | The town's floor is too high | `--lot-art-min` (and with it `--town-min`) | Lower | How small a building can be drawn |
| A mature street needs a lot of sideways scrolling to see, or on a tall phone it floats in empty space | The buildings' largest size | `--lot-art-max` | Lower for the first, raise for the second | How much of each drawing reads; 120 shows about four on a phone, and at 390 by 844 leaves about 120 points of the town's height unused |
| A landscape phone, or a large font, scrolls the screen | The ring's floor is too high | `--ring-min` | Lower, not below about 160 | Below that a tile is under the 44 point tap floor |
| The figures on the ring are hard to see, or crowd the pills | Their share of a tile | `--ring-figure`, `--ring-feet-x`, `--ring-feet-y` | Raise or lower | Keep the feet in the lower part of the tile |
| Opening the settlement screen stutters on a cheap phone | The ring's picture has too many pixels | `RING_PICTURE.dprCap` in `src/render/look.ts` | Lower to 1.5 or 1 | How sharp the ring is |
| The ring's buildings and trees have stepped edges, or the draw is slow | Multisampling | `RING_PICTURE.samples` | 4 or 0 | Measured at about 30 ms of a 115 ms draw at 377 pixels in software |
| The ring looks cut out, or its tiles too small for the box | The soft edge's width | `RING_PICTURE.margin` | Raise or lower | The tiles are 3 of 3 plus twice this, of the box |
| Swiping back to a settlement draws its ring again | Too few pictures kept | `RING_PICTURES_KEPT` | Raise | About two megabytes a picture at the largest |
| A store reads as filling too early or too late | Where the bar warms | `STORE_WARM` | Raise or lower | Only the colour; spoiling is the simulation's capacity |
| An assignment reads as a jump, or as a lag | The settle-in | `SETTLE_MS` | Keep under 200 | Nothing else; it runs once and stops |
| A quiet turn ends before the player has finished looking | The quiet wait | `AUTO_TURN_QUIET_MS` in `src/ui/theme.ts` | Raise | The time left to undo before the turn takes the undo with it |
| Turns running on blur past, or drag | The rest between turns of a run | `AUTO_TURN_PAUSE_MS` | Raise, lower | Nothing else; it waits after the moves are drawn |
| Runs stop too often, or let something slip by | Which standing items always stop a run | `ALWAYS_STOPS` in `src/ui/turns.ts` | Remove, add a group | Nothing else |
| A card offers to move someone who was needed, or none when someone was spare | Who counts as spare | `C.problems.inputTurns`, and the order in `spareFor` in `src/sim/problems.ts` | Raise to move input producers less readily | Every card that moves someone (DECISIONS.md 192) |
| A haul circuit is called empty too soon, or too late | Laps without moving anything | `C.problems.emptyHaulLaps` | Raise, lower | Only the haulEmpty card |
| A starved machine's card buys too few or too many instruments | Turns of running bought | `C.problems.instrumentsTurns` | Lower, raise | Only that card's fix |
| Ships and offers move goods in dribbles, or wait too long | The least surplus moved at once | `C.orders.surplusMinimum` | Lower, raise | Shipping, offering, the shelf's tick for a send, and the orders cards |
| The street reads as a shelf | Too little stagger | `--lot-stagger` | Raise | The ground line stays put; only the drawings lift |
| A worker at a door looks too large or too small for the building | The street's scale | `STREET_SHEET_PX`, `STREET_GROUND` | Raise to shrink everything | People follow the buildings through `SPRITE.eave` |
| The ground under the street is a heavy band | Its height and fades | `--street-band`, `--street-fade`, `--street-hold` | Lower the band | Nothing else |

## The sheets' pictures are hard to read, crowded, or slow to open

Art direction brief section 11a, the settlement brief's goods shelf, and `DECISIONS.md` 176 to 189.
Every size and colour is in `src/ui/theme.ts`; the three numbers that are not tokens are named
there (`BOARD_THREE_ACROSS_PX`, `PLACE_BOX_REM`, `PLACE_TILES_SHOWN`) or in `src/ui/sheets.ts`
(`FLEET_SHIPS_DRAWN`). Rerun `CHROMIUM=/opt/pw-browsers/chromium node scripts/interface-pictures.mjs`
after any change and look at the pictures beside their `before-*`; its log says, for every sheet,
whether anything reaches past the edge, has its words cut off, or is a control with an icon and no
words, and how long the settlement screen and the market take to open.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| An icon in a sentence sits above or below its words | How far it drops below the baseline | `--ic-inline-drop` | More negative to lower it | Every icon in a sentence |
| Icons in sentences crowd the line, or are too small to tell apart | Their size against the words | `--ic-inline` | Lower or raise | The line height of any sentence with a good in it |
| A yield pill's good is hard to make out on the ring | The pill's icon | `--ic-pill` | Raise | The pills grow and crowd the figure on a tile; every icon beside a figure in a sheet |
| The top strip's icons are lost over pale ground | Their shadow | `--ic-over-map`, `--ic-hud` | Darken, or raise the size | The settlement header's line uses `--ic-hud` too |
| The shelf takes too much of a short phone, and the street or the ring shrinks | The shelf's row | `--goods-h`, `--ic-shelf`, `--stock-size` | Lower all three together | The ring is sized from what is left on a short screen (`--goods-h` is in its formula) |
| The shelf reads as a grey stripe, or the goods float above it | The band and where the feet meet it | `--shelf-top`, `--shelf-front`, `--shelf-h`, `--shelf-sink` | Lighten the top for a lit edge; raise the sink to stand the goods in it | Nothing else |
| This turn's gain or loss is hard to see beside a stock | The palette's own colours | `--gain` (the chance colour), `--loss` | Raise their contrast in the palette, not here | Every gain and loss in the interface |
| The tick where a rule acts is lost on a bar | Its width and how far it stands past the bar | `--tick-w`, `--tick-over`, `--tick` | Raise | Every fullness bar, the opening price on a gauge |
| A dumped good does not stand out on the market board | The shaded gap | `--gauge-gap` | More opaque | The good's sheet, consign and buy |
| The price marker is hard to find on a gauge | The marker | `--gauge-knob`, `--gauge-wide-knob`, `--gauge-knob-edge` | Raise | Nothing else |
| The market is a long scroll on a tablet, or its tiles are cramped on one | When it goes three across | `BOARD_THREE_ACROSS_PX` in `theme.ts` | Lower for three across sooner | Equip's units and the build catalogue share the grid |
| The board's tiles run together | The ground each stands on | `--board-tile`, `--board-gap` | Raise the tile's alpha a little | Catalogue cards, hulls, rivals, people tiles |
| A building on a catalogue card is too small to read | Its box | `--card-pic-h` | Raise | The card grows; the street's scale holds, so a hall stays taller than a barn |
| A hull is too small to see, or too big for its card | The person a hull is drawn against | `--hull-person`, `--hull-box-w`, `--hull-box-h` | Raise or lower together | A unit's sheet and cargo for hulls and the lander |
| People in a list are too small to tell apart | Their height | `--row-figure-h`, `--tile-figure-h`, `--person-tile-w` | Raise | Every list of people |
| The place at a tile's head shows too much or too little round the tile | How many tiles it shows | `PLACE_TILES_SHOWN` in `theme.ts` | Lower to show the tile larger | Who works a building's head is a drawing, not the place |
| A card that cannot be had yet is unreadable, or not plainly unavailable | How faint it is | `--gated` | Raise to read it, lower to set it back | Catalogue, equip and hull cards |
| The unsigned seals compete with the signed | How faint they are | `--seal-faint` | Lower | Each of the twelve's own seal |
| The recall fleet's hulls are too small to count | Their size, and how many are drawn | `--fleet-person`, `FLEET_SHIPS_DRAWN` in `sheets.ts` | Raise the size, or draw fewer | The fleet wraps onto a second line past about a dozen at 393 points |
| A charter in a dark colour is lost on the panel | The banner's hem | the hem's `stroke-opacity` on `ic-banner` in `src/ui/icons.svg` | Raise | Every banner, the Company's gold included |

## Immigration stalls

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Word sits near zero for forty turns | Not enough consigned value per Word point | `C.difficulty.*.wordPerValue` | Lower (fewer units of value per point) | Word from the consignment office too; the agent's office multiplies this |
| First immigrant takes too long | First passage too dear | `C.labour.firstPassageWord` | Lower | Nothing else |
| Later immigrants stop arriving | Step too steep | `C.labour.passageWordStep` | Lower | Signatory twelve halves both costs |
| Immigrants come too fast to house | The reverse of the above | Same three, raise | | Storage pressure, food demand |
| Nobody ever buys a passage with gold | Gold price too high against gold income | `C.labour.goldPassageBase`, `goldPassageStep` | Lower | Gold sinks; see gold below |
| Immigration stops during the war | Blockade | `fleet.ts` `blockaded`, `labour.ts` | Intended; scope in `DECISIONS.md` 12 | |

## Food is the permanent bottleneck

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Every settlement runs a deficit with half its people on food | Yields too low for the eating rate | `C.terrain.yields[terrain].food` | Raise grassland and plains by one | The own-tile free food (decision 9), which uses the same table |
| | or the eating rate too high | `C.labour.eats` | It is 1 now (decision 152); at 2 a settlement of eight needed six on food | Every settlement's balance; the hunger card threshold; the copy reads the constant |
| Forested coast starves | Forest food cap | `C.terrain.forestFoodCap` | Raise to 2 | Makes clearing less urgent |
| Food never banks a birth | Surplus too small against the threshold | `C.labour.granaryThreshold` | Lower | See pace |
| Colonists die before the player understands food | Starvation too quick | `C.labour.starvationTurns` | Raise | Nothing else |
| Rivers and ploughing do not feel worth it | Bonuses small | `C.terrain.minorRiverBonus`, `majorRiverBonus`, `ploughBonus` | Raise | Worldgen's landing-site scoring weights rivers; improvers become worth equipping |
| Rich soil does nothing visible | Prime multiply | `C.terrain.primeMultiply` | Raise | All multiplying primes (soil, lode, flax field, madder bed) |

## Gold is too strong, or irrelevant

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| A gold seam funds everything for the whole game | Reserves large, price high, no recovery | `C.terrain.goldReserve` (min and max), `C.market.goods.gold.open` | Lower either | The gold good never recovers its price (`recovery: 0` is deliberate: the Company pays less for gold the more it has had) |
| Gold runs out in ten turns and the seam is pointless | Reserves small or `goldYield` too high | `C.terrain.goldYield` | Lower (slower, longer) | Seam depletion time only |
| Nothing to spend gold on | Sinks too cheap or absent | `C.labour.goldPassageBase`, `C.buildings.importedMachineGold`, `C.market.goods.*.spread` | Raise or lower to taste | Spread changes every buy price; imported machines are the late sink |
| Buying tooling is always better than making it | Spread too small against the toolworks | `C.market.goods.tooling.spread` | Raise | Signatory two halves it |
| Gold price at the floor all game | Dumping gold | `C.market.goods.gold.volumeToShift` | Raise (slower fall) | The gold card's "falling to" text |

## Dumping is not punished enough to teach the lesson

The lesson is: a large consignment walks its own price down, and the Company pays less the more it
has been sent. The player should feel it on the first big sale.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| A dump of 200 barely moves the price | `volumeToShift` too high for that good | `C.market.goods[good].volumeToShift` | Lower | The consignment office sells automatically above a threshold and will now crash the price by itself; the surplus rule too |
| The price moves but recovers next turn | Recovery too fast | `C.market.goods[good].recovery`, `C.difficulty.*.recoveryRate` | Lower | Every good's rebound; the "quiet turn" test (`soldThisTurn < recovery * 2`) |
| The walk is invisible because lots are too big | Lot size | `C.market.lotSize` | Lower (finer walk, more text) | The consign sheet's chips and the dispatch sentence |
| The price hits the floor and the lesson is "nothing matters below here" | Floor too high or too low | `C.market.goods[good].floor` | Set the floor so a dump of four lots lands above it | |
| The dispatch does not say why | The `why` text only appears when the price fell | `market.ts` `consign` | | |
| The office dumps on the player's behalf | Office threshold | `C.market.consignmentOfficeThreshold` | Raise | The office's keep-back for building inputs is twice the threshold |
| New settlements sell everything, or nothing | The inferred threshold | `C.market.defaultSurplusThreshold` | Raise or lower; keep it under the base storage | Horses and inputs are kept at twice it; a good's own rule (decision 159) overrides both |
| The dispatch is full of one-unit sales | The full store sale | `C.market.fullStoreMinSale` | Raise | Spoilage takes what is not sold |
| A steady seller's price walks to the floor by itself | Recovery too slow for the output | `C.market.goods[good].recovery` | Raise; it is twice the proposal's now (decision 157) | The quiet turn test is twice the recovery |
| The dumping card nags a settlement that sells a little | The card's thresholds | `C.market.dumpingAlertShare`, `dumpingAlertDrop` | Raise | Nothing else |

## The queue asks too much, or too little

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Eight cards every turn, most of them idle units | Pace | `C.queue.paces.normal` | Lower, or change the default pace | The fold |
| The same card every turn that cannot be acted on | A type-three condition with no remedy | Fix the condition's `opens` or `choices` in the system that makes it | | |
| Opportunities never come back | Lapse after one return | `C.queue.opportunityReturns` | Raise | Only type five |
| A settlement just founded is asked about everything at once | It has too few turns to itself | `C.queue.reviewOrdersAfter` | Raise | An empty workshop's card, and who may be sent to found the next place |
| Losses are buried under Company cards | Type weights | `C.queue.typeWeight` | Keep the order; widen the gaps if magnitude overlaps them | `persistenceBoost` never crosses a gap of 100 |
| Old problems do not rise | Persistence | `C.queue.persistenceBoost` | Raise to about 20 if persistence should cross a type | |
| Spoilage cards on every settlement | Storage too small | `C.buildings.storage` (40, 80, 200, 400) | Raise the base | Spoilage amounts; the build order's value of storage |
| Build-empty cards are noise | | Consider setting `buildEmpty` only after the carpenter exists, in `settlement.ts` | | |
| Quiet turns never happen | Too many standing conditions | The thresholds above; `C.onboarding.unlockBackstop` | | |

## Rivals are invisible, or overwhelming

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Rivals never leave peace | War needs suspicion 1.0 from raiders caught | `C.rivals.suspicionPerRaid`, `warAt`, `C.naval.rivalRaidChancePerTurn` | Raise the first, lower the second, raise the third | Raiders off the coast; the naval cards |
| Rivals never even go tense | Nothing crowds and nothing undercuts | `C.rivals.crowdingRadius`, `undercutBelow`, `suspicionPerUndercut` | Raise the first and third, raise the second toward 1 | Undercutting stops at tense by rule (decision 156) |
| Rivals go tense the moment you settle | Crowding | `C.rivals.crowdingRadius`, `crowdingRelationPerTurn` | Lower | |
| Rival settlements everywhere by turn 200 | Cap binds | `C.rivals.settlementCap`, `expansionBase`, `expansionPerSettlement` | See `DECISIONS.md` 15; lower the base and raise the per-settlement drag before touching the cap | The measured table in that decision |
| Rivals never found a second settlement | | `C.difficulty.*.rivalExpansion`, `expansionBase` | Raise | |
| Prices fall for no reason | Rival footprint | `C.market.rivalCoupling`, `C.rivals.marketFootprintPerPop` | Lower | The rivals' own tables too |
| At war, one militia arrives every fifteen turns | War-party chance | `0.08` and `strength / 4` in `src/sim/rivals.ts` (move to `C.rivals`) | Raise | |
| Rival war parties are hardened and unbeatable | Strength growth | `C.rivals.strengthPerTurn` | Lower | The hardened threshold is `strength > 12` in `rivals.ts` |
| Every rival declares and wins by turn 480 on hard | Declaration chance | `0.004` a turn after turn 150 in `rivals.ts` (move to `C.rivals`) | Lower | `difficulty.*.rivalsMayDeclare` turns it off |

## Haul routes stop too often, or walk into trouble

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| A hauler under avoid waits for a hostile three tiles off that never comes | The radius | `C.orders.hostileRadius` | Lower | Escort uses the same radius |
| Routes under run are raided every time | That is the posture; the player chose it | | Choose avoid or escort in the circuit's detail (decision 161) | |

## The predecessors are not worth the attention

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| They buy ten units and stop | Purse | `(wealth + 200) / price` and `+3` a turn in `src/sim/predecessors.ts` (move to `C.predecessors`) | Raise the 200, raise the refill | Their prices rise with wealth (`wealthPerTrade`, `wealthPriceCap`) |
| Trade pays less than the Company | Base fraction and premiums | `C.predecessors.basePriceFraction`, `strongPremium`, `minorPremium` | Raise | No charge is paid, so compare after the Company's charge |
| Nobody bothers to learn a crop | Master yield | `C.terrain.masterMultiply` | Raise | School-made masters of buildings use `C.labour.masterMultiplier`, a different constant |
| The crops are not on the map near the landing | Worldgen | `C.worldgen.minPredecessorsReachable`, `predecessorsPerThousandTiles` | Raise | Landing-site validation requires bloom to be reachable |
| Alarm closes them before trade starts | Alarm rates | `C.predecessors.alarmPerTileTaken`, `alarmDecay`, `alarmRefuse`, `alarmClose`, `C.difficulty.*.alarmSensitivity` | Lower the first, raise the decay | An agent halves the rise |
| Gifts never come | | `C.predecessors.giftChance`, `giftAmount` | Raise | |
| Barter is always better than gold, or never worth it | The bonus | `C.predecessors.barterBonus` | Lower or raise | Decision 160 |
| They never have anything to give | The store | `C.predecessors.storePerTurn`, `storeCap` | Raise | |
| A surplus rule cannot reach them | Reach | `C.predecessors.offerReach` | Raise | The chips offered in the orders sheet |
| Haggling is free | No limit on haggles | `C.predecessors.haggleSuccess`, `haggleGain`; one-haggle memory is a code change | | |

## The recall fleet is trivial, or impossible

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| The fleet is five units and the war is one wave | Fleet scale | `C.military.fleetBase`, `fleetPerGrievance`, `C.difficulty.*.fleetMultiplier` | Raise | The declaration card shows the size; raising it raises the stakes of every grievance point |
| The fleet is sixty and the landing falls on the first wave | The same, or `fleetMaxUnits` | Lower; check `fortMultipliers` and garrison | |
| The player cannot muster in six turns | Window | `C.military.declarationWindow` | Raise | The first wave's timing |
| Waves land where nobody is | Anchorage choice | `candidateAnchorages` in `fleet.ts` prefers within ten tiles of a settlement | Lower the ten | |
| The narrowing is meaningless | `approachTurns` | Raise to four | The wave card text |
| Works do nothing | Multipliers | `C.military.fortMultipliers` | Raise tiers two and three | Rival settlements use the same table to resist |
| A siege train breaches in two turns | | `C.military.breachThreshold` | Raise; it is per settlement now, however many trains (decision 154) | |
| Outposts are sacked every turn by every unit beside them | The sack cooldown | `C.military.sackCooldown`, `sackFraction` | Raise the first | |
| Batteries are useless | Table | `C.military.units.battery.attackSettlement`, `defenceSettlement` | Raise | Signatory nine doubles coastal batteries |
| Militia are useless against regulars | Regulars table | `C.military.company.regulars`, `horse` | Lower to 6 and 8 | Ambush odds in cover |
| Nobody promotes | | `C.military.promotionChance` | Raise | Signatory eight multiplies it by 1.6 |

## The war drags

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| Ten turns between waves | Interval and launch chance | `C.military.waveInterval`; `0.6` in `fleet.ts` (move to `C.military`) | Lower, raise | |
| Waves are too small to threaten | | `C.military.waveSize` | Raise | Fewer waves from the same pool |
| Company units wander sacking outposts forever | Sack rule | `takeSettlement` in `military.ts` (decision 20) | Make the Company hold ground, or march only on the landing | |
| Company units sit beside a settlement without attacking | They attack only what is adjacent at the start of their move | `moveHostiles` in `military.ts` | | |
| The blockade ship never leaves | It leaves when the pool is empty and nothing is at sea | `fleet.ts` | | |
| Intervention never comes | Accrual | `C.military.interventionGrievance`; `3` per meeting house in `fleet.ts` | Lower, raise | Decision 22 |
| The war is won without a fight | Win check | `fleet.ts` requires every Company land unit gone; a unit stuck on an island keeps the war open | | |

---

## The moments are too slow, too quick, or look cheap

Everything is in `C.feel.moments`. Nobody who set these has watched them on a phone: they were set from
strips of frames (`scripts/moments.mjs`, 340 to 348 in `DECISIONS.md`). Watch on a phone, at the
zoom you play at, with the sound on. Run the script after any change; it fails when the map does not
come to rest.

| What you see | The lever | Where | Which way | What else moves |
|---|---|---|---|---|
| A turn's pictures hold your eye too long | The whole | `withinMs` | Lower | Each is pressed closer to the last, down to `pressTo` |
| A building goes up too slowly, or snaps | Its length, or when the walls reach the ridge | `built.ms`, `built.riseTo` | | The hammer's place in it, `built.soundMs` |
| The first settlement's other buildings crowd the first | When they begin | `built.othersFrom`, `built.othersLong` | Raise the first | |
| The lander's steam is too much, or a blob | The cloud | `craft.steam.thick`, `.puff`, `.reach`, `.puffs` | Lower `thick` first | A thinner cloud no longer hides the lander arriving: raise `cargoUp.thereFrom` with it |
| The lander is too big on the water | Its size | `craft.scale` | Lower | The cloud's reach should follow |
| It leaves too suddenly, or hangs | When it lifts and when it is out | `cargoUp.liftFrom`, `cargoUp.outBy` | | |
| Somebody walking is hard to see | The figure | `walk.figure` | Raise | Past 1.5 it is larger than the cabin |
| They walk too short a way | The way wanted | `walk.from`, `walk.far` | Raise | More places will have no open way that long, and count them at once: `walk.least` |
| The purse counts too long | The count | `purse.upMs`, `purse.coinMs` | Lower | The coins' sound is at the count's start |
| Coins for every small sum | The least that sends coins | `purse.coinsFrom` | Raise | |
| The ship's light is over too soon | Its length | `light.ms` | Raise, to 2500 at most | A test holds it there |
| The map goes too dark under it | The veil | `light.dark` | Lower | |
| A run of turns flickers at the top | The count in a run | `purse.runMs` | Lower | |

Safe to change without a test: every time and share in the block. Keep `withinMs` at 1500, which the
brief sets and a test holds, and each moment's own `ms` at or under it, but for the light.

## The sounds are too loud, too quiet, or wrong

Everything is in `C.feel.sound`. Nobody who set these could hear them: they were set by measurement
against the music (`scripts/sounds.mjs`, `DECISIONS.md` 302). Listen on a phone's own speaker with
the music playing, then on headphones. Run the script after any change; it fails when a sound leaves
its bounds and remakes the film.

| Symptom | Likely cause | Constant | Direction | Also affects |
|---|---|---|---|---|
| All of them are too loud or too quiet against the music | The default level | `defaultVolume` | The trims are set against it, so move this and nothing else | The slider's starting place in Settings |
| One is too loud or too quiet | Its trim | `trim.<name>` | Decibels; 3 is a clear step | The script's bounds: 10 LU or more under the music, 8 dB or more over it in its best bands |
| The tap is tiresome | Heard most, so it should be quietest | `trim.choose` | Lower | |
| Turns running on sound like a clock | The wave's pace in a run | `runWaveEveryMs`, `runWaveDb` | Raise the first, lower the second | A unit under way in a run is heard at the same pace |
| A turn's sounds tread on each other | The gap, or how long each is given to speak | `phrase.gapMs`, `saysMs.<name>` | Raise | Fewer fit in `phrase.withinMs`, so the third is left out more often |
| A turn says too much | How many | `phrase.most` | Lower to 2 | |
| Coins on every turn | The purse's growth that counts | `coinsFrom` | Raise | |
| A price falling is heard too often | The fall that counts | `fallFrom` | Raise | |
| They sound as if in a bathroom, or in a box | The room | `room.send`, `room.rt60`, `room.tail` | Lower the send first | Every sound alike, which is the point of it |
| The same sound is too alike each time, or wanders | How far a take strays | `strayRate`, `strayDb`, `strayPartial` | | The script's twin distances |
| Fast taps stutter or pile up | The limits | `sameAgainMs`, `mostAtOnce` | | |
| A sound is harsh on a phone | Its voice, not a constant | `src/ui/sound-voices.ts` | Lower the partials or the noise band between 2 and 4 kHz | The script reports the share |
| A sound is not what it claims to be | Its voice | `src/ui/sound-voices.ts` | Each is a short model of the thing; say which, and what it sounds like instead | |

## Load-bearing constants: change one at a time

These sit under several systems at once. Change one, play forty turns, look at the dispatch and the
queue, then change the next.

- `C.labour.eats` and `C.terrain.yields` food values: every settlement's balance, hunger, growth.
- `C.labour.granaryThreshold`: birth rate, therefore pop, therefore resolve denominators and the
  size gates.
- `C.difficulty.*.wordPerValue`, `C.labour.firstPassageWord`, `passageWordStep`: immigration, which
  is the other half of population.
- `C.market.goods[*].volumeToShift` and `recovery`: the whole price model, the office, the surplus
  rule, the dumping lesson, and rival coupling all run through them.
- `C.market.lotSize`: the walk, the sheet, the dispatch text.
- `C.grievance.perWorker`, `maxPerSettlement`, `perPopulationForResolve`, `declarationGate`: when
  the declaration becomes possible, the signatory rate, and the fleet size (through `grievanceTotal`).
- `C.military.fleetBase`, `fleetPerGrievance`, `difficulty.*.fleetMultiplier`: the endgame.
- `C.military.exchanges` and the unit tables: every fight, pinned by sampling in `tests/pins.test.ts`;
  changing them changes the pins.
- `C.military.fortMultipliers`: defence of every settlement, including rival resistance.
- `C.buildings.costs`, `popGate`, `C.labour.workersPerBuilding`, `tierMultiplier`: the build economy.
- `C.queue.typeWeight`: the order of everything the player sees.
- `C.rivals.expansionBase`, `expansionPerSettlement`, `expansionPerPop`, `expansionPerTile`: how
  crowded the coast is; `settlementCap` is a backstop only (decision 149).
- `C.session.pace[size]`: when the declaration comes and how big the fleet is, by size (decision
  153). Change it for one size at a time and rerun `tests/pace.test.ts` for that size.
- `C.autopilot.*`: the machine's play, not the game's. Changing a knob changes what the tables
  measure, never what a player can do; say so in the decision when a table is re-recorded.

## Safe to adjust freely

Cosmetic, local, or bounded by a hard rule elsewhere.

- Names and colours: `C.rivals.names`, `colours`, `C.art.palette`, settlement and predecessor name
  lists in `worldgen.ts`, signatory names in `grievance.ts`.
- `C.art.*` jitter, subdivisions, cloud scale and strength, season hue and saturation arrays (keep
  four entries).
- `C.feel.*` zoom levels (keep `working` at or above `tileTapFloor`), hold and tap timings, LOD
  thresholds (keep `lodRestore` above `lodCull`), DPR values, audio volumes and fade times.
- `C.session.dispatchCap`, `intentDefault`.
- `C.finds.cairn.*` (how much map a journal shows), `C.finds.cardRank` (keep it above `C.guide.cardRank`).
- `C.market.priceJitter`, `C.predecessors.giftChance`, `giftAmount`, `preferenceRotateEvery`.
- `C.onboarding.unlockBackstop.*`, `marketUnlockValue`, `refiningUnlockCrop`, `grievanceUnlockPop`:
  they change when cards appear, never what the game does.
- `C.queue.opportunityReturns`, `reviewOrdersAfter`, `paces`.
- `C.naval.repairPerTurn`, `damagePerLostRound`, `raidCargoFraction`.
- `C.military.approachTurns`, `declarationWindow` (keep the window longer than `approachTurns`).
- Storage tiers `C.buildings.storage` (raising them only removes spoilage).

## Literals that should be constants

Found while writing this table. Each is a number a tuner will look for in `C` and not find.

| Where | Literal | What it does |
|---|---|---|
| `src/sim/rivals.ts` | `0.08`, `strength / 4`, `0.3`, `> 12`, `0.02`, `0.01`, `0.015`, `0.004`, `turn > 150`, `pop > 20`, `0.02`, `/ 30` | War-party chance and cap, outrider share, hardened threshold, rival building chances, declaration chance and gates, war resolution odds |
| `src/sim/fleet.ts` | `0.6`, `3`, `0.4`, `+= 2`, `<= 10` | Launch chance, intervention accrual, intervention cut, blockade ship damage, anchorage preference radius |
| `src/sim/orders.ts` | `2`, `4`, `>= 10` | Transit speeds without and with roads, minimum surplus to ship (the hostile radius is `C.orders.hostileRadius` now) |
| `src/sim/predecessors.ts` | `200`, `0.35`, `0.1`, `3`, `0.5` | Purse base, purse drawdown, purse gain, refill, haggle loss fraction |
| `src/sim/military.ts` | `0.5`, `1.6`, `<= 12` | Sack fraction, signatory eight promotion bonus, the Company's landing preference radius |
| `src/sim/naval.ts` | `0.5`, `>= 2`, `6`, `5` | Coin toss for a slower raider, go-home damage, raider path length, the sail card radius |
| `src/sim/policy.ts` | `40` in the trader's `bestSites` | How many sites the trader weighs before it finds one clear of the Crew |
| `src/sim/settlement.ts` | `2` in `fb * 2` | How far ahead the hunger card looks |
| `src/ui/app.ts` | `0.58`, `0.75`, `8`, `5000` | Layout split, arrival zoom, undo depth, toast time |
| `src/ui/sheets.ts` | `[20, 40, 60, 100, 150]`, `lotSize * 2` | Surplus threshold chips, default consignment |
| `src/render/picking.ts` | `18`, `34`, `0.55`, `0.8` | Marker hit radii |
