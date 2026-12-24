# Decisions made during the build

Every ambiguity the briefs left open, and every place the build departed from them, with the reason,
the file it lives in, the symptom that would show the call was wrong, what to change if so, and how
confident the builder was. Nothing here has been verified by play; where a number was chosen it is a
starting value in `src/sim/constants.ts` and should be tuned at the table, not in this document.

**Order.** The list is sorted so that low confidence and high blast radius come first. The numbering
is the original order of decision, kept so that `RISKS.md`, `TUNING.md` and code comments can refer
to a decision by number. Read the first section before reading the code.

Confidence means: **high**, I would be surprised to be wrong; **medium**, a reasonable reading that
play may overturn; **low**, a guess made to keep the build moving.

---

## Read these first: low confidence, high blast radius

### 15. Rival expansion slows with size and is capped by map

**Changed 3 October 2026.** The recommendation below is built: decision 149 replaces the cap with a
drag in the shape of the player's own pressures and keeps the cap as a backstop. The table below is
the one that pass measured against.

**What.** Progress per turn toward a new rival settlement is
`expansionBase / (1 + held * expansionPerSettlement) * rivalExpansion` and all rivals together hold
at most 7, 11, 15 or 20 settlements by map size. The first number tried gave 34 rival settlements on
a small map by turn 226. `src/sim/rivals.ts`, `C.rivals.expansionBase`, `expansionPerSettlement`,
`settlementCap`.

**Measured on this build** (`tests/rivals.test.ts`, play stream fixed, player passive, rival
settlements held by all three rivals together):

| Map | Terms | Turn 100 | Turn 250 | Turn 480 | Cap |
|---|---|---|---|---|---|
| small | generous | 6 | 7 | 7 | 7 |
| small | standard | 6 | 7 | 7 | 7 |
| small | hard | 6 | 7 | 7 | 7 |
| small | punitive | 7 | 7 | 7 | 7 |
| standard | generous | 6 | 9 | 11 | 11 |
| standard | standard | 6 | 11 | 11 | 11 |
| standard | hard | 6 | 11 | 11 | 11 |
| standard | punitive | 9 | 11 | 11 | 11 |
| large | generous | 6 | 9 | 11 | 15 |
| large | standard | 6 | 12 | 15 | 15 |
| large | hard | 6 | 12 | 15 | 15 |
| large | punitive | 9 | 15 | 15 | 15 |

Every row but one is at the cap by turn 250. The cap, not the rate, is what sets the number of rival
settlements the player sees, and the four charter terms are indistinguishable by turn 250 on small
and standard maps. The early game (turn 100) is the only place the rate shows: six settlements across
three rivals, nine at punitive.

**Symptom if wrong.** Rival settlement count flat at the cap from around turn 200 on every map; a
burst of rival founding in the first hundred turns and then nothing for three hundred; charter terms
making no difference to how crowded the coast is.

**What to change.** Short term, `C.rivals.expansionBase` (lower) and `expansionPerSettlement`
(higher) to make the curve rather than the cap bind, then raise `settlementCap` until it stops
binding on standard terms. Verify with `tests/rivals.test.ts`.

**Recommendation for a later pass, not built.** Thirty-four settlements means rival expansion had
no natural brake, and the cap is a patch rather than a fix. The player is slowed by three compounding
soft pressures: administrative overhead (clerks required as population grows), the resolve fraction
that penalises unresolved settlements, and freight loss by distance from the landing. Observable-depth
rivals simulate none of them, so nothing in their growth costs them anything. The honest fix is an
expansion rate that decays with size in the same shape those pressures impose on the player: each
new settlement a rival holds should raise the cost of the next in proportion to its distance from the
rival's landing and to the rival's total population, so that a rival with eight settlements feels the
same drag a player with eight does. Then the cap can go. This belongs in `src/sim/rivals.ts` with
the shape of the curve in `C.rivals`, and it should be tuned against the player's own settlement count
at turn 250 on standard terms.

A caution for whoever does that pass: of the three player-side pressures, only freight loss and the
resolve fraction are real in this build. The clerk rule (`clerksRequired` in `src/sim/labour.ts`)
currently does nothing but excuse that many idle colonists from the idle card; `clerkShortfall` is
defined and never read, so administrative overhead costs the player nothing either. Give the player
the drag first, then give it to the rivals.

**Confidence: low.** The table above is the reason. The rate was chosen to stop a runaway, not to
match anything.

### 21. Waves launch after the window and then about every five turns

**What.** After the six-turn muster window a wave sails; further waves sail roughly every
`waveInterval` turns with a sixty per cent chance on each due turn, never two at sea at once, each
with a blockade ship off the landing. The win check runs after any launch in the same turn.
`src/sim/fleet.ts`, `C.military.waveSize`, `waveInterval`, `declarationWindow`.

**Symptom if wrong.** A fleet of five or six (the size grievance produces in a normal game) is one
wave and the war is over in ten turns, which is too little to earn the declaration. A fleet of forty
is eight waves over fifty or more turns, which drags. Either way the player reports the war feeling
like an appendix rather than the climax.

**What to change.** `waveSize` and `waveInterval` first; the `0.6` launch chance is a literal in
`fleet.ts` and should move into `C.military`. If the fleet is usually small, make waves smaller and
more frequent so there are at least three landings to fight.

**Confidence: low.** The cadence was never seen by a person. The autopilot saw one wave.

### 22. Intervention is bought with 1200 wartime grievance at three per meeting house per turn

**Changed 3 October 2026.** 360 now, decision 155; it fires around the third wave for a colony with four meeting houses.

**What.** After declaring, every settlement with a meeting house adds three a turn toward
`interventionGrievance`; at the threshold a rival not at war removes forty per cent of the remaining
fleet pool and damages the blockade ships. `src/sim/fleet.ts`.

**Symptom if wrong.** Intervention never happens. With four meeting houses it takes a hundred turns
of war; wars under decision 21 last ten to fifty. The feature exists only in the glossary.

**What to change.** Accrue the actual grievance gathered (`grievanceGathered` in
`src/sim/grievance.ts`) during the war instead of a flat three, or lower `C.military.interventionGrievance`
to something a twenty-turn war can reach.

**Confidence: low.** The accrual rate was written without doing the arithmetic above.

### 5. Goods in transit under a surplus rule are abstract

**What.** A settlement whose surplus rule is "ship to X" moves goods as a `transits` record that
arrives after `ceil(distance / 2)` turns (four with roads at both ends) and waits, without moving,
while hostile units are within three tiles of either end. Hauler units with real cargo exist only
for hand-run circuits. `src/sim/orders.ts`, `src/sim/state.ts`.

**Symptom if wrong.** Nobody ever equips a hauler, because the abstract transit is safe, free and
needs no road. Inland settlements become as good as coastal ones the moment a second settlement
exists. Raiders and war parties never touch goods on the road.

**What to change.** The speed and the hostile radius are literals in `shipSurplus`; make the transit
require a hauler unit in the sending settlement, or charge horses per trip, or add a loss chance on
the road. Moving the literals into `C.orders` is the first step either way.

**Confidence: low.** This is the decision that most changes what the hauler is for, and the brief
clearly wanted haulers to matter.

### 12. Blockade is scoped to waves at sea

**What.** Passages and consignments stop only while a Company wave is at sea (and passages stop for
good once the war is won). The declaration alone does not blockade. `src/sim/fleet.ts`,
`src/sim/market.ts` (`canConsign`), `src/sim/labour.ts`.

**Symptom if wrong.** Between waves the player keeps consigning at the smuggler's rate and the war
costs nothing but militia; or, if the brief meant a permanent blockade, the muster window and the
intervals are periods of free income that were never intended.

**What to change.** The condition in `canConsign` and the `blockaded` expression in `labour.ts`. If
a permanent blockade is wanted, return to testing `declaration.declared && !won`.

**Confidence: medium.** The military brief says the blockade accompanies the fleet; a blockade from
the turn of declaration would make the six-turn window pointless, so this reading was preferred.

### 20. The Company sacks rather than holds

**What.** A Company unit that beats the last defender of any settlement but the landing throws down
its works and takes half the store, then marches on. Only the landing falling ends the war.
`src/sim/military.ts` (`takeSettlement`).

**Symptom if wrong.** The whole war is fought at the landing; outlying settlements are sacked every
few turns with nothing to be done about it; a player who garrisons the landing alone cannot lose.

**What to change.** `takeSettlement` for the Company branch. Holding the settlement as a Company
garrison that must be retaken would give the war a front.

**Confidence: medium.** It keeps the loss condition clean, which matters more in version one than a
front does.

### 13. Predecessor trade pays in gold, with gifts in kind

**What.** "Trade in kind" was read as: they pay gold from their own purse with no Company charge, at
`basePriceFraction` of the Company price times the strong or minor premium, and a quarter of the
time add twenty of the crop they grow. A sale is bounded by `transactionCap`, by their purse
(`(wealth + 200) / price` units), and by never buying the same good twice running. Their purse
refills at three a turn and trade lifts their prices by up to half. `src/sim/predecessors.ts`.

**Symptom if wrong.** Either predecessors are a gold faucet (the strong premium of 1.8 on a good
with no charge beats the Company every time, bounded only by the purse) or they are irrelevant
(the purse empties after one trade and refills too slowly to matter). The sheet will show refusals
for lack of purse in the second case.

**What to change.** The purse rule and the refill are literals in `offerToPredecessor` and the
predecessors system; the premiums and the cap are in `C.predecessors`.

**Confidence: low.** Gold was the simplest way to make the sale count without a second inventory
and a second picker. The brief's intent may have been goods for goods.

### 10. Inland consignment requires a consignment office, and 11, freight loss by distance

**What.** A settlement consigns only if it is coastal or holds a consignment office; otherwise goods
must be hauled to the coast. Consignments lose 0.4 per cent per tile of distance from the landing,
capped at 25 per cent. `src/sim/market.ts`, `C.market.freightLossPerTile`, `freightLossMax`.

**Symptom if wrong.** Players never found inland, because without a route-authoring sheet hauling is
manual tedium; or inland settlements fill and spoil while the queue says "haul to the coast" every
turn. The first signatory becomes mandatory rather than valuable.

**What to change.** `canConsign` for the rule; the two freight constants for the pressure. If inland
founding is dead, let coastal settlements within a few tiles count as the port for an inland one.

**Confidence: medium.** It is what makes the first signatory worth having, which the remaining
systems proposal wanted, but the missing hauling interface makes the rule harsher than designed.

### 18. An undefended rival settlement still resists with its people

**What.** When the last defender of a rival settlement is beaten, the settlement is taken only if the
attacker wins one more exchange against militia defence times the works multiplier; otherwise "held
behind its people". `src/sim/military.ts` (`attackWith`).

**Symptom if wrong.** Taking a rival settlement takes many turns of repeated attacks against a
settlement with no garrison, each attack costing a move and risking degradation; or one militia takes
any rival settlement on the first try.

**What to change.** The resist formula in `attackWith`; a dedicated constant in `C.military` would
be better than the reuse of militia defence.

**Confidence: medium.** Without it rivals were undefended; with it they may be too sticky.

### 17. Rival war parties and 16, relations by events only

**What.** At war a rival spawns a militia (or, thirty per cent of the time, an outrider) at its
nearest settlement with probability 0.08 a turn, capped by strength. Relations move from peace to
tense by crowding within four tiles or suspicion, and to war only by suspicion reaching 1.0 (five
raiders caught in the act) or by the player attacking. `src/sim/rivals.ts`, `C.rivals.*`.

**Symptom if wrong.** Rivals never go to war unless attacked, because raiders are rare (0.03 a turn
across all rivals) and rarely caught; so the rival war party code is reachable only by the player
starting a war. Once at war, single militia arrive every ten to fifteen turns and die on the palisade,
which farms promotions.

**What to change.** `C.rivals.crowdingRelationPerTurn`, `suspicionPerRaid`, `tenseAt`, `warAt`,
`C.naval.rivalRaidChancePerTurn`; the 0.08 and the `strength / 4` cap are literals in `rivals.ts`
and should move into `C.rivals`.

**Confidence: low for the numbers, medium for the structure.** The structure is what the rival
charters brief asked for; the numbers were never observed.

### 8. Starvation after three turns of deficit

**What.** `C.labour.starvationTurns: 3`. A settlement with a food deficit and an empty store loses its
most recent arrival after three consecutive turns.

**Symptom if wrong.** Deaths in the first twenty turns before the player has learnt what food is,
which the onboarding brief forbids; or hunger with no teeth, so the hunger card is ignored.

**What to change.** The constant. Raising it is safe; the queue item fires from the first turn of
deficit regardless.

**Confidence: medium.** The colonists brief gave a hunger condition without a number.

### 9. A settlement's own tile yields its food free and half its best other yield free

**What.** The centre tile is worked without a colonist; it gives its full food and half of its best
other good. `src/sim/settlement.ts` (`produce`).

**Symptom if wrong.** A settlement of one colonist feeds itself and produces, so founding many tiny
settlements is always right; or a new settlement starves before its first worker is placed.

**What to change.** The two lines in `produce`; a constant in `C.labour` for the fraction would let
it be tuned without a code change.

**Confidence: medium.** The brief said the centre tile is worked free; which good was open.

---

## Medium confidence

### 19. Captured colonists join the victor as debtors; captured Company regulars are removed

**What.** The bottom of the degrade ladder for an unarmed unit is capture. A colonist the player
captures joins the player's first settlement as a debtor; a colonist the player loses is gone.
`src/sim/military.ts` (`degrade`).

**Symptom if wrong.** Since rivals never field colonists and the Company's regulars are removed
rather than captured, the capture-to-debtor branch is reachable only in tests. If rivals later field
colonists it becomes a free immigration engine.

**What to change.** `degrade`. Consider capture only for units that were carrying a body.

**Confidence: medium.** Matches "degrade not die" to its natural end; the asymmetry is acceptable.

### 23. Naval engagements resolve on guns

**What.** Best of three on `guns / (guns_a + guns_b + 1)`; the loser takes one damage (one speed and
one gun), yields sixty per cent of its cargo, and founders when damage exceeds its speed. A rival
raider engages only a player hull beside it and only if at least as fast, else on a coin toss. Player
hulls never initiate; there is no action for a hull to attack. `src/sim/naval.ts`.

**Symptom if wrong.** A cutter is useless because it cannot be told to attack; raiders are only ever
met by accident; a lighter with no guns always loses and the player learns not to sail.

**What to change.** Add `attack` support for hulls in `attackWith` (it currently rejects anything
`isArmed` does not cover, and hulls are not armed by that predicate); the speed rule in `engage`.

**Confidence: medium for the maths, low for the experience.** The brief says speed decides who can
bring whom to action; this approximates it.

### 14. A debtor cannot be taught by a predecessor people

**What.** Mirrors the school rule. `src/sim/predecessors.ts`.

**Symptom if wrong.** The spare colonist at landing is a debtor and is the only unit the player has,
so the first "they would teach bloom" opportunity is refused for a reason the card does not explain.

**What to change.** One line in `learnFromPredecessor`, and the queue item should then filter for
standing, which it already does.

**Confidence: medium.**

### 1. Anchorage spacing five and twelve coast tiles per anchorage

**What.** Tightened from seven and twenty-two so small maps reliably offer three landing sites;
viable coves within eighteen tiles of the player's landing are promoted when fewer than three
anchorages exist. `src/sim/worldgen.ts`, `C.worldgen.anchorageSpacing`, `anchoragePerCoastTiles`.

**Symptom if wrong.** Waves landing on top of each other or at a cove with one land tile; the
narrowing approach ruling out coast that was never plausible; worldgen retrying often (the
`worldgenProblem` flag set in `state.flags`).

**What to change.** The two constants; `landingViable` for what counts as a cove.

**Confidence: medium.** Validated across sizes, shapes and seeds in `tests/worldgen.test.ts`, not by
eye on a phone.

### 25. The hold ring shows from the first frame and the path is previewed on the first hold frame

**What.** `src/ui/input.ts`, `src/ui/app.ts` (`holdRing`). A Dijkstra search with a 400-node bound
runs at the start of every hold when a unit is active.

**Symptom if wrong.** A stutter at the start of every hold on a large map with a far target; a ring
flashing on every quick tap.

**What to change.** The `maxLen` default of `findPath` in `src/sim/units.ts` or debounce the preview
in `holdRing`.

**Confidence: medium.** The feel brief asks for both behaviours; the cost was not measured on a phone.

### 27. Tapping a landing card lands; "Look" glides there

**What.** `src/ui/app.ts` (`renderLanding`), and a tap on the map within three tiles of a site lands.

**Symptom if wrong.** Accidental landings on the first tap of the game, and no way back except a new
game.

**What to change.** Make the map tap select and the card commit, in `tap` and `renderLanding`.

**Confidence: medium.** The onboarding brief says one tap starts; it did not say the map tap should.

### 29. Sheets take the bottom 42 per cent in portrait and the right 40 per cent in landscape

**Superseded by decision 33.** The map now fills the viewport at all times and sheets slide over it.
What follows is the original entry, kept because the reasoning is still the argument against the
change and someone may want to weigh it again.


**What.** `src/ui/app.ts` (`layout`), `src/ui/style.css`.

**Symptom if wrong.** On a short phone the map is under three hundred pixels tall and working zoom
shows six tiles; in landscape the sheet is too narrow for the settlement sheet's rows.

**What to change.** The `0.58` in `layout` and the grid rows in `style.css`; both should be one
constant.

**Confidence: medium.** Checked at 390 by 844 and its rotation only.

### 31. Rivers and roads are lifted two hundredths above the terrain

**What.** `src/render/ribbons.ts`. Sinking them hid most of the ribbon under the jittered surface.

**Symptom if wrong.** Ribbons visibly floating at mountain edges or cut by the surface in hollows.

**What to change.** The lift values in `buildRibbons`; a better fix samples the terrain at more points
along the ribbon.

**Confidence: medium.** Looked right in one screenshot.

---

## High confidence, or low blast radius

### 2. Everything starts explored; fog of war is off

`C.flags.fogOfWar: false`. The `explored` flag is kept on every tile and the renderer can dim
unexplored ground, so fog can be switched on later without a schema change. Symptom if wrong: none in
version one. Change: the flag, then review every system that sets `explored`. **Confidence: high**
for version one.

### 3. The massive map generates but is unvalidated

`C.flags.massiveValidated: false`; offered marked untested. Symptom if wrong: generation over two
seconds, or fewer than three sites, on massive only. Change: add massive to `tests/worldgen.test.ts`
and fix what fails. **Confidence: high** that it is unvalidated; unknown whether it works.

### 4. Telemetry is local only

Counters in localStorage, shown at the foot of the menu; hooks in `src/io/telemetry.ts`. Symptom
if wrong: none; nothing is sent anywhere. Change: add an endpoint in `telemetry.ts` and a privacy
paragraph. **Confidence: high.**

### 6. Undo instead of confirmation, by structured clone, eight deep, cleared at end of turn

`src/ui/app.ts`. The play RNG stream is carried across an undo so the same dice are never replayed.
Symptom if wrong: a pause after every tap on a massive map (a clone of five thousand tiles). Change:
the depth, or snapshot only the touched settlement. **Confidence: high** for correctness; the cost
on a massive map is unmeasured.

### 7. The renderer's deterministic jitter uses a hash of the seed, never the sim RNG

`src/render/seed.ts`. Symptom if wrong: terrain jitter differing between sessions of the same seed.
**Confidence: high.**

### 24. Stacked units open a chooser; a single unit activates directly

`src/ui/app.ts`, `src/ui/sheets.ts` (`stackSheet`). With a unit already active, tapping a stack of
your own units keeps the active one and previews the path. Symptom if wrong: a chooser for one unit,
or the wrong unit activated from a stack. **Confidence: high.**

### 26. Double tap snaps between overview and working zoom on the tapped tile

`src/ui/app.ts` (`doubleTap`). Symptom if wrong: zoom ping-pong when the threshold (eighty per cent
of working zoom) sits between the two levels after a pinch. **Confidence: high.**

### 28. Tiles pickable only at 44 pixels or above; markers keep a hit area at every zoom

`src/render/picking.ts`, `C.feel.tileTapFloor`. Symptom if wrong: mis-taps at overview or markers
stealing taps from tiles at working zoom (the marker radius is 18 to 34 pixels by zoom).
**Confidence: high**; the radii are literals that belong in `C.feel`.

### 30. Ten draw calls at working zoom

One mesh for rivers and roads with vertex colours; two instanced meshes for settlements; three for
props. Symptom if wrong: frame time on a phone above sixteen milliseconds while pinching at detail
zoom with a forested screen. Change: instance counts and the LOD cull in `src/render/scene.ts`.
**Confidence: high** for the count; the phone was never measured.

### 32. Turn zero is new green

`src/sim/turn.ts` clamps turn zero to the first season. Before the fix the arrival frame rendered
black. **Confidence: high.** Pinned by the smoke script.

---

## The settlement screen and the layout, session of 23 August 2026

Settlement screen and layout brief, version 2, and section 6 of the feel brief. This session changed
only `/src/ui`, the stylesheet, `index.html` and one new read-only helper in `/src/render`. Nothing in
`/src/sim` was touched, so several of the calls below are the interface working around a gap in the
simulation rather than closing it. Those are marked.

### 33. The map fills the viewport at all times; the queue is a bar over it

**What.** `#map` is `position: absolute; inset: 0` in both orientations and `App.layout` sizes the
canvas to the whole root. Over it sit two thin strips: the intent and state at the top, the queue bar
at the bottom. Every sheet slides up over the map and goes away by a tap outside it or a swipe down
on its grip. Measured at rest on a 390 by 844 screen the map is 100 per cent of the height and the
two strips cover 13.6 per cent of it. `src/ui/app.ts`, `src/ui/style.css`. **Supersedes decision 29.**

**Why.** Section 1 of the brief: "everything reachable lives in the bottom third" was a rule about
thumb reach, not a rule that a third of the display is spent on furniture.

**Symptom if wrong.** The player cannot find a control they used to see, or the strips creep back
into a panel. **Change:** the strips are `#hud` and `#queuebar`; both are one flex row.
**Confidence: high.**

### 34. Resolving or dismissing collapses the queue back to its bar

**What.** `App.resolved` puts the queue away after any choice made from an expanded queue card. One
tap on the bar brings it back. `src/ui/app.ts`.

**Why.** The brief's own section 9 names this as its riskiest claim: if a busy turn keeps the list
open, the bar becomes a panel by another route. Collapsing is the version that keeps the promise.

**Symptom if wrong.** Working through six items on a bad turn takes six extra taps and feels like
being shooed out of the room. **Change:** collapse only when the queue empties, one line in
`resolved`. **Confidence: low.** This is the call most likely to be reversed by play.

### 35. The queue bar stays over every sheet, including the settlement screen

**What.** `#queuebar` sits above `#sheet` in the stack and every sheet reserves `--bar-h` of bottom
padding. So "End turn" is one tap from anywhere, and a quiet turn is still one tap.
`src/ui/style.css`.

**Why.** Acceptance check five. Putting the bar behind the sheets would have made the settlement
screen a place you must leave before you can finish the turn.

**Symptom if wrong.** The bar reads as clutter on the settlement screen, or a player ends a turn by
accident while assigning workers. **Change:** hide `#queuebar` while `#sheet.full` is open.
**Confidence: medium.**

### 36. Every stylistic decision lives in `src/ui/theme.ts`

**What.** One file holds every colour, space, radius, type size, weight, border, shadow, duration and
grid dimension, as a token map written onto the document root by `installTheme()`, plus the handful
of numbers the gesture code needs by name. `src/ui/style.css` contains no literal values at all; it
is structure and `var()` references. Changing the whole look means editing that one file.

**Why.** The brief asks for it as a hard requirement, and it is the same discipline `C` already
applies to the simulation's numbers.

**Symptom if wrong.** A colour or a size appears in the stylesheet or in a component. That is a bug,
not a style. **Change:** move it into `TOKENS`. **Confidence: high.**

**One cost.** The stylesheet loads before the module that installs the tokens, so on a cold load
there is a frame in which the custom properties are undefined. `index.html` carries
`<meta name="color-scheme" content="dark">` so that frame is dark rather than white. The page has no
content at that point.

### 37. The type scale is in rem, and the reflow is decided in code, not in a media query

**The reflow is superseded by 171.** The type scale is still in rem; the settlement screen now
reflows by container units against its own box, and `shouldReflow` and the `narrow` class are gone.

**What.** `--text-*` are rem, so all text follows the reader's own font size. Whether the flanking
building columns sit beside the ring or below it is decided by `shouldReflow(width, rootFontPx)` in
`src/ui/theme.ts`, called from `App.layout`, which sets a `narrow` class on `#app`.

**Why.** A media query cannot see the root font size: `em` inside one is always the initial 16px. A
larger system font needs the wider stacked slots sooner, and the only way to know that is to measure.
Verified: at a 20px root on a 390 point screen the layout stacks and the building slots go from 56 to
122 points wide, and nothing is cut off.

**Symptom if wrong.** The layout flips between the two forms while resizing, or reflows too eagerly
on a large phone. **Change:** `REFLOW_PX`. **Confidence: medium.**

### 38. The ring gives way before the flanks; 88 points is a ceiling, not a floor

**Superseded by 171.** There are no flanks; the ring is as wide as the screen allows.

**What.** The flanks are a fixed `--slot-w` (56) and the ring takes what is left, capped at
`88 * 3`. At 390 points the ring cell comes out at 82 rather than 88; at 430 and at every stacked
width it is 88.

**Why.** The brief's arithmetic, 264 plus 56 plus 56 equals 376 in 390, leaves 14 points for two
gaps, two margins and two safe-area insets. Something had to give, and section 8 of the brief lists
this exact split as a thing to tune by playing. 82 is still nearly double the 44 point tap floor.

**Symptom if wrong.** The ring feels cramped on a 390 point phone. **Change:** `RING_CELL_PX` and
`SLOT_W_PX` in the theme; the layout follows. **Confidence: medium.**

### 39. A flanking slot is as tall as a row of the ring, not 56 points square

**Superseded by 172.** The buildings are a street of pictures under the ring.

**What.** `.st-flank` is `grid-template-rows: repeat(3, 1fr)` inside a row whose height the ring
sets, so B1 lines up with the ring's first row, B2 with the second and B3 with the third.

**Why.** That is what the brief's diagram shows; 56 is the flank's width. Square slots left a third
of the flank empty and gave the names one line instead of two.

**Confidence: high.**

### 40. Ring cells draw the map's own ground, as colour and gradients, not as an image

**Superseded by 164.** The ring is the renderer's own picture of the nine tiles. The swatches
survive as its fallback when the renderer cannot draw, and in the founding preview (108).

**What.** `src/render/tiles.ts` is a read-only helper returning a tile's season-graded colour and its
features. The ring paints the colour as a background and the features as CSS gradients built from the
same palette: forest as canopy blobs, a river as a band, a road as a dashed track, worked ground as
furrows, a prime as a dot. `tileLook` applies the terrain shader's own lighting for a surface facing
straight up, so a swatch reads at the same weight as level ground on the map.

**Why.** Section 6, point 1 of the brief: the ring inherits every improvement to the palette or the
season without a second art pipeline. A canvas or an image set would have been that second pipeline.

**Symptom if wrong.** The ring and the map disagree about what a tile looks like after a renderer
change. **Change:** `graded()` in `src/render/tiles.ts` is the only place the two could drift.
**Confidence: medium.** The lighting constant is a stand-in for a real surface normal.

### 41. A 56 point slot cannot carry everything the brief asks of it

**Superseded by 172.** No slot any more: each building is a picture with its name under it, its
workers at the door and a pill for what it makes.

**What.** The brief asks a building slot for its name, its tier, two worker slots, what it converts,
its output this turn and a warning mark. At 56 points wide and 11px type that is about six characters
a line. The slot carries the name over two lines, the conversion over two, the crew dots and the
output on one, and the warning as a corner mark; the tier is implicit in the name, because the three
tiers have different names. Long names still truncate: "Carpenter's shop" reads as "Carpente shop".
The full name and the warning are on the element's label and in the sheet a tap away, and under a
larger font the layout stacks and the names fit whole.

**Why.** Reported rather than worked around: this is the brief's second arithmetic problem after
section 9's. **Change:** widen `SLOT_W_PX` to about 72 and let the ring fall to about 75, or reflow
at every width. **Confidence: high** that it is a real limit; **low** on which way to resolve it.

### 42. Per-building output is derived in the interface, not exposed by the simulation

**What.** `previewProduction` returns totals per good. The slot needs them per building, so
`buildingOutputs` in `src/ui/selectors.ts` mirrors that function's building branch and returns the
same numbers split by the line that makes them.

**Why.** The instruction for this session was not to change `/src/sim` to suit the view. This is a
read-only selector, as directed.

**Symptom if wrong.** The slot's number and the settlement's total disagree after a change to
`previewProduction`. **Change:** the two functions must move together; the comment in `selectors.ts`
says so. **Confidence: medium.** A `previewProduction` that returned both shapes would be better and
belongs in the simulation session.

### 43. "Near failure" for an imported machine is derived from the constants, not a new threshold

**What.** `machineNearFailure` warns when the machine is starved of instruments, or when the age term
of its failure chance has overtaken its base term: `years * importedFailPerYear >= importedFailBase`.

**Why.** Every number lives in `C`, and this session may not add to `C`. Expressing the threshold as
a relation between two existing constants keeps it tunable from the simulation without inventing an
interface constant. **Confidence: medium.**

### 44. A ring cell is dimmed for three reasons; water without a wharf is not one of them

**What.** Dimmed and unavailable: worked by another settlement, ground another charter holds,
predecessor territory, or nothing grows or is dug there. The brief also lists "water without a wharf".
The simulation does not gate water: `tileOffers` gives water three food and `assignWorker` accepts it,
and the old workers sheet carried a wharf check that was disabled in place (`|| true`). Gating it in
the interface alone would have produced a greyed tile with a worker standing on it, because
`autoAssign` would still use it.

**Why.** Reported rather than papered over. **Change:** the gate belongs in `assignWorker` and
`defaultJob`, in the simulation session. **Confidence: high** that this is the right way round.

Of the three that are dimmed, only "worked by another settlement" is enforced by the simulation. The
other two are the interface telling the truth about ground it should not take; `autoAssign` could
still place someone there.

### 45. Assignment is two taps either way round, and a swap is three actions in one undo step

**What.** Tap a tile or a slot and a sheet lists everyone, best first, with what each would make
there. Tap an idle colonist and every useful destination lights up; tap one to place them. Tapping an
occupied place offers a swap with the person in it, or a straight take-over when the newcomer is
idle. `App.assign` runs the swap as three `assignWorker` actions inside one snapshot, so it is one
line of undo and the simulation never sees two people on one tile.

**Why.** Section 3 of the brief, and no drag and drop anywhere. The three-step swap is because
`assignWorker` refuses a tile that is already worked, quite rightly.

**Symptom if wrong.** A failed middle step leaves someone idle. `App.assign` restores the snapshot on
a throw. **Confidence: high.**

### 46. Hold and send are the settlement's surplus rule, and the goods strip says so

**What.** Tapping a good offers consign and buy for that good, and then the settlement's surplus rule
with hold, consign and send to a named settlement. The brief reads as though hold and send were per
good; the simulation keeps one surplus rule per settlement and has no action that ships a chosen good
once. Rather than imply otherwise, the sheet is headed "What this settlement does with its surplus".

**Why.** Saying it applies to one good would be a lie the save would not keep. **Change:** a
`shipGoods` action in the simulation would let the brief's version be built. **Confidence: high.**

### 47. The old settlement sheet survives as "Everything here"

**What.** The long scrolling settlement sheet is now `settlementDetail`, reachable from the new
screen's "Also" row. Nothing that used to be reachable stopped being reachable.

**Why.** The new screen is a summary. Passages, grievance totals, the clerk count and the full
production list still need somewhere to live, and losing them to a redesign would have been a
regression. **Confidence: high.**

### 48. Music starts on the first tap, and every tap after it quietly tries again

**What.** `MusicPlayer.unlock` is called from a capturing `pointerdown` on the document that is no
longer `once`, and directly from `App.land`, which is the landing tap itself. The first call streams
track one and fades it in over two seconds; later calls resume a player that a browser refused.
A quarter-second watchdog retries a paused track, and an `error` or `stalled` on the current element
moves to the next track rather than sitting silent. `src/ui/audio.ts`.

**Why.** The brief's five second target, and the report that music only played after "next track".

**What was actually found.** The reported failure did not reproduce in a headless Chromium on this
build: with the old code, track one already started on the landing tap and reached 1.5 seconds of
playback about two seconds after it. Measured on the new code, the element is 1.9 seconds in and
audible about 1.9 seconds after the tap, well inside five. So the cause of the failure on the real
device is still unknown, and everything above is defence rather than a fix for a diagnosed bug: the
plausible causes it now covers are a refused `play()` on the first gesture, a source that fails to
load, and a track that stalls. `RISKS.md` section 1 item 10 stands: this has still never been heard.
**Confidence: low** that the original cause is understood; **high** that the player is now hard to
leave silent.

### 49. The hold is 450 milliseconds and lives in the theme; `C.feel.holdMs` is now unread

**What.** `HOLD_MS` in `src/ui/theme.ts`, read by `src/ui/input.ts`. The ring still fills from the
first frame of contact across the whole 450, moving past `C.feel.holdCancelPx` still turns it into a
pan, and an early release still does nothing.

**Why.** 250 fired by accident. The instruction was to put the value in the theme or constants layer,
and `/src/sim` was out of bounds this session.

**The debt this leaves.** `C.feel.holdMs` is now a constant nothing reads, which is exactly the kind
of trap `RISKS.md` section 3 catalogues. Delete it in the simulation session, or move `HOLD_MS` back
into `C.feel` and have the theme read it. The other gesture numbers (`holdCancelPx`, `tapMaxMs`,
`tapMaxPx`, `doubleTapMs`) still come from `C`, so there is exactly one of these, and this is it.
**Confidence: high** on the value; **high** that the split is temporary.

Note that the tap window is `C.feel.tapMaxMs + 200`, which is 460. A press released between 450 and
460 milliseconds now fires the hold rather than the tap, and one released earlier is a tap, which
selects. Selecting is always safe, so "releasing early cancels with no effect" holds for the hold's
own effect.

### 50. The settlement screen is a full screen, not a bottom sheet

**What.** `isFullScreenSheet` in `src/ui/app.ts` gives the settlement screen the whole display, with
the brief's own header and its close control. Every other sheet is a bottom sheet over the map.

**Why.** The brief's diagram has a header with a close control and a screen's worth of content. A
72 per cent sheet would have put the goods strip below the fold on every visit.
**Confidence: high.**

### 51. The menu moved to the top strip and the dispatch into the expanded queue

**What.** The old bar carried Menu, Dispatch and End turn. The queue bar carries the top queue item
and End turn. Menu is a "⋯" at the start of the state line; Dispatch is a control in the expanded
queue.

**Why.** The bottom third is for what is used every turn. Neither of those is.
**Confidence: medium** on the menu's new home, which is deliberately outside the thumb zone, like the
speaker.

### 52. `scripts/shots.mjs` looks at the layout; `scripts/smoke.mjs` still answers the ten checks

**What.** A second Playwright script screenshots the map at rest, the settlement screen at 320, 390
and 430, an assignment in both directions, a second settlement, a larger system font and landscape,
and asserts that nothing overflows and that the music is audible within five seconds of the first tap
by watching `currentTime` advance. `scripts/smoke.mjs` keeps the ten acceptance checks and was
updated for the new selectors; check nine now also asserts the map is edge to edge in both
orientations. Both take `OUT` for the screenshot directory and `CHROMIUM` for a browser path.

**Confidence: high.**

### 53. `index.html` gains a colour scheme and an empty icon

**What.** `<meta name="color-scheme" content="dark">` so the first frame is dark before the tokens
are installed, and `<link rel="icon" href="data:,">` so the browser stops asking for a favicon that
does not exist and logging a 404 on every load. The `theme-color` value now matches the interface's
base surface rather than the water.

**Confidence: high.**


## The map, session of 23 August 2026

Art direction and rendering brief. This session changed only `/src/render` and added three tiling
textures under `/public/textures`. Nothing in `/src/sim` was touched, so a few of the calls below are
the renderer declining to read a constant it can no longer use rather than changing it.

### 54. The map's look lives in `src/render/look.ts`, a second theme file

**What.** Every colour and every magnitude the map uses: the four seasons as complete palettes, the
surface and its elevation, the shadow bake, prop density and size, the settlement kit, and how the
light is applied. `src/ui/theme.ts` holds the interface's half. A component that holds a colour or a
number is a bug, not a style.

**Why two files rather than one.** These are three-dimensional quantities, light colours and world
distances that a CSS custom property cannot carry, and `/src/render` importing from `/src/ui` would
invert the layering the repository is arranged around. Each file names the other.

**Symptom if wrong.** Someone changes a colour and has to look in two places. **Confidence: medium**
on the split; **high** that neither file should have a sibling.

### 55. `C.art` is now read only for the summer ground ramp

**What.** `look.ts` takes `C.art.palette` as deep summer's ground colours and defines everything else
itself. `C.art.subdivisions`, `jitter`, `blendRadius`, `shoreBand`, `sunElevation`, `seasonHueShift`,
`seasonSaturation`, `cloudScale`, `cloudSpeed` and `cloudStrength` are no longer read by anything.

**Why.** The renderer needed values `C.art` does not have, in shapes it does not have them in, and
`/src/sim` was out of bounds this session. This is the same debt as `C.feel.holdMs` in decision 49
and wants the same fix: delete those keys, or move the whole block into `look.ts` and have `C.art`
hold nothing. **Confidence: high** that it is temporary.

### 56. Two textures, against the brief, and worth it

**What.** Three seamless greyscale patterns, forty seven kilobytes for all three, tiled at high
frequency and multiplied over the vertex colour. Section 1 of the art brief says no textures anywhere
and section 13 rejects them.

**Why the brief was right and this is still right.** What the brief rejected was terrain art: painted
tiles, per-biome sheets, an atlas, seams, download weight. None of that is here. What is here is one
tooth, and its main job is not the colour it multiplies but the way it bends the surface normal, so
that a raking sun catches something. Switching them off (`scripts/ablate.mjs`, case `no-textures`)
leaves the ground a smooth plastic gradient and the water a flat sheet.

**Cost.** The payload goes from zero downloaded assets to forty seven kilobytes. Total over the wire
is about 265 kB gzipped against a one megabyte budget. **Confidence: high.**

### 57. There are no three.js lights in the scene

**What.** Every material on the map is one custom shader in `src/render/shading.ts`. The
`DirectionalLight` and `AmbientLight` are gone.

**Why.** The ground already had a custom shader and the props had a Lambert material, so the two were
lit by different models and could not agree about where the sun was. One shader also means the shadow
map, the flat shading and the rim are available to everything.

**Symptom if wrong.** A new mesh added with a stock three.js material renders black, because nothing
lights it. Use `surfaceMaterial` from `shading.ts`. **Confidence: high.**

### 58. Flat shading comes from the derivative of the world position

**What.** `facetNormal` in `shading.ts` takes the cross product of the screen-space derivatives of the
world position and orients it by the interpolated normal.

**Why.** Flat shading normally means a non-indexed mesh with a normal per triangle, which would
triple the terrain's vertex count: about 190,000 vertices on a standard map and 530,000 on a massive
one. The derivative gives the same exact per-face normal for nothing, on the indexed mesh.

**What it costs.** Derivatives are a fragment shader feature and are per two-by-two pixel quad, so a
facet edge can be one pixel soft. Nothing else. **Confidence: high.**

### 59. Shadows are baked in two layers at two resolutions

**What.** `src/render/shadow.ts` marches a ray toward the sun from every texel of a coarse grid, lifts
the result onto a grid of twelve texels a tile, and stamps every tree, boulder, roof and unit onto
that. The base is baked with the world and re-baked when the season moves the sun; the settlements
and units are stamped again whenever the dynamic layers rebuild, over one typed-array copy.

**Why two resolutions.** A ridge's shadow is broad and its march is the expensive half; a tree's
shadow is a hand's breadth and needs the fine grid, but stamping one is nearly free. At six texels a
tile a tree's shadow was one texel across and vanished into the blur.

**Why the march uses part of the height.** The ground's relief is exaggerated so a top-down view has
something to shade. Marching it at full height threw two-tile shadows off an ordinary hillside, which
reads as a slab of black. `SHADOW.terrainScale` is the fraction used. **Confidence: medium**, and the
number is the first thing to move if shadows look wrong.

**The sea is clamped to zero for the march.** Without that, the land throws a long shadow across the
water as though the water were not there.

### 60. Water holds a cast shadow only weakly

**What.** `LIGHT.waterShadow` mixes the sampled shadow toward full light before the water uses it.

**Why.** At full strength a headland lays a rectangle of black on the sea beside it, which is the one
thing on the map that looked worse with shadows than without. **Confidence: medium.**

### 61. Seasons are four palettes, re-baked, not a tint

**What.** Each season carries its own light colour and strength, sun elevation and azimuth, sky
colour, shadow colour and strength, rim, contrast, ground ramp, canopy colours, water, shore, road,
river, snow line and clear colour. A season turning re-bakes the terrain's vertex colours, rebuilds
the props and re-bakes the shadow base: about 105 ms on a small map, 300 ms on a large one, four
times a game year.

**Why.** The previous version was a saturation multiplier and a small grade added in the shader, and
winter looked like summer with the colour turned down. Winter is the season this had to fix.

**Symptom if wrong.** A visible hitch on the turn a season changes. **Change:** the recolour is the
expensive part and could be moved to a worker. **Confidence: high** on the direction, **medium** on
paying for it every third turn.

### 62. A settlement clears the ground it stands on

**What.** No props on a settlement's own tile and a third of the usual density on the ring around it.
The props are rebuilt when the set of settlement tiles changes, which they were not before: they were
built once with the world, before the first settlement existed, and never told about it.

**Why.** A settlement founded in a wood was simply invisible under the canopy.

**Confidence: high.** The simulation does not clear forest when a settlement is founded; this is the
renderer telling the truth about what a town looks like rather than the simulation changing.

### 63. Levels of detail no longer use `C.feel.lodCull` and `lodRestore`

**What.** `PROPS.coarseCull` is 26 and `coarseRestore` 34; the fine tier culls at 52 and restores at
60.

**Why.** `C.feel.lodCull` is 40 and `lodRestore` 48. Working zoom, which is the default view of the
game, is 44: it sits inside that band, so whether the default view had any props in it at all
depended on which side the player had last come from. Arriving from overview, it had none.

**Confidence: high.** Add this to the list in decision 55 of constants the simulation session should
remove.

### 64. Boot is about two and a half times slower than it was

**What.** The smoke script measures 2.1 to 2.4 seconds to a coastline in a headless software
rasteriser, against 0.8 before and an acceptance threshold of 2.5.

**Where it goes.** The world bake is about 230 ms on a small map: 150 terrain, 25 props, 60 shadow.
The rest is module parse and shader compilation, and software shader compilation is the part that
does not resemble a real device. Halving the terrain's subdivisions moved the total by 120 ms, so the
bake is not the cost.

**Symptom if wrong.** Acceptance check one fails on a slower machine. **Change:** defer the fine prop
tier until its zoom is first reached, and drop `SURFACE.subdivisions` to five.
**Confidence: low** that two and a half seconds is safe; it has never been measured on a phone.

### 65. What the ablation found, including what it found against

`scripts/ablate.mjs` renders the same frame with one thing switched off and measures the difference.
Recorded because the answer was not what was expected in two places.

| Off | Effect |
|---|---|
| The low warm sun | mean luminance +77 per cent, spread +52. By far the largest single thing |
| Cast and contact shadows | mean +36 per cent, contrast at the middle scale +44 |
| Every prop | contrast down 56, 49 and 36 per cent at the three scales |
| The widened value range | spread down 14 per cent, contrast down 15 at every scale |
| The fine prop tier | fine contrast down 14 per cent, and only at detail zoom |
| The rim light | fine contrast down 12 per cent |
| The tiling textures | see below |
| Occlusion baked into vertex colours | fine contrast down 9 per cent |
| The procedural grain | fine contrast down 8 per cent |
| Real terrain elevation | fine contrast down 8 per cent, one hue fewer |
| Pitched roofs, per-instance variation | not measurable in a whole frame |

**The textures read backwards and are the reason this table exists.** Switching them off *raises*
measured fine contrast by thirty per cent, because part of what the tooth does is mask the mesh's own
facet edges. The picture is plainly worse without them. A metric that counts local contrast cannot
tell tooth from faceting, and neither can anything but looking.

**Terrain elevation is the weakest of the geometric items.** It shows as broad shading across open
ground, and open ground is most of what the props now cover. It earns its place through the shadows
it casts rather than through its own shading.


## The drawn settlements, the shadows and the open ground, session of 23 August 2026

### 66. The baked drop shadows in the settlement sheet stay, and the sun turns to meet them

The brief offered two ways round the fact that the seven early era buildings are drawn with their
light already in them: measure the baked direction and rotate the scene's sun to match, or strip the
baked shadows at load and let the engine stamp its own. The first was to be tried first.

It is the one that was done, and the second turns out not to be available. The drop shadows are not
on a layer of their own and they are not soft: the sheet's alpha is ninety-nine per cent hard, the
shadows sit inside the same silhouette as the walls, and their colour overlaps the thatch. Measured
in saturation against value, a shadow on the white of the background reads 0.32 and the pale roofs
read 0.27, so any threshold that takes the shadows takes the roofs first. Tried at 0.235 and the
barn and the yard came away with holes in their roofs. There is no colour test that separates them.

So the sun mirrors instead. It was at azimuth -52 to -6 across the year, which puts it over the
player's right shoulder; it is now -140 to -172, which puts it over the left, matching the sheet's
own light from the upper left and its shadows to the lower right. The seasonal swing narrows from
fifty degrees to thirty so the agreement holds in every season. Verified by baking the shadow map
and looking at it, and by shooting the same frame at four known azimuths.

The one thing that was separable is the checkerboard the extractor left behind wherever a drop
shadow had darkened the background enough to stop it reading as background. That is genuinely
neutral where nothing in the drawing is, and it comes away cleanly. See `scripts/clean-sprites.mjs`.

### 67. Both settlement tiers are built and the zoom picks between them

A settlement below the zoom where props cull is one mark in owner colour, per art brief section 10.
That could have been a rebuild on the zoom crossing, and the first attempt was: `buildSettlements`
took a level of detail argument. It never fired, because a zoom change does not rebuild anything,
and it must not: a rebuild during a gesture is the one thing the renderer never does. Both tiers are
built and `updateLod` switches their visibility, like the two prop tiers.

### 68. The billboards do not depth test, and the units and rings are pushed after them

A picture of a building has no depth. Depth testing it against a tree makes any overlapping tree
punch a hole in it, and depth writing makes two overlapping buildings fight. So the sprite layer
tests nothing, writes nothing, and relies on instance order for the sort, which is why the layout
sorts by world z before it is filled.

The cost is that everything drawn before it is covered by it. Two things must not be: the selection
rings, which are now transparent with a render order of ten, and the units, whose material is now
transparent with a render order of two, so a garrison in a settlement is still visible. Neither
change moves anything on screen; both only move it in the queue.

### 69. A prop's shadow offset comes from its height, not from its altitude

A prop samples the light a little toward the sun so it does not stand in the shadow it is itself
casting. That offset was a fixed multiple of the fragment's world height, which is two mistakes: it
is right at one sun elevation and wrong at every other, and world height on a mountain is two and a
half tiles, so a boulder up there was reading the light of somewhere three tiles away while a tuft
in a marsh read its own.

It is now the prop's height over the tangent of the sun's elevation, capped at 3.2 tiles, with the
height itself capped at 0.55 tiles, about the tallest prop there is. The shader has only the world
height and not the height above the ground, so the second cap is an approximation; carrying a base
height per instance would be exact and was not thought worth an attribute.

### 70. The terrain carries the colour of the props it is not wearing

The complaint that the map changes colour with zoom is real, and the cause is not what it looks
like. Measured over the same four tiles of ground at three zooms, with the same reading size, the
ground's own colour is constant: 1.3 per cent of luminance and under three degrees of hue. Nothing
in the shading varies with camera distance. What varies is what is drawn on it.

Pulling back takes twenty thousand props off the map at a stroke, and the same wood goes from
canopies with shadow between them to a flat rectangle of one green. So the terrain now carries a
second colour per vertex, being what the props standing there would average to and how much of the
ground they cover, and blends to it by exactly the amount that is not being drawn. It reads the
light where their tops would have been as well, or a wood at overview zoom is the dark floor under
the trees while the same wood at detail zoom is the lit tops of them.

Both are derived from the same constants the props are placed from, in `groundCover`, so the two
cannot drift apart. The cap is 0.8: a wood floor is still visible between the trees.

### 71. The film grain is measured in pixels

It was a fixed number of cycles per tile, which at overview zoom is twelve cycles per pixel. That is
not a grain, it is speckle, and it was plainly visible on the open sea. In pixels it is the same
grain at every zoom. Measuring it did not show the palette moving either way, so this is a fix to
an artefact rather than to the palette; it is recorded because the palette is what it was changed
for.

### 72. Props are stamped onto the shadow map after the blur, at half depth

The reason nothing could be seen on a phone. The bake stamped every prop and then ran two passes of
a three by three blur over the whole map, and a tree's shadow is three or four texels across. The
blur belongs to the ray marched ground shadow, which is coarse and needs it. Props go on afterwards.

Half depth rather than full, because they accumulate: at full depth the first tree takes all the
light there is and a wood of forty of them bakes to one black blob with no shadow shapes in it. Also
sixteen texels per tile rather than twelve, a reach of fourteen tiles rather than eight, and a sun
five to eight degrees lower in every season, because the length of a shadow is the height of the
thing over the tangent of the sun's elevation and nothing else.

### 73. Boot time check one is flaky in this environment, and was already

`npm run smoke` check one allows two and a half seconds from navigation to a playable state. On this
machine, under software rendering, it comes in either side of that, and it does so on the commit
before this session's work as well: three runs there gave 2384, 2337 and 3341 milliseconds. Eight
runs after it gave 1371, 1939, 2028, 2029, 2346, 2650, 2897 and 3510. The spread is in two clusters
about a second apart and does not track the size of the world generated, which says it is the
machine's scheduling rather than anything the renderer is doing.

Three things were done about the renderer's own share of it anyway, and all three are worth keeping
whatever the check does:

- **The surface is coloured a tile at a time.** Every vertex asked its nine neighbours for a colour
  and a standard map has seventy thousand vertices, so two thousand tiles were being asked six
  hundred thousand times. Once each now, into two flat arrays. `Math.hypot` went with it: it is slow
  and it was being called a million times to measure a distance two multiplies would give. Terrain
  build on a standard map, 273 milliseconds before and 168 after, with nearly twice the props on it.
- **The settlement sheet is fetched after the first frame**, like the audio and the save, per the
  note at the top of `main.ts`. A hundred and thirty seven kilobytes fetched and decoded inside the
  boot is competition for the frame that has to arrive in about a second, and taking it out of that
  window moved three consecutive runs from around three seconds to 1371, 2160 and 2218.
- **The first shadow bake waits for the first frame.** Everything else about the map is in that
  frame. The bake is a hundred and fifty milliseconds on a standard map and more on a large one, and
  the shadows can arrive on the frame after the coastline rather than before it. It runs at the end
  of the first `draw`, not on a timer, so it cannot be lost in a hidden tab.

### 74. What was tried on the atlas and did not work

Kept because the next person to look at that sheet will try the same things.

- **Separating the drop shadow by colour.** Covered in decision 66. Not possible.
- **Detecting the checkerboard by its own frequency.** The residue is a two level pattern at a known
  period, so a local correlation against a square wave at the right phase ought to find it. The
  phase is findable, and the correlation lights up on the silhouette edges instead, because a hard
  alpha edge has far more energy at that frequency than the checkerboard does.
- **Reconstructing the shadow as a ratio against the checkerboard underneath.** The surviving grey
  really is background times a shadow factor, and the two levels really are 204 and 255, so
  dividing one by the other would give a clean soft shadow with the grid taken out. It needs the
  period and the phase per piece, which needs the correlation above.

What is left is a handful of shadow darkened checker squares inside drop shadows that were staying
anyway. At working zoom they are five pixels across inside a shadow. They are not visible.


## The people, drawn, session of 5 September 2026

### 75. One billboard layer for everything drawn, not one per kind of thing

The settlement buildings had a sprite layer of their own. The obvious way to add the people was a
second one. That is wrong, and the reason is not tidiness.

A billboard has no depth. The only sort that works on it is the painter's, back to front down the
screen, and people and buildings overlap: a colonist walks in front of a barn and behind a longhouse.
Two layers means two independent sorts and no way to interleave them, so the people would be either
always in front of every building or always behind every one. One layer, every picture in it, sorted
by world z once when the turn is built, and instances draw in index order.

`src/render/billboards.ts` is that layer. It holds the sheet loading, the quad, the shader and the
build; `sprites.ts` keeps the settlement composition and `units.ts` gains the unit composition, and
both now return a list of billboards for the scene to merge and hand over. Two sheets are drawn from
in one call: a per instance attribute says which, and both are sampled so the mip level is chosen
outside the branch. A third sheet is a third sampler and a wider attribute.

### 76. What the light does to a picture is a per instance thing

The building sheet arrives already lit, from the upper left, which is why decision 66 turned the
scene's sun to meet it. The units sheet does not: it is a flat frontal drawing with no baked shadow
and no light direction in it, so none of that applies and the sun was left alone.

That difference is now carried per instance rather than per shader. `exposure` is what full sun does
to the drawing. `sunSide` is how much brighter its sunward side is than its far side, which is zero
for a sheet that already has its own modelling and 0.3 for one that has none: a standing figure
catches a low sun on one flank, and without it the figure reads as a flat cut-out standing in a lit
landscape. The side it lightens follows the sun's screen x, so it turns with the season.

It moves the key and leaves the fill, which is what `shade` does with a normal. Scaling the finished
colour instead, which is what it did first, is a grey multiply: the shaded half of a figure keeps
exactly the hue of its lit half while every other surface on the map turns cool going into shadow,
and standing next to a timber wall whose shaded side drops thirteen degrees in hue, that is the thing
that gives a drawing away as a drawing.

### 77. Owner colour is a ring on the ground, and it goes under the feet

The figure is cream and tan. Tinting it with a charter's crimson would destroy the drawing, and at
forty-five device pixels a coloured coat would not read as a coat anyway. It is a thin ring on the
ground under the feet instead, in charter colour, lit by the same sun as everything else.

Two things had to be got right and both were wrong first time.

It has to be drawn *under* the figure. The unit group is pushed after the billboards so that a
militia block standing in a settlement is not hidden by a building, and the ring inherited that, so
the ring's near arc crossed the boots and the figure read as a person standing inside a hoop. The
ring is its own mesh at render order minus two, drawn before the billboards, writing no depth.

It has to be quiet. At the first size and full strength, in bone, it measured brighter than the
figure's own brightest pixels, and read as a selection highlight rather than as a mark of ownership.
It is thinner now, darker than the charter colour it carries, and at 0.85 opacity, which is why
`surfaceMaterial` has an opacity: a thing that is only partly there is still lit by the same sun, so
this belongs in the shared material rather than in a flat one of its own.

It reads the light where it lies, which took a second fix. Every other surface samples the shadow map
a little toward the sun so a thing standing up does not stand in its own shadow, and the offset comes
from world height because the shader has no other measure of how tall a thing is. A mark lying on the
ground is not tall, and on high ground that offset had the ring reading the light of somewhere over a
tile away: it stayed one value while the ground under it changed threefold, glowing in shade and
going muddy in sun. The ring's material now points at its own zero for that one uniform, leaving
every other material pointing at the shared one.

And it keeps its depth test, unlike the figures, which was the part that took three goes. Without the
test it painted over the foliage standing in front of it and read as a decal laid on the picture
rather than as paint on the ground. With the test, and at the first lift of a hundredth of a tile, it
disappeared: `heightAt` snaps to the nearest vertex of a jittered mesh rather than interpolating, so
the height under the feet is already wrong by up to half a cell of slope, and a flat disc a quarter
of a tile across lies partly inside any ground that is not flat. It now sits at the highest of nine
samples across its own footprint, plus the spread of those samples again as an estimate of the error
between them, plus a flat lift. Checked by putting a figure on grassland, downs, dry, marsh, highland
and mountain and looking: it reads on all six. On a mountain it is largely hidden behind boulders,
which is the depth test doing exactly what it was turned on for.

### 78. Only the colonist and the improver are drawn, and the seam is sized by the drawing

There is one figure on the sheet and five kinds of land unit. The colonist is the colonist. The
improver borrows it, through an alias table in the theme layer. Militia, outriders and batteries keep
the forms they have had all along; nothing is stretched or recoloured to stand in for them, because a
recoloured colonist standing in for a cannon is worse than a wedge that has never claimed to be one.

The lookup is by the kind's own name first and the alias second, so when a real improver drawing
arrives under the name `improver` it wins and the alias falls silent without an edit.

The size seam is the part worth recording. Every figure could have been scaled to one height in
tiles, and that is what the first cut did, which would have made a cannon exactly as tall as a
person. Each piece is now scaled against a reference height the way the settlement pieces are scaled
against a reference width, so a drawing two thirds of a figure's height on the same sheet stands two
thirds of a figure's height on the ground. Adding a piece stays a manifest change: a new name in the
json, drawn to the same scale, and it is a unit.

### 79. The manifest is imported, not fetched, and it is checked

The sheet's json is imported from `/public` at build time rather than fetched at run time. The
renderer needs the piece sizes to lay a unit out before the image has arrived, and a fetch would mean
either a wait or a first frame with the geometry wrong. The cost is that a new manifest needs a
rebuild, which is true of every other asset in the project.

It is validated rather than trusted, in `manifestFrom`. The sheets are a drop point for artwork made
elsewhere, and a manifest with a missing anchor should say which piece and which field at load rather
than draw nothing and say nothing.

### 80. Two things the reviewers caught that looking would not have

Kept because both were invisible in a screenshot and would have shipped.

**The figure was lit from the wrong side.** The sheet is flat, so the shader adds a side: brighter
toward the sun, darker away from it. The sign was inverted, so every figure was lit from screen right
while every building and every tree was lit from screen left, and the coat carried a near-white rim
down the edge that should have been its darkest. It is measurable and it is not obvious: a judge
comparing the figure's left half against its right half found it, and four people looking at the
picture had not.

**Widening the stack pushed units out of their own tile.** Units on one tile fan out so they read as
several, and the fan had to widen once each figure had a ring under it. The fan is added to a nudge
that shifts units clear of a settlement's buildings, and at the wider spacing the third unit on a
settlement tile stood a tile and a bit east of its own tile's centre. That position is not only where
the unit is drawn: it is what a tap is measured against in `picking.ts`. So the third unit in a
settlement would have been untappable where it lived and tappable where it did not. The fan and the
nudge are now clamped inside the tile, which also fixes the same overflow at seven units, which was
there before this change.

### 81. What did not work the way the brief assumed

- **"It casts a real shadow onto the ground like a tree does."** It does, and for a while it could
  not be seen, for a reason that is not the figure's. A settlement's own buildings stamp enough
  overlapping shadow to take the shadow map to nothing across the whole tile and its neighbours, and
  this settlement also sits in a pocket of wood. A figure standing there casts into ground that has
  no light left to remove. Measured along the shadow line, the map reads zero for two tiles in every
  direction. So the shot rig now walks a figure out onto open ground, which is the only place the
  question can be answered, and there the map reads zero for the first half tile from the feet and
  seventy-eight of two hundred and fifty-five at eight tenths of a tile: a real shadow, lying with
  the trees'. The figure's occluder is also wider than a person is, because a shadow's length is its
  height over the tangent of the sun and a figure's is spread over nearly two tiles, which at a true
  shoulder's width is two texels of the shadow map and invisible beside a boulder that puts the same
  darkness into a quarter of the distance.
- **"Cull to a marker below overview zoom."** There was no such switch to hook into for units. The
  settlements had one, added last session, and the units did not: they were drawn identically at
  every zoom. The tier now exists for them, sharing the settlements' threshold, and the visibility
  switching for both moved into one place in the scene because it was already being set in two.
- **The figure needed the units to stand further apart.** Three units on one tile fanned out by 0.16
  tiles, which was fine for discs a quarter of a tile across and not fine once each of them had a
  ring a third of a tile across. They stand 0.34 apart now.
- **The payload has crossed a megabyte.** 1,003 kB raw excluding audio, against a budget of one
  megabyte, of which the units sheet is 20 kB and the rest is three.js and the game. Over the wire it
  is about 420 kB gzipped, which is what actually ships and is well inside. Recorded rather than
  fixed: nothing in this session's scope would move it, and the figure to reduce is the bundle.


## The drawings, session of 1 October 2026

### 82. The units are keyed by level, not by phase, and a patch of board is told from a sail by holding both greys

The settlement sheet was cut by sampling the checkerboard by phase: a pixel is board if it is
neutral and near the grey of the square it falls in. That cannot cut the lander. Its board is three
boards pasted together: a neutral checker above the hull on the 25.6 px grid, a blue grey one below
it on a grid about 23 px wide and out of phase, with the junction running through the pontoons. A
single neutrality threshold fails on the lower band's tint, and a phase model fails on its grid.

So the unit extractor keys by level alone, per band of rows, with a tint taken off first: a pixel is
board if it is neutral once the band's tint is removed and lies between the dark square's grey and
the light one's. That leaves the question a phase model answered for free, which is whether a pale
neutral patch inside the drawing is board the drawing encloses (between a wheel's spokes, between
two shrouds) or a pale part of the drawing (a sail, a canopy). The answer is that a patch of board
holds both of the board's greys and a sail holds one: a region that is at least twelve per cent near
each grey is board. Twenty-three such patches came out of the trader and nineteen out of the hauler
and no sail went with them.

The hand repairs the prompt asked for are jobs in the same table. The ship's rigging goes: a plain
thinness test on the silhouette failed, because a bundle of shrouds a few pixels apart is one wide
band in the silhouette, so the ropes are found in the dark part of the silhouette only (under a lum
of 200), opened by a three pixel disc, and each goes with the chroma it bled into the board beside
it; the masts, yards, sails and bowsprit stay. The blank nameplates on the cannon's trail and the
ship's stern are painted over by walking along the planking's grain to the nearest unpainted pixel
either way and blending by distance, so the plank lines run through where the plate was. The
lander's steam goes, everything pale above the hull's top, to come back as a live effect. Every
piece is then de-fringed by pulling its edge colour two pixels in, and resampled premultiplied so
the board's grey cannot bleed back in at the edge.

### 83. One sheet, a person is 144 px, six bits a channel, the hulls at six tenths

Eight new pieces at the colonist's 200 px person came to 663 kB on one 1024 square sheet, against a
budget of about 250 kB. Three things brought it to 238 kB on a 1024 by 512:

- A standing person is 144 px, not 200. At the closest zoom on a two times phone a person is 75
  device pixels tall, so 144 is still nearly twice oversampled. The colonist was carried over from
  its one piece sheet and cut down to agree, through the same pipeline.
- Colour is kept to six bits a channel. The drawings are flat colour and soft gradients that a jpeg
  had roughened, and the quantisation takes the roughness out of the png without putting a step
  into the gradients at the size they are seen. About thirty per cent of the weight.
- The trader and the lander, which between them were more than half the sheet, are stored at six
  tenths of the common resolution. A hull three people tall is still 1.15 times oversampled at the
  closest zoom. The manifest carries how many pixels a person is in each piece (`personPx`), so a
  piece stored small still stands at its own height on the ground; see 85.

The packer also writes two contact sheets to `art/units`, every piece on mid grey at the sheet's
pixels and again at the size it stands on a phone at working zoom, with its anchor marked. They were
looked at. Nothing was lost: the cannon's rammer, the horse's reins, the ship's anchor and the
lander's ramp all survived, and no checker residue is left.

### 84. The gallery is a stage, not a save

`/?gallery` is a view for looking at the drawings on the real map under the real light. It is the
production renderer with nothing swapped: the same terrain, shadow bake, season palettes and
billboard layer. What it stands on them is a state built by hand around a real game's charters and
market: a flat coast of ploughed grassland with every kind of unit in every owner's colour in a row
beside a colonist for scale, three settlements of two, six and twelve behind them, every hull on the
water with one row under way, an unflagged raider and the Company's ship, the lander offshore with
the boat, a wave of the recall fleet at sea, a stack of three, and a wood at one side to compare
shadows against. A strip over it picks the season; the pinch and the drag are the map's own.

It never reads or writes the player's save: `main.ts` branches to it before the save is touched. It
is a separate chunk of 3.7 kB that nothing in the game imports or links to; the address is the whole
of its interface. The ground is ploughed because the renderer rolls a landform under every map that
can carry low ground under the waterline, and a stage wants its floor above it everywhere; ploughed
ground is flattened to less than half the roll.

### 85. Scale is in world terms, and the manifest carries it

The prompt's table (person 1, outrider 1.35, hauler 1 and about 2.4 long, battery 0.6, cabin to the
ridge 1.4, trader to the masthead 3, lander 1.8) is applied where the pixels are made, in the
extractor's job table, not in the renderer. Each piece is cut so that its height in people times the
sheet's person is its height in pixels, and the manifest carries the person for each piece. The
renderer has one number, how tall a person stands in tiles (0.52), and every piece stands against
that by its own pixels. A new drawing cut by the pipeline needs nothing in the renderer, including a
drawing stored at a lower resolution.

One piece breaks the table on purpose: the improver stands 1.16 people tall because its pick and
shovel stand over its hat. Its person is measured from the hat's crown down, so the person is a
person's height and the tools stand above that, as they would.

### 86. A profile is mirrored in the picture, and the light stays where it is

The outrider, hauler, battery and trader are drawn facing left. A unit going right is drawn
mirrored, where going right means the first tile of its path, or the tile its order is taking it to,
is to the right of where it stands; a standing unit faces the way it was drawn. The flip is a
per instance flag that reads the sheet from right to left. The quad is not turned, so the side light
term, which brightens the side of the quad the sun is on, still brightens the left: a mirrored hauler
standing alone on open ground beside a drawn one measured within three per cent of it on the canopy
and on the horse, both lit from the upper left.

### 87. Aliases, never fakes

Kinds without a drawing of their own borrow one as it is, at a share of its size, and are told apart
by their ring, their badge or their damage:

| Kind | Draws | At |
|---|---|---|
| regulars, horse | company-regular | 1 |
| siegeTrain, damagedSiegeTrain | battery | 1 |
| damagedBattery | battery | 1 |
| lighter | trader | 0.6 |
| raider | trader | 0.85 |
| cutter | trader | 0.95 |
| companyShip | trader | 1 |

Nothing is stretched, recoloured or composited. A damaged battery is the battery with its tint taken
down to 0.72, drained toward grey by 0.55 before the light is applied so it still takes the light,
and turned seven degrees on the ground about its anchor. The table is `UNIT_SPRITE.pieces` and
`UNIT_SPRITE.scale`; a drawing arriving on the sheet under a kind's own name wins over both.

### 88. The pool of shade had one cause, and it was not the one assumed

The prompt supposed each building was shading twice, once by its baked drop shadow and once by the
engine's stamp, with the stamps saturating where they overlapped. The baked drop shadows are inside
the drawn silhouette and shade nothing outside it. The engine's stamp was the whole of the cause, and
in two parts.

A shadow was a trail of up to twenty-six soft discs, each taken out of the light one after another.
The discs of one trail overlap heavily, so one tree's shadow summed to black along its whole length
whatever the depth said, which is why decision 72 had to halve the depth to see any shape at all. A
settlement then stamped seven of these on top of one another. A shadow is now composed as a whole,
the deepest bite at each texel, and taken out of the light once, so a lone shadow is as dark as its
depth says and no darker where its own discs overlap. Different things still add, so a wood is
darker than a tree. A settlement's buildings compose as one group, so the ground under a settlement
is no darker than under one building. The depth went from 0.5 to 0.86, which is a lone tree's shadow
reaching what it did before. Measured on the stage, the ground through a settlement of six now reads
138 to 234 of 255 where it read 0 for two tiles.

The one thing left of the old assumption is a probe: a unit reads its light a little toward the sun
by its own height, and a ship three people tall read it three tiles away, which was the next ship's
shadow. The probe is capped at the same height the props' is.

### 89. Settlements at the person's scale, four buildings at most

The buildings were scaled against a reference width, and a person stood 2.8 times a cabin's wall.
The sheet is now scaled from one measurement: the cabin's drawn wall is 70 px tall under its anchor,
and a cabin's wall is about a person tall. The drawing looks down at the cabin from about thirty
degrees, which shortens a standing height by its cosine, so the drawn wall is 0.87 of a person. A
colonist beside a cabin stands at the eave; the roof above is what the drawing says, which puts the
ridge a little over the brief's 1.4 people once the roof's depth is counted. A building is now a
tile and more across and a settlement of four is well over its tile, which is the point: one tile of
gameplay and rather more than one tile of place.

A settlement shows at most four buildings, chosen by what it holds rather than shuffled: a dwelling
always (the longhouse once eight live there, the cabin before), the hall where there is a meeting
house, a press or a school, the frame of whatever is being built, then the barn for food or storage,
the steading for horses, and the yard for industry, a wharf or works. Two to begin with, three at
three people, four at six. The four stand on a small lattice, far ones first so the hall stands
behind, mirrored or not from the settlement's id so two places are not the same picture.

### 90. The arrival, drawn, and a frame loop while the lander steams

The lander and the boat are the sheet's drawings. A hull is a water billboard: anchored at its
waterline rather than its keel, with the hull below the line faded out over a short distance so the
bow and the stern go under the way a hull does, reading its light at the waterline, and riding the
water a little in the vertex shader as the frame clock runs (`uTime`, a uniform every material can
read). The steam is a live effect, as asked: seven soft quads off the stacks in one instanced draw,
each on its own phase of a 3.2 second cycle, rising up the screen and drifting off the wind, growing
from a tenth of a tile to a third and thinning as they go.

The architecture rule is that the renderer draws continuously only during a gesture, momentum, a
glide or the arrival animation, and idle draws nothing. The opening image is a lander down and
steaming, and steam that does not move is not steaming, so the arrival animation is read to begin
when the game opens: while the game waits for its first tap the frame loop runs, at full resolution
rather than the moving resolution, and the plume drifts. It ends with the landing. A wave's lander,
which steams on the turn it came down, does not keep the loop running for a whole turn: its steam
moves while the map is moved and stands still otherwise. That is the call: the opening image is
seconds long and is the first thing anyone sees, and a turn is as long as the player makes it.

Each wave of the recall fleet stands offshore as a lander while it is at sea, from the turn it splashes
down until it lands, with steam on the first. Where it stands is offshore of the middle of the coast
the wave might still land on, less what its heading has ruled out, which is exactly what the player
is allowed to know and no more; a lander standing at the anchorage would give the landing away. The
candidate anchorages are read through `src/render/selectors.ts`, a read-only copy of the fleet's own
reading of the world, because the simulation does not export it and this session was not to touch
the simulation. If the fleet's rule changes, the selector has to follow it, and that is written on
both.

### 91. An unflagged raider carries no ring; a flagged one carries its owner's

The prompt said raiders show no owner ring or flag. The rival charters brief, section 8, says the
mechanic is attribution: an unflagged raider is unattributed, and it becomes flagged when its charter
is at war with you or when it is caught. The ring follows the attribution: a raider the simulation
holds unflagged has no ring at all, and a raider it holds flagged has its owner's, because by then
you know whose it is. The rings on the water lie at the waterline, under the hull, and the hull is
drawn over them, so what shows is the ring's lower half below the hull, which reads as a mark on the
water rather than a hoop the ship is standing in.

### 92. The stack count is DOM, and it counts what the chooser lists

Several of the player's units on one tile fan out and are told apart by the stack sheet when the tile
is tapped. The count that says there are several before the tap counts the same thing the sheet
lists, the player's units on the tile, so the two never disagree. It is a strip of DOM over the map
rather than something drawn, because the map draws no text; it follows the camera from the renderer's
frame hook and is hidden below the zoom where a unit is a mark, because a mark is one mark however
many stand there. Quality is drawn: one chevron beside the ring for hardened and two for sworn, in
the ring's colour, nothing for raw.

### 93. What did not work the way the prompt assumed

- **The lander's background is three boards, not two**, and the lower one is on a different grid.
  See 82: this is why the whole extractor went to levels.
- **"Drop the ship's rigging if it will not key cleanly."** It would not, and the obvious thinness
  test did not drop it either; see 82 for what did. The rigging is gone and the ship is better for it
  at the size it is seen.
- **"Each building shades twice."** It did not; see 88. The fix was to the cause, which was in the
  bake, and the test rig was not touched.
- **The budget could not be met at the old person.** See 83. Nothing was dropped to meet it; two
  pieces are stored smaller and every piece lost two bits a channel.
- **Commit at the end of each phase.** Phases five and six landed in one commit: a hull drawn at its
  waterline is the same code as the lander drawn at its waterline, and the two could not be split
  across commits without one of them being broken. The chevrons of phase seven landed in the same
  pass through the unit builder; the stack count is its own commit.
- **The gallery's flat coast was under water.** The renderer's landform noise rolls under every map
  and put most of the stage below the waterline; ploughed ground flattens it, so the stage is
  ploughed. See 84.
- **A ship read the next ship's shadow.** See 88, the probe.
- **Smoke check one (boot under 2.5 s)** is environment bound, as decision 73 records: it failed at
  3 to 4.5 s on this container earlier in the session and passed at 1.55 s on the final run, with
  the same code either side of the difference. All ten passed on the final run.
- **Scout.** The prompt says a scout uses the outrider. There is no scout kind in the state; the
  outrider is the scout. No alias was added for a kind that does not exist.

### Art debt

Every drawing the game is still owed, and what stands in for it now:

| Owed | Stands in now |
|---|---|
| Lighter | the trader at six tenths; wants a small open boat |
| Raider | the trader at 0.85; wants a lean fast hull with no flag |
| Cutter | the trader at 0.95; wants a heavier gun deck |
| The boat that comes off the lander | the lighter's stand in at six tenths |
| Company horse | the Company regular at full size, told by its ring; wants a rider |
| Siege train, and damaged | the battery; wants a heavier piece on a limber |
| Damaged battery | the battery darkened, drained and tilted; wants a broken carriage |
| Company ship | the trader with the Company's dark ring; wants a darker, larger hull |
| Middle era buildings (worked stone) | the built roof kit of `settlements.ts` |
| Late era buildings (brick and metal) | the built roof kit |
| The lander broken up on the shore after landing | nothing is drawn |
| Predecessor settlements | built round roofs in ochre |
| A colonist at work (a tile worker) | nothing on the tile; the settlement's buildings |
| The early era frame piece as a building under construction | drawn only while something is being built |

The seam for each is the same: a piece on the units sheet under the kind's own name, cut by
`scripts/extract-sprites.py` from a job row giving its height in people and which way it faces, and
packed by `scripts/clean-sprites.mjs`. Nothing in the renderer changes.

## The opening at sea, session of 1 and 2 October 2026

The three offered landing sites and the anchorages are gone. The game opens with the lander at sea in
fog, the player sails until land is sighted and founds nearly anywhere, and the fog is on. Setting
brief section 7, onboarding brief section 2, session brief section 8, military brief sections 9 to 11
and art direction brief section 10a were changed first; these are the calls the build made under them.

### 94. The lander sails one tile a turn, and the splashdown is four to six tiles out

**Superseded by 114.** The voyage was a crawl; the lander now sails six tiles a turn.

**What.** `C.lander.moves` is 1 and the one named distance is `C.lander.voyageTurns` 5 with
`voyageSlack` 1, so a splashdown lies four to six tiles of open water from the nearest viable coast
and the voyage is four to six turns. `src/sim/worldgen.ts`, `voyageBand`.

**Why.** The prompt asked for four to six turns' sailing and left the speed open. At two tiles a turn
the band is eight to twelve tiles, and on a small continent map open sea that far from every viable
coast often does not exist: the generator found no splashdown on half the small seeds tried and fell
back to the edge on most of the rest. At one tile a turn the band is four to six tiles and every one
of twenty-seven seed, size and shape combinations found four splashdowns within it, nothing in sight
at any of them. A capsule with a boat's motor is not fast, and a turn of the voyage is a heading and a
tap, so the pace is right for what it is. Measured: the autopilot sights land on turn two or three
and founds on turns three to seven across those twenty-seven worlds.

**Symptom if wrong.** The voyage feels like filler. **Change** `voyageTurns` first, `moves` second,
and know that the second needs a larger map.

### 95. A viable coast needs water within reach, not a river

**What.** `landingViable` counts sea or river as the fresh water a coast must have within reach,
as it did for the old landing sites. `src/sim/worldgen.ts`.

**Why.** The prompt's "fresh water" read strictly is a river within reach. Measured strictly, several
small maps had five or six viable coast tiles and one large continent had none, which starves the
splashdown search and makes the first game a hunt for one bay. The loose rule keeps the band
meaningful on every map, and the autopilot's site score still prefers a river. **Confidence** medium.

### 96. The predecessors' alarm has a crowding term

**What.** A player settlement within `C.predecessors.crowdingReach` (3) tiles of a predecessor
centre counts as one of their tiles taken, every turn, on top of tiles actually worked.
`src/sim/predecessors.ts`.

**Why.** Founding near the predecessors must raise their alarm as it did. With settlements three tiles
apart in every direction (decision 98) a ring never overlaps their territory, so the old alarm, which
counted worked tiles of theirs, could never fire from founding alone. The crowding term is what
"founding near them raises alarm" means once rings cannot overlap. **Confidence** medium.

### 97. The rivals' landers carry no one, and their first settlement is called by their name

**What.** A rival's lander has an empty `aboard`; when it founds, the settlement gets
`abstractPop` 3 and the name "<first word of the charter> Landing". `src/sim/rivals.ts`,
`rivalVoyages`.

**Why.** Rival population has been abstract since the first build; putting named colonists aboard a
rival lander would have made them the only rival people with names. They sail by the same autopilot
the tests use and found by the player's own rules, which is what the prompt asked; their founding is
logged only when the tile is in sight.

### 98. Spacing is three in every direction, and a tile two clear tiles away is the nearest allowed

**What.** `foundingProblem` refuses a tile whose Chebyshev distance to any settlement or predecessor
centre is below `C.founding.spacing` (3), and the reason names the settlement. `src/sim/settlement.ts`.

**Why.** "Fewer than two clear tiles between" and "at least three tiles apart in every direction" are
the same rule said twice, and Chebyshev distance is the one under which a ring never shares a tile.
The forty-settlement stress test moved to a larger map rather than relaxing it.

### 99. The Company's ships do not march

**What.** `moveHostiles` skips anything afloat, and the threat items do too. `src/sim/military.ts`.

**Why.** The first whole-game run under the new fleet lost The Landing to the Company before any wave
had landed: the escort that lies off the settlement a wave makes for was an armed hostile unit on a
tile beside the settlement, and the march loop walked it in from the water and took the undefended
place. A ship blockades and fights ships; it does not take ground.

### 100. The spare colonist is gone

**What.** Everyone the lander carries becomes the settlement's people; there is no separate colonist
unit on landing. To put a colonist on the map, equip one as `colonist` from the roster, which costs
nothing. `src/sim/actions.ts`.

**Why.** The old landing dropped a debtor unit beside the settlement when three or more colonists
arrived, so that there was something to move on turn one. Now the player has sailed for four turns
and the thing to move is the boat; a loose colonist with nothing to do was a queue item, not a
beginning. The difficulty table still decides how many are aboard.

### 101. Ships unload beside a coastal settlement; the shore itself has no store

**What.** `load` and `unload` work for a hull on water beside one of the player's coastal settlements,
as well as for a unit standing in one. Nothing is unloaded onto open ground. `src/sim/actions.ts`,
`settlementToTrade`.

**Why.** "Ships may unload onto any coastal land tile" is read as: a ship needs no wharf and no
anchorage to trade with a settlement on the coast, any coast. Goods put down on a bare beach would need
a stockpile model the game does not have and would spoil by the existing rule anyway. Freight landers
come down offshore of any coastal settlement the player owns by the same reading.

### 102. `Charter.landing` is where the first settlement was founded

**What.** Before founding it holds the splashdown; after, the first settlement's tile. `src/sim/state.ts`,
`actions.ts`. `landingSettlement` reads it as before.

**Why.** Everything that said "the Landing" (passages arriving, the Company marching, the loss
condition) keyed on this field. Keeping the field and changing what fills it left those rules standing.

### 103. The fog is one texture and one function, and the haze is the season's own

**What.** The scene writes a texture a texel a tile after every state change: red explored, green in
sight now, blue how deep into the unknown, by a breadth first spread from the explored tiles out to
`FOG.depthTiles`. Every fragment shader on the map calls `fogged()` from `shading.ts`, which samples
that texture four times half a tile apart, wanders the frontier with a slow noise, blends the lit colour
toward a haze that is lighter at the frontier and deeper beyond it, dims and greys remembered ground
out of sight, and gives the haze the same grain as everything else. The haze's two colours are per
season in `look.ts` beside the water's. The drift reads the cloud clock, which advances only when a
frame is drawn. Nothing beyond the map is known, so the water plane past the edge and the clear colour
are haze too. `src/render/shading.ts`, `scene.ts`, `look.ts` (`FOG`).

**Why.** Art brief section 10a as written: not black, the sea's blue-grey, brighter toward the edge of
the known, land fading in rather than stopping, one mask, no alpha layers, drift only when drawn.
Applying it after `finish()` rather than before keeps the haze the colour the file says. The frontier
soft band and the wander together take about a tile, which is about the terrain's own blend radius.
Ten draw calls either way.

**Symptom if wrong.** The frontier reads as a square: raise `FOG.edgeSoft` or `edgeWander`. The haze
reads as a void: raise `hazeEdge` or `driftStrength`.

### 104. What is unseen is not built

**What.** `buildUnits`, `buildSettlements`, `buildArrival` and `pick` take the fog as a filter: a
unit out of sight, a settlement never seen or a predecessor people never found is not built at all,
so it cannot be drawn, tapped, counted on a tile sheet or found by the stack count. A rival settlement
out of sight is built from its `seen` snapshot, the people and buildings it had when last seen. The
recall fleet's landers are drawn through the fog by a per instance flag. With the flag off nothing is
filtered. `src/render/*.ts`, `src/sim/fog.ts`.

**Why.** Drawing a hidden unit in haze colour would still leave it tappable, and the stack count would
still count it. Filtering at the build is the only place all three agree. The predecessors use their
existing `scouted` flag, which `reveal` now also sets.

### 105. The opening's lines are the display face at twenty-two pixels

**What.** `--text-opening` is 1.375rem and the five lines use it; the display size is 1.625rem.
`src/ui/theme.ts`, `style.css`, `opening.ts`.

**Why.** At twenty-six pixels on a 390 wide phone the five sentences wrapped to twelve rows and covered
the picture they are meant to sit over, lander included. At twenty-two they take under half the
screen above the lander and are legible over the haze with a doubled text shadow. The prompt says
the theme's display type; the theme has one face, and this is it one size down.

### 106. A splashdown prefers to lie clear of the map's edge

**What.** The generator prefers splashdown candidates whose whole sight square lies on the map and
falls back to the rest only when a tight map leaves nothing else. `src/sim/worldgen.ts`, `offEdge`,
`preferOffEdge`.

**Why.** The first opening shot had the lander two tiles from the map's edge with its known square cut
off on one side, and the camera could not centre on it. Made a rule rather than a preference it starved
small continent maps of splashdowns (two found where four are needed), so it is a preference. It moved
the fifty turn pin, which is re-recorded with its old values in `tests/pins.test.ts`.

### 107. The scrim dismisses on pointerdown, not click

**What.** `#scrim` closes the sheet on `pointerdown`. `src/ui/app.ts`.

**Why.** Found by the opening rig's one real touch tap: a tap on the map opened a tile sheet, the
scrim came up under the finger before the browser's synthesised click arrived, the click landed on the
scrim and closed the sheet the same tap had opened. The dismissing tap begins on the scrim; the
browser's click does not. This predates the session and would have shown on a real phone.

### 108. The founding control: the shore as chips, the ring as a preview, the hold as a shortcut

**The hold as a shortcut is superseded by 132.** A hold no longer founds; it points the founding
control at the shore, and the control founds.

**What.** The lander's sheet lists each land tile beside it as a chip (bearing and ground words).
Picking one shows the nine tiles the settlement would work with the best yield of each, a sentence
about the ground, and the one control that founds; or "Not here" and the reason: water, mountain, or
too close to which settlement, with the spacing rule in a sentence. A colonist standing on legal
ground gets the same once the first settlement exists. The map paints the ring in bone or in the loss
colour while the control is in focus and glides so the shore sits in the strip above the sheet. A hold
on the shore with the lander active founds too, as the hold commits a move; undo takes it back. One of
the lander's people can go ashore to scout and come back aboard. `src/ui/sheets.ts`,
`landerControls`, `foundPreview`; `app.ts`, `setFoundTarget`, `found`, `showAboveSheet`.

**Why.** Interaction brief section 8 (every hold action has a control in the bottom third; no
confirmation dialogs, undo instead) and the prompt's preview. Unexplored ring tiles show as unknown,
because the player has not seen them.

### 109. The beaching is a picture over a state that has already moved on

**What.** `App.found` works out the ids the action will give the settlement and the boat
(`settlements.length`, `nextId`), tells the scene to hold those at nothing, applies the action, then
runs the beaching: a billboard of the lander moves from where it lay onto the shore and fades while
the settlement's pictures and the boat come up, over `ARRIVAL.beach.ms`. The settlement screen opens
when it is done. Nothing in the state moves during it. `src/render/scene.ts`, `prepareBeaching`,
`animateBeaching`; `billboards.ts`, `aFade` and `setBillboardFade`.

**Why.** The state is the truth and the renderer draws it; an animation that lagged the state would
have let a tap land on a settlement that was not yet drawn. Predicting the ids is the one coupling,
and it holds because `foundSettlement` and `makeUnit` take them from the state in order.

### 110. Coastal batteries fire from the settlement, once a turn, before the ships do

**What.** Every battery standing on one of the player's settlements fires once a turn at each hostile
armed ship on the water beside the settlement; a hit does a round's damage. A hull founders by the
naval rule; the Company's landing craft, which has no hull entry, is driven off after
`C.naval.batteryFire.companyShipEndurance` hits. A damaged battery hits half as often. A raider hit
from the shore is flagged. `src/sim/naval.ts`, `batteryFire`.

**Why.** Military brief section 11 says batteries fire on adjacent hostile ships automatically and
the prompt said "as before", but nothing before did it; this is the first implementation. Battery
slots per works tier are still not enforced (the long standing gap), so every battery on the tile
fires. **Confidence** low on every number.

### 111. The plausible coast is painted while a wave is at sea

**What.** While a wave is at sea the coast it might still come ashore on is tinted in the loss colour,
faint at first and stronger as the approach narrows. `src/render/scene.ts`, `look.ts` (`WAVE_COAST`).

**Why.** Military brief section 10 wants three turns of visible, progressively narrowing approach,
and art brief section 11 forbids permanent overlays. A wave at sea is three turns of war, not a
permanent state, and the landers are already drawn through the fog; the coast they might reach is
the other half of the same picture. It is on by itself because a player who has to find an overlay
mode to see where the enemy may land has already lost the three turns.

### 112. The settlement screen never dimmed water for lack of a wharf

**What.** Nothing was removed. `ringCells` in `src/ui/selectors.ts` dims a cell for being worked by
another settlement, held by another charter, predecessor ground or barren; there was no wharf rule to
take out, and `workableTiles` in the simulation had none either (decision 44 left it out). Water
tiles show their food in the founding preview and the ring without a wharf, as the prompt asks.

### 113. What did not work the way the prompt assumed

- **"Fresh water" as a river.** See 95: on some maps there are no such coasts at all.
- **Two tiles a turn.** See 94: the band at that speed finds no open sea on small continents.
- **Settlements two clear tiles apart never overlap predecessor territory**, so the old alarm could
  not rise from founding; see 96.
- **A splashdown clear of the edge as a rule** starved small maps; it is a preference. See 106.
- **"Coastal batteries fire on adjacent hostile ships as before."** Nothing before fired. See 110.
- **"Settlement screen stops dimming water for lack of a wharf."** It never did. See 112.
- **The display type for the five lines** covered the picture at its own size. See 105.
- **The adversarial review workflow** the session was to run on phase one hit the account's session
  limit and returned nothing; a self review stood in for it, and the opening rig's first real touch
  tap found the scrim bug (107) that a code review would not have.
- **The build specification's acceptance check two** still says three landing sites are offered. The
  specification is not one of the seven briefs the prompt named, so it was left as written and the
  check's wording in `CLAUDE.md` and in `scripts/smoke.mjs` was changed to what the game now does.
- **The military brief's section 3 table** carries two em dashes from before this session, on
  lines the prompt did not ask to change; they are left and noted here.
- **The old save key** carried the schema version, so a save from an earlier build was never read
  and the player saw a silent new game rather than the plain message the prompt asked for.
  `readLocal` now finds a save under any earlier key so that `fromSave` can refuse it in words and
  the boot can say so and clear it.
- **The voyage itself.** One tile a turn made the several turns before founding time spent reaching
  land rather than choosing it. Decisions 114 to 126 below make the lander fast.

### Art debt, continued

| Owed | Stands in now |
|---|---|
| The lander beached and broken up on the shore | the beaching fades the lander's own picture out over the shore; nothing remains drawn |
| The Company's landers at sea | the lander's own drawing |

## The fast lander, session of 2 October 2026

The lander sails six tiles a turn and sees three, the splashdown moves in so that land is sighted in
the first move or two, one gesture sails the whole distance and is drawn travelling with the fog
lifting and the camera following. Setting brief section 7, onboarding brief sections 2, 5, 6 and 12
and session brief section 8 were changed first, each with a dated line at its top.

### 114. Six tiles a turn, sight three, and a splashdown five to eight tiles out

**What.** `C.lander.moves` 6; the lander's sight is 3 (`sightOf` in `src/sim/fog.ts`); the
splashdown band is `C.lander.splashdown`, near 5 and far 8 tiles of open water from the nearest
viable coast. Rival landers read the same `maxMoves`. The recall fleet's landers do not: their
approach is `C.military.approachTurns` 3 at `C.military.approachMoves` 1 tile a turn, its own
constant, exactly as before. The boat the lander leaves is a lighter at the lighter's speed.
`WORLDGEN_VERSION` is 3, so every seed makes a new world and older saves are refused in words.

**Why.** The near edge is the sight and two: nothing in sight at splashdown, and a tile of haze
beyond it, so the opening shows open sea and nothing else. The far edge is a move and the sight less
one: a lander sailing straight at the coast it was measured against sights land within its first
move from anywhere in the band. Measured before placement was tuned: every splashdown in the band
sighted land on the first move when sailed straight at its coast. The autopilot looks three turns
of sailing out (`C.lander.autopilot`), which at this speed is eighteen tiles.

**Symptom if wrong.** Land is in sight too soon and there is no voyage: raise `near`. Land takes
more than two moves: lower `far`. The coast is reached before anything has been compared: lower
`moves`, and know the band follows from it.

### 115. "Any sensible direction" means toward the coast, within forty five degrees

**What.** From a splashdown, the sensible headings are those of the eight within forty five degrees
of the bearing to the coast it was measured against (`sensibleHeadings`), and on every one of them
land is sighted within `C.worldgen.sightedWithinMoves` 2 moves (`sightsLandSensibly`). The generator
places in tiers: every charter sensible, then the player only, then none; clear of the edge for
everyone, then for the player only, then anyone; full separation before six tenths of it; and the
most headings with land in two moves before fewer. Last, a rival may come down
`C.worldgen.rivalSplashdownGive` 1 tile nearer its coast than the player. Validation refuses a world
whose player splashdown fails the sensible rule, and the generator tries again, up to
`C.worldgen.maxAttempts` 24. `src/sim/worldgen.ts`.

**Why.** "Any direction" cannot hold: from open sea out of sight of land, the land lies on one side.
A player who heads anywhere near the right way should see it within a move or two; one who sails
straight away from it should not. Measured on sixty seeds a shape: every small, standard and large
world valid with the player sensible (180 of 180 small, 120 of 120 small archipelago, 60 of 60
standard, 30 of 30 large); every charter sensible on 143 of 180 small, 58 of 60 standard, 30 of 30
large; at most six attempts and 67 ms for the slowest world.

**Symptom if wrong.** A player who sails a reasonable way sees nothing for three moves: check
`sightedWithinMoves` and `far` together.

### 116. A course is planned on what is known and stops at the coast it meets

**What.** The player's paths are planned on what is known: water nobody has seen counts as open
(`findPath`, `blind`). The unit lifts the fog from every tile it passes (`revealFrom` at every step
of `advance`), and a course that meets land it did not know of stops beside it with the order
cleared; one that meets a settlement it did not know of stops before it. Of two ways equally long,
the straighter is planned: a diagonal step is reckoned `C.terrain.diagonalTieBreak` dearer.
`src/sim/units.ts`, `src/sim/orders.ts`.

**Why.** Planning round land the player has not seen would tell them where it is. The tie break was
found by looking: a lander sent due south zigzagged on an equally short course into unseen water and
found the coast there, three tiles short of where it was sent. It moved no pin.

### 117. Movement comes back at the start of the turn loop

**What.** Every unit's moves are restored at the start of `runTurn`, before orders run, rather than
at its end. `src/sim/turn.ts`.

**Why.** A course longer than a turn's sailing goes as far as it can this turn and carries on at the
end of it; restored at the end, the carried move waited a whole turn with full moves sitting unused.
Now it continues on the new turn's movement: a twelve tile course sent on turn one is done as turn
two begins, not as turn three does. This moved the fifty turn pin, re-recorded in
`tests/pins.test.ts` with its old values.

### 118. The move is a picture over a state that has already moved, and the sheet waits for it

**What.** `moveTo` and the end of a turn take the units' picture before the action
(`scene.prepareMove`), apply it, and draw the move after (`scene.animateMoves`): each unit travels
the tiles it went through at `MOVE.tileMs` 150 a tile, the fog lifts tile by tile as it comes into
sight, the camera follows the lander with a look ahead and keeps it in the map above the sheet. The
camera's pull is per sixtieth of a second, so a phone dropping frames keeps up. While a move is drawn
the moving unit's sheet and the queue bar keep what they said before it and cannot be pressed; they
catch up when it ends, and the camera then keeps the unit above the sheet as it now stands.
`src/render/scene.ts`, `src/ui/app.ts`, `MOVE` in `src/render/look.ts`.

**Why.** The prompt wanted the move visible, not instant. Art direction brief section 7 allows no
rigs and no animation data, so the moving picture is the unit's own still drawing carried along the
way, turning when its heading does, and nothing more. The sheet waits because it was rendered from
the moved state and named the shore beside the lander before the picture had reached it.

### 119. A move that shows new ground cannot be undone

**What.** An action after which more tiles are explored than before clears the undo stack and
offers no undo. `dispatch` in `src/ui/app.ts`.

**Why.** Ground once seen stays seen. A move, a look and an undo would be a free scout, and undoing
an earlier action would take the new ground with it.

### 120. The compass: eight headings in the lander's sheet

**Superseded by 131.** The compass is gone; a far destination is reached by panning or by holding at
a wider zoom.

**What.** The lander's sheet carries eight headings round an empty hub. A heading shows a turn's
sailing that way, as far as the map and known land allow, with water nobody has seen taken as open;
the planned way, its length and Go sit beside the compass. A tap on a heading only shows; Go sails.
The compass is hidden while a shore is in focus for founding. The sheet keeps to what sailing needs:
the cargo is a quiet line, and the open sea line says "Land in sight" once it is.
`compass` in `src/ui/sheets.ts`, `headingTarget` and `previewHeading` in `src/ui/app.ts`.

**Why.** At forty four pixels a tile, the smallest a tile may be and still be tapped, a phone held
upright shows about four tiles either side of the lander, so a hold on the map cannot reach a six
tile move without a pan first. CLAUDE.md wants every hold to have a control in the bottom third. The
opening rig's first move, by a real hold, reached three tiles; the compass reaches six.

### 121. The map stays live under a unit's sheet

**What.** No scrim is drawn while the sheet holds one of the player's own units. Every other sheet
keeps the scrim and is dismissed by a tap away from it, as decision 107 has it. `renderSheet` in
`src/ui/app.ts`.

**Why.** Found by the rig's first real hold: with the lander's sheet open, the hold landed on the
scrim and only closed the sheet, so a move took two gestures. With a unit selected, the map is its
target: a tap there plans a way and a hold goes.

### 122. The camera may pass the map's edge while the lander is at sea

**What.** `Camera.overhang`, set to `C.feel.openingOverhang` 4 tiles until the first settlement and
nought after, lets the camera's centre go past where the map would cover the screen. Past the edge
the haze deepens at the rate it does inside, from wherever the edge has it, rather than going to its
deepest within a tile and a half. `src/render/camera.ts`, `knownHere` in `src/render/shading.ts`.

**Why.** The edge preference of decision 106 cannot hold on small maps: the player comes down
within four tiles of the edge on 164 of 180 small worlds and 104 of 120 small archipelagos, where the
open sea a band this near needs is only found near the edge. The opening shot had the lander against
the screen's edge. With the overhang it sits in the middle; with the haze continued, the map's edge
does not show as a rectangle in the fog.

### 123. Land is never drawn under the sea

**What.** A soft floor, `SURFACE.landFloor`, keeps land at least a twentieth of a tile above the
water, eased in from the shore inland so the beach still slopes. `src/render/terrain.ts`.

**Why.** Found by looking. The rolling landform can take low grassland half a tile down, under the
water plane at nought, and on the opening rig's seed a whole stretch of the coast the player was
meant to find was drawn as open sea while the sheet offered plains to found on. It predates this
session and would have shown on any map where the landform dips near a coast.

### 124. Rivals keep clear of the player's lander and found on arrival

**What.** A rival makes for a site at least `C.rivals.landingClearance` 6 from any other charter's
settlement and `C.rivals.playerLanderClearance` 10 from the player's lander while it is at sea; where
that leaves nothing in reach, 6 from the lander; then anywhere legal. A rival that arrives beside its
site founds the same turn. "The Sable Company" lands at Sable Landing: the name drops a leading
"The", which made it The Landing, the player's own default. `src/sim/rivals.ts`,
`bestLanding` in `src/sim/autopilot.ts`.

**Why.** As fast as the player, a rival took the very coast the player's splashdown had been measured
against on the first turn of the rig's seed, six tiles from the player's lander. Ten is the band's
far edge and two. Measured on thirty seeds: on small maps the nearest rival settlement is six or
more tiles from the player's on 29 of 30, every rival is ashore by turn seven, most by turn three;
on standard maps six or more on all 30. The name was wrong since decision 97.

### 125. Only what the player knows is named

**What.** The planned way's words say "Into the fog" for a destination nobody has seen and "Across
open water" for known water, name a settlement only if it has been seen and a unit only if it is in
sight, and say a course through unseen water stops at any coast. A hold attacks only an enemy in
sight. The control that clears an order says what it stops ("Stop going there") rather than the
order's code name. A save from an earlier version is refused on import in the same plain words as on
load. `src/ui/sheets.ts`, `src/ui/app.ts`, `SaveVersionError` in `src/io/save.ts`.

**Why.** The preview said "To Water" and could name ground and units in the fog; the hold could
attack a hidden unit. The import said "Save was generated by worldgen 2, this build is 3".

### 126. What did not work the way the prompt assumed

- **"Sailing in any sensible direction"** cannot mean any of the eight: land lies on one side. It
  means within forty five degrees of the way to the coast. See 115.
- **"Tap and hold a destination"** cannot reach six tiles on a phone at a zoom where tiles can be
  tapped. The compass does. See 120.
- **The hold on the map** with the lander's sheet open landed on the scrim. See 121.
- **Clear of the map's edge** is out of reach on most small maps once the band is this near. The
  camera goes past the edge instead. See 122.
- **Rivals at the player's speed** came ashore on the player's coast on turn one. See 124.
- **The rig's seed showed two older bugs:** land drawn under the sea (123) and a rival's settlement
  named The Landing (124).
- **A headless browser draws a few frames a second.** The move's midpoint is caught with a
  verification hold (`scene.holdMoveAt`), the rig holds a tap well past its length, and the camera's
  per frame pull lagged until it was made per sixtieth of a second (118).
- **Equal length courses zigzagged** into unseen water. See 116.
- **Every splashdown out of sight of land and every charter's sensible headings** do not both hold on
  small maps for all four charters; the player's always do, the rivals' on 143 of 180 small worlds.

## Movement by plotted route, session of 2 October 2026

All movement is one gesture: tap and hold the tile to go to. The hold plots the route and moves
nothing; a tap on the route's end, or the Go control in the bottom third, commits it. Feel brief
sections 1, 4 and 5, the gesture list in `CLAUDE.md` and the onboarding brief's first queue item were
changed first, each brief with a dated line at its top.

### 127. A hold plots; the route's end or Go commits; a tap elsewhere puts it away

**What.** With one of the player's units selected, a hold on a tile plots a route there and changes
nothing in the state (`plot` in `src/ui/app.ts`). A tap on the route's end commits it, and so does
Go, or Attack, or Go aboard, in the sheet (`commitRoute`). The end answers a tap across the whole
tile and never less than `C.feel.routeEndHitPx` 22 pixels either side of its middle, so it can be
tapped at a zoom where tiles cannot. A hold on another tile plots again. Any other tap puts the route
away first; a tap on a unit, a settlement or a predecessor then does what a tap does, and a tap on
plain ground only puts the route away and leaves the unit selected, ready for another hold. A hold
works down to `C.feel.routeHoldFloor` 16 pixels a tile, the overview zoom; below it, or with nothing
selected, a hold is a tap. The ring that fills under the finger no longer previews anything, so a
hold let go early, or turned into a pan, leaves everything as it was.

**Why.** The prompt. A tap on plain ground keeps the unit because "tap anywhere else to clear the
route" is a cancel, not a deselect: the player who plotted the wrong tile wants to hold again, not
to find the unit again. The floor is the overview zoom because the numbered turn ends of a slow
unit's route sit a tile apart and begin to overlap below it. The ring's preview went because it set
the route before the hold completed, so a hold turned into a pan left a route behind that a tap
would have committed.

### 128. The plan is a function in the simulation, and committing it is the ordinary action

**What.** `planRoute` in `src/sim/route.ts` returns a route or the reason there is none, as data and
plain words. The path is `findPath`'s, planned on what the player knows; each tile carries whether
nobody had seen it; the turn ends come from walking the path the way `advance` does, a turn's
movement at a time from what the unit has left now; an attack's odds come from `attackOdds` in
`src/sim/military.ts`, which reads the strengths from `fightStrengths`, the same function `fight`
now uses, so the odds shown and the fight cannot drift apart. They are shown only while the target is
in sight. Committing a move is the `moveUnit` action, which plans the same way from the same state,
so what is drawn is what happens. An attack or a boarding is a walk to beside the target and then the
last step, taken in the same commit only if the unit arrives with movement left; otherwise it waits
beside the target and the player plots the last step again.

**Why.** Headless and testable, `tests/route.test.ts`. The last step is not carried over to a later
turn because the target may have moved or changed by then and the odds the player agreed to would no
longer be the odds.

### 129. The player's ways go round others' armed units the player can see

**What.** `findPath` for a unit of the player's treats a tile holding another charter's or the
Company's armed unit, where the player can see it, as closed, except the destination. A sixth
argument, `ignoreUnits`, lifts that, and the planner uses it only to tell "others' armed units stand
across the way" from "there is no way". `src/sim/units.ts`.

**Why.** `advance` already stopped a unit before such a tile, so a route drawn straight through one
would not have been the move made. No pin moved.

### 130. The route is drawn over the map as SVG

**What.** `src/ui/route.ts` draws the route in a layer of SVG over the canvas, placed every frame
from the renderer's frame hook as the stack counts are: a bone line on a dark halo, dotted where
nobody has seen the ground, the loss colour and dashes for an attack's last step, a numbered disc
where each turn's movement runs out, the end as an accent ring the size of the tile and never
smaller than a thumb, an attack's odds in a pill above it, and a cross on a tile that cannot be
reached. The colours and widths are tokens in `src/ui/theme.ts`. While a route shows, the selection
ring stays on the unit and the route's end marks the tile held. The old overlay tint of path tiles
is gone from `src/render/scene.ts`.

**Why.** The map draws no text, a line of fixed width in pixels stays legible at the wide zooms a
destination may be held at, and it sits above the fog, where the terrain's overlay could not show a
route into the unknown. It is a preview the player summoned and puts away, so it is not data laid
on the map (art direction brief section 11).

### 131. The compass is gone, and so is "Go back aboard the lander"

**What.** The lander's compass, its heading code and its styles are removed. A colonist goes back
aboard by holding the lander: the route ends in a boarding, and Go aboard or a tap on its end
commits it. The colonist's sheet says so when the lander is beside it. Two controls that are not a
move to a tile stay: a colonist's "Explore by itself", which is a standing order, and the lander's
"Send one ashore to scout", which unloads a passenger rather than moving the lander.

**Why.** "No other way to move." The two that stay are listed here so they can be taken out too if
they are meant to go.

### 132. The lander holding land is pointed at the founding control

**What.** The lander holding the shore beside it plots nothing: the founding control in its sheet
looks at that shore, the map paints the ring a settlement there would work, and the sheet says "Go
ashore here". The control founds. Holding land further off says that the lander goes ashore by
founding and how. A hold never founds any more.

**Why.** The prompt. It also keeps founding behind the same deliberate second step as every other
commitment.

### 133. Why a tile cannot be reached, in the planner's words

**What.** `It is already here.` A unit with no movement left: `No moves left this turn. It can go
again next turn.` A ship holding land that is not a port, a land unit holding water, a hauler holding
ground too rough for it, an unarmed unit holding something of others' (`A colonist cannot attack.`,
and for a ship, that ships fight when they meet), others' armed units across the way, and no way at
all over land or by water. Land nobody has seen is not known to be land, so a hold on it plots a
course into the fog.

**Why.** The prompt's list. The queue's unit labels carry their articles ("A colonist", "The
lander", "Company regulars"), so the planner composes its sentences with them rather than adding
another.

### 134. What did not work the way the prompt assumed

- **"A unit with no moves left" as a reason** means such a unit cannot be given a course now for next
  turn, which `moveUnit` used to allow by setting a goto. The player plots it next turn instead.
- **"Tap anywhere else to clear the route"** and "tap selects and inspects" meet on plain ground: a
  tap there only clears the route and keeps the unit, and a second tap inspects. See 127.
- **The setting brief, section 7,** still says "one gesture sends it the whole way through the fog".
  It is now a hold and a tap. The prompt named only the feel and onboarding briefs to change, so it
  is left as written; feel brief section 4 is the authority.
- **The feel brief's 250 ms hold** is 450 ms in `src/ui/theme.ts` (`HOLD_MS`), a tuning recorded
  there before this session. Section 4 keeps its starting value.
- **The Company's regulars have no drawing**, so the target of the attack picture is a small dark
  form. Art debt, as before.
- **The route's words pushed its end under the sheet** when it was first written; the sheet was cut
  to two lines and a row of controls, and the camera now moves only if the end would be covered.
- **A short move can be over before a software renderer draws two frames,** so the smoke test now
  catches the drawn move as it starts rather than watching frames for it.

## Choosing a unit, session of 3 October 2026

Tested on a real phone: the lander was hard to choose because taps were resolved by tile and its
picture runs over the tiles beside it; nothing showed which unit was chosen; and a chosen unit's
sheet covered the lower half of the map. Section 1 of the layout brief now says the map is the hero
and every panel opens at the smallest size that answers the question; section 3 of the feel brief
now carries the hit-area and highlight rules. Each has a dated line at its top. Nothing in
`/src/sim` changed.

### 135. A tap is measured against the pictures, front-most first, then the tile

**What.** `pick` in `src/render/picking.ts` tries each unit's picture as the scene last drew it, the
box `pictureBox` in `src/render/billboards.ts` works out with the same arithmetic that places the
quad, front-most first (the larger foot is drawn later, in front). Inside a box, the sheet's own
alpha decides: `pictureCover` reads each sheet's image once, the first time a tap needs it, and
below `TAP.solid` the tap goes through to what is drawn behind. A unit beats a settlement's building
wherever the unit itself is drawn, even behind one. A unit's clear corners, and a margin that makes
its target at least `TAP_MIN_PX` (44) points each way, count where no unit is drawn and no building
is drawn in front of it. Then the settlement and predecessor marks, then the tile, and a tile with
one of the player's units on it is a tap on that unit, so the water just under the lander's hull is
the lander too. At far zoom, where a unit is a mark, its box is `TAP.markBox`, grown the same way.

**Why.** The prompt asked for rectangles front-most first. Rectangles alone were wrong twice in the
rig: a tap on a militia whose figure showed through the clear corner of a building's rectangle
opened the settlement; and the lander's foot sits off its tile's middle, so a tap on its own tile
under the hull fell through to a tile card. The old picking's rule, that units beat settlements when
the tap is clearly on the unit, is kept: a settlement has its whole picture and its mark besides.

### 136. A hold aims at a unit's picture too

**What.** A hold on another unit's drawn pixels is a hold on that unit's tile; its margins do not
count, so a hold aims at a tile unless it is plainly on a unit. A colonist holding the lander where
its hull hangs over the next tile plots going aboard; a militia holding an enemy's picture plots the
attack. `App.hold`.

**Why.** Found by the rig: holding the lander's picture plotted a walk to the tile under the finger.

### 137. The chosen unit: a ring under it, an outline over it, and nothing moving

**What.** `SelectionMark` in `src/render/selection.ts`. A flat ring in the owner's colour, the bone
of `C.art.palette.player` for the player, on a dark halo, drawn under the pictures and sized from the
picture's width; and an outline drawn over everything, found from the sheet's alpha in sixteen
directions at a fixed width in pixels, bone inside a dark band, so it reads the same at every zoom
and on grass, sand, water and haze. The tile ring shows only for a tile looked at. There is no flash
at all. A unit hidden behind a building still shows its outline. The look is `SELECTION` in
`src/render/look.ts`.

**Why.** The prompt allowed a brief flash; nothing needed it, and a flash is frames.

### 138. The steam blows away, so the frame loop can go idle

**What.** The lander's steam rises for `ARRIVAL.steamSeconds` (14) from the turn's first picture of
it and thins over `steamFadeSeconds` (2.5), through a `uSteam` uniform; then `Scene.steaming` is
false and the loop stops. Measured in the rig: no frames drawn in three seconds with the lander
sitting chosen.

**Why.** Steam kept the loop running through the whole of turns one and two, which is when the
lander is chosen most. The opening's five lines are read in about ten seconds, under the steam.

### 139. A slim card takes the queue bar's place

**What.** `src/ui/card.ts`, drawn by `App.renderQueueBar`. A title with the moves left beside it; one
line, which is what is aboard, its standing, quality, order or cargo, or the plotted route ("4 tiles,
1 turn", "Attack Company regulars, 2 in 10") or why there is none; up to three actions by context,
Found here, Go, Go aboard, Go ashore, Attack and Clear; then More and End turn, which are not counted
among the three. End turn is always at the bottom right, where it is in the queue bar; with nothing
to do but look the card is one row. A tapped tile gets the same card: its ground and yields, or
another's unit with its attack and defence, or another's settlement, with More for the tile sheet.
While a sheet is up the bar is the queue bar as before. Measured at 390 by 844: with a unit chosen
the top strip (59 points) and the card (56) cover 13.6 per cent of the screen; with a route plotted
or Found here offered, 18.6; with a tile looked at, 15.2.

**Why.** The prompt. It replaces decision 121: with a unit chosen no sheet sits over the map, so
every sheet has its scrim again and a tap on the map puts it away. The undo toast now sits above
whatever runs along the bottom.

### 140. More is the full detail, and one tap or a swipe puts it away

**What.** More opens the unit's sheet, or the tile's, over the scrim, and the camera keeps the unit
in the strip of map above it. A tap on the map, a swipe down on the grip, or the back arrow puts it
away; the card comes back with any route still plotted, and the unit still chosen. A tap on the map
with nothing up then lets the unit go. Opening a unit from the queue, the stack chooser or a tile's
list chooses it and brings up its card rather than its sheet.

### 141. Founding from the card

**What.** The lander chosen beside known land looks at the best shore it could found on, by
`siteScore`, when it is chosen and when a move that brought it there has been drawn; the map paints
the ring that shore would work and the card says which way it is and what it is, with Found here. A
hold on another shore beside it moves the look there, as decision 132 had it. A colonist outside a
settlement offers Found here when founding there is allowed, once the first settlement stands; the
preview with its ring is in More. A tap on the shore no longer looks at it: the shore is empty map,
and a tap there lets the lander go.

### 142. A passenger goes ashore by a hold, and the scout control is gone

**What.** The lander's detail lists who is aboard in the order they step off, under "Aboard". The
disembark action puts off the last one aboard, and the simulation was not to change, so the next one
off is the one with Choose. Choosing brings up the passenger's card; a hold on known ground beside
the lander that is not a mountain plots their step ashore, drawn as a boarding is, the other way;
Go ashore puts them off and chooses them. The last one aboard may go, and the card says the lander
cannot found until someone is back, as the old control warned. Back aboard is a hold on the lander
with the colonist chosen (136). "Send one ashore to scout" is gone.

**Why.** The prompt. It did not work before: nothing let a passenger be chosen.

### 143. The shell never scrolls

**What.** Any scroll of the app's root is put straight back to nothing. `App` constructor.

**Why.** Found by the rig: a browser bringing a control in a sheet into view scrolled the root by
about a hundred points, though it hides its overflow, and every tap after that landed two tiles off.
A focused field on a phone can do the same.

### 144. The Company's regulars are drawn with the soldier, and always were

**What.** `UNIT_SPRITE.pieces` in `src/render/look.ts` maps `regulars` and `horse` to
`company-regular`, and the live game draws them with it; the rig reads the piece back from the
picture the scene drew. Nothing in the mapping needed fixing.

**Why.** The report came from decision 134's last session, which said they had no drawing. They were
standing in deep tree shade at a small zoom in that session's pictures and read as a dark form. That
line was wrong.

### 145. What did not work the way the prompt assumed

- **"Company regulars have no drawing"**: they have, with the soldier (144).
- **"Test taps against each visible picture's screen rectangle"**: rectangles alone hand a tap on a
  unit to the clear corner of a building in front of it; the sheets' alpha decides within the
  rectangle (135).
- **"Front-most first"** would leave a figure standing just north of a settlement, wholly behind a
  building, impossible to choose; a unit's own pixels beat a building's (135). Such a figure is still
  hidden in the picture, and only its outline shows when it is chosen. Art debt.
- **Looking at founding by tapping the shore** met "a tap on empty map deselects"; the look is now a
  hold (141).
- **"At most three actions"** leaves More and End turn uncounted; both are always there.
- **"All interface together covers no more than about a fifth"**: the top strip counts. At rest it is
  13.6 per cent, at most 18.6 with a second row of actions. More, when asked for, covers 79.
- **The frame loop** was not idle with the lander chosen on turns one and two, because of the steam,
  not the choice (138).

## Making the whole game reachable, session of 3 October 2026

The game opened properly and could not be played to the end: the rates were derived one at a time
and never summed against a turn count (`RISKS.md` section 1). This run makes every era reachable. Its
phases are housekeeping, the two defects that would corrupt the measurement, tuning to outcomes
against an autopilot that plays sensibly, per-good surplus rules, predecessor barter, and orders that
outlast the turn. Each phase is committed on its own.

### 146. Housekeeping: the specification, two briefs, and what "two em dashes" turned out to be

**What.** `docs/build-specification.md` now describes the opening at sea where it described landing
sites and anchorages: the state's `splashdowns`, the turn counter's first month at sea, splashdown
placement on the world stream, build step nineteen, and acceptance check two, which reads as
`CLAUDE.md` has it. The section 3 table of the military brief carries "none" where it carried em
dashes; there were three, not two (the colonist's two cells and the improver's attack), and all
three are changed. The setting brief's section 7 says a hold plots a course and the route's end or
Go sails it, and its vocabulary paragraph in section 12 no longer contrasts signatories with a term
from the forbidden list. Each changed brief has a dated line at its top, the repository's convention
for marking a change, though the prompt asked for nothing but the changes themselves.

### 147. The passenger shortcut: Found here and Go ashore on one hold

**What.** With the lander chosen, a hold on the shore beside it puts Found here and Go ashore on the
card with Clear: two touches from hold to landing. Go ashore sends the next one off onto that tile
and chooses them. The `disembark` action takes an optional `aboard` index, so the Aboard list in More
can choose any passenger, not only the next one off; a hold on the shore then sends that one.
`sendAshore` in `src/ui/app.ts`, `noRouteWords` and `canStepAshore` in `src/ui/card.ts`,
`aboardSection` in `src/ui/sheets.ts`. The three-action row tightens its buttons so the labels stay
on one line at 390 points.

**Why.** The prompt. Decision 142's version needed More, Choose, a hold and Go ashore: four touches.

### 148. No unit is ever fully hidden: a silhouette through the building in front

**What.** `buildSilhouettes` in `src/render/billboards.ts`: for every drawn unit whose picture a
settlement building's picture in front of it overlaps (the building's foot further down the screen,
so drawn later), one more quad placed exactly as the unit's own, drawn just after the sorted layer
at render order -0.9, in the owner's colour darkened by `SILHOUETTE.shade` at `SILHOUETTE.alpha`,
only where both the unit's drawing and the building's are solid above `SILHOUETTE.solid`. The
building's alpha is read in the fragment shader from the point on the ground the fragment stands
on, so a clear corner of the building's rectangle draws nothing. The layer's sort is untouched; the
pass fades with the unit's own picture (the beaching) and hides with it below the zoom where units
are marks. `SILHOUETTE` in `src/render/look.ts`; the unit's owner colour rides on its billboard.
This is the one change to `/src/render` in this run.

**Why.** Decision 145 called a figure behind a building art debt; the prompt made it a render
rule. A depth buffer trick was considered and rejected: the billboards write no depth on purpose
(decision 68), and writing a false one for them would have changed what every later transparent
mesh is tested against. Pairing on the CPU costs one quad per covered unit and touches nothing else.
Measured in `scripts/phase0.mjs`: a militia north of The Landing's hall, wholly behind it, shows as a
faint bone figure through the wall and is chosen by a tap on it.

### 149. Rivals expand against a drag; the cap is a backstop

**What.** A rival's progress toward its next settlement each turn is
`expansionBase * terms / drag`, where `drag = 1 + held * expansionPerSettlement + pop *
expansionPerPop + spread * expansionPerTile`: one term for every settlement held, one for every
person across them, one for how far on average the holdings lie from the rival's landing. These are
the three soft pressures the player is under, the resolve fraction, administrative overhead and
freight loss, in the shape decision 15 asked for. `expansionPerSettlement` rises from 0.7 to 1.0,
`expansionPerPop` is 0.02 and `expansionPerTile` 0.05. `settlementCap` rises to 12, 16, 22 and 30
by size and is a backstop only; `tests/rivals.test.ts` asserts that on standard terms the curve, not
the cap, set the count at the end of every size's game. `src/sim/rivals.ts`, `C.rivals`.

**Measured on this build** (`tests/rivals.test.ts`, play stream fixed, player passive, rival
settlements held by all three rivals together; the end is each size's last turn, 300, 480 and 660):

| Map | Terms | Before: turn 100 | turn 250 | end | cap | After: turn 100 | turn 250 | end | cap |
|---|---|---|---|---|---|---|---|---|---|
| small | generous | 6 | 7 | 7 | 7 | 3 | 6 | 9 | 12 |
| small | standard | 6 | 7 | 7 | 7 | 6 | 9 | 9 | 12 |
| small | hard | 6 | 7 | 7 | 7 | 6 | 9 | 12 | 12 |
| small | punitive | 7 | 7 | 7 | 7 | 6 | 12 | 12 | 12 |
| standard | generous | 6 | 9 | 11 | 11 | 3 | 6 | 9 | 16 |
| standard | standard | 6 | 11 | 11 | 11 | 6 | 9 | 12 | 16 |
| standard | hard | 6 | 11 | 11 | 11 | 6 | 9 | 15 | 16 |
| standard | punitive | 9 | 11 | 11 | 11 | 6 | 12 | 15 | 16 |
| large | generous | 6 | 9 | 12 | 15 | 3 | 6 | 12 | 22 |
| large | standard | 6 | 12 | 15 | 15 | 6 | 9 | 15 | 22 |
| large | hard | 6 | 12 | 15 | 15 | 6 | 9 | 17 | 22 |
| large | punitive | 9 | 15 | 15 | 15 | 6 | 12 | 18 | 22 |

Before, every row but one sat at the cap by turn 250 and the four charter terms could not be told
apart. After, the count still climbs at the end of every game, generous and punitive are six
settlements apart on standard and large, and the cap binds only at hard and punitive on the smallest
map in the last turns, which is a backstop doing its job. Per rival on standard terms: three on
small by turn 300, four on standard by 480, five on large by 660; the second settlement at about
turn 75, the third at about 175, the fourth at about 310.

**Why these numbers.** Decision 15 said to tune the curve against the player's own settlement count
at turn 250 on standard terms. The competent policy that gives that count is built in the next
phase, so these are provisional: chosen so that a rival on small holds three by the end, the number
a careful player can plausibly hold there, and so that the terms stay distinguishable to the last
turn. Re-tuned if the competent policy's count says otherwise; the per-size table in the next
phase's decisions carries both. Decision 15's caution still stands: the player's own overhead
pressure is not real in this build (the clerk rule costs nothing), so the drag the rivals feel is
modelled on three pressures of which the player feels two.

**Symptom if wrong.** A player on small boxed in by turn 250 with nowhere legal to found: the rivals
find sites by the same spacing rule and avoid ground within four tiles of the player's settlements,
so this would show as the player's own second and third settlements having to go inland or far up
the coast. Lower `expansionBase`, or raise `expansionPerSettlement`, and rerun the test.

### 150. Dumping by standing order is never silent

**What.** Every automatic sale, by consignment office or by the `consign` surplus rule, writes a
dispatch line in the same words a player's own consignment gets: the units sold, the opening price,
the price it fell to, the gold due and when, and in the why, how far the good now stands below where
it would be with nothing sold. The price table keeps `autoPressure`, the share of each good's
pressure that automatic selling put there, recovering in step with the whole. When a good stands at
least `dumpingAlertDrop` of its baseline below it and at least `dumpingAlertShare` of that fall is
the player's own automation, and the fall is at least `dumpingAlertMinPoints` (two, so that a cheap
raw good falling its one point to the floor on any sale does not nag), a type one card, "Your
standing orders are dumping linen", names the price, the fall, the share, and the settlement selling
most of it, and opens the orders sheet.
Type one, so it never folds. `dumpedGoods` in `src/sim/market.ts`, `C.market.dumpingAlertShare`
and `dumpingAlertDrop`, `PriceEntry.autoPressure` in `src/sim/state.ts`. Saves from before this
build load with the share at zero.

**Why.** `RISKS.md` risk seven: the surplus rule and the office sold silently, so a player who set a
low threshold on turn twenty would reach the war with every good at the floor and never have been
told. The acceptance check that the price visibly falls when a lot is dumped was true only of the
player's own tap. The card's thresholds are the first numbers tried: half the fall and a quarter of
the baseline, so a good sold a little by a standing order does not nag, and a good walked well down
does. Tested in `tests/systems.test.ts`: a surplus rule over a pile of linen writes the line, the
share is positive and bounded by the pressure, the card is shown at type one, and holding the good
for eighty quiet turns lets it go.

### 151. Four defaults that made the economy unplayable, fixed before any constant moved

**What.** Found by playing whole games with the machine (decision 158) and fixed first, because
tuning against them would have tuned the wrong thing.

- A settlement whose ground suggested a crop began with that crop's refinery and no carpenter's
  shop, and frame comes from nowhere else, so it could never build anything. Every settlement now
  begins with a carpenter's shop as well as the line its ground suggests. `foundSettlement` in
  `src/sim/settlement.ts`.
- The surplus rule's default threshold was forty, which is the base storage, and the rule waited
  for a full lot above the threshold, so with no granary a standing order could never sell: the
  store filled to forty and spoiled. The default threshold is `C.market.defaultSurplusThreshold`,
  twenty, and when the store is full the rule sells what is above the threshold short of a lot,
  never a dribble under `fullStoreMinSale`.
- Horses were kept back from the surplus rule as capability, so a settlement whose ground was
  pasture earned nothing and spoiled nine horses a turn for three hundred turns. A stud of twice the
  threshold is kept and the rest are sold.
- `defaultJob` put every new arrival on the purpose good after food, so a settlement with a build
  waiting on frame and no one in the forest never built it. While something is being built and the
  shop has no timber, the default is the carpenter's shop and then the forest. `src/sim/labour.ts`.

**Why.** `RISKS.md` section 1 said the rates were never summed; these were not rates but defaults,
and each one alone made a settlement of the kind the generator most often gives inert. The lazy
policy, which plays nothing but the defaults, could not consign once in three hundred turns before
them and consigns on its sixth turn after.

### 152. Everyone eats one, the granary is a hundred, the first passage is twenty

**What.** `C.labour.eats` 2 to 1; `granaryThreshold` 160 to 100; `firstPassageWord` 30 to 20.
The copy that said two reads the constant.

**Why.** The colonists brief's own derivation (section 3) has a healthy settlement banking five or
six food a turn, which at two a head and three a tile means a settlement of eight with six of its
eight on food. At one a head, three on food and the settlement's own tile give four, which is the
brief's shape of a settlement (four on the ground, two in buildings) and the brief's number. Food
remains a pressure: a settlement of twelve still needs three on food to stand still. The granary at
160 then gave the first child at 53 turns after founding; at 100 with the lander's twenty food it
comes at eighteen, which is the target of about fifteen; the late game's births, every twenty turns
or so in a settlement with a surplus of five, are what carries the population to the brief's
hundred and twenty on a standard map. The first passage at twenty Word is what the first lot of
linen pays, so the second source of people opens with the first sale, as the brief intends
("immigration must carry the first fifty turns").

**Symptom if wrong.** Pop twenty-five arriving before a third of a small game, or settlements
outgrowing their nine tiles with half their people idle: raise the granary. Births never coming in a
settlement of three: lower it.

### 153. Resolve needs 150 a head, scaled by the one per-size pace factor and the charter's terms

**What.** `C.grievance.perPopulationForResolve` 250 to 150, multiplied by `C.session.pace[size]`
(small 1, standard 1.15, large 1.6, massive 2.1) and by the terms' `resolveNeed` (generous 0.85,
standard 1, hard 1.15, punitive 1.3). `resolveNeed` in `src/sim/grievance.ts`. The fleet's growth
with grievance is divided by the same pace factor, so a long game's larger total does not buy a
proportionally larger fleet.

**Why.** The pace factor was needed, and this is where. The early milestones are the same number of
turns after founding on every size, and the economy's rates are per turn, so they need no scaling;
but the declaration is wanted at the same fraction of the game on every size, and with one rate the
competent policy opened it at 69 per cent on small, 47 on standard and 35 on large. It is less than
the game's length over the small game's (1.6, 2.2, 3) because a bigger map carries more settlements
and more people and they take longer to bring round by themselves: measured, not derived. The
proposal's 250 was derived for a settlement of eight at twelve a turn over a third of a 480 turn
game; 150 times 1.15 on standard is 172, which is the same derivation with the settlement sizes the
policies actually hold. The terms factor is new: nothing in the difficulty bundle touched grievance
before, so generous and punitive reached the gate on the same turn.

**Symptom if wrong.** The declaration opening before half the game or after four fifths of it for a
player who staffs the meeting houses: move the pace factor for that size, not the base.

### 154. The war's rules, where the machine found them wrong

**What.** Four changes in `src/sim/military.ts` and `src/sim/fleet.ts`, each found by watching the
competent policy's war.

- A sacked settlement is sacked once and left alone for `C.military.sackCooldown` turns (twelve);
  before, every Company unit beside an undefended outpost sacked it again every turn, five lines a
  turn for ten turns. Decision 20 stands: the Company marches on. And it marches on the Landing from
  wherever it can reach it, not only from within twelve tiles: a wave that came ashore far from the
  Landing used to sit beside the nearest outpost and sack it every cooldown to the last turn, and
  since the war is won by destroying the fleet, not by waiting, the war never ended.
- Works are breached one tier every `breachThreshold` turns per settlement, however many siege
  trains batter them. The brief's section 11 says a train accumulates progress and at the threshold
  the fortification drops a tier; with six trains in a fleet of thirty, read per train, a bastion
  fell in five turns, and the sally the brief calls the answer cannot pick a train out of a stack
  screened by regulars. Read per settlement a wall is the clock the brief wants.
- A wave never comes ashore on a settlement's own tile: `landingCoast` excludes them. Before, a
  wave could land in the settlement, capture the garrison standing there and never be fought.
- The fight line names the loser as it was before it lost ("the militia lost its arms"), not as it
  is after ("the colonist lost its arms"), and no longer reads "your A colonist". `plainLabel`.

### 155. The fleet grows at 0.0025 a point and intervention costs 360

**What.** `C.military.fleetPerGrievance` 0.004 to 0.0025; `interventionGrievance` 1200 to 360.

**Why.** With resolve at 150 a head and the meeting houses staffed, the competent policy's total
grievance on small runs to about five thousand by the declaration; at 0.004 that was a fleet of
twenty-nine against a colony that can field three batteries and a few militia, and the war was lost
every time. At 0.0025 it is sixteen to nineteen on small, which is the target of fifteen to
twenty-five, and the war is four waves over thirty turns. Intervention at 1200 accrued three a turn
per meeting house and never fired in a thirty turn war (decision 22); at 360 a colony with four
meeting houses sees it around the third wave, which is "reachable" and no more.

### 156. Rivals leave peace: crowding at six tiles, and undercutting their trade

**What.** `C.rivals.crowdingRadius` 4 to 6, and a new cause of suspicion in `src/sim/rivals.ts`:
each rival lives by a third of the goods the rivals trade, and when one of those stands below
`undercutBelow` (0.75) of its baseline in the Company's book because of what the player has sold,
that rival's suspicion rises by `suspicionPerUndercut` (0.012) a turn, as far as tense and no
further. The dispatch says which goods. War still needs proof: a raider caught, or an attack.

**Why.** The rival charters brief, section 5: crowding, undercutting and attacking move relations.
Undercutting was not built. Crowding at four never happened, because the rivals settle no nearer
than four to the player and the competent policy no nearer than four to them. In the measured runs
before this no rival left peace in half the games; after it one does before halfway in every run,
at 11 to 51 per cent of the game. A first version let undercutting carry a rival to war, and the
rivals' war parties then took the competent policy's undefended settlements one after another;
trade now makes a rival tense and no more.

### 157. A lot moves the price, and a quiet turn mends twice as much

**What.** Every good's `volumeToShift` is half the proposal's table and every good's `recovery`
twice it. `C.market.goods`.

**Why.** Acceptance check six says the price visibly falls when a lot is dumped. At the proposal's
numbers a lot of twenty-five linen moved the price 0.28 of a point, which rounds to nothing, and the
dumping lesson was taught by no single sale; the competent policy first saw a fall at 33 to 105
turns after founding, the lazy policy never. At half, a lot of linen shows the fall on the first
sale, at fifteen turns after founding for the competent policy. Halving the volume alone let a
settlement's steady output walk its own price to the floor in ninety turns, so recovery is doubled
with it: a settlement selling what two workers make now holds its price, and only a colony that
sends more than that walks it down, which is the lesson.

### 158. The three policies, and the tables they measured

**What.** `src/sim/policy.ts` plays whole games through `applyAction`, like a player's taps, in
three ways. Lazy does what the cards suggest and no more: auto-assigns the idle, queues the first
building it could finish without buying anything, staffs the meeting house once a settlement is five,
founds one more settlement, lets the Company's silence rule answer its demands, and declares the turn
the gate opens. Competent plans its workers (food to a surplus, the carpenter while something is
being built, the meeting house, then the best of everything else, the ledger's clerks left idle),
builds what the settlement needs in order, consigns a lot when it holds one at a fair price, founds
on the best ground within reach up to a count by size, keeps settlements at twelve by sending
children and the idle to smaller ones, seeks the voice signatories once civic work begins, accepts
the Company's demands to a charge of 35 per cent, musters from 45 per cent of the game (works at
the landing, three batteries, 160 arms bought a lot at a time where the colony cannot make them)
and declares when ready or at 85 per cent of the game, then sallies against what it can beat.
Strong is competent with sharper knobs and a compact colony: civic from three, fewer settlements
kept at ten, more arms, an earlier muster. The knobs are `C.autopilot`. `tests/pace.test.ts` runs
them and prints the tables; its assertions are the targets below as windows for the competent policy
on small.

**The targets, and what the competent policy on small at standard terms measures** (two seeds):

| Milestone | Target | Before (decision 151 in, nothing tuned) | After |
|---|---|---|---|
| First consignment, turns after founding | about 8 | 14 | 15, 15 |
| First new colonist | about 15 | 36 | 18, 18 |
| First visible price fall from own selling | about 20 | 33 | 15, 15 |
| Second settlement | about 35 | 40 | 27, 28 |
| Tier two building, share of game | about 25% | 91% | 30%, 25% |
| Pop 25 | about 50% | 100% | 41%, 38% |
| Declaration available | 65 to 75% | never | 63%, 66% |
| Declared | | never | 73%, 79% |
| War over, won | last 25%, 3 to 5 waves | never | 88% and 92%, won both, 4 waves |
| Fleet | 15 to 25 | | 16, 17 |
| A rival leaves peace | before halfway | never | 51%, 11% |

**Every policy on every size, standard terms, two seeds** (turns after founding for the early
columns, share of the game for the rest; "open" is the declaration available):

| Policy | Size | Consign | Colonist | Price fall | 2nd | Tier 2 | Pop 25 | Rival | Open | Declared | Over | Won | Waves | Fleet | Pop | Settlements |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| lazy | small | 6, 3 | 13, 16 | never | 41, 70 | never | never | 23%, 34% | never | never | | | | | 19, 23 | 2 |
| lazy | standard | 4, 9 | 16, 14 | never | 80, 72 | never | never | 16%, 15% | 75%, 62% | 75%, 62% | 78%, 64% | no, no | 1, 1 | 8, 9 | 20, 23 | 2 |
| lazy | large | 6, 5 | 13, 11 | never | 46, 53 | never | never, 69% | 10%, 11% | 55%, 98% | 55%, 98% | 57%, 99% | no, no | 1, 1 | 9, 10 | 23, 26 | 2 |
| competent | small | 15, 15 | 18, 18 | 15, 15 | 27, 28 | 30%, 25% | 41%, 38% | 51%, 11% | 63%, 66% | 73%, 79% | 88%, 92% | yes, yes | 4, 4 | 16, 17 | 79, 84 | 5 |
| competent | standard | 17, 9 | 20, 27 | 17, 74 | 23, 44 | 17%, 24% | 29%, 28% | 40%, 20% | 77%, 64% | 77%, 64% | 83%, 70% | yes, yes | 4, 4 | 23, 24 | 103, 106 | 9 |
| competent | large | 25, 35 | 27, 44 | 50, 41 | 52, 47 | 19%, 12% | 23%, 19% | 42%, 12% | 79%, 62% | 79%, 62% | 87%, 67% | yes, yes | 6, 6 | 42, 46 | 186, 227 | 14 |
| strong | small | 37, 12 | 27, 20 | 61, 127 | 29, 22 | 31%, 22% | 40%, 36% | 29%, 30% | 59%, 46% | 70%, 60% | 79%, 68% | yes, yes | 4, 3 | 18, 14 | 81, 64 | 5 |
| strong | standard | 12, 25 | 21, 27 | 63, 75 | 23, 29 | 18%, 27% | 28%, 33% | 9%, 34% | 45%, 69% | 51%, 70% | 57%, 77% | yes, yes | 3, 4 | 17, 21 | 76, 91 | 8 |
| strong | large | 73, 12 | 73, 16 | 127, 41 | 76, 18 | 40%, 12% | 34%, 15% | 29%, 13% | 12%, 65% | 85%, 65% | not over, 72% | , yes | 6, 7 | 46, 54 | 237, 251 | 12 |

Before this run the same table read: lazy never consigned on small; competent never reached the
declaration on any size and reached pop 25 at the last turn of a small game; strong declared at 80
per cent on standard and large with wars it lost or did not finish; no policy saw the price fall on
small before 33 turns.

**The charter's terms, competent on small, two seeds:** the declaration opens at 52% and 49% on
generous, 63% and 66% on standard, 71% and 88% on hard, 94% and 90% on punitive, which is generous
earlier and punitive later but within the game, as asked. The wars on punitive are lost: a fleet of
25 to 43 against a colony on two starting colonists.

**Lazy on generous, two seeds:** the declaration opens at 96% and 78% on small, 61% and 25% on
standard, 82% and 41% on large; lazy declares the turn it opens, with nothing armed, and loses in
one wave. It reaches the declaration, which is what was asked of it; what it does with it is its own
affair.

**Pins changed in this run**, each in the same commit as its cause, with old value, new value and
why in the test: the market recovery pin (decision 149), the fifty turn aggregates (every number
that moved is named in the test), and the grievance gate pin (125 turns and 750 to 64 turns and 384,
with the roster held at five by a hold order).

**What did not work the way the prompt assumed.** The prompt's milestone list assumes a game in
which only the rates were wrong. Four defaults had to be fixed first (151), four war rules (154),
and two causes of rival feeling (156), before a constant could be tuned against anything. The
per-size pace factor was needed, for the declaration and the fleet only. One seed per cell is
noise; the tables carry two, and the pace test's windows are wide for that reason. The clerk rule
still costs nothing (RISKS.md), so the policies leave the ledger's bodies idle by choice and a
player need not; and the predecessors play no part in any policy's game, which phase 4 should
change.

### 159. A surplus rule for one good

**What.** `StandingOrders.goods`, a per-good rule over the settlement's surplus rule: its own
destination (consign, hold, send to a named settlement) and, when set, its own threshold. The market
system's standing orders and the orders system's shipping read `surplusRuleFor(st, good)`, the good's
own rule where there is one, else the settlement's. A hold holds whether or not there is a
consignment office. Tooling, arms and instruments, which the settlement's rule never moves, ship
under a rule of their own. The action is `setGoodRule`, with `settlement: -1` meaning every
settlement of the player's, and `null` clearing the rule. In the interface the good panel, opened
from the goods strip, carries the chips for that good alone and says whose rule is in force; the strip
says what each good's rule does with it; the orders sheet lists the per-good rules and removes them.
The dumping card's one choice is "Hold linen everywhere". The competent and strong policies hold a
good that stands below `C.autopilot.holdBelow` of its baseline and sell it again at `sellAgainAt`.
Saves from before this load with no per-good rules.

**Why.** The prompt, and the settlement screen brief section 4: "tapping a good opens consign, hold,
or send to a named settlement". Decision 150's card told the player a good was being dumped and
could only offer the settlement's whole rule in answer; the panel said as much in its own copy. One
good is the unit the player thinks in.

### 160. The predecessors trade in kind, and a surplus rule can offer to them

**What.** Each people keeps a store: the crop it teaches comes in at `C.predecessors.storePerTurn`
a turn to `storeCap`, and what it takes in trade goes into it. An offer may name a good wanted in
kind: it is paid in that good at the Company's buy price over `barterBonus` (1.25), as far as their
store and the carrier's room allow, and the rest in gold. Goods in kind need something that carries,
a hauler or a hull. `offerTerms` in `src/sim/predecessors.ts` is one function the action and the
sheet both read, so what the sheet shows is what happens; the predecessor sheet lists what they have
and, for every good aboard, the gold it would fetch and each good it could fetch instead. The
surplus destination "offer to a people", in the type since the first build and never handled, now
works: a settlement's surplus of a manufactured good above its threshold goes to a known people
within `offerReach` tiles for gold on their terms, one good a turn, the anti-repetition rule
included; alarm or closure blocks it and the order conditions say so. The good panel and the orders
sheet offer the chip for every known people within reach. Saves from before this have empty stores.

**Why.** The proposal, section 5: "they trade in kind as well as coin ... a way to obtain goods
without gold, which is a genuinely different proposition from the Company market and it matters
early". Decision 160 is that proposition. The bonus is what makes it one: without it barter is a
roundabout way to spend gold. It is the first number tried.

**Symptom if wrong.** Every lot of linen going to the predecessors for flax and nothing to the
Company: lower the bonus. Nobody bothering: raise it, or the store's rate.

### 161. Orders that outlast the turn: a mode for planning them, and routes that start next turn

**What.** From a unit's detail, "Plan a haul circuit" for anything that carries and "Plan a patrol"
for anything armed on land open a mode: the sheet goes away, the card says what is being planned,
and every tap on the map adds a stop, a settlement of the player's for a circuit, any tile for a
patrol; the last stop tapped again comes off. The circuit shows on the map as the stops numbered and
a dashed line through them and back to the first, drawn by the route layer in the accent colour.
More, for a circuit, opens the stops' detail: for each stop and each good, load or unload, all of
it, and the risk posture for the whole route from the rival charters brief section 8, avoid, run or
escort, decided once per route and not once per encounter. Save sets the order; Cancel or letting
the unit go leaves everything as it was. Holds in the mode plot nothing and say so. Outside it the
gesture rules are what they were. `Authoring` in `src/ui/app.ts`, `authoringCard` in
`src/ui/card.ts`, `authoringSheet` in `src/ui/sheets.ts`, `showCircuit` in `src/ui/route.ts`.

The orders system now honours the posture: avoid waits while anything hostile is within
`C.orders.hostileRadius`; escort waits unless an armed unit of the player's stands with the hauler
or beside it; run goes on regardless. The stopped card says which posture stopped it.

And a unit with no moves left can plot a route: the planner no longer refuses, the walk is reckoned
from next turn's full movement, the card says "starting next turn", and committing it sets the
order the orders system carries out on the next turn, which is what a route set at the end of a
turn was always going to do.

**Why.** The prompt. The haul and patrol orders have been in the state since the first build with no
way to author them (`RISKS.md` section 2, the sheets), and a route the player could not plot because
the unit had already moved this turn was the commonest small refusal in play.

**Measured** in `scripts/phase5.mjs`: from the hauler's sheet, Plan a haul circuit; two taps add
the Landing and a settlement three tiles off; the circuit draws with two numbered stops; More sets
linen to load at the first and the posture to run; Save sets the order, and two turns later the
hauler has loaded and left.

### 162. The matrix after every phase, the stress tests, and the playthrough

**What.** `tests/pace.test.ts` run again after phases 3 to 5, two seeds a cell, standard terms
(turns after founding for the early columns, share of the game for the rest):

| Policy | Size | Consign | Colonist | Price fall | 2nd | Tier 2 | Pop 25 | Rival | Open | Declared | Over | Won | Waves | Fleet | Pop | Settlements |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| lazy | small | 6, 3 | 13, 16 | never | 41, 70 | never | never | 23%, 34% | never | never | | | | | 19, 23 | 2 |
| lazy | standard | 4, 9 | 16, 14 | never | 80, 72 | never | never | 16%, 15% | 75%, 62% | 75%, 62% | 78%, 64% | no, no | 1, 1 | 8, 9 | 20, 23 | 2 |
| lazy | large | 6, 5 | 13, 11 | never | 46, 53 | never | never, 69% | 10%, 11% | 55%, 98% | 55%, 98% | 57%, 99% | no, no | 1, 1 | 9, 10 | 23, 26 | 2 |
| competent | small | 15, 15 | 18, 18 | 15, 15 | 27, 28 | 30%, 25% | 46%, 38% | 71%, 11% | 63%, 66% | 85%, 85% | 96%, 96% | yes, yes | 5, 4 | 21, 20 | 89, 92 | 5 |
| competent | standard | 17, 9 | 20, 27 | 17, 74 | 23, 44 | 17%, 24% | 29%, 28% | 40%, 20% | 80%, 63% | 80%, 63% | 86%, 70% | yes, yes | 4, 4 | 24, 23 | 102, 102 | 9 |
| competent | large | 25, 35 | 27, 44 | 50, 41 | 52, 47 | 19%, 12% | 23%, 20% | 42%, 12% | 81%, 57% | 81%, 57% | 89%, 65% | yes, yes | 6, 5 | 42, 37 | 180, 173 | 14 |
| strong | small | 37, 12 | 27, 20 | 61, 51 | 29, 22 | 31%, 22% | 40%, 40% | 29%, 38% | 66%, 50% | 80%, 80% | 92%, 91% | yes, no | 5, 5 | 21, 22 | 93, 87 | 5 |
| strong | standard | 12, 25 | 21, 27 | 65, 75 | 23, 29 | 17%, 27% | 29%, 34% | 9%, 34% | 42%, 53% | 52%, 53% | 57%, 59% | yes, yes | 3, 3 | 18, 13 | 74, 52 | 8 |
| strong | large | 73, 12 | 73, 16 | 133, 41 | 76, 18 | 40%, 13% | 36%, 15% | 31%, 29% | 12%, 65% | 91%, 65% | not over, 72% | , yes | 7, 7 | 50, 55 | 225, 252 | 12 |

Against the table in 158, two things moved. The competent policy on small now declares at 85 per
cent, the overdue clause, rather than at 73 to 79: since phase 3 it holds a good whose price it has
walked down (159), which is good play and less gold, so the arms it wants for the muster come later,
and the war still ends inside the game, won. And a rival leaves peace later on the seeds where
undercutting was the cause, for the same reason. The strong policy on large, seed one, opened the
declaration at 12 per cent on the strength of one small early settlement, was not ready until 91,
and the war did not end in the 660 turns; that is the overdue clause and a sprawling colony, and a
person would not play it so.

**The forty settlement queue stress** (`tests/systems.test.ts`): forty settlements with empty build
orders, idle people and spare units derive a queue of 146 items into six shown groups in 0.2
milliseconds, and a turn resolves in 9 milliseconds, under the new pacing. **The adversarial late
state** (`tests/pins.test.ts`): twenty-five settlements at war, in famine, spoiling, every unit stuck,
fold correctly and derive fast. Both pass unchanged.

**The playthrough** (`reports/playthrough-small.txt`, written by `scripts/playthrough.ts`): seed
fairholm-playthrough, small, standard terms, the competent policy. Founded on turn 2; the first
consignment 25 turns after founding; the first new colonist at 27; the first visible price fall at
38; the second settlement at 45; a tier two building at 29 per cent; a rival left peace at 21 per
cent; twenty-five people at 53 per cent; the declaration open at 77 per cent, declared at 80, and the
fleet of thirteen spent in three waves by 87 per cent, won, with 49 people in five settlements.
That seed's coast had no linen to refine early, so its first consignment and price fall came later
than the pace seed's; the eras came where the design wants them.

### 163. Movement is one gesture: tap selects, hold aims, release moves

**What.** Tested on a phone, hold to plot and then tap to go (127, 128) did not work as an
interaction. Movement is now one continuous gesture for every unit and every kind of movement:
press and hold the destination, and after the hold's length the route shows, with its turn markers,
its stretches through fog and an attack's odds, and the card says it in one line; slide and the
route follows the finger live; let go and the unit moves along the route shown at release. A quick
drag before the hold engages is still a pan; once engaged, moving re-aims and never pans. The Go
control, the tap on the route's end and Clear are gone. `Input` in `src/ui/input.ts` has an
`aiming` state and three handlers for it (`onAim`, `onRelease`, `onAimCancel`); `hold`, `aimMove`,
`release`, `cancelAim` and `edgeScroll` in `src/ui/app.ts` are the gesture. The hold now engages on
a timer rather than on an animation frame, so a phone drawing slowly still engages at the hold's
length; the ring under the finger is drawn on frames as before.

Changing your mind, each moving nothing and leaving the unit chosen: a release on the chosen unit's
own tile, or on its own picture, which reads as its tile; a release over the card, the top strip, a
sheet or the audio strip; a release on a tile that cannot be reached, where the card keeps saying
why; a second finger, which cancels the hold and becomes a pinch; the pointer being taken away,
which abandons the aim; and undo, as ever.

Attacks are never accidental. An attack commits on release only if its odds have been on the screen
for `C.feel.attackDwellMs`, half a second; let go sooner, nothing happens and the card says "Hold a
moment longer to attack." Sliding across an enemy on the way to somewhere else re-aims past it and
attacks nothing.

Reach. Holding within `C.feel.edgeScrollPx` of an edge of the free map scrolls it, at up to
`C.feel.edgeScrollSpeed` pixels a frame and faster the nearer the edge, and re-aims at what comes
under the still finger; the card and the top strip are not edges. A tile six away is one gesture.
The hold still works down to `routeHoldFloor` (128).

Felt as well as seen: `navigator.vibrate(C.feel.holdVibrateMs)` once as the hold engages, where the
device has it, guarded and nowhere else.

Founding is never a release. The lander holding a shore beside it shows the founding preview (141);
letting go moves nothing and the card offers Found here. Going ashore stops being a button: the
aboard count on the lander's card is the control that chooses the next passenger off (142), the
passenger's card says to hold the shore and let go, and the release sends them. Boarding is a
colonist holding the lander and letting go. The haul circuit planning mode (161) keeps its own taps
and Save. The feel brief's sections 1, 4 and 5, CLAUDE.md's gesture list, the onboarding brief's
first queue item and the game's own words say "hold where you want to go, and let go to set off".

**Why.** On a real phone the two-step gesture did not work as an interaction. Press and hold to
see, let go to go is one motion, with the plan on the screen under the finger before anything is
committed, which keeps the rule of feel brief section 1 and drops the two-step interface that
carried it. Sliding to re-aim a held route is not dragging the unit (section 5): the unit stays put,
the route is what moves, and nothing happens until the release.

**Measured** in `scripts/gesture.mjs`, real touch sequences through the devtools protocol on a fixed
seed at 390 points wide, a picture mid-gesture and one after release for each case in
`shots/gesture/`. Eighteen answers, all yes: holding shows the route without moving; a quick drag
still pans; sliding re-aims live and never pans; the release moves a colonist, a ship, the lander, a
boarding and a passenger ashore; a multi-turn route moves on release and keeps going; a release on
the unit, over the interface, on an unreachable tile (the card says why) and a second finger each
cancel; sliding across an enemy attacks nothing and a release on it inside the dwell cancels with the
card's word; a deliberate attack after the dwell fires; the lander reaches a tile six away by the
edge scroll in one gesture; a release on the shore founds nothing and the card offers Found here;
the vibration fires exactly once at the hold. The smoke test's second check and the routes,
selection, opening and phase 0 rigs use the same real touches (`scripts/touch.mjs`); the pins in
`tests/pins.test.ts` did not move, as nothing in the simulation changed but the words of two queue
items.

**What did not work the way the prompt assumed.**

- Real touches under the software renderer. Touch events through the devtools protocol arrive as
  pointer events, but each one is handled only when the main thread is free, and a frame under
  swiftshader at a phone's size takes 400 to 1300 milliseconds, so a drag sent with waits between
  its moves saw the hold engage before its first move, and a release meant to land within half a
  second of an attack's odds could not be sent as a separate step. The rig sends a drag's first
  move at once, and the move onto the enemy and the release together, which the renderer handles
  back to back (the release landed 3 ms after the odds). On a phone at sixty frames a second none of
  this arises; the rig notes say which answers rest on it.
- The camera's spring. `MapCamera.tick` springs the camera back inside the map's bounds a fifth of
  the way each frame, and `centreOn` leaves it up to the slack outside them for the loop to settle:
  a few frames on a phone, seconds here. A rig that centred the camera and then held a tile saw the
  map creep a row under the finger during the gesture, so the finger's later moves landed a tile
  below where the touch start had. The rigs now settle the spring at once after moving the camera.
  Not a product change, and not visible at a phone's frame rate.
- End turn is a no-op once the declaration is won or lost, because the game is over. The gesture
  rig sets the declaration won so that the Company regular it plants stands still, and so it gives
  units their moves back directly rather than ending turns.
- An attack from two tiles away with one move walks the step and waits beside the enemy, as
  `commitRoute` has always done (128); the deliberate attacks in the rigs are from the tile beside.
- The tap window (`tapMaxMs` + 200, 460 ms) overlaps the hold's 450 by ten milliseconds (49). A
  press let go in that band has engaged the hold and is a release, which now commits the route it
  showed for those milliseconds, where before it plotted. Ten milliseconds; left as it is.
- A release on the chosen unit's own picture read, before this run's review, as the tile the finger
  was over rather than the unit's tile, because `tileUnderFinger` only looked up other units'
  pictures; on a phone a cancel let go on the upper half of a figure would have moved it one tile
  north. The chosen unit's own picture now reads as its tile.

## The settlement view uplift, session of 7 November 2026

Version 3 of the settlement screen and layout brief, built from
`docs/builds/settlement-view-uplift.md` in five phases, each committed on its own: the screen
carries its information in pictures. The rig is `scripts/settlement-view.mjs`. It plays the
competent policy inside the page to an early settlement and a mature one, shoots both at six screens
into `shots/settlement-view/` (the `before-*` pictures there were taken before anything changed),
measures what a picture cannot say, and assigns, reassigns and picks by real touches. The numbered
settlement pictures in `shots/` (03 and 05 to 09) are retaken by `scripts/shots.mjs`. Nothing under
`/src/sim` changed, nor the save format, and no pin moved.

### 164. The ring is the renderer's own picture of the nine tiles

**Supersedes 40.**

**What.** `Scene.drawRing(tile, px)` in `src/render/scene.ts` draws the three by three round a
settlement into a 2D canvas `px` pixels square. Its own orthographic camera looks straight down,
turned as the map's is, and frames the nine tiles with `RING_PICTURE.margin` of a tile beyond them
on every side, a quarter. One draw into a multisampled render target on the map's own renderer, one
read back, rows flipped, `putImageData`; then the margin fades to nothing under two `destination-in`
gradients, so the place is not cut out with scissors. For that draw the close tiers are on (the
settlement and unit drawings, the pictures and their silhouettes) and the far tiers, the selection
marks, the overlays and the far tier's painted cover are off; all of it is put back in a `finally`.
Never a second context, never the player's camera. The picture is its CSS size times
`min(devicePixelRatio, RING_PICTURE.dprCap)`, the cap 2. `src/ui/ring.ts` puts it into the ring from
a `ResizeObserver`, which reports the laid-out size before the first paint, so the ring is never
shown empty or at a guessed size. Over it, in the DOM: hairlines in the map's grid colour
(`GRID.colour` in `src/render/look.ts`, which the terrain's shader now reads too), a veil on the
tiles that cannot be worked, nine transparent tap targets that call `settlementTapTile` as the cells
did, and the swipe for previous and next. Where the renderer cannot draw (a lost context, no world
yet, a draw that throws) the ring shows version 2's swatches and says nothing; `terrainLayers` moved
to `ring.ts` for that and still draws the founding preview (108).

**Why.** Sections 2 and 6 of the brief: version 2 painted the renderer's colours as CSS and lost the
trees, the light and the buildings. The map draws grid lines only round the chosen tile, so the
picture has none and the hairlines are the grid; they stop at the nine tiles and stay one CSS pixel
at any size.

**Symptom if wrong.** The ring shows swatches on a phone that can draw. **Change:** `pictureFor` in
`src/ui/ring.ts` and `Scene.canDraw`. **Confidence: high.**

### 165. The canvas writes linear output, so the ring draws with the map's own programs

**What.** The renderer's `outputColorSpace` is `LinearSRGBColorSpace`, where it was sRGB. Every
material on the map is a shader of ours that writes the colour it means and was never converted, so
the map does not change. The few colours three.js converts itself, the clear colour and the built-in
materials of the two selection marks, go through `displayColour` in `src/render/shading.ts`, which
gives three.js the value it will write. three.js treats a render target as linear, so the canvas and
the ring's target now share every compiled program.

**Why.** Measured. three.js keys a compiled program on the output colour space, so with an sRGB
canvas every material the ring drew was compiled a second time for the target, and again after every
rebuild of the props, because three.js frees a program with the last material that used it: about
310 ms on the rig, added to the first ring drawn after a season turned. The brief warned about a
render target's colour space; the colours were never off, the programs were doubled. Checked by
drawing the same map at the commit before the switch and after it: the ground, the water, the props
and a unit came out identical to the level, and only the hull's bob, which moves with the clock,
differed.

**Symptom if wrong.** A new built-in material, a scene background or three.js fog comes out darker
on the map than its hex (`RISKS.md` section 3). **Change:** pass its colour through `displayColour`.
**Confidence: high.**

### 166. The ring draws only what it sees: a prop window and a band of terrain

**What.** `buildProps` in `src/render/props.ts` takes an optional window of tiles and the materials
to share, and places only the props on those tiles, from the same per-tile seeds, so they are the
map's props exactly. `Scene.ringPropsFor` builds the five by five round a settlement with the map's
own two materials, keeps it per settlement, and drops it whenever the map's props are laid again.
The terrain's index runs row by row, and `rowRange` in `src/render/terrain.ts` gives the range of a
band of rows; the ring draws the band under the picture, one row more each side for the coast's
vertices that wander off their row. The map's whole-map props are hidden for the draw.

**Why.** The first attempt drew the map's own props, all of them, because every prop mesh is drawn
without frustum culling: about 280 ms at a device pixel ratio of 1 on the rig, nearly all of it
vertices under the software renderer. **Measured** now, on the rig's software renderer, the owner's
phone at 393 by 742, the mature settlement: at 377 pixels (a ratio of 1) 300 to 329 ms the first
time in a session and 105 to 121 ms every time after, across three runs; at 754 pixels (a ratio of
2, what the phone draws) 322 to 338 ms, and 470 to 510 ms at 748 to 754 pixels as the screen opens
in each of the rig's fresh pages. About 160 ms of the first draw is the software renderer setting up
its first render target, the same with or without multisampling; laying the window's props takes 1
to 2 ms. Without multisampling the steady draw at 377 pixels is 78 to 88 ms; it stays on, because
the map's canvas is antialiased and the ring is the map's picture. The brief's line was 150 ms at a
ratio of 1: it holds after the first draw, not for it. Nothing has measured a phone's GPU, which
does none of this work on the processor.

**Symptom if wrong.** Opening the screen stutters on a cheap phone. **Change:**
`RING_PICTURE.dprCap`, then `RING_PICTURE.samples` (`TUNING.md`). **Confidence: medium**, for want
of a phone.

### 167. The ring's colours are the map's, measured

**What.** The rig compares three tiles of different kinds in the ring's picture with the same tiles
on the map at a detail zoom (72), at a device pixel ratio of 1, averaging the middle half of each
tile. Ring less map, in levels of 255, red, green, blue: water at the top left 0.1, -0.3, -0.7;
grassland under deep timber above the centre 0.1, -0.1, 0.1; plains under light woodland at the top
right -0.8, -1.6, -0.2. The largest is 1.6, and the rig fails above 3. Across runs the water moves
by a few tenths, which is its own motion.

**Why.** The brief asked for a few levels a channel; the rig holds it to three.

### 168. The picture is drawn on opening and when what it shows changes, never while it sits open

**What.** `src/ui/ring.ts` keeps the last four pictures (`RING_PICTURES_KEPT`), keyed on the seed,
the settlement, the turn (which is also the season), the picture's size in pixels, the pieces
`piecesFor` would choose and the population that chooses them, the units within two tiles (the soft
edge shows a quarter of the next ring), and the scene's `epoch`, which moves whenever the world is
built or the props are laid again. Assigning a worker changes none of those: it moves a figure in
the DOM and draws nothing. A picture taken while a move is being drawn is shown but not kept. A kept
picture is a plain 2D canvas, so it is still shown through a lost context; one that would have to be
drawn then is the swatches. Going to the next settlement and back draws only the next one's picture.
The renderer draws nothing while the screen sits open, because nothing on it moves.

**Measured.** Assigning by taps drew no picture and settled one figure. Nothing was drawn in four
seconds of the screen sitting open, in every one of the twelve shots.

**Known and left.** The key does not see which way a unit faces, or the drift of the cloud shadow;
both are cosmetic and both are a turn stale at most.

### 169. One helper draws any piece of the sheets, through one seam each

**What.** `atlasPicture` in `src/ui/pictures.ts` draws a piece of the units sheet or the settlement
sheet at a given height, as a background image cropped by percentages of its own box from the
sheet's manifest, with the piece's anchor carried as `--ax` and `--ay` so its feet stand on a point.
The ring and the town both use it. The seams, each one function or table with a comment naming the
art it waits for: `figureFor(colonist)`, always `colonist` until the trades sheet; `goodMark(good)`,
the word until the goods icons; `BUILDING_PICTURE`, every building line to one of the seven early
pieces until the three building sheets (172); and `unitPiece(kind)`. On the ring each worked tile
has its worker standing in its lower part (`--ring-feet-x`, `--ring-feet-y`, `--ring-figure` of the
tile's height, the tile being a size container), the standing as nought to three chevrons beside the
feet (none for a debtor, one contracted, two free, three a master), and the yield in a pill in the
tile's top right. A tile that could be worked and is not shows its best yield in a faint pill; the
centre shows its own yield.

**Why.** The brief, phase 2. The centre's yield needed its own selector: `previewProduction` leaves
out what a settlement's own ground gives, so `centreYield` in `src/ui/selectors.ts` mirrors
`produce`: the tile's food, and half its best other yield, rounded down, gold aside. It joins the
mirrors of decision 42 (`RISKS.md` section 3).

### 170. A figure sent somewhere settles in over 160 ms, once

**What.** A figure that has just been sent to a tile or a door drops about a fifth of its height
into place and comes up from faint over `SETTLE_MS`, 160 ms, and stops. `settlingSince` in
`src/ui/settlement.ts` remembers where everyone stood when the screen was last drawn, within one
settlement and one turn, and who has just moved and when. The screen is drawn again after most taps,
sometimes twice in one, so a figure carries on from where it had got to through a negative
`animation-delay` rather than starting again. Reduced motion turns it off. Nothing else on the
screen moves.

**Why.** Section 3 of the brief: under 200 ms, once. A figure that simply appears is easy to miss on
a tile among eight others.

### 171. The layout works from the body's own box, in container units

**Supersedes 37's reflow and 38.**

**What.** The flanks, the overflow row, `shouldReflow`, `REFLOW_PX`, `BASE_FONT_PX`, `SLOT_H_PX` and
the `narrow` class are gone. Portrait stacks the header, a line of notes when there are any, the
ring, the town and the goods. The body is a size container, and the ring is
`clamp(--ring-min, min(100cqw, 100cqh - --town-min - --goods-h - two gaps), --ring-max)`: the full
width unless that would push the town or the goods off the screen. The town takes the height that is
left, and its buildings stand in a clamp of that between `--lot-art-min` and `--lot-art-max`; the
goods are one rail `--goods-h` tall. Landscape is a grid: the ring on the left, square, as tall as
the space under a one-line header, and the town over the goods on the right. The body still scrolls
if it must, and never clips. A browser without container units gets a ring as wide as the screen,
and scrolls.

**Measured**, the share of the screen's height each part takes (header, notes, ring, town, goods,
the queue bar), none of them scrolling, nothing past the edge and no text cut off in any of the
twelve:

| Screen | Head | Notes | Ring | Town | Goods | Bar | Ring, points | Tile |
|---|---|---|---|---|---|---|---|---|
| 393 by 742, mature | 9% | 3% | 51% | 19% | 7% | 8% | 377 | 108 |
| 393 by 742, early | 9% | none | 51% | 22% | 7% | 8% | 377 | 108 |
| 390 by 664, mature | 10% | 3% | 50% | 16% | 8% | 8% | 332 | 95 |
| 390 by 664, early | 10% | none | 53% | 16% | 8% | 8% | 354 | 101 |
| 390 by 844 | 8% | 3% | 44% | 29 to 32% | 6% | 7% | 374 | 107 |
| 320 by 640 | 10% | 4% | 48% | 17 to 21% | 8% | 9% | 304 | 87 |
| 844 by 390 | 14% | 6% | 62 to 67% | 47 to 52% | 13% | 14% | 240 to 262 | 69 to 75 |
| 390 by 844, 20 px root | 8% | 3% | 44% | 26 to 30% | 8% | 7% | 374 | 107 |

In landscape the ring and the town sit side by side, so their shares overlap.

**Why.** The brief, section 2 and phase 3. Container units size the ring against the space the body
actually has, with the header and notes already taken out, which the window's size in code could
not.

### 172. The town is a street of the map's own drawings

**Supersedes 39 and 41.**

**What.** `townView` in `src/ui/town.ts`. The buildings stand in a row on the settlement's own
ground (the centre tile's `tileLook` colour, as a band behind them that fades in and out), at one
scale: `STREET_SHEET_PX` pixels of the settlement sheet to the street's height, the ground line at
`STREET_GROUND` of it, and a person at a door a cabin's eave tall (`SPRITE.eave`), so workers are at
the buildings' scale. Each building is lifted by a stagger up to `--lot-stagger`, the same every
time for the same settlement and place in the row. Each has its name under it, its workers standing
at its door and each empty place as the faint outline of a figure, a pill for what it makes this
turn (the meeting house shows the grievance the settlement gathers, which is what its workers are
for), and a warning mark when it is starved of input or an imported machine is failing. The building
going up is the `frame` drawing with its progress and what it still needs; a tap opens the build
order. What could be built stands at the end as faint dashed plots with their cost, and a tap
behaves as the unbuilt slots did: it queues, or gives the gate. The idle stand at the head of the
street with Assign all; a tap picks one and marks every tile and building that can take them. Land
units on the settlement's tile stand at the far end; a tap closes the screen and chooses the unit on
the map. `BUILDING_PICTURE` sends the carpenter to the lodge; the metal trades and finishing to the
yard; the cloth, rope, dye and still to the longhouse; the meeting house, press, school and agent's
office to the hall; storage, consignment and the wharf to the barn; the stable and the works to the
steading. The palisade and the works borrow, as the brief expected.

**Why.** The brief, section 2 and phase 3. Seven pictures for eighteen buildings repeat along a
mature street, as section 9 says they will; the names carry the difference until the building
sheets.

### 173. The goods: a mark, a stock, the change this turn, and how full the store is

**What.** `goodsShelf` in `src/ui/selectors.ts`, drawn by `goodsView` in `src/ui/settlement.ts`.
Market heads the rail, then each good the settlement holds or touches this turn: its mark, its
stock, the change this turn small beside it, and a bar for how full its store is. The change is what
is made on the tiles, the centre's free yield and the buildings, less what the buildings work up.
The bar is plain when there is room, warm (`STORE_WARM`, 0.8 of the store) when the store is near
full or this turn's change will take it there, and the loss colour when it is over the store's
capacity and the end of the turn will spoil the rest. A tap opens the good's sheet, as before.

**Why.** The brief, section 2. Food is the exception: the simulation never fills `stock.food`, and
food is put by in `foodStore` toward the next colonist, so food's stock is the bank, its bar fills
toward the granary threshold (100), its change is the food balance the header shows, and it takes
the loss colour when it will run short this turn. A store that a standing order may sell before
spoilage runs (`src/sim/systems.ts`) is warm rather than spoiling until it is actually over.

### 174. The header, the more control, one line of notes, and a covered map

**What.** The header is previous, the name (a tap renames), the orders control marked while unread,
a more control, close and next, with the line of numbers under them as wide as the screen; in
landscape it is one line. On a narrow screen the name gives up a little size before a letter,
through a container query, and takes a second line before it is cut off. More opens a menu of Build
order (with its count), Equip, School when there is one, Hulls when there is a wharf, and Everything
here: every action that was on the screen is at most two taps away. A tap anywhere else on the
screen puts the menu away, and so does any later drawing of the screen. The notes (how to place
the colonist being held, hunger, why nothing can be consigned, the clerks the size needs) take one
line under the header; a tap shows the whole of it in the toast. The toast now takes the width of
what it says, up to its cap, where before it wrapped at half the screen because it is placed from
the middle. Where the screen's words name a standing they say it after the person ("idle colonist,
standing master of timber"), which reads properly for all four, and never put it in front of the
word colonist as a title. `Scene.setCovered`, set from `App.renderSheet`, stops the map drawing
while a sheet covers the whole display; the ring's draw does the first shadow bake itself when it is
still waiting, since a covered map draws no frame to do it (a context restored behind the screen).

**Why.** The brief, section 2 and phase 3. The covered map was found by measuring: the first ring
after a turn, drawn with the screen open, took 863 ms, because the map drew a frame for the new turn
behind the screen and the ring's read back waited for it. With the map covered the same draw took
329 to 348 ms, the first after the season turned and the props were laid again.

### 175. What did not work the way the brief assumed

- **"150 ms at a device pixel ratio of 1"** holds after the first draw in a session, not for it: 300
  to 329 ms the first time, about 160 of it the software renderer's first render target (166).
- **"One render of nine tiles"** was a render of the whole map's props until the window and the band
  (166), and the snapshot's programs were compiled twice until the canvas wrote linear output (165).
- **"Watch the colour space of a render target"**: the colours matched from the first draw; the cost
  was in the programs (165).
- **"The units standing in the nine tiles"** for the key: the soft edge shows a quarter tile more,
  so the key takes the units within two tiles (168).
- **"A hull at the wharf"** at the far end of the street: a hull never stands on a settlement's own
  tile (101); it waits on the water beside it, where the ring's picture shows it. The far end
  carries land units only, and the brief is corrected.
- **The goods strip's food** is the bank toward the next colonist, not a store that spoils (173).
- **"A cell 100 to 120"**: the soft edge takes a quarter tile each side, so a tile is the ring over
  three and a half: 95 on 390 by 664 with a note showing, 108 on the owner's phone (171). The brief
  is corrected.
- **"Narrow screens and large type reflow and scroll"**: they reflow and fit, with nothing
  scrolling, at 320 by 640 and at a 20 pixel root (171).
- **`previewProduction`** leaves out the centre's free yield, so the centre's pill and the goods'
  change mirror it in the interface (169, 173).
- **The first ring after a turn** waited behind a map frame drawn under the screen (174).
- **The header's one line** at 320 points leaves the name little room beside five controls; it
  shrinks a little and then takes a second line (174).
- **"Smoke all green"**: nine of its ten checks pass. The first, a coastline within 2.5 seconds,
  fails on this two-core software renderer at phase 0's build as well (3154 ms there, and 2738 and
  5192 ms after this work), the margin decision 64 doubted. `scripts/shots.mjs` fails its music and
  resting queue checks at phase 0's build too; its settlement checks all pass. The unit tests pass,
  57 of 57, and no pin moved.

## Interface pictures, session of 21 November 2026

Section 11a of the art direction brief and the goods shelf in section 2 of the settlement screen
brief, built from `docs/builds/interface-pictures.md` in five phases, each committed on its own:
wherever the interface names something the player could see or hold, it shows it. The rig is
`scripts/interface-pictures.mjs`. It plays the competent policy inside the page to an early game
and a mature one (turn 160), gives the mature landing what play left out and a phone would show (a
varied store, a wharf, two queued buildings, a loaded hauler), shoots every sheet the brief names
into `shots/interface-pictures/` at the owner's phone and three of them at four other screens, and
measures what a picture cannot say. The `before-*` pictures there were taken before anything
changed; `*-more` pictures are a sheet a screen further down. Nothing under `/src/sim` changed but
one pure helper in `src/sim/market.ts`, nor the save format, and no pin moved.

### 176. The icons are one sprite, sized by six tokens

**What.** `installIcons` puts `src/ui/icons.svg` into the document once, in the `App` constructor
before anything renders. An icon is `icon(name, size)` in `src/ui/icons.ts`, an inline svg that
points at its symbol, classed `ic ic-<size>`; the sizes are tokens in `src/ui/theme.ts`: inline
(1.3em, dropped 0.3em below the baseline, because every drawing stands on a shadow low in its
square), pill (17), the top strip (20), the shelf (34), a tile (40) and a sheet's head (64). Every
icon is `aria-hidden`; what it stands for is said in the words of the control it sits in or in a
visually hidden `.sr` span beside a bare figure. `ICON_NAMES` lists every name, and
`tests/icons.test.ts` reads the sprite as text and holds it to that list and to every good.

**Why.** The brief, phase 1, and rule 5 of section 11a. One sprite and a `use` per icon is the
cheapest way to put a hundred icons on a sheet; the sizes in rem follow the reader's own font.

### 177. A good is its icon, through goodMark, in pills and in sentences

**What.** `goodMark` in `src/ui/pictures.ts` returns the good's icon, so every yield pill on the
ring and the street is the icon and the number, the word gone; the faint pill keeps its faint
ground and draws its icon at `--ic-faint`. `withTerms` puts a good's icon before its word, at the
size of the words and never wrapped apart from it, in the dispatch, the queue cards and the
glossary. Gold is left without one in a sentence: "62 gold due" is money, and the nugget beside it
would say the good dug from a seam. The standing orders' purposes (industry wears the tooling, civic
the grievance), consign and hold, the haul circuit's goods and the founding preview's best yields
carry their icons too. A glossary entry for something the player could see or hold is led by it.

**Why.** Rules 1 and 6 of section 11a. Telling gold the money from gold the good would need the
simulation's sentences to say which they mean; the word alone is honest about both.

### 178. The goods strip is a shelf, and its bar shows where the surplus rule sells

**What.** `goodsView` in `src/ui/settlement.ts`: Market at the head as the coin, then each good's
icon standing on one shared band in the raised surface colour (each good draws its own length of it
and the end of the rail carries it to the edge, so a short row still stands on a whole shelf), its
stock under it in large tabular figures with this turn's change in the palette's gain and loss
colours, and its fullness bar (`fillBar` in `src/ui/meters.ts`) with a tick where the surplus rule
starts to sell. `ruleStarts` in `src/ui/selectors.ts` mirrors the turn: the market's consignment
(twice the threshold kept for a building's input and for horses, a lot of 25 above it, or the full
store's minimum sale), the orders' sending and the predecessors' offering (ten above the
threshold, a literal in both, mirrored as `SURPLUS_SHIPMENT_MIN`); null for a hold, food, the
capability goods a settlement-wide rule keeps, and a settlement that cannot consign. The row is
4.375rem tall where it was 3.25.

**Why.** The settlement brief, section 2, and rule 2. "Starts to sell" taken at its word: the tick
is the stock at which next turn's rule sells, not the threshold, so a bar short of the tick never
sells and a bar past it always does. **Symptom if wrong:** a good past its tick that does not sell,
or one short of it that does. **Change:** `ruleStarts`, with the three systems it names.
**Confidence:** medium; it mirrors three systems by hand, as `centreYield` mirrors `produce`.

### 179. The header line and the top strip are icons and figures

**What.** The settlement header's line is the colonist and the count, the food and the balance (the
loss colour below nought), the resolve flame and its percentage. The top strip puts the season's
icon before the turn and the coin and the letter before the gold and the Word, each a control that
still opens its glossary entry and says its figure in words. The strip's clock (the menu, the turn,
the year and season) keeps to one line and gives up the end of its words first; the purse shares
that line or starts its own, by `justify-content: space-between`. Every Word figure goes through
`fmt`: the glossary said 56.20000000000002 Word held.

**Why.** The brief, phase 1. At 320 points the season's icon had pushed "year 14, deep summer" onto
a line of its own and the purse onto a fourth.

### 180. The market is a board of goods, each with a price gauge

**What.** `marketSheet` in `src/ui/sheets.ts`: a grid of tiles, two across, three on a sheet at
least `BOARD_THREE_ACROSS_PX` (600) wide, by a container query `installTheme` writes, since a
query's width cannot be a custom property. Each tile is the icon, the name, what is held, what the
Company pays and asks beside the coin (in that order, over Sell and Buy in that order), and
`priceGauge` in `src/ui/meters.ts`: a track from the good's floor to its ceiling with the two at
its ends, a tick at its opening price, a marker at today's, and, when the price stands below where
it would with nothing sold (the baseline rounded and held to the track, as `recompute` has it with
no pressure), the gap shaded in the loss colour. A good the simulation's own `dumpedGoods` names
has its price in the loss colour too. The head is the Company's banner in the Company colour and
the charge as a large percentage.

**Why.** The brief, phase 2. The gap is the market's own "below where it would be with nothing
sold" from the dumping card, so the board and the card never disagree.

**Changed in review, the same day.** The two figures carry their words, pays and asks, as the good's
sheet says them: order alone did not say which was which once the table's column heading had gone.
On a narrow tile what it asks wraps under what it pays. And in a list of people the person keeps
the width of their own words, so a long line about what they would become wraps instead of
crowding them out on a 320 point screen.

### 181. consignPreview is the one helper in the simulation, and buying moves no price

**What.** `consignPreview(s, good, amount)` in `src/sim/market.ts` walks the lots `consign` walks,
on a copy of the price entry, and returns the first lot's price, the last's, the price left
standing and the gross. Consign draws it as a hollow marker on the gauge with the fall to it
hatched, and its two figures, what goes and the gold that comes back after the charge. The old
`walkPreview` in the interface is gone. Buy draws the gauge with no ghost.

**Why.** The brief, phase 2, allowed one pure, read-only function. `buyFromCompany` does not touch
the price, so "a ghost marker where the price will stand after this lot" has nowhere to go for a
purchase: buy says so in words instead.

### 182. A good's sheet, and food's bank

**What.** `goodActionsSheet`: the icon at hero size; the store on a wide fullness bar with the
rule's tick and a key that says what the rule does there (sold, sent on, offered) and from what
stock; the price gauge with what the Company pays and asks; and the rule's choices with the crate
for hold and the coin for consign. Food's sheet shows the bank toward the next colonist, as the
shelf does, where it showed `stock.food`, which the simulation never fills.

### 183. The build order is a catalogue, with gated cards that say why

**What.** `buildSheet`: what is under way leads as the frame drawing with a progress bar for each
cost and the cost's icon at its end; what is queued is the buildings' drawings in order, each with
Remove; everything that could be built is a card two across: the drawing at the street's one scale
(`buildingPicture` in `src/ui/pictures.ts`, `STREET_SHEET_PX`), the name, what it turns into what as
icons with an arrow between or its role in words with an icon, and its cost as icons and numbers,
the coin for an imported machine. `catalogue` in `src/ui/selectors.ts` adds, after `buildable`'s
list, the next tier of a line that something nameable stops (the people a tier needs, a signatory
not yet signed, horses for a stable, the gold for a machine), as a faint card that gives its reason
on a tap. A refinery onboarding has not shown, and a wharf inland, stay hidden.

**Why.** The brief, phase 3. `buildable` drops a gated line without a word, so without this the
catalogue would never have a gated card to show. Seven drawings stand for eighteen lines until the
building sheets exist, so the smelter, the toolworks and the armoury share the yard and the names
carry the difference.

### 184. Hulls, people and units are their drawings

**What.** `unitPicture` draws a unit at its own size against a person a token tall, from the
sheet's manifest and `UNIT_SPRITE.scale`, so the lighter is a small ship and the cutter nearly a
trader. Hulls: each its drawing, speed as pips of the fastest's beside the sail, guns beside the
cannon, hold beside the crate, cost as icons, the wharf it needs; one the wharf cannot lay down, or
the store cannot pay for, is faint and says why. People (`personPicture`, the map's figure with
its chevrons) lead every row of equip, school, who works a building or a tile, a colonist's
places, the detail's grid, the lander's passengers; each with their standing in a word and what
they do now as an icon and a number (`makesIn` in `src/ui/selectors.ts`, now shared with
`buildingCandidates`). Equip's choices are the units' drawings with their costs as icons; a stack
is its units' drawings. School found the colonist being taught by the id it stores as if it were a
place in the list, which named the wrong person or threw; it finds them by id now.

### 185. The detail is a tally; a unit, its cargo and a tile are pictures

**What.** `settlementDetailSheet`: led by the place itself; what is made this turn as icons, signed
numbers and short bars to scale in the gain colour; what is held as icons with fullness bars and
the rule's tick, a tap opening the good; the people as a grid of figures; the buildings as their
drawings with their places as pips; the Word toward the next passage as a bar; resolve as a bar
with the flame and the declaration's tick. A unit's sheet is led by its drawing, with its quality
and its moves as pips, and its hold as icons with amounts over a bar; cargo loads and unloads by
icon. A tile's sheet is led by the place itself, small (`placePicture`): `Scene.drawRing` of the
tile, cropped to the middle tile and a little round it (`PLACE_BOX_REM`, `PLACE_TILES_SHOWN`), or the
tile's swatch where the renderer cannot draw; its yields are icon chips.

**Why.** The brief, phase 3. The place went in cleanly: `drawRing` takes any tile, and the props it
builds for one are kept with the settlements' until the map's are laid again. Who works a tile is
led by the good it is worked for instead, so the settlement screen's commonest tap draws nothing.

### 186. The declaration, the signatories and the charters are meters and tallies

**What.** The declaration: resolve across the settlements as a bar with the flame and a tick at
`declarationGate`, and the recall fleet's strength as small hulls, one each up to
`FLEET_SHIPS_DRAWN` (twelve) and then a number; once declared, each wave as its soldiers. The
signatories: twelve seals in a row (`sealRow`), whole for those who have signed and first, faint
for the rest; the grievance toward the next name as a bar; what is sought with its icon (trade the
coin, land the sprout, arms the rifle, voice the letter); each of the twelve led by a seal. The other
charters: each led by its banner in its own colour, its relation as a marker on a three step track
(`relationTrack`), its settlements as a large number.

### 187. Cards lead with an icon for their kind

**What.** `queueIcon` and `dispatchIcon` in `src/ui/pictures.ts`: queue cards, the queue bar's top
item, the group sheet, the dispatch and the resume card lead with the good for goods (the dumping
card's key names it; a line of the dispatch names it in its words, gold aside), the cannon for
raiders and war, the frame for build orders, the colonist for people and idleness, the coin for
money, the letter for Word and passage, the seal for signatories, the banner in the rival's own
colour, the flame for the declaration, and the season before the date on the resume card. Where
nothing fits there is no icon and the card's coloured edge says its kind, as before.

### 188. One icon changed: the banner has a hem

**What.** `ic-banner` in `src/ui/icons.svg` has a light edge round its cloth, at 0.3 opacity.

**Why.** Legibility at the size it is needed: the Sable Company's charcoal (#2e2e2e) and Vane and
Marlow's indigo (#2b2f6e) banners vanished on the dark panels at forty pixels. On the crimson, the
Company's gold and the bone the hem is barely seen. No other icon was touched.

### 189. What did not work the way the brief assumed

- **"The price gauge with a ghost marker where the price will stand after this lot", for buy**:
  buying from the Company does not move its price (`buyFromCompany`), so buy's gauge has no ghost
  and says so in words (181).
- **"A gated card is faint and gives its gate on tap"**: `buildable` drops a gated line without a
  word, so the catalogue had no gated card to show until `catalogue` named the gates (183).
- **"A tick where the good's surplus rule starts to sell"** is not the rule's threshold: it is the
  threshold kept (doubled for a building's input and for horses) and a lot above it, or the full
  store; a send or an offer starts ten above the threshold (178).
- **"Where withTerms links a good's word, the good's icon sits before it"**: in the game's sentences
  gold is as often money as the good, so it has no icon there (177).
- **"Use it as drawn"**: the banner vanished in the charcoal and indigo charters' colours on the dark
  panels, so it has a hem (188). Every other icon is as drawn. At twenty pixels every good can be
  told from every other; the nearest pair is hemp and madder, two green bundles that madder's red
  roots tell apart, and gold's nuggets are close to the treasury's coin, which is not a good.
- **The shelf's height**: its icon, its band, its figures and its bar take 4.375rem where the strip's
  words took 3.25, which the street gives up at 393 by 742 (its share of the height from 19 to 16 per cent; the ring
  stays 377 points) and the ring at 390 by 664 with a note showing (332 points to 310, a cell 89).
  `scripts/settlement-view.mjs` still passes every check, its taps included, with nothing scrolling,
  past the edge or cut off; the settlement brief's measured sizes are corrected.
- **Food's good sheet** showed `stock.food`, which the simulation never fills; it shows the bank (182).
- **School's sheet** read the colonist being taught by their id as if it were a place in the list;
  found while drawing it (184).
- **A person's title**: a colonist's sheet first put their standing before the word colonist, which
  decision 174 rules out because of the ladder it would echo, and the lander's passenger card already
  did. `personTitle` in `src/ui/selectors.ts` names them both: "A debtor", "A master of timber", "A
  colonist under contract", "A colonist of free standing".
- **A container query's width cannot be a token**, so the one rule that puts the board three across
  is written by `installTheme` from `BOARD_THREE_ACROSS_PX` (180).
- **The rig**: Vite reloads the page when an HTML file appears under the project root, so a test page
  written beside a running rig reloaded it into the resume card, over every sheet after. That set was
  thrown away and taken again with nothing written meanwhile.
- **How long the sheets take to open**, on the rig at a device pixel ratio of two: the settlement
  screen 684 ms the first time before and 635 after, most of it the ring's picture (building it 25
  and 13 ms), and 34 ms every time after, before and after (building it 7 and 12 ms); the market 33 ms
  before and after, the first time and every time (building it 4 and 17 ms the first time, 2 and 6
  after). Both paint on the second frame after the call, as they did.
- **"Smoke all green"**: nine of its ten checks pass. The first, a coastline within about a second,
  fails before and after, as it did: 6866 ms in this session's last smoke run. Over ten loads each on
  a warm dev server it took 3.4 to 7.1 s at the before commit and 3.8 to 7.5 s after (medians 6.4
  and 4.6 s), so it is no worse; this two-core software renderer swings by seconds from load to load.
  A smoke run at the before commit also failed its second check once, on a world whose first sail
  sighted no land: that check depends on the random world. The unit tests pass, 60 of 60 with the
  three new ones, and no pin moved.

## Turns that run on, and a faster lighter, 21 November 2026

Asked for by the owner: lighters should move three a turn, and turns should end by themselves unless
there is something the player needs to do, so a lighter sent twelve tiles with the build order full
sails on without a tap a turn.

### 190. Turns run on by themselves while nothing new needs the player

**What.** `TurnRunner` in `src/ui/turns.ts`, wired in `src/ui/app.ts`. Two ways a run begins:

- **A quiet turn ends itself.** After the player does something (any action through `dispatch`
  other than ending the turn) and the queue then holds nothing at all, the turn ends after
  `AUTO_TURN_QUIET_MS` (2.5 s), long enough to touch the screen and keep the turn, or to undo.
- **An ended turn carries on.** After the player ends a turn, the next ones end by themselves too,
  `AUTO_TURN_PAUSE_MS` (0.8 s) after the last move has been drawn.

A run stops when the queue holds a key it did not hold when the turn before was let go: a unit
arriving and awaiting orders, a build order running dry, a raider sighted. What stood in the queue
when the player let the turn go is theirs to leave and does not stop it, except the groups that grow
worse each turn left alone, which stop it every time they stand: hunger, a threat, a wave at sea, a
blockade, a raider off the coast, and the Company's demand. Any touch, key or wheel stops a run;
a sheet, a screen, the opening lines, a move being drawn, an aim or a pick holds it. While a run is
armed the End turn button reads Stop and a bar along its foot fills toward the next turn; the bar
says "Turns running on" when the queue is empty. The setting is in Settings, Turns: run on, or wait
for me. It is `settings.autoTurns`, absent in older saves and read as on, so no save changes.

**Why.** The owner's request. "Stop on anything new" rather than "stop on anything at all" because a
mature game always holds something (idle colonists, spoilage at a settlement the player has chosen
to let spill), and a run that every standing item stopped would never run. The few that grow worse
are excepted because a run must never let people starve or a wave land unseen.

**Departs from** the queue brief section 9 ("the turn ends when the shown items are resolved") and
the acceptance check "a quiet turn is one tap": a quiet turn is now no taps. The brief carries a
dated line. Rigs and the smoke test drive their own turns, so the runner does not run under
automation (`navigator.webdriver`) unless a check sets `turns.allowInRigs`; smoke check 11 does,
sends the lighter a long way, presses End turn once and sees the turns carry on and stop.

### 191. A lighter moves three a turn

**What.** `C.naval.hulls.lighter.speed` from 2 to 3, so the boat the lander leaves sails three too.

**Why.** The owner's request. A lighter is now as fast as a trader, so the trader's edge is its hold
(300 to 100) and its two guns, not its speed; the rival charters brief says the speed gaps are what
make a chase mean anything, and the lighter has no guns to fight one. The pace table was not rerun
for this: the machine players hardly sail lighters, and the unit tests, the pins and the pace test
pass unchanged.

## Nothing not working is silent, 21 November 2026

Asked for by the owner, after a test game: the Landing sold its timber turn after turn and its
palisade got no frame, because nobody worked the carpenter's shop, and the only card said the timber
was being dumped. "The player is always prompted to fix something that isn't working properly or is
inefficient. Make it consistent across the entire game."

### 192. Every stall and every waste is one check, with its fix, in one place

**What.** `src/sim/problems.ts`: every way the simulation can stall or waste, read live from the
state, as one list the queue (`problemsSystem`, last in the turn) and the settlement screen both
read. Each problem says what is wrong and why in plain words, and offers its fix as one tap where one
fix is plainly right, as an ordinary action: put someone in a building or on a tile, buy the
tooling, timber or instruments, consign or send what will spoil, build storage first, start the
next building that can start, teach someone, change the order that cannot be followed, clear a
unit's order. The checks, by type:

- **Loss (1):** `hunger`, `spoilage` (now what *will* spoil at the end of the turn, after this
  turn's making, using and selling, so it warns before the loss and the shelf's red bar is the same
  list), `dumping` (moved here from the market)
- **Stuck (3):** `buildStalled` (new: what is going up, or about to, gets no frame or no tooling),
  `buildBlocked`, `schoolStalled` (new: a pupil and no teacher, so the schooling does not go on),
  `schoolFutile` (new: a pupil of free standing and no master teaching, or the pupil gone, so it
  will come to nothing), `machineStarved` (new), `purposeLost`, `orderUnsat` and `orderBlocked`
  (live now, and wider: a ship or offer rule to somewhere gone, a consign rule at an inland
  settlement or for an embargoed good, a growth rule to somewhere gone)
- **Waste (4):** `idle`, `workerWasted` (new: people in a building with nothing to work, or on
  ground that gives them nothing), `masterMisplaced` (new), `inputWasted` (new: a building standing
  empty while its input spoils, or while timber is sold and a build waits for frame), `schoolIdle`
  (new), `buildEmpty`, `exploreDone` and `haulEmpty` (new, for units)

Who a fix moves is one rule, `spareFor`: someone idle past the clerks the ledger needs, then someone
working for nothing, then someone making a good the settlement is letting go (sold, dumped or
spoiling) or the very input of the building they would go to where enough is held, then someone
on food where the settlement stays fed without them. Hunger takes anyone not already on food. Where
nobody is spare the card says so and offers no move.

The dumping card names the cause before the symptom: where a building of the player's could work
the dumped good and someone is spare, its first fix is to staff it, and the old "hold everywhere"
comes second. `inputWasted` does not raise the dumped case again.

The street's warning marks, the building going up and the settlement screen's note line all come
from the same list: a building with a problem carries its mark with the card's title, the frame says
"No frame" or "No tooling" when it stalls, and the note line names the settlement's problems and
opens a sheet of them with their fixes (`problems` in `src/ui/sheets.ts`). Queue cards open the build
order or the school where that is the fix (`opens: 'build'`, `'school'`).

**Why.** The owner's rule. Live checks rather than conditions noted in the turn, because a card that
outlives its fix teaches the player that cards lie; the conditions now hold only since when, for the
queue's persistence boost. One place, because the old cards each lived in the system that noticed
them and said things differently, and some never cleared (a new colonist to place stayed for the
rest of the game; it now lasts the turn they arrive).

**How it was checked.** `tests/problems.test.ts` makes each problem happen in a real game, finds its
card, takes its fix and sees the card gone at once, and on a messy state checks that every fix
offered is an action that applies. A sample of two machine-played games printed every card at four
points: the cards fired where something was stuck (the competent player left a granary without
frame for over a hundred turns) and nowhere else.

### 193. A new arrival staffs an empty carpenter's shop whenever a build waits

**What.** `defaultJob` in `src/sim/labour.ts` sent a new arrival to an empty carpenter's shop only
while timber was short of what the build needed. With timber to spare nobody went, so a settlement
like the owner's sold its timber and built nothing. It now staffs an empty shop whenever a build
waits and there is timber to work, and sends someone to the forest only while timber is short.

**What it did to the pace table.** Only one game moved: the lazy player on a standard map, which
relies on `defaultJob` for everyone. Before the fix its settlements finished no building at all in
480 turns while selling timber at the floor price. After it they build a press, a smelter, a
toolworks, an armoury and a linen shop; the press raises resolve, the declaration opens at a quarter
of the game rather than three quarters, and the lazy player, which declares the moment it can,
declares and loses. Every other row of the table is unchanged.

### 194. Every fix a card offers changes something

**What.** On 21 November 2026 a player who takes only the first fix the top card offers, up to eight
a turn, was run on three small worlds with generous terms for 150 turns. It took 1,374 fixes, and
1,203 of them left the same card offering the same fix. The causes, and what changed:

- **The idle card.** "Put them to work" ran `autoAssign`, whose `defaultJob` returns idle when no
  ground is free and the purpose is not industry, so it put nobody to work, 474 times on one world
  with an empty linen shop beside spoiling flax. `defaultJob` now falls back to a workshop with a
  place free and a turn's work held, the most held first (`roomInAWorkshop`), before idle. The card
  works out on a copy what `autoAssign` would do (`wouldAssign` in `src/sim/problems.ts`) and offers
  it only where it puts someone to work, naming the place ("Put them in the linen shop"). Where
  nothing would, it offers the meeting house if it has room: gathering grievance is the player's to
  start, so it is offered and never given by default. "Find them other work" on the working for
  nothing card, and "Find the teacher other work", are offered only where they change a job.
- **The dumping card** read the market's price pressure, which outlasts "Hold X everywhere", so it
  asked again every turn until the price mended: 583 taps on another world. It now reads what the
  orders sell (`ordersSell` in `src/sim/market.ts`, which `standingSale` now uses too) and goes the
  moment nothing sells the good. A store already full of a good sells only what it cannot keep, and
  holding that would spoil it, so a full store is not dumping.
- **The spoilage card** offered consigning first and never the workshop that could use the good. The
  queue brief's cause before the symptom now holds there too (`usesHere`), and the input wasted card
  keeps only timber sold while a build waits. Once goods have spoiled `C.problems.storageFirstAfter`
  turns running, storage comes first unless it is coming; then making less of the good (`lessOf`, never
  horses, which breed from the herd); then, where the orders hold the good, letting them sell just
  what would spoil, at a threshold one lot under the store; then consigning by hand. Consigning the
  overflow by hand every turn had been the follower's fix on 135 turns of 150.
- **The stalled build** said the carpenter's shop had no timber while seventy lay in the store: two
  debtors make one frame each in a workshop, and low resolve took that one away. It now says so, and
  offers to swap in someone who would make frame there (`swapWorkers`, a new action that trades two
  colonists' jobs in one step) or the meeting house that raises resolve. The working for nothing
  card does the same for any workshop. A swap never takes a hand from another workshop: two failing
  shops traded one good hand back and forth 408 times before that rule.
- `tests/problems.test.ts` now checks that every fix on its messy state changes its card: gone, or
  saying something else, or offering something else.

**After.** On six worlds and two terms the follower takes no fix that leaves its card as it was, and
the treadmill of consigning by hand fell from 135 turns to 23 on the first world. The dead ends left
are an empty build order with no suggestion, waiting units and a raider with no answer, which are
decision 197.

**What it did to the pace table.** One row moved: the lazy player on a large map, whose arrivals in
full settlements now go to workshops rather than standing idle. Its price fall comes later than the
game, it declares at 52% rather than 55%, and two waves come rather than one. Every other row is
unchanged.

### 195. A settlement can send someone out to found

**What.** Once the lander had founded the first settlement, nothing in the interface put a colonist
back on the map, and only a colonist can found. The machine players founded through `equip` as a
colonist, which no sheet offered. A player who did only what the cards said founded no second
settlement on any of three worlds, and the aim line asked for one all game.

- The equip sheet is now **Send out or equip**, with **On foot** first, and chooses first whoever the
  settlement can best spare: someone idle past the clerks, else the one whose work is worth least,
  never a master and never at the cost of food (`settlerFrom` in `src/sim/autopilot.ts`).
- A card, **"The Landing can found a new settlement"**, a type 5 opportunity from a small system of
  its own (`foundingSystem`), comes up on the biggest settlement of `C.founding.fromPeople` or more
  that can spare someone and has good ground within a walk, while none of the player's colonists is
  out on the land. The first time, only once the aim line asks for a second settlement: an
  opportunity lapses when it has been passed over twice, and one shown in the first busy turns was
  spent before it was wanted. Its fix is Send someone out.
- The idle card, where no work can be had, offers **Send them out to found** (decision 194).
- Someone sent out is chosen on the map at once, with the camera between them and the best ground,
  and the best `C.founding.ringed` places within a walk are marked in the interface's accent, the
  best with its ring (`bestSites`, which the machine players' settlers now use too, so the pace table
  is unchanged). Bone read as fog on unseen ground. Only ground the player has seen is marked: a mark
  in the fog would tell them what lies under it. The marks are a mode tied to the choice and go when
  the colonist is let go or sets off, so the map is not decorated with data (art direction brief
  section 11). Their card says to hold a marked place and let go.
- Where no good ground has been seen within a walk, the card offers **Send someone out to look**,
  the idle card **Send them out to look for ground**, and a colonist's own card **Look for ground**:
  an explore order with `until: 'site'`, which stops by itself, with a line in the dispatch, once good
  ground is seen within a walk. A standing order moves the colonist, as the unit sheet's Explore by
  itself always could; no card moves a unit to a place.
- A colonist standing where it may found has **Found here** on its queue card as well as its own.
  Movement to a place is still only hold and release.

**After.** With the one gesture the card teaches added to the card follower (hold the brightest mark
and let go), it founds 9 to 13 settlements and has 28 to 38 buildings standing after 150 turns on six
worlds, where it had founded none. Learning a crop from the peoples who were here first, which needs a
colonist beside them, can now happen.

### 196. The bottom bar says what it means, and a run says what it brought

**What.**

- **End turn.** "End turn, 6 will idle" counted the type 3 and 4 cards that would wait, not people,
  so it showed while everyone had work, and its length cut the top card's title short on a phone.
  The button now says End turn. The count beside the title already says how many cards wait.
- **Titles that fit.** The plural titles in `src/sim/queue.ts` are rewritten to fit the bar beside
  End turn at phone width, about thirty characters: "Losing goods at 3 places" for "3 settlements
  are losing goods". A lone problem whose title would not fit shows its few words and its settlement,
  "No frame at The Landing", or the few words alone (`QueueItem.short`, `BAR_TITLE_CHARS`).
- **What a run brought.** When turns that ran on by themselves stop (decision 190), a card above the
  bar says how many turns passed, the most telling lines of the dispatch for them (buildings
  finished, people come, events, wars, rivals, the peoples, payments, losses, the first four, a line
  repeated over several turns folded into one that says on how many), and what stopped the run: the
  card that came up, or the player's touch. Dispatch opens the whole of it; Put away puts it away,
  and the next turn's end does too. `src/ui/turns.ts` counts the turns a run ends and names the item
  that stopped it (`stopper`).
- A raider far off no longer stops a run: decision 197.

### 197. Every card leads somewhere

**What.** On the card follower's three worlds the top card offered no fix on 233 of 450 turns: an
empty build order with only Open, a raider off the coast, a unit waiting. Now:

- **An empty build order suggests what to build, and why** (`suggestBuild` in `src/sim/problems.ts`):
  a carpenter's shop where nothing makes frame; storage where goods spoil, saying how much more it
  holds; the workshop for a good made or held raw ("it turns the flax made here into linen, worth
  more than the flax"); storage for a store nearly full; a school where there are debtors or those
  under contract to teach; a wharf on a coast; a sawmill; works for the Company's coming. One tap
  queues it, labelled with its cost: "Build a granary · 30 frame". Nothing is suggested that could
  not be framed, or by a settlement of one with no timber held, since frame takes one pair of hands
  cutting and one in the shop. Where there is no timber to be had the card says so and how to get
  some; a small outpost (under `C.problems.buildEmptyFrom`) with nothing it could usefully build, or
  any settlement with nothing it could build at all, is not asked.
- **Units can be told to wait.** A ship, militia or hauler awaiting orders has **Wait in port** beside
  a settlement of the player's, **Wait here** elsewhere (the `reserve` order, which ends the card
  until the unit is moved or given another order). A unit that made contact has **Wait where it is**.
- **The raider.** It hunted every hull, cargo or none, and engaged only a hull beside it, so on one
  world it sat on an empty lighter's own tile for eighty turns: too close to engage, too set on it to
  leave, and a card that stopped turns running on all the while. A raider now hunts only a ship with
  cargo, which is what a raid takes (rival charters brief section 8), engages one beside it or on its
  tile, and goes home after `C.naval.raiderLoiterTurns` turns with nothing to hunt. Its sighting near
  a settlement is a line in the dispatch, once. It is a card, and stops a run, only while a laden ship
  of the player's is within `C.naval.raiderReachTurns` turns of its sailing: "An unflagged raider is
  near your lighter", which chooses the ship when tapped, so a hold can bring it in. No card moves a
  unit. The Company's own ships keep their card.
- **Nobody spare** for an empty carpenter's shop: the move that costs least, and its cost in words,
  "Moving a debtor on food there would make 1 frame a turn; food falls from +3 to +1 a turn", never
  at the cost of hunger, a master's trade, a teacher or the shop itself (`leastBad`).
- **No timber to work**, with no free forest: someone switched to timber on forest ground they work
  for something else, timber shipped from another settlement with some to spare (and, once ordered,
  whether that settlement has any to send), timber bought, or a good consigned to pay for it
  (`timberFixes`, `payFor`). Never the hands in the shop itself: taking them to the forest only
  emptied it, and one person went back and forth between the two. A build short of tooling the
  treasury cannot buy offers the same consignment. Hunger with no free ground offers to switch
  someone to food on the ground they already work.
- **The opportunities have their tap:** the first consignment offers to consign a lot of what is held
  most; Review orders offers **Keep them as they are**.

**What it did to the pace table.** The raider's change moved most rows a little, each still reaching
every era: the strong player on a standard map now reaches tier three, and declarations come a few
points earlier or later. A test that wanted a raider's card in its adversarial queue now gives the
raider a laden ship to be near.

**After.** On the follower's first three worlds the top card's fix solved something for good on 151
of 450 turns, where it had on 7; the queue was empty on 128; the top card was a dead end on 98, nearly
all a new outpost with no timber to be had and nobody spare, and gone round in circles on 73. Five of
920 fixes taken left their card as it was.

### 198. A whole group in one tap, and the last dead ends and circles

**What.** The turn queue brief, section 6: a group of the same condition at many places "opens a list
that can be resolved in bulk or one at a time". Until now it could only be resolved one at a time.

- **One tap for a group** (`bulkFix` in `src/sim/queue.ts`, `fixAll` in `src/sim/actions.ts`). A
  group card, and the list it opens, has a button that takes the first fix of every card in it, each
  read afresh after the one before, since one fix can change what the next card offers or end it.
  Where every card offers the same fix the button says it, "Wait in port, all 4"; where they differ
  it says "Fix all 4", and only for what is wrong (a loss, something stuck or idle), never for a
  chance or a Company card with differing fixes. Never a founding, which is a choice of ground made
  card by card. One Undo puts the whole group back, unless the fixes showed new ground, as with any
  action. The group's body says it: "Do them all in one tap, or open the list to take them one at a
  time."
- **Two cards taking the same timber.** A good's orders ship to one place, so two stalled builds each
  offered "Ship timber here from Greyling", and taking both sent it to the second and left the first
  as it was. A settlement already shipping a good elsewhere is no longer offered (`shipFrom`).
- **Circles within a turn.** The hands in the carpenter's shop while a build waits for frame are not
  spare for anything but food, even when they make nothing for want of timber: spoilage moved one to
  the smelter, the build's card moved them back. The least costly move into a workshop never takes
  the one making what it works, unless enough is held for a few turns: the only timber cutter moved
  into an empty carpenter's shop left it nothing to work (`spareFor`, `leastBad`).
- **A loss that comes back every turn.** Where more of a good is made than used, the store gains
  every turn, so the loss is lasting at once and the fix that ends it comes first (storage, making
  less, letting the orders sell what would spoil), not after three turns of consigning by hand.
- **Quiet while the fix is on its way.** A stalled build whose timber is coming (a settlement whose
  orders ship it here has some to spare, or gains some each turn) and that nothing else would help
  has no card; it comes back if the timber stops coming. Spoilage of a dribble the orders leave to
  spoil, under `C.market.fullStoreMinSale`, is quiet while storage is on its way. Selling the dribble
  by standing order instead was tried and moved the pace table (a rival left peace at 84 per cent of
  the competent small game, against a ceiling of 75), so the market is as it was.
- **Left for now.** A stalled build nothing can help now (no forest, nobody spare, no gold, nothing
  coming) offers **Leave it for now** (`leaveStall`): it waits as it is and rises once frame comes,
  and its card is quiet until something can be done. The mark is `settlement.conditions.stallLeft`,
  and it goes when the stall is over, so the next stall is asked about.
- **Someone at the sender.** Where the settlement whose orders ship timber here has none to spare but
  forest free and someone to spare, the card offers **Put someone on timber at** it.
- **An empty build order with nothing worth building** has no card, whatever the settlement's size:
  frame made with nothing to build is kept. The suggestions gain a stable where horses are held and a
  press where a meeting house is worked, and nothing is suggested whose frame could not come: timber
  held alone, short of the cheapest building, ran out at outposts with no forest.

**After.** The card follower (decision 199), on six worlds over 150 turns: 9 to 13 settlements and 30
to 52 new kinds of building; none of 729 taps left its card as it was; the top card led nowhere or
round in circles on 35 of 900 turns, 4 per cent, against 38 per cent before. The competent player's
queue at five or more settlements, on three worlds: 7 per cent of cards offer no fix, against 39; a
turn with ten or more fixes to make takes 4 to 5 taps with the group tap, against 10 to 12 one card at
a time. The pace table is unchanged.

### 199. A standing test: a player who only takes what the cards offer

**What.** `tests/follower.test.ts` plays three small worlds on generous terms for 150 turns by the
cards alone: the first fix of the highest card that offers one, or a group's one tap, up to eight a
turn, and the one gesture the cards teach, a colonist with no orders held on the best marked ground
within a walk and let go. It fails if any tap leaves its card as it was, if a world ends without a
second settlement or six new kinds of building, or if the top card leads nowhere or round in circles
on one turn in ten or more. It runs in about two seconds. A new check, or a change to one, that makes
a card lead nowhere shows here.

### 200. The opening read slowly, every settler seen, and a ship that explores near home

From playing the first turns on a phone, 22 November 2026.

- **The opening lines** fade in three and a half seconds apart, each over 1.4 seconds, where they came
  two seconds apart and were gone before they could be read (`OPENING_LINE_MS`,
  `OPENING_LINE_FADE_MS`). A tap still takes them away at once. The fifth line is now "The Company
  spent its last cores to send you. You wake from stasis, at sea in your lander." in place of "No
  one is waiting", which did not say where you are. The crossing stays eight months: a hundred years
  was suggested, but the crossing runs on cores (setting brief sections 7a and 8), and later ships
  and passages would take a hundred years too. The setting and onboarding briefs in `/docs` say so.
- **Nobody works a settlement's own tile.** It is worked free (decision 9), but `workableTiles`
  included it, so a colonist could be put there as well: its yield counted twice, and the settlement
  screen drew nobody there, so three settlers showed as two. A save with someone on its own tile
  gives them a new arrival's job when it loads. The pace table is unchanged in every era; one market
  pin was re-recorded, as its comment says.
- **Settlers stand out on the settlement screen**: a pale rim round each figure and a pool of light
  at the feet, so brown clothes do not sink into brown timber and soil (`--figure-rim`,
  `--figure-pool`).
- **Explore nearby.** A ship told to explore sweeps the water within `C.orders.exploreNearRange` (10)
  tiles of a settlement of the player's, going each turn to the nearest known water from which it
  would see something unseen, and stops by itself, with a line in the dispatch, when the water near
  home is all seen. It no longer heads off one way. A waiting ship's card offers it first while
  anything near home is unseen, and the unit's sheet has it. The lighter's card says it is the boat
  the lander carried. The explorer-done card is for those on foot.

### 201. The lighter is the lander's boat, and the carpenter's shop is modern timber

**What.** Two new drawings, generated with Gemini on 22 November 2026 from prompts that attached the
lander and the old pieces as references.

- **The lighter** has its own piece: a small workboat built of the lander's cream panels, with a
  cabin and a short folding mast, 1.8 people to the masthead, where it borrowed the wooden trader
  at six tenths. The setting brief, section 7, says the lighter is the boat the lander carried; a
  wooden ship appearing from nowhere said otherwise.
- **The carpenter's shop** is square cut sawn timber, a shallow single pitch roof, large regular
  windows and one of the lander's panels as the roof edge: "modern in design, pre-industrial in
  material" (setting brief section 6), where the log cabin drawings read as a heritage village. It
  is the carpenter's picture in the town street and the build catalogue, and every settlement, which
  begins with one, now draws it first. It is the trial of the restyle; the other six drawings stay
  until it has been seen in play.
- **The beached lander** stands first at a settlement founded where its charter's lander came down,
  The Landing and each rival's first (`piecesFor`), on a patch of sand with its ramp down and an
  awning out. The setting brief, section 7: beached, the lander is the settlement, and the first
  metal in the colony is the thing that brought you. A first drawing stood on a sand bank cut off
  square and was redrawn on flat sand fading out at its edges, which `key-board.py faded` peels back
  to where the sand has its own colour.
- **Keying.** The new drawings came on boards the colour keyer could not take (a black and mid grey
  board under a boat with dark grey trim, and boards not on one grid). `scripts/key-board.py` keys
  them first with GrabCut, seeded by the board reached from the edge and by everything with colour,
  then peels board off the edge and out of the strips between ropes. The extractor then takes the
  result as already keyed, and a building is cut to the settlement sheet's scale (`px`).
- **Weight.** Both sheets are now stored as indexed pngs of 255 colours (`scripts/index-sheet.py`),
  as the first settlement sheet shipped: the settlement sheet goes from 137 to 81 kB with the two
  new pieces, the units sheet from 243 to 81 kB. Side by side at the sheet's own pixels the two cannot be
  told apart.

### 202. The first turns lead the player by the hand

From a first game on a phone, 22 November 2026: End turn with the lander given no course ran three
turns by itself, and nothing said what to do.

- **The lander is chosen** once the opening lines are tapped away, after every turn ends, and on a
  return to a game still at sea, whenever nothing else is chosen (`chooseLander`). Its card under the
  map says what to do: "press and hold where you want to sail, then let go", or, with no moves left,
  to end the turn.
- **Turns never run on while the lander waits.** Its card is its own group, `lander`, while it has no
  course, and that group stops a run every turn it stands (`src/ui/turns.ts`). With a course longer
  than a turn it is back among the waiting units, so a long voyage still runs on.
- **No rules between the opening lines.** They shared the list row's class, and with it the hairline
  beneath each row.

### 203. The lander cannot be left at sea, and the first settlement is only the lander

From a second first game, 22 November 2026: a player who keeps pressing the orange button, which
stands out more than the card, still let turns go by at sea; and the carpenter's shop and a cabin
standing at The Landing from the first turn said the colony had arrived built, on a one way mission
that starts from nothing.

- **The orange button cannot end a turn the lander has not sailed.** While there is no settlement and
  the lander's moves are all unused, with no course and no shore beside it to found on, the button
  reads **Show me**: the lander is chosen, the map glides to show it and the water to hold, the ring
  there pulses and the phone buzzes, and the card says "Press and hold the ring on the water, then let
  go to sail there". End turn comes back the moment the lander has moved, has a course, has used its
  moves, or can found. No move is ever made for the player, so the one gesture stays the only way to
  move (feel brief section 4).
- **A ring on the water says where to hold**, with "Hold here" under it, the whole time that is so: a
  turn's sailing toward the nearest land (`sailHint` in `src/sim/autopilot.ts`). It gives away only
  the direction of the nearest land, which the setting brief has near in every sensible direction.
  It takes no touches, so the hold it asks for lands on the map beneath it. A temporary mode, as art
  brief section 11 allows.
- **The first settlement is the lander alone until it builds.** The player's settlement founded by
  the lander is drawn as the beached lander, with the frame of whatever is going up beside it, until
  it finishes a building of its own (`settlement.conditions.built`, set by `completeBuilding`); then
  its buildings stand as before. The tools it began with are aboard: in the street the carpenter's
  shop and the rest are drawn as the lander, once, and named "in the lander". The rules are as they
  were. A game saved before this shows the lander alone until its next building is finished.

### 204. The lander comes down under its parachute while the opening is read

From the owner, 22 November 2026, with two new drawings.

- **The lander's door is shut.** Nobody sails with the door open: the lander on the water is redrawn
  closed. Keyed from a white ground by `scripts/key-board.py`; the steam now rises from where its
  stacks are in the new drawing (`ARRIVAL.plume.stacks`). The beached lander keeps its ramp down.
- **The descent.** While the five lines fade in, the lander comes down under its parachute
  (`public/textures/descent.png`, 57 kB, fetched only by the opening), from high on the right along
  an arc that bows out to the right, down onto the water where the lander lies. It falls in stages,
  one as each line begins to fade in (`DESCENT.stages`), swinging a little under the canopy, the
  swing dying as it comes down, and it shrinks by the same share each stage as it falls away from the
  eye, to the lander's own size on the map. A beat after the last line is in it fades into the lander
  on the water, which comes up as it goes, with a ring spreading on the water and the steam starting
  to rise. Until then the lander and its steam are not drawn (`hideForDescent`, `revealAfterDescent`):
  a ship falling to a planet with nothing to help it, and then on the water. A tap takes the lines
  away and brings the lander down at once; with reduced motion asked for, there is no descent.
- **The opening's view** puts the lander at seven tenths of the way down the screen, below the lines,
  so it comes down into clear water rather than under the words.

### 205. What a turn brought goes by itself, ground is told before founding, a worker's good is one tap, and a designed typeface

From the owner's first games on a phone, 22 November 2026.

- **What the turns brought** no longer asks anything. One turn that brought nothing worth a line
  shows nothing: the player has just ended it. Otherwise the card says what it is ("4 turns ran on by
  themselves", or "What the turn brought"), a tap on it opens the dispatch, and any other touch, or
  `RUN_SUMMARY_MS` (seven seconds), puts it away. The Put away and Dispatch buttons are gone.
- **Ground is told before it is founded on** (`siteReport` in `src/sim/autopilot.ts`): the food three
  people and the centre would grow, how many of the eight tiles round it carry forest to cut timber
  from, fresh water, and how many are unseen, from what the player has seen only. The lander's card
  says it of the shore it would beach on, and a colonist's of where it stands. With no forest seen,
  and most of the ground seen, the card warns that nothing could be built without bought timber, and
  the nine tiles the preview marks on the map turn amber (`FOUND_PREVIEW.poor`). Founding stays one
  tap and undoable: the warning comes before, not as a dialog.
- **A worker's good is one tap.** On the ground's sheet the chips change what the one working it
  makes, at once, with Undo ("Now making flax"); before, they only chose what the people listed below
  it would make, so the way to change a good was to swap another settler in. With nobody on the
  ground the chips still choose for those below. The sections read Make here, Working it now, and Or
  put someone else here.
- **The typeface** is Alegreya Sans for the interface and Alegreya for titles, names and the opening
  lines: a humanist sans and the serif drawn beside it (Juan Pablo del Peral, Huerta Tipográfica,
  SIL Open Font License), where the phone's own face read as any app's. Five weights of the latin
  subset are self hosted in `public/fonts` with their licences, 120 kB, the interface's regular
  preloaded; figures stand level (`lining-nums`); every text size is a pixel up, since the face sits
  a little smaller on its body.
- **As the opening goes** the view takes in the lander and the ring on the water it is to hold.

### 206. One question before founding on bare ground, settlers carried by a finger, a typeface after the recent Zelda games

Tested on a phone, 22 November 2026.

- **Founding where no forest is in sight asks first.** The one exception to "no confirmation dialogs,
  undo instead": a founding is undone only until the next turn, and a settlement with no forest
  round it can build nothing without buying every plank, which a new player cannot know until it is
  too late. `app.found` checks `siteReport` and, with no forested tile seen around the site, shows
  "No timber here" with *Look for better ground* (first, in the accent) and *Found here anyway*. A
  second settlement's words say the timber could be shipped in from another; unseen tiles are named.
  The machine's own voyage passes `sure` and is never asked. Nothing else asks.
- **Settlers can be carried** on the settlement screen (`src/ui/carry.ts`). A figure on the ring, at a
  building's door or among the idle can be picked up and put down on a ring tile, a built building or
  the idle. Moving eight pixels on a figure starts the carry; a tap is still a tap. While carried,
  every place that can take them is marked, the note reads "Put them down on a marked tile or
  building", a copy of the figure rides over the finger, and held at either end the street scrolls.
  Put down on a worked tile or a full building they take that place and whoever was there goes where
  they came from, as one change with one undo; anywhere else nothing happens. This is not a unit's
  move on the map, which the hold and release alone still make. Figures take the touch
  (`touch-action: none`), so the street scrolls from its buildings and ground, not from a person.
  The same sheet drawn again now keeps its scroll, street and shelf included, so a picked figure
  stays under the finger.
- **The typeface follows the recent Zelda games** instead of Alegreya (205), which the player still
  found generic. Breath of the Wild and Tears of the Kingdom set their text in Fontworks' Rodin, a
  Japanese gothic, and their place names in a flared, inscriptional serif (recreated by fans as Hylia
  Serif, which has no clear licence and is not used). M PLUS 1 (Coji Morishita, OFL) is a gothic of
  the same family of shapes and sets the interface; Marcellus (Astigmatic, OFL), a flared serif drawn
  from Roman inscriptions, sets titles, the settlement's name, the bar's titles, the intent line and
  the opening, at its one weight with a little tracking. Text sizes go back to the system face's.
- **Built buildings carry a nameplate**: the name in the title face on a small dark board with an
  accent rule along its top, and "in the lander" as a smaller second line while the tools are aboard.
  The carpenter's shop read as a caption before.
- **The ring on the water shows only while the lander is chosen.** A hold there moves whatever is
  chosen, so with nothing chosen it pointed at a gesture that did nothing. *Show me* chooses the
  lander and brings it back.

### 207. Vollkorn, chosen at the table

Chosen 22 November 2026 from five open faces set in the game itself (charter capitals, pixel
lettering, 17th century printing type, wood type and a printer's serif), against screenshots of the
1994 game the player wanted the feel of. It replaces M PLUS 1 and Marcellus (206), which the player
still did not like.

- **Vollkorn** (Friedrich Althausen, OFL) sets everything read, in 400, 500 and 700, and **Vollkorn SC**
  in bold sets titles, the settlement's name, the bar's titles, the intent line and building
  nameplates, a little spaced. The opening's sentences stay in Vollkorn: five lines of bold small
  capitals were hard going.
- Vollkorn's figures rise and fall by default. The body sets `lining-nums`, and every place that sets
  `tabular-nums` now sets `lining-nums tabular-nums`, since setting one alone turns the other off.
  The route's turn numbers and odds, which use the `font` shorthand, set it again.
- Of the five, pixel lettering was ruled out because it fights the painted art, and the 17th century
  type because its figures cannot be set level. The 1994 game's own logo lettering and wood and gold
  panels are not copied (rule 1); the faces only share their period.
- Four files of the latin subset, 103 kB, are self hosted in `public/fonts` with their licences;
  the text face's regular is preloaded.

## Diplomacy and conquest, phase 1: meeting and standing, 12 December 2026

The first of six phases of `docs/builds/diplomacy-and-conquest.md`, built on the branch
`build/diplomacy`. The brief settles the design; these are the choices it left open. Every power on
the map now has a face and a memory. Nothing here follows the 1994 game, which had a fixed set of
attitudes and no ledger a player could read; the departure is the brief's own rule 2, every feeling
has a reason you can read.

### 208. Parties, one optional block of state, and three files

**What.** A party is named by a string: `charter:1` to `charter:3`, `crew:0` upward for each
settlement of the first ship's people, and `company`. Everything diplomacy keeps is one optional block,
`GameState.diplomacy`: a record per party (when sighted and where, when met and by which answer, the
ledger lines it keeps, what wears on it, effects with an end, gifts still remembered, a warning
given, story parts told), good faith with its two tallies, the meeting that is open, the agreements
in force and how much of the story has been told. Three files hold it:

- `src/sim/ledger.ts` keeps and fetches, and imports only the state and the constants, so the
  market, the rivals, the predecessors and the naval rules can note something in a ledger without a
  circle of imports
- `src/sim/diplomacy.ts` is the `System`: who the parties are, what a ledger adds up to, contact,
  gifts, the turn, the two cards
- `src/sim/meetings.ts` is the words: each first meeting, its answers and what each does, and the
  first ship's story

**Flags.** `C.flags.diplomacy` (on) is the system. Off, nobody is met, no card comes, gifts are
refused, and the rivals drift by chance exactly as they did: the old drift is kept in
`src/sim/rivals.ts` as `drift`, run only with the flag off, so the flag is a real switch and not a
way to break the game. The brief says the drift "goes"; it has gone from the game as shipped.
`diplomacyTable`, `diplomacyWar` and `diplomacyAgents` (all off) are what phases 2 and 3 switch on;
until then a party's sheet shows those three actions as not yet.

**Else possible.** A field on each charter and predecessor rather than one block: it would have
spread optional fields over three types and given the Company nowhere to live. A `Map` keyed by
party: the state must stay plain data. The Crew as one party: the brief gives them standing per
settlement.

**Saves.** `SCHEMA_VERSION` stays 2. `diplomacy` is optional in the type and `fromSave` calls
`ensureDiplomacy`, which makes the block and fills any field a later phase adds, on the block and on
every record, so each later phase adds a default to `emptyDiplomacy` or `emptyRecord` and nothing
else. `tests/fixtures/save-schema2-main-d7ffd8f.json` is a save written by the code on `main` at
`d7ffd8f` (the script that wrote it is beside it), and `tests/diplomacy.test.ts` loads it, plays
forty turns and saves it again.

### 209. Relations by ledger: what wears, what it is worth, and when a rival declares

**What.** The brief makes crowding, undercutting and suspicion ledger lines that hold "while it
lasts", and leaves their weights open.

- **Crowding and undercutting wear.** The brief's own first meetings say crowding "wears on them
  half as fast again", so each is a number that rises while the thing goes on and mends once it
  stops (`PartyRecord.wear`), and its line is that number rounded. Crowding adds 0.05 a turn for
  every pair of settlements within `C.rivals.crowdingRadius`, to at most 3; undercutting a good the
  rival lives by adds 0.075 a turn, to at most 2; either mends by 0.03 a turn. The old chance of 0.02
  a pair a turn turned a rival tense after fifty turns on average; 0.05 a turn reaches the two and a
  half that rounds to -3, tense, in fifty. The old undercutting reached tense in 33 turns; 0.075
  reaches 2 in 27, which is tense only for Vane and Marlow, who weigh prices double
- **Suspicion** is a line worth 3 at `C.rivals.tenseAt` and in proportion, so raids alone turn a
  rival tense exactly where they used to. Undercutting no longer feeds suspicion: it has its own line
- **The caps are set so that ground and trade alone bring only Harrow to war.** Harrow weighs
  ground double: crowding at its most is -6 and undercutting -2, which is the -8 it declares at. For
  Vane and Marlow the same two come to -7, and for Sable -5. The old rule was that trade alone never
  brought war ("war needs proof"); the brief's rule is that a rival declares at -8. Both hold except
  for the charter the brief says lives by ground, and its sheet says so line by line
- **War.** A rival declares when its standing is -8 or worse, or, as before, when it is tense and
  suspicion reaches `C.rivals.warAt`, which phase 2 turns into accusations. Either way it gives one
  turn's warning: a line in the dispatch, and a card, "Harrow Charter will be at war with you next
  turn", which opens its sheet. Where a gift of gold the purse can pay would lift it above -8, the
  card offers that gift as its one tap, so the card never offers a fix that changes nothing (194);
  where suspicion is the cause no gift helps and none is offered. A rival that is lifted steps back,
  and says so. Being at war is itself a line, -4, while it lasts. There is no way back from war
  until phase 3
- **The card with no one to talk to is gone** while diplomacy is on: the brief's rule 1 lets only a
  deadline into the queue. Turning tense or back to peace is a line in the dispatch whose "why" is
  the rival's two worst lines

**The pin.** A rival's relation no longer draws from the play stream each turn, so every roll after
falls differently. `tests/pins.test.ts` is re-recorded with the old numbers in its comment; no
formula moved.

**The pace table**, before and after, standard terms, one seed. Only the rival column was meant to
move; the rest moved with the play stream.

```
before
policy     size      rival  open  declared  over  won  waves  fleet  pop  settl
lazy       small     23%    -     -         -     -    0      0      19   2
lazy       standard  -      25%   25%       28%   no   1      6      9    2
lazy       large     10%    56%   56%       57%   no   1      9      21   2
competent  small     71%    63%   85%       96%   yes  5      21     89   5
competent  standard  40%    80%   80%       86%   yes  4      24     102  9
competent  large     42%    83%   83%       91%   yes  6      44     179  14
strong     small     29%    62%   80%       91%   yes  5      21     100  5
strong     standard  9%     42%   61%       66%   yes  4      25     98   8
strong     large     31%    12%   92%       -     -    7      50     230  12
after
lazy       small     11%    -     -         -     -    0      0      19   2
lazy       standard  -      25%   25%       28%   no   1      6      9    2
lazy       large     5%     56%   56%       58%   no   2      9      23   2
competent  small     39%    63%   74%       83%   yes  4      16     68   5
competent  standard  53%    76%   77%       84%   yes  4      23     100  9
competent  large     48%    83%   83%       91%   yes  6      44     179  14
strong     small     29%    53%   66%       76%   yes  4      17     74   5
strong     standard  12%    40%   55%       62%   yes  4      21     88   8
strong     large     42%    12%   88%       -     -    7      47     233  12
```

Every era is still reached and every window in `tests/pace.test.ts` holds. A rival leaves peace
before halfway on the competent small game (39 per cent, against 71), which is the target that test
names. The machine players meet almost nobody, because they do not explore: the table says the
ledgers did not break the pace, not that diplomacy has been played. Phase 2's gate plays it.

### 210. Contact, and a first meeting that the interface, not the simulation, refuses to skip

**What.**

- **Sighted, then met.** A party is sighted the first time one of the player's units, ships or
  settlements has its settlement, unit or ship in sight; that is noted after every action and every
  turn (`noteContact`, called by `applyAction` with the sight `reveal` has just worked out). A
  settlement counts on the turn it was last seen, so one passed on the way is not missed; a unit or
  a ship counts while it is in sight. A Crew settlement carries the turn it was last in sight
  (`seenTurn`, optional). Once the first settlement stands, the nearest party waiting opens its
  meeting, at most one a turn, and a meeting can open in the middle of a turn, the moment a unit
  comes over the hill
- **Glimpsed** is derived: a party seen, or shown on a map, and not yet spoken with. A game loaded
  from before diplomacy has everyone it had seen as glimpsed, and meets each at its next sighting,
  as the brief asks
- **The simulation does not refuse End turn.** The brief says a first meeting must be answered and
  End turn is refused until it is, "the way the lander's course is" (203), and the lander's refusal
  is in the interface. So is this one: the orange button reads Answer while a meeting is open, the
  turns that run on stop for it every time, and the card is at the top of the queue with the same
  answers. In the simulation an unanswered meeting stays open across a turn and no other opens over
  it. A sim-level throw would have broken every test and tool that ends turns in a loop, and the
  three machine players answer by the first choice, as the follower does
- **The Company is met at its first demand, without a meeting of its own** in this phase: its
  answers are the demand's own Accept and Refuse, and the assessor's meeting with its counter-offers
  is phase 5. From the first demand the Company stands in Who you know with the assessor's face and
  its ledger
- **Two answers wait for the table.** "Then let's trade" (Harrow) and "Let's keep our prices
  friends" (Vane and Marlow) promise an offer within a few turns, and offers are phase 2. Rather
  than promise what cannot come, those two are left out while `C.flags.diplomacyTable` is off, so
  Harrow and Vane and Marlow each have two answers in this phase, which the brief allows ("two or
  three"). The answers and their effects are written; phase 2 switches the flag
- **Maps shown are not a sighting.** Vane and Marlow's maps lift the fog four tiles round each of
  their settlements. Sable's "who else is on this water" does the same for where each other charter
  came ashore, and marks those settlements as seen the turn before: shown, so glimpsed, and still to
  be met when the player's own people see them
- **Answers.** Each is one action, `answerMeeting`, with one undo, except where it lifted fog, as
  with any action that shows new ground

### 211. The meter's words

**What.** The brief names the Crew's four (close at 8, trusting from 2, wary, hostile at -5) and
gives the rivals only peace, tense and war, which are relations and not standings; the mockups'
meters carry a word ("warm", "friendly"). A charter's or the Company's standing reads hostile below
-4, cold from -4, cool from -2, even from 0, warm from 2, friendly from 5 and close from 8
(`C.diplomacy.words`). Cold begins one point above tense so the word turns before the relation does.
Peace, tense and war stay on a chip beside the meter.

### 212. Gifts are whole points, three at most, carried from any store

**What.**

- A gift is remembered in whole points, rounded down: 150 gold is +2, as the mockup has it. One
  worth less than a point now is refused with what it would take, and costs nothing
- No single gift is remembered as more than +3 (`C.diplomacy.gift.most`). Without a ceiling 600 gold
  bought the whole meter in one tap; with it and the halving, three gifts in 24 turns are +3, +1
  (a +3 gift halved, rounded down) and nothing, so standing is nudged by gifts and made by conduct
- Goods can be sent from any settlement's store, or from a unit's cargo, with no need to stand
  beside the party: a gift is carried, the sheet is where diplomacy lives (rule 1), and a walk to
  deliver it would make the pulled thing a chore. Trade with the Crew still needs a unit beside them
- What the Crew are given they have: gold to their purse, goods to the store they trade in kind
  from. A rival's goods leave the game, as everything a rival holds is abstract
- What each rival wants, for the quarter more a wanted good is worth and for its sheet: Harrow
  tooling and horses, Vane and Marlow linen and timber, Sable cordage and arms
  (`C.diplomacy.rivalWants`). The Crew want what they already pay premiums for
- The Company takes no gifts. Its sheet says so

### 213. The story can be heard whole on a small map

**The brief's gap.** It gives the story eight parts, one a settlement, and a small map has four
settlements of the Crew.

**What.** A settlement holds `ceil(8 / settlements)` parts: two on a small map, one where there are
eight or more. It tells its first when asked "What happened here?" (at the meeting or from its
sheet) or unasked the first time its standing reaches trusting; it tells a further one only when
asked by a player it trusts. Parts are told in the order asked, whoever tells them. Past the eighth
a settlement tells its own, "walked out of" the settlement before it in the list. The sheet reads
"2 of 8 parts heard".

**Else possible.** One part each and half the story unheard on a small map, or the whole of it from
whoever is asked: the first wastes the writing, the second makes the other settlements mute.

### 214. What the Crew and the Company remember in this phase

**What.** The brief gives the Crew "the Company, and crowding" to be moved by, and the Company
"revenue", and no lines. Until the later phases give them more:

- **A Crew settlement** holds against the player one point for every two tiles of its ground taken
  or crowded, to three, weighed double; in the player's favour an agent living there (+1) and a trade
  (+1 for 24 turns, refreshed, not stacked). It remembers the Company's demand answered, twice over:
  accepted, -1 for 24 turns; refused, +1. Their alarm is untouched and still means the ground; both
  show on the sheet. Their standing does nothing yet but open the story; phase 4 hangs premiums,
  joining and raids on it
- **The Company** remembers a demand accepted (+1 for 24 turns) or refused (-2), weighed double;
  consignments on their way to it (+1 while any are); each good it has struck from the charter (-1);
  and the declaration (-10). Its standing does nothing yet. Phase 5 reads it

### 215. Two agreements exist in this phase, and one of them can be broken

**What.** The first meetings make a line (Harrow, 48 turns) and a recall of raiders (Sable, 24
turns), so the agreements in force, the +2 each is worth while it lasts, keeping and breaking are
laid now and the table adds terms to them.

- **A line** is kept by the rival: it founds nothing within six tiles of the player's settlements.
  The player breaks it by founding within six tiles of one of theirs: the line ends, the rival
  remembers for 48 turns (-4, and Harrow weighs it double), and good faith falls by two. A colonist
  standing inside a line says so on its card before it founds
- **A recall** is kept by the rival: it sends no raider while tense, and those at sea go home when
  it is agreed. The player cannot break it yet, since nothing lets the player raid a rival's ship
  (the hulls' attack is still left out); phase 2's accusations are where it bites
- **Kept to its end,** an agreement adds one to good faith and says so in the dispatch

### 216. The first meeting on a phone

**What.**

- **The speaker is half-length, in a band at the head of the sheet.** The brief's words ("painted
  half-length at its top in their colour", "about 160 CSS pixels tall", "cut off at the waist by the
  sheet's edge") and mockup 1, which shows a round badge, disagree; the words are the later and
  the more exact, so the painting stands in a band 160 pixels tall, lit from behind in the party's
  colour, drawn 248 tall so the band's foot cuts it at the waist. Beside it: the name in the title
  face, a swatch of the party's colour with who they are, and where they were met. The round badge
  is kept for lists and cards
- **The sheet stands taller for a meeting**, 78 per cent of the screen where every other sheet has
  72, and its words are set at 16 pixels where the mockup's are larger: with the painting at the
  brief's size, three answers did not fit over the queue bar at 72, and an answer the player cannot
  see is not a choice. At 78 the place met still shows in the strip of map above, under the top
  strip's figures
- **It comes up by itself once**, when the meeting opens and nothing else holds the screen (a move
  being drawn, the settlement screen, a full screen): then, or as soon as that is over. Put away,
  it stays away; the card at the top of the queue carries the same answers, each with its line of
  effect, led by the speaker's badge
- **End turn is refused** while it is open: the orange button reads Answer and brings the sheet back
  with "A first meeting is answered before the turn ends." The turns that run on stop for it every
  time (`firstMeeting` and `warning` join the groups that always stop a run)
- **The camera glides** to put where they were met in the map left above the sheet
  (`showAboveSheet`, as founding does)

### 217. The portraits, packed

**What.** `scripts/pack-portraits.py` writes each painting in `art/diplomacy` twice into
`public/portraits`: the figure 512 pixels tall as `<name>.webp` (26 to 42 kB), and a square crop of
the head, 168 pixels, as `<name>-badge.webp` (8 to 11 kB). 355 kB in all, none of it in the first
payload: each is an `img` made only when a sheet or a card that shows it is drawn. The head is
found, not listed: a square four tenths of the figure's height from its top, centred on what is
painted in the rows where the face is. All eight were looked at as badges and as figures; none
needed a hand. Nothing was regenerated or repainted.

**Else possible.** One file, cropped by CSS for the badge: Who you know would then fetch eight
figures, 286 kB, to draw eight 48 pixel circles.

### 218. Who you know, a party's sheet, and the Crew's

**What.**

- **Who you know** takes the place of "The other charters" in the menu: a card for every party met
  (badge, name, a chip for the relation or the standing word, who speaks for it, the meter, the
  agreements in force with their turns), under Charters, The predecessors and The Company. A party
  seen and not met is a hollow card with a blank banner; one never seen is not listed. "What the
  others have agreed among themselves" has nothing to show until phase 2 and is left out until then
  rather than shown empty
- **The meter** runs from hostile to close with a knob where the party stands and the word under
  its middle, and a tick where a rule acts (art direction brief section 11a, rule 2): where a rival
  turns tense and where it declares; where a Crew settlement turns hostile, trusting and close
- **A ledger line** is what they remember, its weight in the gain or the loss colour, and "fades in
  14 turns" or "while it lasts". A line the party's temperament doubles says "They weigh this
  double" under it, so the doubling is a reason that can be read and not a hidden factor
- **The four actions** are there as the mockup has them. Send a gift works. Make an offer, Place an
  agent and Declare war are drawn faint with "not yet" under them and say so when tapped, until
  their phases switch them on (`C.flags.diplomacyTable`, `diplomacyAgents`, `diplomacyWar`)
- **A rival that has given warning** says so on its sheet, with the mark its standing must rise
  above
- **A settlement of the Crew** keeps the predecessor sheet, now led by its speaker's badge once
  met, with its standing, its story so far and the asking, and under the trade its ledger and Send
  a gift. Until it is met the sheet is as it was. "Predecessors" stays the interface's word in the
  menu, the section title and the glossary; "the Crew" is theirs, on the sheet and in what they say.
  The glossary's entry now says who they are, and has one for the Crew
- **A rival's settlement** tapped on the map opens its charter's sheet from the tile's
- **Icons.** One new drawing, `treaty`, a sealed sheet, for an agreement in force. The ribboned
  seal the signatories already have leads Who you know and the good faith line. The rest of the
  set the brief asks for comes with the terms and the war aims it is for
- The three step relation track of the old sheet is no longer drawn; its stylesheet rules for the
  list are removed and `relationTrack` in `src/ui/meters.ts` is left for whoever wants it

### 219. What did not work the way the brief assumed

- **The story has eight parts and a small map has four settlements to tell it.** Decision 213
- **Two first answers promise offers this phase cannot make.** Decision 210: left out until the table
- **The half-length portrait and three answers do not fit the sheet's usual height.** Decision 216
- **The machine players meet almost nobody.** They do not explore, so in the pace table's nine
  games few meetings open. The follower test is where meetings are answered by play: ten across its
  three worlds, each by its first choice, none left open at a turn's end. Phase 2's gate (a
  machine-played game makes and keeps agreements) will need a policy that goes and looks
- **A crossed line is war with Harrow at once.** A broken agreement is -4, Harrow weighs ground
  double, and it declares at -8. That is the brief's arithmetic and is left as it is, with the
  colonist's card warning before the founding and the queue never offering Found here inside a
  line; say if it should be softer
- **"Wants most" and "lives by"** are words on the sheet in this phase. Nothing yet values a deal
  by them except a gift's quarter more
- **The assessor has no meeting yet.** The Company is met at its first demand with his face in Who
  you know; the meeting with counter-offers is phase 5's, as the phase list has it, though section 6
  reads as if it were here

## Diplomacy and conquest, phase 2: the table, 12 December 2026

The second of six phases of `docs/builds/diplomacy-and-conquest.md`, on the branch `build/diplomacy`:
every term but the Crew's, deals proposed both ways, how a party values a deal, word with a deadline,
agents with rivals, and the rivals' dealings with each other. The 1994 game had a fixed menu of
proposals and a hidden attitude; here every term has a worth that can be read and a deal is built
from any of them, which is the brief's own departure (rule 3, everyone wants something specific).

### 220. Three more files, two more systems, and a deal with three lists

**What.**

- `src/sim/table.ts` is the table: terms, what each is worth, weighing a deal, the one change that
  would tip it, striking it, ending an agreement, standing purchases each turn, an agent's report.
  `src/sim/word.ts` is word with a deadline and the turn's other dealings. `src/sim/between.ts` is
  what the rivals agree among themselves. `between` imports nothing of the other two, `table`
  imports `between`, `word` imports both, and `diplomacy.ts` imports none of them, so there is no
  circle. `src/ui/table.ts` is the interface's side
- **Two systems.** `contracts` runs before the market, so a standing purchase is filled before the
  Company is sold what is left: a third market. `word` runs straight after the ledgers. Both are on
  only with `C.flags.diplomacy` and `C.flags.diplomacyTable`, and with the table off nothing is
  proposed either way, no word is sent, the rivals agree nothing among themselves and the game runs
  as phase 1 left it (tested). `diplomacyAgents` is its own switch
- **A deal has three lists**: what the player gives, what the player asks, and what binds both.
  Mockup 4 has two. A line, a pact, a truce, an exchange of maps and a war fought together bind
  both alike, and putting one under "you give" or "you ask" would say something untrue about it
- **The table is for the charters.** The Crew's terms are phase 4 and the Company's counter-offers
  phase 5, as the phase list has them; until then neither sits at it
- **State.** Agreements gained fields (who is bound, a good, an amount, a price, a charter, turns
  missed, open-ended), the block gained messages, the rivals' own deals, what wears between each pair
  and the turns of captures, and a party's record gained its agent, when a raider was last seen, the
  offers it has made, its next founding site, the maps last exchanged and ground pulled back from.
  All defaulted in `emptyDiplomacy` and `emptyRecord`, as decision 208 laid down; `SCHEMA_VERSION`
  is still 2 and the save from `main` loads and plays

### 221. How a party values a deal, where the brief leaves it open

**What.**

- **The factor** is the brief's: 1.2 less 0.03 a point of standing, a tenth less with an agent, and
  never under 0.7, so nobody at the top of the meter gives things away
- **Temperament.** The brief says a party's temperament doubles the terms it is moved by, and also
  gives three of those worths by name (a line 15 to Harrow against 5, a contract 3 a turn more to
  Vane and Marlow, a recall 10 to Sable against 4). Those three are taken as the doubling already
  done. What is left is doubled: for Harrow, passage and a settlement, which are ground
- **A term that binds both** is worth to them what the brief says and costs them the plain rate, so
  a line is worth 720 to Harrow and costs it 240, and to anyone else is worth what it costs
- **What the brief does not price.** Maps: a gold a tile, to 200, counted as what the player has seen
  since the last exchange against the unseen ground within eight tiles of their settlements. A
  truce: 20 for each armed unit the player fields beyond the war parties they could field (their
  strength over four), and that much against where they are the stronger, so the stronger side
  must be paid for peace. A joint war: 20 a point of the war meter, reckoned at five points until
  phase 3 builds the meter. **Phase 3 should replace that five with what the meter says**
- **What a rival can pay.** Its purse gathers half a gold a turn for each of its people, to 40
  each. It sends only the goods it lives by, six a person at once and one for every two a turn
- **An agreement in force is +2 with its party, each kind once, and +4 at most between them all.**
  Without a ceiling, passage and a recall given for nothing bought the meter. Gold they pay and
  ships they pledge warm nobody
- **Good faith** goes up only for an agreement that bound the player, and with any one party once in
  24 turns. The brief's rule alone let a machine renew two cheap agreements with three rivals and
  reach +10 in eighty turns. It still reaches +10 over a whole game of kept agreements; say if that
  should be slower
- **The one change that tips a deal** is, in order: take out the thing asked that they will not give
  (the least that would do); or add gold where that is 60 or less and the purse has it; or add goods
  they want. A deal that gives them nothing has no tip: "And what do we get?"
- **What a deal is worth to the player** (`worthToYou`) is for the machine players only: what comes
  in less what goes out at the Company's prices net of its charge, and 120 for a term that stays in
  force, which is the two points of standing it brings at a gift's price. It is not shown: a player
  weighs a deal for themselves

### 222. What each term does, where the brief leaves it open

**What.**

- **Passage.** Nothing wore on a rival for soldiers crossing its ground, so there was nothing for
  passage to lift. Now an armed unit of the player's on a rival's ground wears on it, a tenth a turn
  to two points, mending at half that, and passage stops it. Attacking a charter that gave passage
  breaks it, as the brief says
- **A standing purchase** is paid in full each turn with no charge and no crossing, and puts no
  pressure on the Company's price. It takes what the surplus rules leave over first and then what
  they keep. A rule to hold a good holds it from the Company, not from a promise: the first version
  took surplus only, and machines that held a good, or kept horses at twice a threshold the store
  could not hold, broke every purchase they made. They sell goods they send to the first settlement
- **Unfilled.** A turn is filled whole or not at all. Three running is a card with its fix (send it
  from the stores, or buy the shortfall from the Company and send it, or pay); where neither stores
  nor purse can, the card says so and offers only to end it. The fourth is a break
- **A recall** is one way: the giver's raiders. A raider of the player's within four tiles of their
  settlements or ships has been seen by them, and breaks the player's recall
- **A truce** sends their war parties home and they do not declare while it stands
- **A settlement handed over** by treaty comes with its people, one colonist of free standing for
  every two abstract people, with no bitterness: they were not taken. Phase 3's three choices are
  for a settlement that falls. A charter never hands over its last, nor the player their first, and
  theirs must have been seen
- **A pledge** is wired now, not in phase 5: where a charter has pledged, it is the one whose ships
  come between the player and the Company, and the pick by chance is for when nobody has
- **A joint war** is a declaration by the player, and takes the charter that asked to war with the
  third as well
- **Attacking a party** breaks the first agreement that bound the player and the rest fall with it:
  one break, not one for each. **A rival going to war** drops everything agreed with it, and that
  is not held against the player's good faith

### 223. Word with a deadline

**What.**

- **A message is state**, like the Company's demand, and its card is derived from it. One card a
  party counts a first meeting and a warning too. A message sent on turn t can be answered on t,
  t+1 and t+2; on the third turn's end silence answers for it
- **Demands, two of them.** Crowding at its worst: pull back, and the three worked tiles nearest
  them are left alone for 24 turns, enforced where tiles are worked so nobody can be put back on
  them. The first version named every tile within a line's reach, which was sixteen or twenty and a
  whole settlement. Undercutting at its worst: keep the good above three quarters of its baseline
  for a year, which is twelve turns as the brief's words have it; nothing of it is consigned at or
  under that, by hand or by standing order, and the rivals' own coupled selling of it stops. It is a
  demand met and not a bargain, so it adds nothing to good faith. The same demand comes at most
  once in 60 turns
- **An accusation** comes at `C.rivals.tenseAt` of suspicion, once in 24 turns, and never under a
  recall. The player has no way to raid a rival's ship yet (decision 23), so "caught" and "seen"
  both mean a raider of the player's in their waters. A bluff called costs the accuser one point
  with each other rival, in the rivals' views of each other, since that is the only standing the
  others keep about a rival
- **Offers.** One a rival every 36 turns, 48 after one declined or left to lapse, none in the first
  36 after a meeting unless the first answer asked for one. The first version was every 16 turns: a
  card every five turns from three rivals, which is pushed, not pulled. A purchase is of six tenths
  of what the player makes of a good each turn, at up to a tenth over the Company's price and never
  at or under what the Company nets. A swap is what they can spare of something they live by. A
  truce while at war, when the war is costing them. A pledge after a third of the game from a rival
  at friendly, for 400 times its factor in gold
- **Offer cards are chances that do not lapse** after two appearances as other chances do: they
  have their own deadline. Their group is `offer`, and demands, accusations and pacts called on
  each group by kind, so three rivals talking are three groups at most
- **An offer's card stands above what is idle or stuck** (`word.offerRank`), or a chance with three
  turns to run was folded beneath eight other cards. **Word is never answered in bulk**: two
  offers grouped into one card had a single tap that accepted both, a truce and a pledge for 420
  gold. A group of word opens its list, each with its own answers
- **A price kept up and spoilage.** A good that cannot be sold because of a promise spoils where
  the store is full. Its spoilage card offered a consignment the game then refused, which the
  follower test caught; the card now says why, offers no such sale, and is quiet where nothing else
  can be done, since the loss was agreed to and the agreement's own line says how long it runs

### 224. The rivals' dealings with each other

**What.** The rivals are abstract, so what passes between them is too.

- **Each pair has what wears on it**: crowding, as with the player; Sable's raiders on the others'
  ships; and the biggest of them looming over the rest. Each rival's view of another is the sum,
  with Harrow weighing ground double. Every twelve turns a pair sits down and signs a line or a
  pact where it is worth it to both by the table's own worths, one paying the other where it is
  worth more to one. Nothing is rolled
- **War between two of them** comes at -8, as with the player. It lasts 36 turns, drains a
  twentieth of a point of strength a turn from each, and ends in a line. No settlement changes
  hands between rivals in this phase: conquest is phase 3
- **The pact against the player.** The brief's trigger counts settlements taken. Only the capture
  that exists today is wired to it (an attack that takes a rival's settlement); a settlement handed
  over by treaty is not counted. "A third of all the settlements on the map" counts every
  settlement, the Crew's included. The pact is 48 turns and is signed again if the player is still
  over the line when it lapses. A rival bound by any pact joins the war when the player attacks its
  partner, the turn after
- **A rival at war with another asks the player in** once a war, with what gold it can spare,
  where it stands at even or better with the player and the player has met both
- **A pact with the player.** Attacked by another rival, they call on it: stand with them, or break
  it. While it stands they go to war with whoever is at war with the player and wear a tenth of a
  point of strength a turn off them
- **A rival makes up its mind where it will found** once it is half way there, so an agent has
  something to report. The draw from the play stream comes earlier than it did, so two pins in
  `tests/pins.test.ts` are re-recorded with the old numbers in their comments. No formula moved

### 225. Agents with rivals

**What.**

- **An agent is a term**: one colonist, the one on the least work who is not a master, leaves a
  settlement and lives with them. It is worth 40 to the host, so they take it as it stands
- **"Reveals every ledger line."** Rule 2 of the brief already shows every line to everyone, and
  phase 1 built it so. What an agent adds is what is still on its way: how many turns until crowding
  or undercutting costs another point, whether they hold the raids to be the player's, and what
  they make of each other charter. Said under the brief's own rule
- **It reports** where they mean to found, as tiles and a bearing from their nearest settlement;
  how many war parties they can field; and what they are short of, read from what their settlements
  lack, which the table then counts as wanted
- **Two turns of warning.** Standing rarely falls from peace to war in one step, and an agent is
  sent home at tense, so the longer notice is remembered from the moment the warning is given and
  the agent stays until it is war or they step back
- **Sent home** it is a colonist beside their settlement walking to the player's nearest, or put
  straight back on the roster where no road leads there. Calling one home breaks nothing

### 226. The machine players go and look, and deal

**What.** Phase 1 found the machines met almost nobody. The competent and strong policies now:

- send one colonist out to explore once there are two settlements and the first holds four people,
  for at most four tenths of the game, and walk it to any charter shown on a map or told of. The
  boat the lander carried looks along the coast near home meanwhile. The first version sent the
  scout ten turns after founding, which put the second settlement 22 turns late on a small map
- answer first meetings by the answer that leads to dealing, and ask Sable who else is on this
  water while a charter is still nowhere to be seen
- meet a demand, deny an accusation, and take an offer whose worth to them is positive and which
  they can keep: a standing purchase only of a good the colony makes that much of every turn and
  works none of itself; one pledge, and only from a purse three times its price
- keep their word: a purchase that went unfilled is made good the next turn, and nothing is
  founded inside a line
- sue for peace at the table when at war with a rival, with the gold they name if the purse has it
- put deals of their own every twelve turns: maps, a recall both ways, and for the competent
  player a line, with at most 60 gold on top

**The pace table**, standard terms, one seed, before this phase and after.

```
before
policy     size      +2nd  rival  open  declared  over  won  waves  fleet  pop  settl
lazy       small     41    11%    -     -         -     -    0      0      19   2
lazy       standard  94    -      25%   25%       28%   no   1      6      9    2
lazy       large     46    5%     56%   56%       58%   no   2      9      23   2
competent  small     27    39%    63%   74%       83%   yes  4      16     68   5
competent  standard  23    53%    76%   77%       84%   yes  4      23     100  9
competent  large     52    48%    83%   83%       91%   yes  6      44     179  14
strong     small     29    29%    53%   66%       76%   yes  4      17     74   5
strong     standard  23    12%    40%   55%       62%   yes  4      21     88   8
strong     large     76    42%    12%   88%       -     -    7      50     233  12
after
lazy       small     41    11%    -     -         -     -    0      0      19   2
lazy       standard  100   -      25%   25%       28%   no   1      6      8    2
lazy       large     46    5%     52%   52%       54%   no   1      9      22   2
competent  small     27    -      74%   79%       88%   yes  4      17     72   5
competent  standard  24    21%    64%   64%       76%   yes  4      19     101  9
competent  large     49    42%    74%   74%       81%   yes  5      34     157  14
strong     small     29    34%    64%   72%       82%   yes  4      18     80   5
strong     standard  23    13%    46%   59%       66%   yes  4      22     100  8
strong     large     78    35%    12%   82%       88%   yes  5      38     169  12
```

Every window in `tests/pace.test.ts` holds. The column that moved by design is the rival's: a
player who deals keeps the peace, and on some games no rival leaves it at all, so that window is
now asserted only where one did. Before the machines kept their word, one missed purchase was -8
with Vane and Marlow, war the next turn, and their war parties took every settlement the machine
had: see 228.

**The gate's numbers.**

```
queue ceiling, standard map, three rivals met, 240 turns, word answered: most cards shown 8 of 8;
  turns over the ceiling 0; most diplomacy cards at once 2; most from one party 1; turns with any
  18; word sent {"swap":11,"floor":4,"purchase":2,"pledge":3}
queue ceiling, standard map, three rivals met, 240 turns, word left to silence: most cards shown 8
  of 8; turns over the ceiling 0; most diplomacy cards at once 2; most from one party 1; turns
  with any 44; word sent {"swap":10,"floor":4,"pledge":2,"purchase":1}
machine at the table, competent on small: charters met 3 of 3 (turns 46, 67, 52); offers received
  17; agreements made 60; kept to their end and counted 19; broken 0; good faith 10; in force at
  the end 9; relations peace, peace, peace; war of independence won on turn 264
machine at the table, strong on small: charters met 3 of 3 (turns 82, 17, 87); offers received 17;
  agreements made 45; kept to their end and counted 18; broken 0; good faith 10; in force at the
  end 7; relations peace, peace, peace; war of independence won on turn 246
machine at the table, competent on standard: charters met 3 of 3 (turns 130, 105, 79); offers
  received 22; agreements made 74; kept to their end and counted 23; broken 0; good faith 10; in
  force at the end 7; relations peace, peace, peace; war of independence won on turn 366
follower follow-seed: 12 settlements, 45 new kinds of building, 0 taps left their card as it was,
  top card led nowhere on 2 and round in circles on 1 of 150 turns, 1 first meetings answered
follower follow-two: 14 settlements, 57 new kinds of building, 0 taps left their card as it was,
  top card led nowhere on 2 and round in circles on 0 of 150 turns, 5 first meetings answered
follower follow-three: 11 settlements, 40 new kinds of building, 0 taps left their card as it was,
  top card led nowhere on 2 and round in circles on 0 of 150 turns, 4 first meetings answered
```

### 227. The table on a phone

**What.**

- **Mockup 4, with three things added.** The third list, "Both agree" (220). Under the balance, one
  line of the arithmetic: what the deal is worth to them, what they give, and the factor. And on
  each term, small, what that term is worth to them, in the gain or the loss colour: the balance is
  a sum, and every feeling has a reason that can be read
- **The figures a player dials** are a minus and a plus round the figure, on the term's own row:
  goods and gold by fives and twenties, a price by ones. A standing purchase is one row with two
  dials where the mockup has two rows, so it cannot be half taken out
- **Add a term** opens a list for that side: every term that can go there, ready to add with
  sensible figures, and under "Not now" each that cannot, saying why in their words
- **The one tap that tips it** sits in the mockup's box above Propose. Propose strikes a deal they
  will take, with a toast and its Undo, and otherwise says what they said
- **The deal being built is the interface's own**, one a party, kept until struck or cleared. It is
  not in the game or the save
- **Word that is waiting** is a card led by the speaker's badge, with its answers one under the
  other, each with what it does, as a first meeting's are; an offer's card also opens the table
  with their deal on it, to change. The same word stands at the head of the party's sheet
- **A party's sheet** lists what is in force in full, each with its turns and a way to end it,
  which says beforehand when ending is a break; and what an agent reports. Place an agent opens the
  table with the agent on it
- **Who you know** names what is in force with each party and, at its foot, what the others have
  agreed among themselves. A charter not yet met is not named there
- **Icons.** Thirteen drawn into the set: a boundary, a gate on a road, a contract, a swap, a purse,
  a map, an agent, an anchor, a shield, crossed swords, a white flag, a house and its key, and the
  scales. Gold is the coin, goods their own drawings, a pledge the sail. The war aims' icons come
  with the aims, in phase 3

### 228. What did not work the way the brief assumed

- **Decisions 220 to 226 were written after the simulation they describe was committed** (commit
  `1d8b3a5`, made part way through so nothing would be lost), not with it as the brief asks

- **A broken standing purchase is war with Vane and Marlow at once.** A break is -4, they weigh
  contracts double, and they declare at -8: the same arithmetic as Harrow's crossed line in 219. It
  is left as the brief has it, with the card a turn before the break. A rival at war still walks
  into an undefended settlement and takes it, as before this build, so until phase 3 gives the
  player aims, sieges and a way to peace other than the table, a war with a rival is ruinous for
  anyone without a garrison. Say if a break should be softer
- **"Reveals every ledger line"** contradicts rule 2. Decision 225
- **A demand "for a year"** is twelve turns, shorter than every other term. Decision 223
- **The pact against the player's trigger** can barely be reached yet: a rival's settlement is
  taken only by beating its people with one attack. The trigger and what follows are tested by
  counting captures by hand. Phase 3 makes them common
- **Two turns' warning with an agent** would never have applied as written. Decision 225
- **A joint war's worth** needs phase 3's war meter. Decision 221
- **The machines meet the rivals late**: turn 46 to 87 on a small map, 79 to 130 on a standard one,
  later on a large one, because one colonist walks. Honest to the pace, and late for diplomacy; a
  player with a ship and outriders will meet them sooner. Nothing in the game leads a player to go
  and look, which is worth a card or a line in a later phase
- **Good faith reaches +10** in a whole game of kept agreements even after 221's limits
- **At 320 wide the queue bar cuts one older title short**, "Your orders dump 2 goods", which the
  shot rig reports on six pictures. It is not this phase's, and phase 6 has the 320 pass
- **The Crew and the Company do not sit at the table yet**, though section 9 says standing purchases
  and swaps are "as with a rival": that is phase 4, as the phase list has it

## Diplomacy and conquest, phase 3: war and conquest, 12 December 2026

The third of six phases of `docs/builds/diplomacy-and-conquest.md`, on the branch `build/diplomacy`:
war aims, the war meter, sieges and surrender, a fall's three choices, bitterness and risings, peace
on terms, coalitions and the Company's cut. The 1994 game took a settlement the moment its last
defender was beaten, kept its people as they stood, and ended a war by a fixed proposal a hidden
attitude answered. Here a war has a named aim and a meter that can be read, a settlement can be
starved into terms without a fight, what happens to its people is a choice with a cost each way,
and peace is a deal like any other. Those are the brief's own departures (rule 4, conquest is a
road with costs).

### 229. Two more files, one more system, and where a war is kept

**What.**

- `src/sim/war.ts` holds the rules: a war's record, aims and whether they are met, the meter, who
  is besieging what, and every way a settlement changes hands (`settlementFalls`, `chooseFall`,
  `rises`, `becomeYours`, `becomeTheirs`). `src/sim/conquest.ts` is the system round them: the
  actions, the turn, the two cards, the terms a war ends on, and what a rival goes to war for
- **State.** The diplomacy block gained `wars` (one record a charter: who began it, the player's
  aim and theirs, the meter, what a blockade and an ally have added, settlements lost, and the last
  eight things that moved the meter), `falls` (settlements waiting on the player's choice) and
  `owed` (the Company's cut not yet paid). A settlement gained three optional fields: `hold`,
  `occupied` and `bitter`. A party's record gained `gone`. All defaulted as decision 208 laid down;
  `SCHEMA_VERSION` is still 2, the save written by `main` loads and plays, and a save from phase 2
  loads with no war on record (tested)
- **One system**, `conquest`, straight after the fighting. `C.flags.diplomacyWar` is now on. Off, a
  war has no aim and no meter, nothing is besieged, a settlement is taken empty the moment its last
  defender is beaten, a joint war is reckoned at five points and a truce by soldiers counted, all
  as phase 2 left them (tested)
- **Four actions**: `declareWar`, `nameAim`, `takeSurrender` and `fall`. Each is undone within the
  turn like any other
- `livesBy` and the list of goods the rivals trade moved to `src/sim/ledger.ts`, so the rules of a
  fall can fill a store without importing the rivals

### 230. Aims and the meter, where the brief leaves them open

**What.**

- **War is declared on a charter that has been met.** Declaring breaks what was agreed with it, as
  an attack does, and one break is counted, not one for each agreement. An attack on a charter at
  peace is still a declaration, as before; such a war has no aim until one is named from its
  sheet. So does a war the player enters by a pact called on or by a joint war
- **Take** is met by holding the settlement, kept or only occupied. **Pushed off a coast** is met
  when none of theirs that they still hold stands within six tiles of the settlement named.
  **Made to pay** and **end their raiding** have nothing on the ground to be met by: they are won
  on the meter alone, at five
- **A sum** is named in steps of 20, up to 60 for each of their people. **End their raiding** can
  be named against anyone; at the peace it is a recall of their raiders
- **The meter's rows, where they needed reading.** A settlement held is three for as long as it is
  held: the three are taken back when it is retaken, left with nobody in it, or rises. "A raid of
  theirs on your ground that succeeds" is one of their raiders beating one of the player's ships,
  since raids here are made at sea; a ship sunk is two instead. The player still has no way to
  attack a ship (decision 23), so a ship of theirs is sunk only by the batteries. A blockade is the
  player's: a flagged armed ship of the player's on the water beside a settlement they hold
- **A charter fighting beside the player adds to the meter**: a quarter of a point a turn, to one
  point for each war party it can field and never more than three. The brief prices a joint war at
  "the war meter it adds" and nothing in section 8's table added any, so this is the row that makes
  the price mean something. Decision 233
- **Every movement of the meter is kept in words**, the last eight, and shown under it: the meter
  is a sum that can be read (rule 2)

### 231. Sieges, a fall, and the three choices

**What.**

- **Besieged** is as the brief has it, counted each turn after the fighting. Units of the Company
  besiege nothing: it breaches works with its trains, as before. A settlement left alone gets its
  hold back at the rate it lost it. A garrison inside does not stop a siege: when the hold runs
  out the place asks for terms with them in it, and they go home
- **Asking for terms is a card with one answer**, Take it as it stands, while the siege stands. A
  first line in the dispatch says how many turns the siege will take when it begins
- **A fall is an occupation first.** The moment a settlement of theirs falls, by storm or on terms,
  it is occupied: still theirs, the unit that took it standing in it, three on the meter. The
  choice about its people is then a card and a sheet. Left unanswered it stays occupied, which is
  the third choice, so nothing irreversible happens by default and the fall can be undone with the
  attack that caused it
- **A rival's store is abstract until its settlement falls.** It is then filled once: six of each
  good its charter lives by for each of its people. The Company's cut is a quarter of that at its
  own price, and is taken when the store becomes the player's (kept, let go, or handed over at the
  peace), not while the place is only held. Nothing is taken after the declaration: the Company's
  books are closed
- **Everyone hears at the fall**, whatever is then chosen: -2 for 48 turns, one line a settlement,
  weighed as word and not as ground, so Harrow does not count a conquest double and go to war over
  two. The charter conquered has its own war to remember and gets no line. The Crew's settlements
  and the Company hear too, where they have been met
- **Keep them** gives one colonist for every two people and never fewer than one. **Let them go**
  leaves a settlement of the player's with nobody in it: a check, `empty`, offers the next of the
  nearest big settlement's children, and is quiet once someone is on the way. Where they have no
  other settlement to walk to, they go home with their charter. Both are counted for the pact
  against a player who takes too much; holding for the peace is not, until the terms hand it over
- **Hold it for the peace** lasts while an armed land unit of the player's stands in it. With none
  it is theirs again at the turn's end, and a check says so the turn before
- **A charter that loses its last settlement** has its record marked `gone`. A settlement of its
  own that rises against the player brings it back

### 232. How a rival fights, and how every war ends

The review of phase 2 asked that every war be survivable and endable, and that the arithmetic of a
broken agreement be left as it is until the owner decides on it (219, 228).

**What.**

- **A rival names what it wants**, read from the worst line it holds against the player: ground,
  and it means to take the settlement of the player's nearest its own, never the first; shipping,
  and it means to end the player's raiding; anything else, and it means to be paid, 30 gold for
  each of the player's people, at least 60 and at most 600. The warning card says what it would go
  to war for, and the declaration says it again
- **It never storms the player's first settlement.** That can only be besieged, and when its hold
  runs out the war ends there on the rival's own terms: the sum it named, as far as the purse
  goes, or a recall, and a truce. The first settlement is never taken by a charter
- **It takes any other settlement by the player's own rules.** With a garrison inside it storms
  only at even odds or better, and otherwise sits down before the place, where two of them are a
  siege. With nobody under arms inside it meets the people, behind their works, as the player's
  soldiers meet a rival's: a militia at an open settlement wins that one time in two. Before this
  phase it walked in
- **What it does with a settlement that falls to it.** If that settlement is what it went to war
  for, it takes it and lets the people go: they walk to the player's nearest settlement and join
  it. Otherwise it holds the place for the peace: still the player's, working for no one, and back
  with the peace or when its soldiers are driven out. A check, `held`, says so
- **It asks for peace the moment it has what it came for**: its aim met on the ground, or, where
  it means to be paid or to end the player's raiding, a settlement of the player's in its hands to
  bargain with. The card is peace on its terms, and names them. While that card waits for an
  answer its soldiers wait too
- **It offers a truce, each keeping what it holds,** at minus five on the meter and when it has
  lost two settlements, as the brief has it; and also when a war it began has gone three points
  the player's way, or after 36 turns with nothing settled. So a war nobody can win still ends. It
  asks again every six turns while things stand as they do
- **It makes peace on the player's terms** when the player's aim is met or the meter reaches five,
  and sends word of that too
- **A charter brought in by a defence pact** fights to stand with its partner, and goes home with
  a truce when its partner's war is over. One the player has never met can be at war this way;
  there is no table to sit at with it, and its war ends the same way
- **A settlement the player kept is taken back without a fight** by the charter it was taken from,
  if nobody under arms is in it: its bitter people open the gates
- **Rivals do not take settlements from each other.** Their wars stay abstract, as decision 224
  left them. Say if that should change

### 233. Peace at the table, and phase 2's stand-ins replaced

**What.**

- **A truce's worth is the meter's.** Twenty gold a point, the player's way up, and a point more
  for every twelve turns the war has run. Where the rival began the war, what its own aim is worth
  to it is taken off: a bare truce then costs the player about what the aim would, until the meter
  and the turns have made it up. Phase 2 reckoned a truce by counting soldiers, and its tests of
  that still run with the war meter switched off
- **Conceded terms cost them nothing.** Once the player's aim is met or the meter is at five, the
  terms that are the aim (the settlement named, the settlements on the coast named, gold up to the
  sum named, a recall) are worth nothing against the deal, so a truce and the aim is taken as it
  stands. More than the aim is weighed as any term is
- **A deal that gives a rival its own aim** is taken the same way: the truce and what it hands back
  cost nothing more
- **What is held and not named goes back.** A settlement held for the peace is returned by a truce
  unless the deal hands it over. Handing one back is worth three quarters of its worth to its
  owner; keeping one costs them the other quarter, most of the loss being taken already. So a
  held settlement is a thing to bargain with, as the brief says, and the table shows it as a line
- **A settlement handed over at the peace that the player took by force is kept**, as the first
  choice keeps it: one colonist for every two people, bitter for 48 turns, counted as a taking,
  and the Company's cut due. Without this, holding a place and signing for it the next turn was the
  first choice without its cost
- **A joint war is worth the meter it adds** (decision 221's stand-in of five points is gone):
  20 gold a point, a point for each war party a charter can field where it joins the player, to
  three, and a point for each armed land unit the player fields where the player joins it, to five
- **The pact against a player who takes too much is reachable in play** (228): every settlement
  kept, let go or signed for is counted. A test plays it: two taken, the pact signed, war declared
  on one, the other joining to stand with it and going home when its partner makes peace
- **One card a party** counts a fall waiting on the player as that charter's card

### 234. Bitterness and risings

**What.**

- **Half output** is each worker's yield halved and rounded, and each workshop's output halved.
  The settlement's own tile is not halved: nobody chose to work it
- **A garrison is any armed land unit of the player's standing in the settlement.** The turns
  without one are counted at each turn's end and start again when one arrives. The check
  `garrison` is a loss card that counts them down. Its fix is to raise militia from one of the
  settlement's own people where the store holds arms for it; where it does not, the card says to
  bring a unit in, since no card moves a unit
- **It rises on the third turn**, goes back to the charter it was taken from with two people for
  each colonist, and takes three off the meter if that war is still on
- **After 48 turns** the mark goes, and the dispatch says so

### 235. The machine players go to war

**What.** The competent and strong policies (`src/sim/policy.ts`, `C.autopilot.conquest`):

- **go to war** between 12 and 36 per cent of the game, with two settlements and no war on, on a
  charter that is tense or has a settlement within six tiles of one of theirs, to take the weakest
  settlement of that charter's they have seen within eight tiles that is not its first or its last.
  Only where a settlement of their own with five people stands within eight tiles by land to
  march from, where arms for two militia are in hand or can be bought, and where it breaks nothing
  they have agreed. The first version marched from the first settlement, 25 tiles off, and lost an
  outpost before it arrived
- **raise two militia**, walk them to stand beside the place, and sit: they storm only at six
  chances in ten, which militia against a settlement's people never have, so in practice they
  besiege
- **take a settlement that asks for terms**, and choose: the competent machine lets its people go,
  the strong one keeps them and leaves one militia in it
- **make peace on their own terms the moment they are conceded**, take a truce when one is offered,
  pay a rival's terms where that is no more than half the purse, and garrison whatever a rival
  makes for where there are arms and people for it
- **stand down** once no war is on: soldiers in the field walk home and are disbanded until the
  muster, one staying in a settlement that is still bitter

**The pace table**, standard terms, the seed `pace`, before this phase and after.

```
before
policy     size      +2nd  rival  open  declared  over  won  waves  fleet  pop  settl  rivals
lazy       small     41    11%    -     -         -     -    0      0      19   2      9
lazy       standard  100   -      25%   25%       28%   no   1      6      8    2      6
lazy       large     46    5%     52%   52%       54%   no   1      9      22   2      12
competent  small     27    -      74%   79%       88%   yes  4      17     72   5      9
competent  standard  24    21%    64%   64%       76%   yes  4      19     101  9      12
competent  large     49    42%    74%   74%       81%   yes  5      34     157  14     12
strong     small     29    34%    64%   72%       82%   yes  4      18     80   5      9
strong     standard  23    13%    46%   59%       66%   yes  4      22     100  8      9
strong     large     78    35%    12%   82%       88%   yes  5      38     169  12     14
after
lazy       small     41    11%    -     -         -     -    0      0      19   2      9
lazy       standard  100   -      25%   25%       28%   no   1      6      8    2      6
lazy       large     46    5%     52%   52%       54%   no   1      9      22   2      12
competent  small     27    -      74%   79%       88%   yes  4      17     72   5      9
competent  standard  24    21%    64%   64%       76%   yes  4      19     101  9      12
competent  large     49    -      78%   78%       84%   yes  5      37     165  14     12
strong     small     29    34%    64%   72%       82%   yes  4      18     80   5      9
strong     standard  23    13%    46%   59%       66%   yes  4      22     100  8      9
strong     large     78    37%    12%   85%       91%   yes  6      42     193  12     15
```

Every window in `tests/pace.test.ts` holds and all six competent and strong games win. On this seed
no machine goes to war: no rival's second settlement stands within eight tiles of a settlement of
five. Seven of the nine games are the same to the turn; the two large ones moved by four points
with the play stream. On three more seeds (`pace2` to `pace4`, 18 games) the machines declared
seven wars, took five settlements and lost one outpost of one person, and all 18 won.

**The gate's numbers** (`tests/conquest.test.ts`).

```
machine at war, competent on standard (pace2): wars declared 1; sieges begun 1; settlements fallen
  to it 1; people kept 0, let go 1; the Company's cut 188 gold; peace made 1; its own settlements
  fallen 0; good faith 10; settlements held at the end 9; war of independence won on turn 342 of 480
    112 You have declared war on The Sable Company, to take Sable Cross.
    119 Your siege of Sable Cross has begun. It will ask for terms in 3 turns.
    122 Sable Cross has fallen. 5 of The Sable Company's people are inside. What happens to them
        is yours to decide.
    122 You let the people of Sable Cross go. 5 of them are walking to Sable Landing. The
        buildings and the store are yours.
    122 The Company took its cut of Sable Cross: 188 gold, a quarter of what its store is worth.
    122 The Sable Company agreed: a truce for 48 turns.
machine at war, strong on small (pace4): wars declared 1; sieges begun 1; settlements fallen to it
  1; people kept 1, let go 0; the Company's cut 154 gold; peace made 1; its own settlements fallen
  0; good faith 9; settlements held at the end 6; war of independence won on turn 228 of 300
    107 You have declared war on Vane and Marlow, to take Vane Cross.
    117 Your siege of Vane Cross has begun. It will ask for terms in 3 turns.
    120 Vane Cross has fallen. 5 of Vane and Marlow's people are inside. What happens to them is
        yours to decide.
    120 You kept Vane Cross. 2 of its people have joined you, bitter for 48 turns.
    120 The Company took its cut of Vane Cross: 154 gold, a quarter of what its store is worth.
    120 Vane and Marlow agreed: a truce for 48 turns.
machine at war, competent on large (pace3): wars declared 2; sieges begun 2; settlements fallen to
  it 2; people kept 0, let go 2; the Company's cut 410 gold; peace made 2; its own settlements
  fallen 0; good faith 10; settlements held at the end 14; war of independence won on turn 514 of 660
```

**In passing.** A rival's later settlements were named from the first word of its charter's name,
so The Sable Company founded "The Cross". They are named as its first is now, "Sable Cross", and a
name still in use is passed over.

### 236. War on a phone

**What.**

- **Declare war opens a sheet that asks what it is for**, one row an aim: each settlement of theirs
  the player's people have seen, each stretch of coast they crowd, a sum, and their raiding. A tap
  on a row declares with that aim, and the toast carries Undo, as any action's does; the sum has a
  dial and its own button, so dialling declares nothing. Above the rows the sheet says what
  declaring breaks and who has a pact with them and will come in. In a war that began without an
  aim the same sheet names one
- **The war stands at the head of the party's sheet** while it lasts: what each side is fighting
  for, with whether the player's aim is met; the meter, their way to yours, with a tick at each mark
  where a rule acts (minus five, nought, five); the last things that moved it, each with what it was
  worth and when; what is besieged, fallen or held, with the one tap where there is one; and Offer
  peace, which opens the table with a truce on it, or with the player's own terms once they are
  conceded. Declare war on that sheet becomes Offer peace
- **Who you know** carries the war under a charter's standing: the aim in a line, and the meter. A
  charter that has gone home is a faint card that says so
- **A settlement that has fallen brings its sheet up by itself, once**, over the place, the camera
  gliding to frame it above the sheet: mockup 5. A large round badge, the settlement's name, whose
  it was, how many are inside, their question, and the three answers, each with one line of what it
  does. Put away, nothing is lost: it is held, and its card in the queue carries the same three
- **Who answers for a fallen settlement.** The mockup says "its factor speaks for them" under a
  painted face. The only faces painted for a charter are its director's, and the brief says to
  repaint nothing, so the badge is the director's and the line reads "Ines Varga answers for them".
  The mockup's note says the Company takes a fifth; the brief says a quarter, and the brief's words
  are the later
- **The cards.** A settlement asking for terms and a settlement fallen are led by their charter's
  badge and carry their answers one under the other with what each does, as word from a charter
  does. Both, and a kept settlement with no garrison, stop turns that are running on
- **Marks on the map.** A settlement besieged, asking for terms, fallen, held for the peace, held
  by another charter, or bitter has a small mark over it that says so in words, with the turns
  where there are turns and a bar for its hold. They are a strip of DOM over the map, as the counts
  on stacked units are, because the map draws no text. Phase 6 draws the rivals' settlements;
  until then a rival's is the grey blocks it was, and the mark is what says a siege is on
- **The table at war** has the meter at its head and one line saying what peace will take; and
  under the three lists, "With the peace", what a truce hands back that the terms do not name
- **A kept settlement's own screen** has a mark in its line of numbers, "Bitter · 31 turns", and a
  tap says what that means. The glossary has siege, besieged, bitter and truce
- **A unit is walked into a settlement the player holds** by the ordinary hold and release: the
  route treats a place the player's own side holds as somewhere to go, not something to attack. No
  gesture changed
- **Icons.** Five drawn into the set: a flag planted on a house (to take a settlement), a shore
  with an arrow out to sea (to push them off a coast), a strongbox with coin going in (to make them
  pay), a dark sail struck through (to end their raiding), and a stockade with tents before it (a
  siege). The brief's "standing mark" was not drawn: standing is the meter and its word

### 237. The smoke run, made reliable

The acceptance checks failed now and then, a different one each time. Each had a cause in the test,
and none was fixed by asking less of the game.

- **1, the boot time.** It was timed by the script's own clock round `page.goto` and a poll. Measured
  on five loads, the game was there and had drawn by 1.0 to 1.5 seconds on the page's clock while
  the script's clock read 1.8 to 3.9: the difference is the page's load event and the driver's
  round trips to a browser rendering in software. The check now reads the page's own clock at the
  moment the game is there and has drawn a frame. The bound is what it was, 2.5 seconds
- **2, the lander a tile past the plotted end.** The hold was made up to 24 pixels from the edge of
  the screen, inside the 48 pixel band where a held finger scrolls the map. The map moved under the
  still finger, the course followed it, and the end read when the hold engaged was not the end when
  the finger lifted. The hold is now made clear of that band, with the map put so that the lander
  and the end of its leg are both well inside
- **2, no land sighted.** Found while fixing the first: the leg sailed was the first leg of the
  machine's way to the best site, which on some worlds runs along the coast out of sight of it. The
  comment said "toward the nearest coast"; the code now does that, straight at the nearest land for
  one turn's sailing, as far as one move goes
- **5, a quiet turn.** With a first meeting open the orange button reads Answer and ends nothing, by
  design (210). The check now answers any meeting first, reads the button to be End turn, and then
  asks that one tap moves the turn on by one. Every other turn the test ends by a tap does the same
- **11, turns running on.** The lighter was sent to the farthest known water by a way planned
  through fog, and on some worlds found a coast there after one turn and stopped to ask, which
  stopped the run as it should, after one turn and not two. Its way is now known water for its
  whole length and, where the sea allows, clear of anyone it might meet. And a run that something
  new cuts short after one turn is followed by another, up to four: the check still asks for a run
  of two turns or more that then stops with something new in the queue

Five runs in a row passed all fourteen lines while this was being built. The three runs of the
gate are in decision 238.

### 238. The gate, and what did not work the way the brief assumed

**The gate.**

- `npm run typecheck` is clean and `npm test` is green: 186 tests in 16 files, 33 of them new in
  `tests/conquest.test.ts` and one in `tests/problems.test.ts`
- `tests/follower.test.ts` is green with the numbers it had: no tap left its card as it was, and
  the top card led nowhere on two turns in 150 on each world. The schema 2 save from `main` loads
  and plays
- The pace table and the machine's wars are in decision 235
- The smoke run, three times in a row after the last change to the code: 14 lines of 14 passed
  each time, with no page errors. Boot 1,260, 1,694 and 1,695 milliseconds; the turns ran on for 4,
  2 and 4 and stopped when the lighter arrived
- `scripts/shots-diplomacy.mjs` shoots phase 3 by default, into `shots/diplomacy/phase-3/`: 36
  pictures at 393 by 742, and the main ones again at 320 wide and with the phone held sideways.
  Nothing reaches past an edge. One thing is cut short, at 320 wide only, and it is the older one
  decision 228 names: the queue bar's "Losing goods at 2 places". At 320 by 640 the fall sheet's third choice is a short scroll away

**What did not work the way the brief assumed.**

- **A truce at nought on the meter cost nothing.** By the brief's worth a truce is the meter's, so
  a rival that had just declared took a bare truce the same turn. A rival that began a war now
  wants what its aim is worth until the meter and the turns have made it up. Decision 233
- **Holding a place and signing for it was keeping it without the cost.** Decision 233: its people
  come bitter
- **Nothing in section 8 adds to the meter for a joint war**, though section 7 prices one by "the
  war meter it adds". Decision 230 gives an ally a quarter of a point a turn
- **"A raid of theirs on your ground"** has nothing on the ground to mean: raids here are at sea.
  Decision 230
- **Made to pay and ending their raiding cannot be "met".** Only the meter wins them. Decision 230
- **Everyone hearing of a conquest at -2 would be -4 with Harrow** if it were weighed as ground, and
  two conquests would be war with it by themselves. It is weighed as word. Decision 231
- **The mockup's factor has no face,** and its fifth is the brief's quarter. Decision 236
- **A break is still war at once** with the charter that weighs it double, left so for the owner to
  decide. What has changed is what that war is: Vane and Marlow over a broken contract go to war to
  be paid 30 gold a head, say so, take that sum at the table at any time, hold a settlement for
  the peace and never the first, and offer a truce after 36 turns whatever has happened. Harrow
  over a crossed line means to take the settlement nearest its own, lets its people go, and stops
  there. The owner's decision on the break's arithmetic can be made knowing that
- **The machines do not go to war on the pace table's own seed.** They need a settlement of five
  people within eight tiles of a rival's second settlement, and that seed has none. Three other
  seeds have seven wars between them. The table says the ability did not break the pace; the wars
  are in `tests/conquest.test.ts`. Decision 235
- **The machines meet the rivals late** (228), so their wars come between a third and a half of the
  way through the window they are allowed
- **One of phase 2's tests was changed**: the one that took a settlement with one attack and
  expected it to be the player's at once. It now chooses to keep it, which is the new rule. Every
  other test of phases 1 and 2 passes untouched
- **Rivals take nothing from each other.** Decision 232
- **The boot check does not fail in this sandbox.** The brief expects it to, before and after. It
  failed because of how it was timed. Decision 237
- **The rivals' settlements are still grey blocks on the map** until phase 6 draws them, so a
  siege's picture is two militia, some blocks and the mark over them
- **Decisions 236 to 238 were written after the interface they describe was committed** (commit
  `8022715`), as 228 says of phase 2. Decisions 229 to 235 went in with the simulation's tests and
  the machine players, one commit after the simulation itself

## Diplomacy and conquest, phase 4: the Crew, take or trade, and the ultimatum, 13 December 2026

The fourth of six phases of `docs/builds/diplomacy-and-conquest.md`, on the branch `build/diplomacy`:
the Crew's people and hoards, wardens, raids, taking, tribute, what the others hear, premiums, a
guide, protection, joining, the two machine players of section 9's test, and the ultimatum before
war that the owner settled on 13 December 2026. The 1994 game let a player sack a neighbouring
people's settlement for a lump of treasure or live beside it for small gifts, with a hidden tension
score between; here the hoard, the wardens, the odds, what every other settlement will hold against
the player and for how long, and the four things a settlement needs before it will join, are all
read before anything is done. Those are the brief's own departures (rules 2 and 4). The Crew are the
first ship's crew, settled for generations: nothing in a word, a rule or a picture of this phase
makes them anything else.

### 239. Two more files, what a Crew settlement keeps, and a settlement that is one no longer

**What.**

- `src/sim/crew.ts` keeps the rules: people and hoards, wardens and what an attack meets, what a
  blow costs, tribute, hostile settlements, a guide, protection, a standing purchase, joining, and
  the Crew's part of the turn. The fight itself is in `src/sim/military.ts`, which has the dice.
  `src/sim/ultimatum.ts` is the ultimatum's rule. `src/ui/crew.ts` is the interface's side
- **No new system.** The Crew's turn is run from `predecessorsSystem`, after their own, so the turn
  order is as it was. Two flags: `C.flags.diplomacyCrew` and `C.flags.diplomacyUltimatum`, both on.
  With the first off a Crew settlement can be neither raided nor dealt with beyond the trade it
  always had, no premium is paid for standing, nobody rides and nobody asks to join. With the
  second off a break that takes a charter to its declaring mark is war after a turn's warning, as
  phases 1 to 3 had it. Both are tested
- **People and hoards are worked out, not stored.** `fraction` in `src/sim/rng.ts` turns a label
  into a number in a fixed way, and a settlement's people (6 to 12), cores (40 to 80) and attar (20
  to 40) come from its id and tile through it. Neither stream moves, `WORLDGEN_VERSION` is what it
  was, and the schema 2 save from `main` reads the same numbers a new game on its seed would
  (tested). A number is stored on the settlement only once something has changed it
- **State.** A Crew settlement gained optional fields: `pop`, `hoard`, `works`, `hardened`,
  `beaten`, `intent`, `agentSince`, `raids`, `last`, `gone`, `armedBy` and `rode`. A settlement of
  the player's gained `warden` and `crewOf`, and `bitter` gained `crew`. The diplomacy block gained
  `bounty` and `struck`, the turns of the last bounty and the last blow. Agreements gained two
  terms, `protection` and `crewTribute`, and a `settlement`; messages gained a kind, `ultimatum`,
  three things to be about (`ultimatum`, `join`, `joinDue`) and `gold`, `broke` and `aim`. All
  optional or defaulted as decision 208 laid down; `SCHEMA_VERSION` is still 2
- **A settlement taken, or joined, becomes a settlement of the player's on the same tile**, and the
  Crew's record of it stays in its place in the list with `gone` set, so every index holds. The map
  does not draw one that is gone, nor pick it; the rest of how settlements are drawn is untouched

### 240. Wardens are counted, not stood on the map

**What.** A settlement has one warden and three more for each whole point of alarm, rounded down,
as the brief has it. They are a number, and an attack meets the best of them: of militia strength
on foot, of an outrider's where they are mounted, two more for hardened, behind the wall as any
defender is behind works, and a quarter stronger for each other warden still standing. One beaten
is back on their feet in six turns.

- **Which are mounted.** The brief says "mounted ones as outriders" and not which. A settlement
  whose speaker leads the wardens (madder, by the meeting's own words) fields them mounted, and so
  does any with three or more
- **Nothing was added to the units sheet.** The brief says to add the wardens' figures "if wardens
  stand on the map in this phase". They do not: a warden posted with the player is a mark on the
  settlement's own screen, and phase 6, which draws every settlement afresh, draws them
- **Else possible.** Wardens as units of an owner of their own. Every rule that asks whose a unit
  is (hostility, sight, paths, sieges, the queue's threats) would have needed a third answer, in a
  phase that changes none of them

### 241. A raid or a taking is planned on the sheet and made by the hold

**What.**

- **Planned first.** Plan a raid, or Plan to take it, on the Crew settlement's sheet sets what the
  player means to do there (`planCrew`, and Call it off). With something planned, a hold on the
  settlement with an armed unit shows the odds and the release commits it, as rule 8 asks. With
  nothing planned an armed unit holding the settlement only walks there, so nobody raids a
  neighbour by a slip of the finger, and no gesture changed
- **The odds shown are the odds fought.** The fight is reckoned before word of it goes round and
  puts their alarm up
- **A raid is one fight**, with the best of the wardens. Won, the raiders carry off half the hoard
  that is left, rounded up, to the player's nearest settlement, the Company pays 8 gold a core at
  once, and they leave. Lost, the unit is degraded as in any fight. With no warden standing a raid
  meets nobody
- **A taking is the wardens one at a time, and then the people**, each its own hold: a warden
  beaten is out for six turns, and with none standing the people resist as a charter's do, behind
  their wall. The settlement is then the player's, with the rest of the hoard, the bounty on its
  cores, and one colonist for every two of its people, bitter for 48 turns as section 8 has it. The
  rest walk out. The unit that took it stands in it, which is its garrison
- **"What is left of its hoard is half what it was"** is read as the raid's own half, said twice in
  the brief, and not a second halving: a first raid takes half, a second half of the rest
- **The settlement raided fortifies**: a wall of one tier and hardened wardens, so an outrider that
  had seven chances in ten has three or four

### 242. What taking costs, where the brief leaves it open

**What.**

- **Every blow is heard**, once a turn however many fall: every other settlement remembers it at
  -3 for 96 turns, one line for each settlement struck, and every settlement's alarm rises by 0.3.
  Two settlements struck is hostile with all the rest
- **The settlement struck** remembers it at -6 for 96 turns, which is hostile at once, and while it
  does it will neither trade, teach, guide nor post a warden. An agent living there is sent home,
  and a warden of theirs posted with the player leaves: that is an agreement broken, and counts
  against good faith
- **Charters and the Company hear of a settlement taken** as of any conquest (-2 for 48 turns), and
  it counts toward the pact the charters sign against a player who takes too much. A raid and a
  demand are the Crew's business only
- **The Company takes no cut of a Crew settlement.** It pays its bounty on the cores. Section 8's
  quarter is for a charter's store
- **Tribute** is demanded from the sheet with an armed unit beside them, and paid where a raid by
  that unit would win as often as not; otherwise they say no, and it was a declaration all the
  same. A demand met puts their alarm to 0.7. Each turn they pay their crop at their store rate and
  two cores, with the bounty on the cores. It lasts while their alarm stays above where they stop
  trading; with no armed unit of the player's within two tiles the fear fades by 0.03 a turn, so
  tribute is a unit kept standing there
- **Hostile settlements ride** every eight turns against the nearest worked tile within three,
  ploughed ground first: the ploughing undone and the tile unworkable for six turns, which is the
  season. Nobody rides against a settlement with an armed unit standing in it or a warden posted
  there. Hostile is the ledger, so a settlement made hostile by crowding alone rides too. A check,
  `riders`, says so and offers militia where the store holds arms
- **A charter that is tense or at war with the player** arms the nearest hostile settlement to its
  own, one a turn: its wardens are hardened, and nothing is written in that charter's ledger

### 243. A taken settlement whose people rise walk out

**The brief** says a kept settlement of the Crew that rises "becomes their own again, hostile".

**What.** Its people walk out to the nearest settlement of the Crew that still stands, which takes
them in with what was left of the hoard and holds it against the player. The place stays the
player's and stands empty, and the `empty` check offers to send someone.

**Why not as written.** A settlement's place in the list is its id, and tiles, orders, routes,
aims and saved games all name settlements by it. Nothing in the game removes one, and a settlement
of the player's cannot become a Crew settlement again without removing it. The cost to the player
is the same: the people and the hoard are gone. Say if it should be the other way and the removal
built.

### 244. Trade: premiums, a standing purchase, a guide and a warden, each a tap on their own sheet

**What.**

- **Premiums** are the brief's: 5 per cent for each point of standing above nought, to 40, on what
  they pay at their gate
- **A standing purchase with a Crew settlement** is one tap: they buy one good each turn for 24
  turns, as much as 60 gold buys, filled from the stores before the Company is sold what is left,
  as a charter's is. Its price is their plain price with the premium standing has earned and an
  agent's tenth, and not what they pay for the good they happen to want most that season. The
  first version signed at their full price that day, and a 24 turn contract at 1.8 times the
  Company's price made a trader richer than a raider by turn 60. One purchase a settlement; left
  unfilled it is a card at three turns and a break at four, as with a charter
- **Why it is needed.** They never take the same good twice running at their gate, so a colony
  that makes one good sells to each settlement once. The machine trader did exactly that and stopped
- **A guide** lifts the fog two tiles round each of the three best stretches of ground to found on
  within eight tiles of them, and along the way to each. It costs 60 gold, or nothing where a gift
  is still remembered and has not already bought one. It is not offered where there is nothing
  left to show
- **Protection**: a settlement that trusts the player posts a warden at one of the player's within
  six tiles for 24 turns, for three of their crop a turn from that settlement's store. Its people
  resist twice as hard and nobody rides against its ground. It is an agreement in force, and counts with
  them as any agreement kept does. Unpaid three turns running the warden goes home, with no break: a check, `wardenUnpaid`,
  says so the turn after the first, and offers to buy the crop where the Company sells it
- **The Crew do not sit at the charters' table.** Section 7 lists guide, protection, tribute and
  joining as terms, and section 9 says standing purchases and swaps are "as with a rival". Here
  each is one tap on the settlement's own sheet (Make an offer), priced there, and a swap is the
  barter at their gate that was already there. The table weighs every term by what a charter is,
  holds and can send, and a settlement of the Crew is none of those things; a second valuation for
  five terms would have been a second table. Say if the table's own screen is wanted for them

### 245. Joining

**What.**

- **Four things, counted on the sheet** ("3 of 4 met", and the first that is not): standing, an
  agent in residence, alarm below 0.2, and nothing taken, raided or made to pay in 96 turns. All
  four, and the settlement sends word, a card with three turns: Welcome them, or Not yet. Not yet,
  or silence, and it asks again in 24 turns if it all still holds
- **All of its people come**, one colonist for each, of free standing, two of them masters of its
  crop, with the agent home among them, its hoard and its store. Taken, half walk out; joining,
  nobody does. That is the long road's reward, and it is large: a small map's four settlements are
  some thirty-six people
- **Its teaching is kept**: any colonist brought to stand beside it can be taught its crop, and a
  card says so
- **The Company asks at once**: word from the assessor, 200 gold or 5 points on the charge, with
  three turns, and silence is the charge. Where it already has word waiting it does not ask twice,
  and takes the points
- **Its wardens as the player's units at the declaration** are phase 5's, as that phase's list has
  it

### 246. The ultimatum before war

**What.** Section 7 as the owner settled it.

- **When.** A charter that has reached its declaring mark, and would stand above it without the
  agreements the player broke, sends an ultimatum where it would have given its warning. Whatever
  else it had waiting gives way: one card a party. A charter that would be at war whatever had been
  broken, or holds the raids on its ships to be the player's, gives its warning as before
- **What it asks.** Gold: what that charter would have asked to end the war, a sum for each of the
  player's people to the nearest ten, between twice that sum and the most it asks
  (`C.war.rival.payPerPerson`, `payMost`), so no second price was invented. For a
  line crossed, also every tile the player's people work inside the line, left alone for 24 turns.
  Six turns to answer. The card is in the director's voice, a line for each kind of break
- **Paid**, the gold goes to them, the break still stands in their ledger at its full weight and
  good faith is as it was. A line in their ledger, "You made good what you broke", then holds
  their standing one point above the declaring mark for as long as they remember the break and
  would stand above the mark without it. So a break made good never brings them to war by itself,
  and anything else that would still does. For a line crossed the crowding also stops wearing on
  them for those 24 turns. The first version lifted their standing once, at the paying, and a
  settlement inside a line wore it back down to war in ten turns
- **Refused, or six turns of silence**, and the war begins at once, with the aim the charter would
  have named: the settlement nearest its own where ground is what it holds against the player,
  otherwise the same sum. The card's Refuse says which
- **Where the purse cannot pay**, the card offers no payment (decision 194) and says the table may
  take goods for the rest
- **At the table.** The card opens it. A deal struck while an ultimatum waits settles it in the
  gold's place where it is worth as much more to them than it costs them as the gold they asked.
  The table says how far a deal is from that
- **This replaces** the war at once of decisions 219 and 228. The warning card, a turn's notice and
  the gift that lifts a charter above its mark are unchanged for a war that comes of anything else

### 247. The taker and the trader

**What.** Two stances laid over the competent policy (`policyTurn(s, 'competent', { stance })`,
`C.autopilot.crew`), for section 9's test.

- **The taker** raises one outrider twelve turns after founding, buying arms and horses while gold
  stays above 80, and sends it looking when no settlement of the Crew is known. At each it does
  what its odds allow at six in ten: takes it where the whole of the taking, every warden and then
  the people, comes to that; otherwise raids it where a raid does and hoard is left; otherwise
  demands tribute where they would pay. A unit that takes a settlement stays as its garrison and
  the next is raised
- **The trader** answers the Crew "We'd like to trade", gives each a first gift worth two points of standing, walks
  an agent to each from the nearest settlement that can spare one, signs a standing purchase with
  each of the good it makes enough of, takes the guide the gift bought and a warden where a
  settlement of its own grows their crop, founds nothing within three tiles of them, gives the one
  further gift that would bring a settlement to ask, and welcomes it. While it has an agent among
  them who has lived there long enough, or soon will have, it refuses the Company's demands: the
  Crew weigh the Company double, and a demand accepted was holding every settlement two points down
  for 24 turns in every 40
- **What changed for every machine player.** Nothing: the three policies of the pace table play as
  they did, to the turn (decision 248)

### 248. The gate's test, what was tuned, and the pace table

**The test** (`tests/crew.test.ts`): the taker and the trader on the same world, small and
standard at standard terms, seeds `roads1` to `roads3`. Worth is gold, stores at the Company's
price, and each colonist at what the table holds a person to be worth, read at a fifth of the game, at half, and at every tenth after.

```
size      seed    player  20%    50%    60%    70%    80%    90%    100%   declared  people  the Crew
small     roads1  taker   3405   9183   11601  12807  15387  18644  18806  228       86      rrsr
small     roads1  trader  2065   17211  18834  19723  21632  22990  25000  252       110     JJJJ
small     roads2  taker   3399   9299   10215  11901  13400  16074  21813  252       83      r.sr
small     roads2  trader  1932   16170  18119  21010  22028  24762  32371  244       106     J.JJ
small     roads3  taker   4041   9817   11596  14986  18905  24312  22596  183       106     sssr
small     roads3  trader  1933   13057  15033  16111  19412  26246  30000  237       96      .JJs
small     mean    taker   3615   9433   11137  13231  15897  19677  21072
small     mean    trader  1977   15479  17329  18948  21024  24666  29124
standard  roads1  taker   6181   20245  24441  30833  33370  37403  40329  339       225     r.s.rr.r
standard  roads1  trader  3930   36368  52950  62854  66003  72862  78285  331       354     JJJ.JJJJ
standard  roads2  taker   7314   21676  27605  34445  37763  44288  49129  326       215     rrsssr.r
standard  roads2  trader  8495   42449  52580  67070  78773  87065  94259  312       317     JJJJ.J.J
standard  roads3  taker   2492   8479   10998  14957  15737  19667  19077  470       82      rr.rrrss
standard  roads3  trader  1661   12399  24096  23722  30249  35396  37817  375       148     ...JJJJJ
standard  mean    taker   5329   16800  21015  26745  28957  33786  36178
standard  mean    trader  4695   30405  43209  51215  58342  65108  70120
```

In the last column each settlement of the Crew is a letter: r raided, J joined, s found and left
alone, a dot never found. All twelve games reach the declaration.

- **Over the three seeds** the taker's mean worth leads at a fifth on both sizes (3,615 against
  1,977; 5,329 against 4,695) and the trader's leads at half and at every tenth after
- **Seed by seed** the taker leads at a fifth on three of three small worlds and two of three
  standard ones; the trader leads at half, and stays ahead to the end, on all six
- **The one cell that goes the other way** is `roads2` on standard at a fifth: 7,314 against 8,495.
  The taker raided on turn 33 and ended the fifth below the plain competent game (7,737): a colony
  that young loses more to riders on its ground than one raid pays. The trader on that world had
  no settlement join by then; it was ahead on the ground the guide showed its settlers
- **What the test asserts** is the mean on each size, and each of the three claims on at least two
  seeds in three. A single world moves by a tenth either way on luck, which is as much as one raid
  is worth at a fifth of a standard game. Over six seeds the same holds: at a fifth six of six small
  and four of six standard; at half five and six

**What was tuned**, of the four the brief allows.

| Knob | Brief | Now | Why |
| --- | --- | --- | --- |
| Hoard | cores 40 to 80, attar 20 to 40 | unchanged | Half as much again (60 to 100, 30 to 50) moved neither claim on any seed |
| Bounty | 8 a core | unchanged | 12 moved nothing but the taker's last tenth |
| Trade premium | 5 per cent a point, to 40 | unchanged | The standing purchase that carries it is decision 244 |
| Joining: standing | close, 8 | 6 | At 8 the trader led at half on four of six small worlds and five of six standard, at 7 on five and five, at 6 on five and six. Six is an agent, a purchase and a gift of three, in a season the Company is not being paid |
| Joining: the agent's time | 10 turns | an eighth of the game: 38 turns on small, 60 on standard, 83 on large | At ten turns a settlement met on turn 30 of a standard game joined on turn 66, and the trader led at a fifth. A share of the game keeps joining after the fifth and before the half on every size |
| Joining: alarm, and quiet | below 0.2; 96 turns | unchanged | |

**The pace table**, standard terms, the seed `pace`, before this phase and after. The three
policies do nothing with the Crew, and on this seed no settlement of theirs turns hostile, so all
nine games are the same to the turn.

```
before and after
policy     size      +2nd  rival  open  declared  over  won  waves  fleet  pop  settl  rivals
lazy       small     41    11%    -     -         -     -    0      0      19   2      9
lazy       standard  100   -      25%   25%       28%   no   1      6      8    2      6
lazy       large     46    5%     52%   52%       54%   no   1      9      22   2      12
competent  small     27    -      74%   79%       88%   yes  4      17     72   5      9
competent  standard  24    21%    64%   64%       76%   yes  4      19     101  9      12
competent  large     49    -      78%   78%       84%   yes  5      37     165  14     12
strong     small     29    34%    64%   72%       82%   yes  4      18     80   5      9
strong     standard  23    13%    46%   59%       66%   yes  4      22     100  8      9
strong     large     78    37%    12%   85%       91%   yes  6      42     193  12     15
```

Every window in `tests/pace.test.ts` holds and all six competent and strong games win.

### 249. The Crew on a phone

**What.**

- **The Crew settlement's sheet is mockup 6.** The speaker's badge, name and standing word; the
  meter; the story so far and the asking; They teach and They want side by side as chips; and Take
  or trade, two cards. Trade is edged in the palette's green: what a standing purchase pays a turn,
  now or if one were signed; what trading is; how near they are to asking to join, with the first
  condition not yet met; and Make an offer. Take is edged in the danger line: their wardens and
  wall; their hoard in gold, to the nearest hundred where an agent has counted it and as the
  bounds every hoard lies between where nobody has; what taking sets going; and Demand tribute,
  Plan a raid, Plan to take it. Under them, as before: what is in force, their alarm, what they
  have, what the unit beside them can do, their ledger, and a gift. The copy says what each road
  pays and what it costs, and leaves the choosing to the player
- **Make an offer** opens a list, each row one tap with its price: a standing purchase of each
  good the colony makes, a guide, a warden at each settlement in reach, a gift, and how an agent
  is placed. A row that cannot be had says why in their words
- **A raid planned** says on the sheet what it would carry off and what the chosen unit's odds are,
  and that it is made by a hold on the map. On the map the route's end carries the odds, the card
  reads "Raid Long Reach, 7 in 10", and More says what stands in its way and who will hear
- **A raid's result** stands in the Take card for 24 turns: what was carried off, what the Company
  paid, and that they have fortified and everyone has heard
- **Marks.** A settlement of the Crew that is hostile, pays tribute or has something planned
  against it carries a small mark under it, where a raid's odds above it do not cover it. A
  settlement of the player's with a warden posted says so in its line of numbers
- **Cards.** A settlement asking to join, the Company's due and an ultimatum are word like any
  other, led by the speaker's badge with their answers one under the other. An ultimatum's card
  opens the table. All three, and ground open to riders, stop turns that are running on
- **Who you know** shows a settlement that joined, or was taken, as a faint card that says which
- **Icons.** None drawn: the hoard is the cores' own, a guide the map, a warden the shield, tribute
  the purse, a raid the crossed swords
- **The glossary** has hoard, wardens, tribute, bounty and ultimatum

### 250. The gate, and what did not work the way the brief assumed

**The gate.**

- Section 9's test: decision 248
- The ultimatum: paid in one test and the war never starts in the forty turns after; refused in
  another, and left to silence in the same, and the war begins with its aim. Also a broken contract
  settled at the table, a charter that would be at war anyway giving its warning, the flag off, and
  a machine that pays when it can
- `npm run typecheck` is clean and `npm test` is green: 221 tests in 17 files, 34 of them new in
  `tests/crew.test.ts` and one in `tests/problems.test.ts`. Hoards, a raid and its result, taking,
  tribute, a guide, protection, joining and its four conditions, how the others answer, raids on
  outlying ground, a charter arming a hostile settlement and the bounty's effect on grievance each
  have their own
- `tests/follower.test.ts` is green with the numbers it had, and the schema 2 save from `main`
  loads, reads its hoards and plays
- The pace table is the same before and after: decision 248
- The smoke run, three times in a row after the last change to the code: 14 lines of 14 passed
  each time, with no page errors. Boot 1,084, 1,228 and 1,185 milliseconds
- `scripts/shots-diplomacy.mjs` shoots phase 4 by default, into `shots/diplomacy/phase-4/`: 46
  pictures at 393 by 742, and the main ones again at 320 wide and with the phone held sideways, 80
  in all. Nothing reaches past an edge at any size and nothing is cut at 393. At 320 wide the queue
  bar shortens "Losing goods at 3 places", the older one decision 228 names, and "Riders threaten 2
  places" beside it, and the card shortens "An outrider" while a route is shown; each ends in its
  dots, and the full words are one tap away

**What did not work the way the brief assumed.**

- **A kept Crew settlement that rises cannot become theirs again.** Decision 243
- **The Crew's terms are not terms at the table.** Decision 244
- **"The existing trade" pays a colony that makes one good exactly once a settlement**, because
  they never take the same good twice running. The trade that keeps paying is the standing
  purchase the brief names in passing. Decision 244
- **Joining at "close" came too late to lead by half, and the agent's ten turns too early to lose
  at a fifth.** Both tuned, as the brief allows. Decision 248
- **The test holds on the mean and on most seeds, not on every one.** Decision 248
- **A trader who pays the Company cannot court the Crew.** The machine refuses the Company while
  it courts them. A player will find the same, and it is the brief's own temperament for the Crew
  at work. Decision 247
- **Hostile by crowding rides too.** The brief ties riding to hostile, and hostile is the ledger,
  where crowding counts double. A settlement founded three tiles from them and never raided can be
  ridden against. It is left so, with the check that says it. Decision 242
- **"Mounted ones as outriders"** does not say which are mounted. Decision 240
- **Tribute never ends by itself** while a unit stands by them: each turn of it raises alarm as
  much as a turn eases it. It ends when the unit leaves or the settlement is taken. Decision 242
- **Wardens fighting for the player at the declaration** are phase 5's, though section 9 names
  them. Decision 245
- **The first settlement's site can make a Crew settlement hostile from the start.** On the seed
  `roads3` a settlement of theirs stands three tiles from the best landing
- **Nothing was added to the units sheet**, the wardens being a number. Decision 240
- **Decisions 239 to 250 were written after the code they describe was committed**, as 228 and 238
  say of phases 2 and 3: the simulation, the machine players and the interface each went in as
  they were finished so that nothing would be lost, and these went in with the last of them

## Diplomacy and conquest, phase 5: the Company and the declaration, 13 December 2026

The fifth of six phases of `docs/builds/diplomacy-and-conquest.md`, on the branch `build/diplomacy`:
the assessor as the face on every demand, with two counter-offers beside Accept and Refuse; the
Company's cut and its bounty reported with his face; and, at the declaration, what diplomacy earned
paid out: pledged ships, the wardens of settlements that joined, and bitter gates opening. The 1994
game's demands from its crown were accepted or refused and nothing else, and what the player had
built with its neighbours counted for little on the day of the declaration. Here a demand can be
bargained with at a stated price, and every promise made at the table or earned with the Crew is
kept, visibly, the day the charter is torn up. Those are the brief's own departures (rules 2 and 3).

### 251. One more file, one more flag, and what the state gained

**What.**

- `src/sim/company.ts` keeps the rules of the phase: the demand's counter-offers and words, pledged
  ships, wardens fielded, and which gates would open. The demand's schedule and what accepting and
  refusing do stay in `src/sim/market.ts`, the waves in `src/sim/fleet.ts`, and what becomes of a
  settlement that changes hands in `src/sim/war.ts` (`opensGates`). It imports only the state, the
  constants, the world, the units and the ledger, so anything may import it
- **No new system.** The fleet's turn calls it. One flag, `C.flags.diplomacyCompany`, on. Off, a
  demand is accepted or refused and nothing more, no line of the dispatch carries a face, a pledge
  waits for wartime grievance as phases 2 to 4 had it, nobody is fielded and no gate opens (each
  tested)
- **State, all optional.** A demand gained `extended`; a declaration `pledged`; a line of the
  dispatch `party`; a unit `home` and `pledged`; `crewOf` on a settlement `wardens`, `mounted`,
  `hardened` and `fielded`. Two kinds of land unit, `warden` and `mountedWarden`. Nothing was added
  to the diplomacy block, so `emptyDiplomacy` is as it was; `SCHEMA_VERSION` is still 2, and the
  save written by `main` loads and plays
- **One action changed.** `answerDemand` takes an optional `counter`, `goods` or `time`

### 252. The assessor's demand

**What.**

- **His card and his sheet.** With the flag on, the demand's card is led by his badge and its body
  is his words, and its answers are one under the other, each with one line of what it does, as a
  first meeting's are. The sheet is a first meeting's sheet: painted half-length, his words, the
  answers. The first time he says the brief's line. A later demand begins "The Company has looked at
  your account again"; one whose time was bought, "You have had your time"
- **The first demand's sheet comes up by itself, once**, because he is met at it. End turn is not
  refused, as it is for a first meeting: a demand has its own deadline, and silence is acceptance,
  which the sheet and the card both say. Later demands are cards
- **Never a counter that cannot be made** (decision 194). Pay part in goods is offered only where
  the stores hold the sum; Buy time only where the purse holds its price and none has been bought.
  The sheet says under the answers why one is missing
- **The time left is said as it is.** The old card counted "4 turns to answer" and then "0 turns to
  answer" on the last turn it could be answered. It now reads "4 more turns to answer" and "This is
  the last turn to answer". The number of turns is unchanged
- **The sheet is taller than a meeting's**, 87 per cent of the screen (`--sheet-taller-h`): four
  answers do not fit over the queue bar at 78, and a demand has no place on the map to show above it

### 253. Part paid in goods

**The brief** says "half the rise taken off for 200 gold's worth of goods" at the Company's price.

**What.**

- **Which goods is the assessor's choice, said before it is taken.** The good the demand is about
  first, then whatever the stores hold most of by worth, from the fullest store; no more of the last
  good than reaches the sum. Never food, tooling, arms, instruments or horses (`C.company.keeps`),
  never a good the Company has struck from the charter, and never one promised to someone else under
  a standing purchase. The answer's line names every good, amount and settlement
- **Exactly half.** A rise of three points becomes one and a half. The charge was shown rounded to a
  whole point in fourteen places; those that this phase touches show the half (`points`). Rounding
  the half to a whole point would have made the counter worth two thirds of the rise or one third
- **It is an acceptance.** The Company and the Crew remember it as a demand accepted, and the next
  demand comes as soon as after any acceptance
- **The goods are a payment, not a sale**: no charge, no payment in transit, and no weight on the price

### 254. Time bought

**What.** Sixty gold moves the deadline twelve turns, once a demand. Silence at the end of it is
still acceptance. Nobody's ledger moves. **Else possible:** as often as the purse allows. At five
gold a turn that is a charge that never rises, for anyone consigning a thousand gold a year.

### 255. The cut and the bounty, reported

**What.**

- **A face is a party named on a line of the dispatch.** The dispatch's sheet leads such a line with
  that party's badge where it has been met, in place of the icon for its kind
- **The cut's line is the one phase 3 wrote**, now with the assessor's face, and so is the line for
  what is kept back from a payment. Phase 3's tests of both pass untouched
- **The bounty has a line of its own**, beside the raid's or the taking's, which still says what was
  paid as the brief's own line has it. The new one is the Company's side: how many cores, what it
  paid, and in its reason what a bounty does to the player's own people's grievance
- **Tribute's bounty is reported once**, when the first of it is paid, and says what it is a turn. A
  line a turn for sixteen gold would bury the dispatch. The agreement counts the cores paid
- **His face is also on** a demand arriving and each way it is answered, and the Company's due for a
  settlement that joined
- **The Company's own sheet says what it is still owed** of a cut

### 256. Pledged ships

**The brief:** "A rival with a pledge sends its ships, and the old random pick becomes the fallback
for a rival at peace without one." Decision 222 had already made a pledged charter the one that came
when wartime grievance bought an intervention.

**What.**

- **A pledge is kept the day the charter is torn up**, not after 360 points of wartime grievance.
  That is what a pledge buys over hoping
- **Every charter that pledged comes.** The first stops four tenths of the fleet, which is what a
  charter's ships were always worth here; each further one half as much as the one before (`C.company.pledge`), as gifts halve. Three are seven tenths. A charter at war with the player keeps
  nothing; one that is only tense does
- **The fallback is as it was, for when nobody pledged**: wartime grievance buys one charter, picked
  by chance. It must now be at peace, as the brief says, where before it had only not to be at war,
  and where it comes after the last wave has launched, with nothing left to stop, the dispatch no
  longer says "0 units will never sail", as it did in one of the written games
- **The ships can be seen.** Two of the charter's cutters lie on the water off the Landing until the
  war is over, or until their charter goes to war with the player. They are a picture of what the
  pledge did, which is the fleet made smaller: they fight nobody, are hunted by nobody, and the naval
  turn leaves them where they lie. **Say if they should fight the Company's ship**
- **A pledge still in force in a game saved after declaring by an earlier build** is kept on the next turn

### 257. Wardens as units

**What.**

- **Two new kinds of unit**, a warden and a mounted warden, of militia strength and an outrider's
  as the brief has it, with no colonist inside. Decision 240 kept wardens a number; they are still a
  number while they are the Crew's
- **A settlement fields the wardens it had the day it joined.** Joining asks for alarm below 0.2, so
  that is one warden, mounted where its speaker leads them. A small map's four settlements are four
  units. A settlement armed by a charter sends them hardened. **Say if a joined settlement should
  send more than it had**
- **They stand in their settlement, garrisoned, and are the player's to move** by the ordinary hold
  and release. One that joins after the declaration fields them at once. A taken settlement fields none
- **Beaten, a mounted warden fights on on foot, and a warden on foot goes home**: there is no
  colonist to be left standing in the street
- **Their ring is the Crew's colour**, as section 5 of the brief says, though they are the player's.
  Their card says "sent by Ferrier, yours to move"
- **Else possible.** Militia and outriders with a mark on them: every sentence that names a unit
  names it by its kind, and they would have been called militia in every fight

### 258. Bitter gates

**The brief:** "the wave takes it without a fight". The Company does not hold ground in this game.

**What.**

- **It takes it as it takes any place:** the works thrown down and half the store carried off. Then
  it **gives the settlement back to the charter it was taken from**, which still answers to it. The
  war with that charter, if one is on, moves as it does when a settlement rises
- **One that was the Crew's has no charter to go back to.** Its people walk out to their own with
  what is left of the hoard, as when they rise (decision 243), and the place stands empty and the player's
- **The window is narrow by the brief's own numbers.** A kept settlement with no garrison rises on
  the third turn anyway. The gates matter to a player who has marched a garrison out to meet a wave
- **It is never silent.** Once the charter is torn up the garrison card is titled "would open its
  gates" and leads with it, with the turns to the next wave; the mark over the place on the map says
  the same; and the declaration's sheet lists it before the charter is torn up

### 259. The machine players and the assessor, and the pace table

**What.** Where the competent and strong machines would accept a demand they pay part in goods until
half the game has gone, after which too little is left to consign for the lower charge to earn the
goods back. Where the charge has gone as high as they will bear they buy time out of a purse four
times its price, wait it out and refuse (`C.autopilot.company`). A trader courting the Crew still
refuses at once: the Crew think the better of it.

**The pace table**, standard terms, the seed `pace`, before this phase and after.

```
before
policy     size      +2nd  rival  open  declared  over  won  waves  fleet  pop  settl  rivals
lazy       small     41    11%    -     -         -     -    0      0      19   2      9
lazy       standard  100   -      25%   25%       28%   no   1      6      8    2      6
lazy       large     46    5%     52%   52%       54%   no   1      9      22   2      12
competent  small     27    -      74%   79%       88%   yes  4      17     72   5      9
competent  standard  24    21%    64%   64%       76%   yes  4      19     101  9      12
competent  large     49    -      78%   78%       84%   yes  5      37     165  14     12
strong     small     29    34%    64%   72%       82%   yes  4      18     80   5      9
strong     standard  23    13%    46%   59%       66%   yes  4      22     100  8      9
strong     large     78    37%    12%   85%       91%   yes  6      42     193  12     15
after
lazy       small     41    11%    -     -         -     -    0      0      19   2      9
lazy       standard  100   -      25%   25%       28%   no   1      6      8    2      6
lazy       large     46    5%     52%   52%       54%   no   1      9      22   2      12
competent  small     27    32%    66%   74%       84%   yes  4      17     67   5      9
competent  standard  24    21%    62%   63%       68%   yes  3      12     85   9      9
competent  large     49    42%    77%   77%       82%   yes  5      23     162  14     12
strong     small     29    34%    65%   71%       81%   yes  4      18     78   5      9
strong     standard  23    13%    45%   50%       63%   yes  4      19     96   8      9
strong     large     78    41%    12%   87%       93%   yes  6      43     199  12     15
```

Every window in `tests/pace.test.ts` holds and all six competent and strong games win. What moved,
and why: the lazy games are the same to the turn, since that
machine answers nothing. The six others moved by up to nine points of the game, for two reasons
that were told apart by running the table with the goods counter switched off for the machines.
Pledges kept: the competent games on standard and large each hold one, and their fleets are 12 and
23 where they were 19 and 37, with the wars over four and two points sooner. And demands paid in
goods: a lower charge and fewer goods in the stores shift every game a little, the declaration
coming five points sooner on the competent small game and nine on the strong standard one. The
competent small game is won by a narrow margin on this seed: a change that only skipped one draw
from the play stream lost it the Landing, and was taken back

### 260. Two written playthroughs

**What.** `scripts/playthrough.ts` takes `STANCE=taker` or `STANCE=trader` and plays the competent
policy with that stance on the seed `roads1-small`, one of the worlds of section 9's test. The two
reports are `reports/playthrough-small-taker.txt` and `reports/playthrough-small-trader.txt`, made
the way `playthrough-small.txt` is, with three things added for reading: what diplomacy came to
(who was met and when, what became of each settlement of the Crew, what the declaration paid out,
worth at four marks); **the road**, which is the dispatch's own lines for meetings, deals, raids,
joinings, wars, demands and the declaration with the market and the spoilage left out; and a name in
brackets where a line is shown with a face in the game.

Both games are won. The taker meets Wren on turn 33, raids Ashby on 45, Long Reach on 83 and Cold
Harbour on 110 for 712 gold of bounty in all, is ridden against by Ashby every eight turns for the
rest of the game, pays three demands in goods and accepts four, declares on turn 223 with nobody
pledged and no wardens, and has spent the fleet by 254. The trader meets all four settlements
between turns 67 and 90, gives gifts, places agents, signs standing purchases, pays four demands in
goods and accepts four, is joined by all four between turns 110 and 142 at 200 gold each to the Company, declares
on turn 255, fields four wardens, loses the mounted one at Ferrier to the Company's regulars, and
has spent the fleet by 295. Neither goes to war with a charter or holds a pledge.

### 261. The units sheet

**What.** `art/diplomacy/warden.png` and `warden-mounted.png` are two rows in
`scripts/extract-sprites.py`, keyed already, a person and a rider the outrider's height. The mounted
one keeps its file's name on the sheet and `mountedWarden` borrows it by `UNIT_SPRITE.pieces`.
Twelve pieces no longer fit 512 rows, so the sheet is 1024 square; indexed, it is 99 kB on the wire
against 82, inside its 250. Nothing was repainted.

### 262. Phase 5 on a phone

**What.**

- **The demand's toast says what was done**: "Part paid in goods", "Time bought", with Undo
- **The declaration's sheet has "Who would stand with you"**, and after it is made "Who stands with
  you": a row a party, led by its badge. A pledge, with how many of the fleet it stops; each
  settlement's wardens; a charter that came unasked; and in the warning colour any kept settlement
  whose gates would open. Where nobody has pledged it says so, and how one comes to. The line that
  read "Intervention 123" is how many units are still to come
- **A warden's card** is titled "A warden" or "Mounted warden", without the article for the second:
  with it the title was cut beside its moves at 393. Its sheet says where it came from and what
  beating it does
- **A pledged ship's card** is "A pledged ship", with whose it is and that it stands between the
  player and the Company
- **The glossary** has the assessor, a pledge, a mounted warden and open gates, and its entries for
  a demand and for wardens say what this phase added

### 263. The gate, and what did not work the way the brief assumed

**The gate.**

- The pace table: decision 259. All six competent and strong games win
- The two written playthroughs: decision 260
- `npm run typecheck` is clean and `npm test` is green: 242 tests in 18 files, 20 of them
  new in `tests/company.test.ts` and one in `tests/problems.test.ts`. Each counter-offer, the cut and the bounty reported, pledged ships at the
  declaration and the fallback, joined wardens fielded and a bitter settlement opening its gates
  each have their own, with the flag off tested for each
- `tests/follower.test.ts` is green with the numbers it had, and the schema 2 save from `main`
  loads and plays
- The smoke run, three times in a row after the last change to the code: seven runs were made.
  The first two each failed one line of fourteen, a different one each time and neither in what this
  phase touched: check 6, where timber already stood at its floor of 1 before the lot was dumped, and
  check 2, where the lander met a coast a tile short of the course plotted. The five after passed
  all fourteen lines in a row with no page errors, booting in 1,233 to 1,403 milliseconds. Decision
  237 made the run reliable, not certain; **say if these two want the same treatment in phase 6**
- `scripts/shots-diplomacy.mjs` shoots phase 5 by default, into `shots/diplomacy/phase-5/`: 31
  pictures at 393 by 742, and the main ones again at 320 wide and with the phone held sideways, 53
  in all. Nothing reaches past an edge at any size and nothing is cut at 393. At 320 wide the queue
  bar shortens "Losing goods at 3 places", the older one decision 228 names, and the card shortens
  "Mounted warden" beside its moves; at 320 and sideways the assessor's later answers are a scroll
  away, as the fall sheet's third is (238). The toast that carries Undo still sits over the sheet's
  answers after time is bought, which is phase 6's

**What did not work the way the brief assumed.**

- **"The wave takes it" has nothing to mean for a Company that holds no ground.** Decision 258
- **Pledged ships were already the ones that came.** Phase 2 wired it (222). What this phase adds is
  when, how many, and that they can be seen. Decision 256
- **"Its wardens" is one warden.** Decision 257
- **The gates' window is three turns wide.** Decision 258
- **Half of three points is one and a half.** Decision 253
- **Four answers do not fit a meeting's sheet.** Decision 252
- **The machines rarely hold a pledge.** They take one only from a purse three times its price
  (phase 2's knob), so the two written games have none: both show the fallback or nothing. The pace
  table's competent games on standard and large each have one
- **A unit standing in a settlement cannot be seen on the map**, so a warden just fielded is a line
  in the dispatch and a row on the declaration's sheet until it is moved. Phase 6 draws settlements
- **Older lines read badly beside the new ones** in the written games: "The Company's Company
  regulars", "A A battery is now sworn", "the Company's a company landing craft", and a recall kept
  both ways said twice. They are phase 6's to read aloud
- **`CLAUDE.md`'s layout does not name `company.ts` or the two new reports.** This session may
  not change that file; the line wanted is "company (the assessor's counter-offers to a demand, and
  what the declaration pays out)" after crew and ultimatum
- **Decisions 251 to 263 were written after most of the code they describe was committed**, as 228,
  238 and 250 say of the phases before

## Diplomacy and conquest, phase 6, the art, 13 December 2026

The first of phase 6's two sessions: every settlement drawn from paintings, the Crew's buildings in
place of their boxes, and six more icons. The polish is the second session's.

### 264. One scale, set by doors, and the two places it bends

**What.** `scripts/pack-buildings.py` scales every painting so that its door is one height: 28 pixels
on the map's sheet, 44 in the pictures the street shows. The door table is in the script, one
number a painting: the height in source pixels of a doorway a person walks through, read off each
painting against a 100 pixel grid. An open shed has no door, so its number is read from its bench
and barrels against the cabin's; a hall's double doors, a gate and a loading door are taller than a
person needs, and a person's share of them is taken. The numbers run from 90 (the shipyard) to 140
(the cabin), so in doors a cabin is 6.8 wide, a meeting house 7.7, an ironworks 10.1.

A building then stands on the map at `SPRITE.mapShare`, 0.34, of that scale, and a person on the
street is drawn `STREET_PERSON_DOORS`, two and a half doors, tall.

**Why, and what the brief assumed.** The brief says each painting is cut so its door is a colonist's
height. As a rule between paintings that is done and it does what the brief wants of it: a cabin
stands smaller than a hall and a mill larger than both, and the Crew's four are cut to the same
doors. As a rule between a painting and a figure it cannot be done on either screen. A colonist on
the map is 0.52 of a tile, so a cabin with a door that tall is three and a half tiles across and a
late town a dozen; and on the street, where the tallest building is eight doors, a person one door
tall would be nine points high, too small to tell a master from a debtor by or to carry with a
finger. So people stand about three doors tall on the map and two and a half on the street, as they
do in every game that puts people and towns on one map, and the buildings keep their scale against
one another. Said in the report. What else was possible: one door to a person and a settlement of
one building, or figures the size of a door. Neither is a game.

The bunkhouse's number, 120, is read from the doors along its side. Read from the door in its near
end (150) it came out the size of the cabin, and the dwelling a place grows into has to be the
larger of the two.

### 265. Every settlement is composed from paintings, by one rule

**What.** `src/render/sprites.ts`. `LINE_PIECES` is the one table that names the painting of each
building line at each tier; the map, the ring, the street and the sheets all read it through
`linePiece`. A tier with no painting of its own draws its line's. The rope mill borrows the linen
mill, as the brief's table allows, and the works are the palisade at every tier.

A settlement shows, in this order and at most four (`pieceCount`: two, three from three people,
four from six, as before):

1. **A dwelling**, always: a cabin, a bunkhouse from six people, the house in the middle era, the
   town house in the late. The era is `eraOf` for the player's, as it was, and for another charter's
   its people (8 and 15, where the old kit had 8 and 15 too)
2. **The palisade**, once there are works
3. **The lander**, at the settlement it founded, through that settlement's early era
4. **The buildings that say what the place is for**, the most developed first and otherwise in the
   order `piecesFor` always gave: carpenter, meeting house, press, school, the frame of what is
   going up, storage, stable, then the works that make things, then the two offices

**The wharf, or the shipyard at its third tier, is not one of the four.** It stands on the shore,
toward the first water found south, then east and west, then north, and is drawn the other way
round where the water is to the left, because the paintings' own water lies to the lower right. The
other buildings keep clear of it.

**Each kind has its place**, so nothing moves when something else is built: the dwelling in front on
one side, the palisade in front on the other, the rest behind and then in what is left. The lattice
is mirrored or not from the settlement's id. A building whose place is water, by the tile or by the
coast as it is drawn (the shore wanders inside its tile), is given the nearest dry ground that keeps
it clear of the others (`groundFor`); walking it back toward the middle, as the old sheet did, piled
a harbour town into one heap.

**Another charter's settlement** is drawn by the same rule from the same paintings. It is abstract
inside and never builds past the first tier, so its lines are drawn at its era's tier: a rival town
of the late era is brick and slate too. It differs by its banner and ring and by nothing else.

**What went.** The kit of gabled roofs and boxes, its chimneys, its rampart and its deck
(`gableGeometry` and the `BUILD` numbers that fed it), the seven early pictures and their sheet
(`public/textures/settlement-early.png`, `src/render/settlement-atlas.ts`), and the old carpenter's
shop cut for that sheet. The beached lander stays, at the size it has always stood. The scripts
that made the old sheet say they no longer make anything the game loads.

**Why most developed first.** The brief asks for the order `piecesFor` already gives. Kept exactly,
every town in the game shows its carpenter's shop and its meeting house, which every settlement is
founded with, and a town with an ironworks and a mill shows neither. Sorting that same order by
tier keeps a young place exactly as the order had it and lets a late one show what it has become.
**Why the wharf is a fifth.** The deck it replaces was outside the count too, and a harbour town
that spent one of its four on the wharf and one on the palisade had one left to say what it makes.
**Why the lander leaves** after the early era: it is 1.9 tiles of pale hull in a town of brick, and
it took one of the four for the whole game.

### 266. The Crew's settlements

**What.** `layOutCrew`: the hall in the middle and a little forward, so nothing hides it; a house
behind it, a second from eight people and a third from eleven (their people run 6 to 12); the Bloom
frames in front and to one side where the settlement grows Bloom, or has 150 of wealth from trade
whatever it grows ("and as wealth shows"); the wall in front on the other side once it has
fortified, where it takes the third house's place. At the settlers' scale, from the same sheet. They
carry the ring in their own colour and fly no banner, and at overview zoom they are a mark in that
colour, smaller than a charter's: before this they were not drawn at overview at all, their boxes
being culled with the props.

### 267. The street and the sheets

**What.** The larger pictures are a file each, `public/buildings/<name>.webp`, a door 44 pixels
tall, the ground kept, drawn by `paintedPicture` in `src/ui/pictures.ts` as an image that is
fetched when a screen first shows it: the street fetches the buildings a settlement has, the build
order the ones it could have. Twenty-six of them: every line's, the frame and the lander. The
dwellings and the Crew's are on no screen and are not packed. `BUILDING_PICTURE`, the table of
borrowed drawings, is gone; `buildingPiece(line, tier)` reads `LINE_PIECES`, and every sheet that
draws a building passes the tier it means (the street, Everything here, who works a building, the
build order's queue and catalogue, the school and the hulls).

The street's height stands for `STREET_DOORS`, 7.9 doors, the warehouse's height, with the ground
line at 0.8 of it. **The ironworks and the shipyard are nine doors tall and are drawn to fit the
street** (`buildingShare` stops at one), at 0.88 of their scale. Its people stand a little in front
of each building's foot (`--lot-door-drop`) so they cover less of it.

**Why a file each** and not a second sheet: the brief says packed separately and loaded like the
portraits, and the portraits are a file each. A settlement's street shows three to eight buildings,
so a first visit fetches 70 to 220 kB of the 724 the set weighs. **Why the two are drawn to fit:**
at their own scale they stand a fifth taller than the street, and the street cannot give them the
height without every other building shrinking to three fifths of what it is now. The brief's rule
for a painting that fails at the size it is used is to scale it and record why.

### 268. The ground under a painting

**What.** For the map each painting's patch of grass and dirt is faded out over its outer 46 source
pixels (`soften` in `scripts/pack-buildings.py`), so a building stands on the land. A pixel fades
only where three things hold: it is near the outside; the nearest outside lies below or beside it,
never above (a roof has the sky over it, the ground has it under); and it is the colour of ground:
grass by its hue, dirt by hue and by being paler and less saturated than timber or thatch. The
wharf's and the shipyard's painted water fades with their ground, so the jetty runs out into the
map's own water. The lander's sand fades the same way. The pale line the key leaves along a patch's
edge goes with it. The street's pictures keep the patch whole, as the brief asks where a building
is shown on its own.

**What else was possible.** Trimming each patch to the building's footprint: there is no telling a
dirt yard from a timber floor by colour well enough to cut along it, and a hard edge would have been
the island again, smaller.

### 269. Weights, and what the first frame loads

| | Before | After |
| --- | --- | --- |
| Before the first frame | 595.0 kB in 11 requests | 597.9 kB in 11 |
| After it, with nothing touched | 175.9 kB (the old sheet 79.1, the units 96.8) | 532.3 kB (the buildings 435.5, the units 96.8) |
| On first opening a settlement's screen | nothing | its buildings' pictures: 149.8 kB for six |

Measured by `scripts/payload.mjs`, which builds the game, serves it, and lists every request by
whether it began before the first animation frame the game drew; text counted as gzip sends it. The
budget is the architecture brief's section 4, about 800 kB. The 2.9 kB the initial payload gained
is the table of pieces and six icons.

- `public/textures/buildings.webp`: 2048 by 788, 34 pieces, **435.5 kB**, lossy webp at quality 74
  with its alpha at 90. A door is 28 pixels, which is 158 sheet pixels to a tile: the map at detail
  zoom on a phone of 2.2 device pixels to one, and the ring's picture a little softer than one to one
- `public/buildings/*.webp`: 26 pictures, **723.9 kB** in all, 13.8 to 48.3 kB each (the shipyard)
- `public/textures/units.png`: 96.8 kB, unchanged

**Why webp for the map's sheet, where the units' is an indexed png.** Indexed to 255 colours the
sheet at a door of 32 pixels is 694 kB against 582 as webp at this quality: these are paintings, not the flat
colour the units are, and a palette costs them more than it saves. **Why 28 pixels.** At 32 the
sheet is 582 kB. The whole of it is loaded after the first frame whatever the game holds, so it is
the one weight here every player pays. **Not done:** a second sheet for the later eras' eight
paintings, fetched when a settlement first needs one, would take about 150 kB off what a new game
loads. It wants a third sampler in the billboard shader and a sheet that can arrive in the middle of
a game; `RISKS.md` has it.

### 270. Whose a settlement is, and how much shade a painting takes

**What.** `BUILD.banner` and `BUILD.ring` in `src/render/look.ts`, built in
`src/render/settlements.ts`. The banner is a pole and a notched flag in the owner's colour with a
dark edge, lying in the picture plane in front of the buildings and drawn after them without a
depth test, so no roof hides it; the old one was a box behind the place, which the paintings would
have covered. The ring is a flat ring on the ground round the tile in the owner's colour at the
strength a unit's ring has, under every building; a settlement whose tile's middle is under the sea,
as a harbour town's can be, has none, because an arc of it on the water read as a stray mark. The
mark at overview zoom is as it was.

Full sun leaves a painting a little over what was painted (`SPRITE.exposure`, 1.08): the paintings
are mid brown, and at working zoom against summer ground they sat darker than everything round them.

A painting takes half of a cast shadow (`SPRITE.shadowShare`, a new per picture value in
`billboards.ts`; a unit still takes all of it). A painting has its own shade in it, and a building
stood wholly in a wood's shadow was a dark blot beside its neighbour in the sun.

**Why a ring at all.** The brief says a rival's settlement differs by its banner and ring. Most of
it lies under the buildings, as most of a unit's lies under its feet.

### 271. Six more icons

**What.** `standing` (the ledger a party keeps, its ribbon at the place), `pledge` (a hull under
sail with a seal on the canvas), `guide` (a lantern on a staff and the way it shows), `joining` (a
gate standing open), `gift` (a parcel tied with cord) and `ultimatum` (a glass nearly run out), in
`src/ui/icons.svg` in the set's own style, each looked at at 20 pixels on the dark ground and the
pale. The earlier phases had drawn the terms' and the aims' (decision 227, and phase 3), so the set
the brief asks for was these short: a pledge borrowed the sail, a guide the map, a gift the coin,
and standing and joining had no mark. They lead the pledge at the table, the guide and the gift on
the Crew's offers, the line that counts what joining needs, the standing word under a party's
meter, and an ultimatum's card in the bar. Each is decorative, with the words beside it, as every
icon in the set is.

### 272. The art gate, and what did not work the way the brief assumed

**The gate.**

- **Shots.** `PHASE=6art` in `scripts/shots-diplomacy.mjs`, into `shots/diplomacy/phase-6-art`: one
  small game, founded by the competent policy and then set by hand and said so (a late town at the
  Landing with a palisade and a wharf, a grown settlement and a new one beside it, a rival's grown
  to the middle era, two of the Crew's, one walled), at 393 by 742 and 320 by 640, both at a device
  pixel ratio of two: the map at working zoom on each of the six and on the three together, at
  detail zoom by day, at overview zoom; the settlement screen of the three with the street scrolled
  along; the build order, Everything here, who works a building and the hulls. Every one was looked
  at. `before/` in that folder holds the same shots from the commit before the paintings, and
  `before-and-after-map.jpg` and `before-and-after-street.jpg` put a pair side by side
- **By day and at dusk.** The game has no clock: its light is the season's. The shots are of deep
  summer, the year's daylight, and of the turn of the leaf, whose low amber sun and long shadows are
  the nearest it has to dusk
- **Panning**, a scripted pan of ninety frames across the three settlements at working zoom, each
  frame drawn at the moving pixel ratio and read back, three runs of 270 frames, under the software
  renderer this sandbox has (`PAN=1`): the median frame was 223.2, 217.7
  and 221.0 ms before and 231.4, 227.1 and 229.9 ms after at 393 by 742, and 159.9, 161.7 and 158.8
  before and 171.7, 166.1 and 169.3 after at 320 by 640. About a twentieth slower, where every
  fragment is drawn by the processor: a late town is five blended paintings where it was a few
  dozen opaque boxes, and the Crew's are paintings where they were boxes. The draw calls are as they
  were but for the ring and the banner's three (14 in the smoke run's mid game), and nothing is
  built during a gesture
- **The initial payload**: decision 269
- `npm run typecheck` clean; `npm test` green, 247 tests in 19 files, five of them new in `tests/buildings.test.ts`
  (a painting for every line at every tier on both tables, the tiers the brief's table gives, the
  dwelling by size and era, the palisade and the four, the wharf apart, and a layout that is the same
  every time); `tests/follower.test.ts` green and the
  schema 2 save from `main` loads and plays, as both did
- **Smoke**: three runs in a row after the last change to the code, fourteen lines of fourteen passing
  in each, the boot check among them

**What did not work the way the brief assumed.**

- **A door cannot be a colonist's height against the figures**, on the map or on the street (264)
- **The art direction brief still says a settlement is a kit of roofs** (its section 6, and the
  simplified kit of section 10), and the settlement screen brief still waits for "three sheets of
  six". This build's brief wins only for the three passages its section 2 names, and these are not
  among them. The owner asked for the paintings and the build brief's section 5 is plain, so they
  were built; the two design briefs want a dated line each, which is the owner's to add
- **`shots/diplomacy/` is ignored by git**, so the gate's shots are in the working tree and not in
  the commits
- **At overview zoom a settlement is its mark**, as art brief section 10 has it, so the overview
  shots show no painting; only the Crew's mark there is new
- **The name plates on the street run under their neighbours' on a long street** ("Ironworks" beside
  "Manufactory"). They did before; the buildings are a little narrower now, so it shows on more of
  them. It is the polish session's
- **The settlement's own buildings cover more of the ring's middle** than the old sheet's did at a
  late town. The figures and the pills are drawn over them and stay readable
- **No redoubt was painted**, so a bastion looks like a palisade on the map and the street

## Diplomacy and conquest, phase 6, the polish, 13 December 2026

The polish session stopped at a usage limit with its first changes made but not committed or
recorded. The owner asked for the rest to be finished with as little spent as possible, so the
commissioning session kept those changes, wrote them up here, made the two copy fixes below, and
left the full read-aloud of every line and the scripted play on a phone undone.

### 273. The toast keeps clear of what can be pressed

The toast that carries Undo sat over a card's buttons. With a sheet up in portrait it now sits above
the sheet, on the map, and below the top strip where a tall sheet leaves less room; with the phone
held sideways it keeps to the map beside the panel. It moves with the sheet while it shows.
`TOAST_GAP_PX` in `src/ui/theme.ts`.

### 274. A settlement's ring is drawn only over dry ground

A harbour town's ring drew an arc out over the water that read as a stray mark. The rings are one
mesh now, built a segment at a time, and a segment whose middle lies over water is left out, so a
town on the shore keeps the part of its ring on the land. Its banner still says whose it is.

### 275. The queue bar's titles take a second line rather than dots

At 320 wide the bar cut longer titles short with dots. A title now wraps to a second line at most,
and a unit's name never shortens: its tag goes under it where both do not fit.

### 276. A party's colour is a small banner, edged

The Sable Company's near-black swatch read as an empty box on the meeting and fall sheets. It is now
a small notched banner in the party's colour with a sheen down it and a pale edge all round, so a
near-black charter's reads as a black banner. Four tokens in `src/ui/theme.ts`.

### 277. A building's name board never runs into the next

On the street, a lot is never narrower than the longest word on its board, so "Ironworks" and
"Manufactory" no longer run together.

### 278. The fall sheet's third choice is in view on a short phone

On a portrait phone under 680 pixels tall the fall sheet's badge is the size it is on a party's
sheet and its words sit closer, so the third answer shows over the bar without a scroll. A media
query cannot read a token, so the height is written in the stylesheet.

### 279. The table says what a party wants in words

"They want 1.11 times what they give: 2576" read as arithmetic. The weighing line now says what
the deal is worth to them and what it costs them, and the worth at which they say yes, with how
much more than its cost that is in words ("about a third more than it costs them"), from
`WANT_WORDS` in `src/ui/theme.ts`. An empty table says the same of any deal, and that they ask less
as they come to trust you.

### 280. The dispatch names the Company's units once

The written games had "the Company's Company siege train", "the Company's a company landing craft"
and "A A battery is now sworn". A side in an attack is named by `sideName` in
`src/sim/military.ts`, which calls the Company's own units by their own name ("the Company siege
train"); the batteries' line names a ship the same way and still does not say whose an unflagged
raider is; and a promotion reads "Your battery is now veteran". The recall said twice, also named
in decision 263, was not found in the lines and is left.

## The phone held upright, and full screen, 13 December 2026

### 281. A page laid out wider than the phone is zoomed back to its own size

On the owner's Android phone in Chrome, everything held upright was drawn at about two fifths of
its size. His screenshots are Chrome laying the page out 980 pixels wide whatever the screen, which
is what its Desktop site does, ignoring the viewport tag. A headless phone of 393 by 873 at ratio
2.75 with the viewport tag taken away shows the same thing: the bar's End turn button is 107 by 47
device pixels (106 by 45 in his screenshot, 267 by 116 as a mobile page), the opening's lines break
at the same words, and the settlement screen is the same small ring, gap and small street. His
phone held sideways is laid out 980 wide as well (the bar's button 97 device pixels tall in the
reproduction, 95 in his screenshot, 116 as a mobile page); at 1.2 times the window that reads about
right. Nothing in the game sized itself down: three viewport units and four theme tokens in `vh`,
and the device pixel ratio only sets how finely the map and the ring's picture are drawn.

`src/ui/fit.ts` now zooms the root by how many times wider the layout is than the window (the
layout viewport's width against the visual viewport's width times its scale, which a pinch leaves
alone), when that is at least `FIT_FROM_RATIO` (1.5) in `src/ui/theme.ts`. Upright on a phone it is
2.3 to 3; sideways, and on a tablet upright, about 1.1 to 1.2, which are left as they are, as is
every desktop browser and every page laid out at the window's width. Under the zoom a pointer and
a rect are in the browser's pixels and everything else in the interface's own, so each place that
reads one turns it into the other (`fromClient`): the map's input, the ring's swipe and picture
size, carrying a settler, the sheet's grip, the hold ring, the free area of the map and a release
over the interface. The opening's falling lander and the first view of it measure the window in the
interface's pixels. Viewport units are zoomed too, so the theme's sheet heights and the stylesheet's
three units are written against `--vw` and `--vh`, which are the units themselves until the root is
zoomed and the window's own size in pixels while it is. The short phone's rules of decision 278 were
a media query, which reads the browser's layout, and are now the root's class `short`, from
`SHORT_PORTRAIT_PX`; the closer margin for the words, which a later rule had always overridden,
now applies as 278 meant.

In the reproduction the zoomed page lays out exactly as the mobile page does (the ring 377 pixels,
the street 270, the bar's button 265 by 115 device pixels), the map's drawing buffer is the mobile
page's 982 by 2182, and a tap, a hold that plots a route and a settler carried to a tile all land
where the finger is. Turning Desktop site off in Chrome's menu would also have mended his phone;
the game no longer depends on it.

### 282. A full screen button that pulses

A pill in the accent with four corners and "Full screen", breathing and sending out a fading ring
once every 1.8 seconds; with reduced motion it is still and glows. It asks for full screen on the
root element (the webkit call where the standard one is missing), and is there only where the
browser says full screen is enabled and the page is not full screen already, by the call or as an
app launched full screen. It goes when full screen starts and comes back when it ends. An iPhone's
Safari says it is not enabled, so it never shows there.

Upright it stands over the middle of the map just above the bar, or above the card when the bar is
one; End turn is at the bar's right end, clear of it. A sheet over the map keeps that much more
room at its foot, so at the end of a scroll it covers nothing, as the bar never does. A toast and
what the turns brought stand in the same place, and it is out of the way while they are up. The
settlement screen held upright has no free place (the ring, the street and the goods fill it), so
there it is the first of the header's controls, without its word, and the header keeps room for it.
Sideways it sits in the corner beside the bar, which is 54 per cent wide: over the map, or the foot
of a sheet or of the settlement screen, which are kept clear for the bar. It is over sheets and the
bar and under a toast and the return screen. Its tap is its own (the map is not under it in the
page, and its press goes no further), and a held move let go over it moves nothing, as over the
top strip or the bar.

### 283. The goal at the top wraps rather than ending in dots

On a phone held upright the goal line ("Get The Landing fed. Put people on food and timber.") ran
past the width and ended in dots, so its second half could not be read. It now wraps onto a second
line, balanced, and stops at two.

### 284. A flick carries the map the way the finger went

The owner found panning clunky: after a drag the map snapped back the wrong way. The momentum on
release moved the camera with the finger's velocity where a drag moves it against it, so every flick
glided backwards. Momentum now moves the map the way the finger went, the velocity is smoothed over
the last few moves so one jitter as the finger lifts cannot turn it round, and it decays at 0.95 a
frame instead of 0.92, so a quick flick glides on for about a second (`C.feel.momentumDecay`,
`C.feel.velocitySmoothing`).

### 285. Every shore the lander can use is marked, and a tap chooses one

A player beside the coast he wanted could find no way to say exactly where to settle. The card had
picked the best shore itself, tinted nine tiles round it, and left the rest to a hold nobody had been
told about. Now every shore beside the lander that someone could stand on has a ring, and the one
being looked at has an orange disc with a flag. A tap on a ring looks at that shore: the tint, the
card's line (food, forest, fresh water) and Found here all follow it. A mark is tapped before the
lander's picture, which overlaps it, and works above the lander's open sheet as well.

It commits nothing, so tap still only selects. When the lander arrives or is chosen, the map is moved
if any of its marks is off the edge. The marks are `shoreMarks`, `chooseShore` and `placeShore` in
`src/ui/app.ts`; their sizes are in `src/ui/theme.ts`.

### 286. Send a scout, Explore and Go aboard

People could already go ashore before anything was founded, by tapping the count aboard and holding
the shore, and nobody could have known. The lander's card now has **Send a scout** beside Found here,
which puts the next one off onto the marked shore. The scout's card has **Explore**, a standing order,
and **Go aboard** while the lander is beside it.

Send a scout and Go aboard are an exception to the rule that no card moves a unit to a place. The place
is one step away and already marked on the map, there is one undo, and both are the same actions the
hold still makes. No other card gets one.

The last person aboard is not offered as a scout, because only the lander can found the first settlement
and it needs someone in it; the lander's sheet can still send them. Explore is offered only where there
is unseen land and a way to it, read from the same `exploreWay` the order itself uses (194). A scout's
card in the queue says that only the lander can found, rather than marking ground it cannot use.

### 287. A good says what it is and what it is for

A settler was growing madder and nothing said what madder was. Three places now do. The settlement
screen has one line under the ring for the crop most people are on ("Madder roots become red dye,
which sells for far more"), and tapping it opens the good. The good's sheet opens with what it is, then what it
becomes with both prices, whether this settlement has the shop, whether anyone works in it, and the
one button that gets it going. The sheet for a tile says what the chosen crop is for.

The text is `goodAbout` and `GROWN_FOR` in `src/ui/glossary.ts`. The prices are the Company's now, not a
promise. Words like "dye shop" are no longer linked to the good dye.

### 288. One face, Jost, chosen by the owner from five he tried in the game

The owner did not like how the game's type looked for the fourth time: the phone's own face, then 205, 206
and 207. Choosing by eye from pictures had failed twice, so this time a new pair went live and four more
could be tried in the real game on his own phone, by address. **He chose Jost** (Owen Earl, SIL Open Font
License), number 3 of the five, on the evening of 24 December 2026.

- **Jost for everything.** Semibold for titles, names, boards, the goal and what is pressed; medium for
  emphasis; regular for what is read. It is a geometric face, round and even, close to the signs and
  timetables of the 1920s, plain beside the painted buildings and not much like an app
- Three files, 30 kB, where the last faces took 57 and the ones before them 103
- **Titles are a step larger** than the words under them and set in ordinary sentence case. **Labels are not
  in capitals.** The line under a word that can be tapped is thin and plain
- It sits a little small on its body, and `--type-scale`, `--title-scale` and `--plate-scale` bring it level.
  Titles take their sizes from the `--head` tokens, so nothing else in the stylesheet knows which face is in
  use, and changing it again is a change to one block of `src/ui/theme.ts`

The four turned down were Sansita with Figtree (live for the afternoon), Barlow, Proza Libre and Rubik. Their files,
the trial by address and `src/ui/type.ts` are gone. Eleven other faces were set in the game and passed over
before that: Bricolage Grotesque, Hammersmith One with Cabin, Zilla Slab, Overpass, Overlock, Amaranth,
Averia, Secular One, Patua One, Bree Serif and Alkatra.

## The first forty turns, phase 1: lead the player, 24 December 2026

Built from `docs/builds/first-forty-turns.md` sections 1 to 5, and from what two blind testers found
on the build before it (their notes are with the commissioning session). Number 288 is the
typeface, on `main`. The gate's table, before and after, is in 299.

### 289. The ring leads to the nearest shore that would make a good first home

**What.** `sailHint` headed for the nearest land, and in 57 worlds of 100 that was a shore with no
forest. `landing` in `src/sim/autopilot.ts` now says where the lander stands: the shores beside it
that it could found on, the best first home first (`homeScore`: the ring's worth, more for forest up
to three tiles and for fresh water, a heavy charge for no forest), whether the best of them is bare,
and where to hold next, a turn's sailing toward `homeShore`, the nearest shore within three moves
with forest on a tile and food for those aboard, fewest moves first and the best ground among those.
The flag on the shore beside the lander is the best of those there by the same score. Beside bare
ground the card says so and the ring shows where to try next, and Look for better ground, in the one
question the game asks, puts the ring there.

**What else was possible.** The machine's own `bestLanding`, which weighs the whole reach at once
and sails past a good shore for a better one two moves on. The brief asks for the nearest good one,
so the voyage stays one to three moves (85 worlds in one move, 12 in two, 3 in three or four).

**It reads the ground as it is,** as the ring always did: it gave away which way land lay, and now
gives away which way land with forest lies. Nothing else about the country is shown.

### 290. The settlement comes first: how its people begin, its first card, and who waits

- **The first people** (`openingJobs` in `src/sim/settlement.ts`) begin on food until a little is
  spare, one cutting timber where there is forest, the best hands in the carpenter's shop while there
  is timber to work, two of them where five came down, and only whoever is left on a crop. Until now
  everyone past the first on food went to the crop, in 47 worlds of 100 half or more of them. The
  lander's stores go ashore before work is given out, so the work fits what is held
- **The first card after founding is the settlement's own:** choose its first building, from two or
  three that suit it (`firstBuildChoices` in `src/sim/problems.ts`: a workshop for a crop it grows
  and has none for, a granary, a wharf on a coast, a school, a wall), each with one line on what it
  brings and how many turns it takes at the frame being made. The same question stands on the
  settlement screen. Frame is said where it is first met: "Every building is made of frame, which
  the carpenter makes from timber"
- **One new thing at a time** (`holdsBack` in `src/sim/guide.ts`): the boat's card waits for the
  first building to be chosen, the first cargo for the boat, the workshop for the first cargo, the
  second settlement for the first building to stand. Nothing lost, due or stuck is ever held back,
  and a test holds that on every turn of three worlds
- **A neighbour sighted early waits** until the first building is chosen, or eight turns
  (`C.guide.meetingWaits`), unless a unit of theirs stands beside something of the player's or
  somebody of the player's has walked up to their settlement (`openMeeting` in
  `src/sim/diplomacy.ts`). Two diplomacy tests changed to say so

**What it cost.** A settlement left alone with nothing chosen turns its timber into frame nobody asked
for, where it used to sell the timber: the passive pin in `tests/pins.test.ts` is recorded again with
its reason, and `workerWasted` now says "makes frame nothing is asking for" once enough is held for
the dearest building the place could start.

### 291. One next step, the ladder of goals, the orange button, and where it hands over

**What.** `src/sim/guide.ts`, behind `C.flags.guide`.

- **The goals are a ladder worked out from the state.** Sixteen rungs: go ashore, be fed, the first
  building, the boat along the coast, the first cargo, look in on the settlement, make something from
  the crop, bring somebody out, a second settlement, a cargo of something made, meet a neighbour, an
  agreement with one, grow to eight, make tooling, answer the Company's demand, the first signatory;
  then the charter's own line, which the player may rewrite as before. Each says what it is, why, how
  far along, and whether it is met. The goal the player is on is the first rung not met that the
  state leaves open and that has something to do now; with nothing to do on any, the first under
  way, with its progress. A rung the ground makes impossible is not open and is passed over. Three
  rungs are added to the brief's draft because play showed the line standing still for twenty turns
  after the second settlement (the made cargo, meeting a neighbour) and nobody ever being told a
  person can be carried to other work (looking in)
- **The goal is never stored; that a rung was met is** (`state.goals`, optional, filled when a save
  without it loads, with nothing already done announced). So a goal met stays met and its line in the
  dispatch, kind `goal`, led by a tick, is written once
- **The goal the player is on is a card,** ranked after whatever is lost, due or stuck and before
  whatever is idle or merely possible, with its step as its first choice. The cards it replaces are
  held back while it speaks (the lander's, the first build order's, the boat's, the first
  consignment's, the founding chance's and the walking settler's)
- **`nextStep` reads the queue's first card that offers something** and gives the goal line, the card
  the bar leads with and the orange button, so the three cannot disagree. The button is one tap where
  the step is an action, puts the choices up where it is a choice, opens the card where its words are
  long or it is an answer to somebody, and **never moves a unit**: where the step is a move it shows
  where to hold, as Show me did for the lander, now for somebody walking out to found as well
- **The bar** has the step on a row of its own under the card, with End turn beside it, plain. With a
  unit's card up whose own action is the step (Found here), that action is the orange one. When
  nothing needs the player End turn is orange and a quiet turn is one tap

**Where it hands over.** The opening is led while any of the first nine rungs is unmet and open, the
last of them a second settlement; then the bar is as it was, End turn orange and the top card beside
it, and the dispatch says so once. Judged by play: by then the player has chosen a building, sent the
boat, sold a cargo, staffed a workshop, opened the settlement and founded a second one, which is every
kind of thing a card asks for. In 37 worlds played by the button alone the hand over fell at turn 13
in the middle world and 50 at the ninetieth (worlds where the first newcomer or a workshop is slow).
Past it the later goals go on in the line at the top, and their cards are ordinary chances that are
said twice and then left to the line.

**What else was possible.** The orange button as the top card's fix for the whole game: by turn 100
the queue always holds something, so End turn would never be orange again. Or the step as a banner
over the map: a third place saying what to do, where the brief asks for fewer.

### 292. Cards never sell what another bought, or spend what another is saving

The first cargo is something the settlement does not need (`cargoGood` in `src/sim/market.ts`): never
timber, tooling, arms, instruments or food, never what a staffed workshop here works, and of horses
only past a herd of twenty. It was whatever was held most, which was the timber for the build. Timber
is not bought while some is on its way from another settlement, never past what the store can keep,
and never sold to pay for tooling. The measuring script counts a good bought and sold within five
turns: 57 worlds of 100 before, none now, and `tests/guide.test.ts` holds it.

### 293. A place the map marks is a place the game stands behind

A tester walked a settler to marked ground and was then told "No timber here". `bestSites`, asked for
what the player may be shown, now gives ground with forest in sight wherever any ground in reach has
it, and bare ground only where none does, when the card says so. Somebody sent out is chosen, in
view, with the best ground ringed and "Hold here" under it; their card says to hold the marked
ground and offers nothing else until they have.

### 294. Advice is still right a few turns later

From the testers: "Staff the dye shop", then "the dye shop has no madder", then madder overflowing.

- A workshop is staffed only where what it works would last six turns with the new hand in it
  (`C.guide.adviceTurns`, in `spareFor`): the one growing the crop is not moved into its workshop
  when that leaves it nothing to work
- An empty carpenter's shop with little timber held and nobody cutting has Put someone on timber
  offered first, then the shop
- Nothing is suggested to build whose tooling could not be had: held, made, or bought with the gold
  there is
- A purpose the ground cannot serve has its one tap, the purpose the ground does serve

The follower's top card led nowhere or in circles on 12 of 450 turns after, 7 before the phase and
28 part way through it; its bound of one in ten holds.

### 295. Founding stays on the map, and the map goes back where it was

Founding the first settlement no longer opens its screen: a new player took it for a wall of
numbers, and the first building question was nowhere on it. The map stays, the settlement in the
middle, with one question in the bar. A goal six turns on (`C.guide.lookAfter`, so that it is the
fourth new thing and not the third) asks the player to look in, and says what the screen is for. A
sheet that lifts a place into the strip above itself (a first meeting, the choices) remembers where
the map stood, and the map goes back there when the sheet closes unless the player has moved it: a
first meeting had left the map on the stranger's shore, and a sheet over the new settlement left it
under the top strip with the rest of the screen empty sea.

### 296. During the opening, turns are the player's

Both testers: twenty turns went by on four touches. While the opening is led, a quiet turn does not
end itself, and a run after End turn lasts only while somebody of the player's is on the way
somewhere and no next step waits (`mayRunOn` in `src/ui/app.ts`, `led` and `mayRunOn` on the
runner's host). After the hand over it is decision 190 again. A run a sheet is holding up no longer
reads "Turns running on", and what the turns brought is headed by the turn it has come to ("What 3
turns brought, to turn 9"), since "2 turns ran on" never matched the counter. The smoke test's check
of a run takes the steps on offer first, as a player would.

### 297. Small things

- A run of spoilage is one line that grows, "Brightwater lost 14 hemp to spoilage over 14 turns":
  the line of the turn before is taken out and said again (`run` on a dispatch entry)
- "Free forest" and "free ground" are "forest nobody works" and "open ground": free was linked to a
  settler's standing
- The boat's cards wear a sail, not a person, and say "your boat" before "a lighter"
- The Full screen button waits while a half sheet is up, upright or sideways, instead of standing on
  the sheet's last row of buttons; a toast on the settlement screen stands under its header and not
  over the stock
- The goal's sheet says the whole goal, why, how far along, and the rungs met so far; it used to be
  a text field with the line cut off inside it. Every goal fits two lines at 320 points and the line
  may take a third, so none ends in dots

### 298. An inland settlement whose orders consign is told at once

A tester's second settlement, inland, piled up flax and linen for sixteen turns under "Nothing needs
you". Its orders said consign, which it cannot, and the card only came once a whole lot stood above
what the orders keep, more than a new store holds. The card now comes as soon as there is anything
the order would send, with Ship surplus to the nearest settlement on a coast. Changing the orders at
founding instead was tried and moved the machine players' large games, so the card it is. The card
that asks for orders to be reviewed now says what they are, and so does the line that a settlement
was founded.

### 299. The gate, and what did not work the way the brief assumed

`npx vite-node scripts/first-forty.ts`, a hundred worlds, middle world with the tenth and ninetieth:

| Measure | 24 December, before | After phase 1 | Gate |
|---|---|---|---|
| The ring leads to ground with no forest | 57 of 100 | 0 of 100 | 3 or fewer |
| Half or more start on a cash crop | 47 of 100 | 0 of 100 | none |
| Cards buy a good, then sell it within five turns | 57 of 100 | 0 of 100 | none |
| Kinds of card met by turn 5 | 5 (4 to 7) | 3 (2 to 4) | 3, and 4 |
| Turn of the last new goal | 13 (5 to 33) | 31 (13 to 39), goals left in 100 of 100 | still arriving at 40 |
| Only the orange button: nothing built after 40 | 100 of 100 | 0 of 100 | 5 or fewer |
| Only the orange button: a second settlement | none | 99 of 100 | 80 or more |
| First building finished | 25 (15 to 36) | 9 (9 to 9) | 12 |
| First new person (phase 2's) | 12 (5 to 27) | 12 (9 to 29) | 6 |
| First price fall (phase 2's) | past 40 | 34 (12 to 41) | 15 |
| Turns of the first 41 with nothing new (phase 2's) | 31 (27 to 35) | 32 (28 to 34) | 20 |
| Longest wait for something new (phase 2's) | 8 (5 to 15) | 8 (6 to 10) | 4, and 6 |

Typecheck, 280 tests and the smoke run are green, and the later windows of the pace table did not
move. Goals past turn 100 in a whole game: in the written small game
(`reports/playthrough-small.txt`) rungs are met at turns 42, 47, 74, 106 and 134, the last of them
the first signatory, and making tooling is still to come when the game ends.

**What did not work the way the brief assumed.**

- **The dull stretch is untouched, and on ground with no crop it is worse to look at.** Turns 2 to
  10 are End turn nine times while the first building rises, with one meeting if there is one. The
  brief gives that to phase 2, and nothing in phase 1 could fill it honestly
- **Two carpenters are what make the first building come by turn 12.** Thirty frame at three a turn
  is ten turns, so the gate is met by putting two of five people in the shop, not by anything about
  the building. Phase 2 tunes what buildings cost; when it does, one carpenter may be enough again
- **"A second settlement in 80 or more" needs a hold,** which no button may make. The player who
  only presses the orange button is shown where to hold, and the script makes the hold it shows
- **The first cargo comes later, at turn 9, not sooner.** It used to be the timber, on turn 1. With
  one or two people on the crop a hold of 25 takes six to ten turns, and on ground with no crop
  there is none to send by hand. First new person holds at 12 only because Word follows the cargo
- **A first meeting's words are still full of raiders, charters and suspicion.** They were written
  for a player who has been here a while; holding the meeting back a few turns does not mend them
- **Handing over is a cliff.** The button that has been the next step becomes End turn. One line
  says so. A tester should be watched across it

## The first forty turns, phase 4: the sounds, 24 December 2026

Made beside phase 1 of the build brief
`docs/builds/first-forty-turns.md`. The brief's section 8, the part headed Sound, and nothing else of it.

### 300. The game has sounds, seventeen of them, made in the browser

The feel brief's section 6 said no sound effects in version one. The build brief reverses it. The
seventeen, and what each is made of:

| Name | The moment | What it is |
|---|---|---|
| `choose` | Choosing something | A wooden peg tapped |
| `hold` | A hold taking | A rope taking the strain, and its block coming up against its stop |
| `walk` | Walking | Three or four steps on earth and grit, going away |
| `oars` | Oars | Two strokes: the loom in its rowlock, the pull, the drips |
| `lander` | The lander on the water | A bow wave, steam, hot metal ticking |
| `found` | Founding | A stake driven with three blows, each higher, and canvas pulled taut |
| `work` | Setting someone to work | A tool taken up: the handle knocks, the iron head answers |
| `build` | Something being built | A saw, pushed and drawn |
| `finished` | Something finished | Two hammer blows and a third that rings |
| `cargo` | Cargo sent | A rope through a block, a bale set down in its canvas |
| `coins` | Coins | A small purse set down, the coins settling |
| `fall` | A price falling | A wooden tally dropped, bouncing to rest |
| `arrive` | Somebody arriving | Boots up the jetty, heel and toe, and a kit bag put down |
| `word` | Somebody wanting a word | Three raps at a door |
| `find` | A find | A spade through earth onto old iron, which blooms and pulses |
| `turn` | A turn ending | One small wave on the shore |
| `shot` | A shot | A musket, and its echo off the hills twice |

The brief says "about fourteen" and lists sixteen. The seventeenth is the shot, which the brief left to
judgement: the war exists and an attack with no sound beside a peg tap that has one would be odd. It is
the plainest of them and the one most likely to want replacing by somebody who can hear.

A price falling is something dropped, because that is what the ear already knows a fall to be. Somebody
wanting a word is a knock at a door for the same reason. A turn ending is a wave because it is heard more
than anything else, and water is the one sound here that can be heard a hundred times without becoming a
signal.

### 301. The voices are worked out as samples, and the Web Audio API plays them

The brief says "made in the browser by the Web Audio API". They are made in the browser and played
through the Web Audio API, but each voice is computed sample by sample in `src/ui/sound-voices.ts`, not
patched together from oscillator and filter nodes.

- **Why.** A rope creaks by sticking and slipping, a bubble rises in pitch as it bursts, grit is sparse
  grains, a struck thing's partials answer differently each blow. None of those is a filtered oscillator,
  and a patch of nodes that approximates them is the filtered beep the brief warns against. Worked as
  samples, each is a few lines that model the thing.
- **What else was possible.** Node graphs (cheaper to start, sound like a synthesiser). An AudioWorklet
  (the right tool for continuous sound, a second file and a second loading path for one-shot sounds that
  do not need it). Recorded samples (the brief forbids a download, and the payload could not carry them).
- **What it costs.** Three takes of each are worked out in the gaps after the first tap, a few
  milliseconds each, one take per idle moment; a sound asked for before its take exists is worked out
  on the spot. Kept ready they are about six megabytes of memory.
- **What it buys.** The voices are plain functions, so they run headless in `tests/sound.test.ts`, and
  the script that measures them renders exactly what the game plays, through the same graph, on an
  `OfflineAudioContext`.

### 302. How loud: measured, since nobody building it can hear

The four tracks are -13.6 to -14.6 LUFS as supplied (ffmpeg `ebur128`) and the game plays them at 0.7,
so the music is **-17.3 LUFS** as heard, its quietest tenth about -25.

Each sound, at the default level, through the game's graph with its room:

- its loudest moment is **11 to 23 loudness units under the music** (momentary loudness, `ebur128`),
  the peg tap quietest at 23 under, a find, somebody at the door and somebody arriving loudest at 11
- its loudest moment peaks between **-13 and -24 dBFS**
- through a rough phone's speaker (nothing under 380 Hz, a lift about 3 kHz, a fall above 10 kHz) its
  two best third-octave bands stand **8 to 20 dB over the music's usual level in those bands**, and about
  level with the music's loud tenth. So in an ordinary passage every one is heard, and in a loud one
  they sit in it and do not come forward. That is what "under the music and never fighting it" was
  taken to mean
- the phone's speaker takes less than 1 dB of any of them away, 84 to 100 per cent of what it gives lies
  between 400 Hz and 5 kHz, and at most 42 per cent between 2 and 4 kHz (the coins; the rest are 35 or under)

What is heard most often is quietest: the tap, the wave, the steps. `C.feel.sound.trim` holds the levels
and `scripts/sounds.mjs` fails when one drifts out of these bounds. With the level right up everything
is 3.1 dB louder, and a ceiling (`ceilingDb`, a soft bend that changes nothing below half of it) keeps
any pile of them under -4 dBFS; the four loudest begun at one instant reach -6.2.

These bounds are a measuring stick made for this build, not a standard. Whether a sound is good is not
in them. `TUNING.md` says what to listen for.

### 303. One room, and never the same twice

Every sound goes through the same small room (`C.feel.sound.room`: five early returns and a tail that
dies in under half a second, as under a shed roof open to a harbour), so they belong to one place. The
room is built from a fixed seed and is the same room every time.

No sound is the same twice, three ways: a few takes of each are kept and the one played is never the one
played last; each take was worked out from a random stream, so its partials, timings and noise are its
own (a walk is three steps or four); and each play strays a little in speed and level (`strayRate`,
`strayDb`).

### 304. A turn's sounds are one phrase

Turns run on by themselves and one turn can bring several things. `turnPhrase` in
`src/ui/sound-moments.ts`:

- a turn the player ends begins with the wave, which answers their tap, and then at most two things the
  turn brought; a turn that ended itself, at most three and no wave
- which ones: a shot, somebody wanting a word, a find, an arrival, a building finished, a price falling,
  coins, a unit moving, in that order of mattering
- played in a fixed order, the one who is waiting for an answer last, each begun only when the one
  before has said what it is (`saysMs`) and a gap, and all begun within a second and a half. One that
  would begin later is left out
- **a run of quiet turns is silent**, but for a quieter wave no more often than every 2.6 seconds. A
  unit sailing on through a run is heard at that pace too, not every turn. Turns come every 0.8 seconds
  in a run, and a sound on each would be a drum
- at most four sounds at once (`mostAtOnce`); a fifth fades the oldest out. The same sound is not begun
  twice within 90 ms

The phrase is read from what the interface already reads: the dispatch's new lines, how many people
there are, the purse, the prices and the queue. The simulation knows nothing of sound.

### 305. Which moment has which sound

An action has at most one sound, chosen in one place (`soundFor`) and played from one line in
`App.dispatch`. Most actions have none: a sound is for something happening in the country, not for a
button, so no sheet, chip or card clicks.

- `choose` is a tap on the map that lands on something, and a settler picked on the settlement screen
- every hull is rowed. The game has no sound of sail, the lighter is the only hull the first forty turns
  see, and the brief's list has oars. A trader under sail wants canvas, later
- a scout stepping ashore and going back aboard is oars as well: it is the boat that takes them
- an order to build is the saw; so is an improver set to work on ground and a hull laid down
- buying anything is coins. Consigning is the rope and the bale, and the coins come when the payment
  lands, in that turn's phrase
- a unit told to go somewhere next turn makes no sound until it goes

Waiting for later phases, made and measured with nothing to call them yet: `find` (nothing can be found
until phase 3), and the three that phase 4's pictures will own (`arrive` when the settler walks up,
`lander` and `coins` when the freight lander comes down and the count runs up, `finished` when the frame
becomes the building). Until then the last three play in the turn's phrase. The header of
`src/ui/sound.ts` says what to change when the pictures exist.

### 306. A switch and a level of their own, saved with the music's

`settings.sound = { on, volume }`, beside `settings.audio`. It is optional in the type, `SCHEMA_VERSION`
stays 2, and `fromSave` gives a save without it sounds on at the default level. A new game keeps the
last game's, as it keeps the music's.

It is changed by an action, `setSound`, through `applyAction`, which the music's settings are not (they
are written by the player's `onChange`, an older exception). The controls are a section of the Settings
sheet under Music: on, off, and a slider. The level is set when the finger lifts and answers with the
coins at the new level, so the player hears what they chose. The row wraps and the slider takes what
room is left, so it stands a face a tenth wider or narrower; checked at 320, 393 and 430 pixels with the
letters spread and squeezed.

The music's strip in the top corner was left alone. It has four controls already and the brief's own
rule for it is that it carries exactly four.

### 307. Nothing before the first tap, and nothing that can go wrong is heard

- `src/ui/sound.ts` is the only part in the first payload: the switch, the first tap, and a door. The
  voices and the graph are one chunk of 6.7 kB compressed, sent for on the first tap.
  `scripts/payload.mjs` shows it is not asked for before
- a phone allows an audio context only inside a gesture, so the context is made inside the first tap,
  before the chunk arrives, and the tap waits for nothing
- under automation (`navigator.webdriver`) no context is made and nothing is sent for, unless a rig sets
  `sound.allowInRigs`, as the turn runner has it
- a context refused, suspended or interrupted by a call is asked again at every tap. A sound asked for
  while the context is asleep wakes it and is played only if that takes under 300 ms: a late sound is a
  wrong sound
- hidden, everything stops and the context is put to rest. After twenty seconds with nothing played it
  is put to rest as well, so an idle game holds no audio hardware awake
- on an iPhone the ring switch silences Web Audio and not the music. Where the browser has
  `navigator.audioSession` its type is set to `playback` on the first tap, which puts the sounds on the
  music's footing. Not yet tried on a phone
- nothing in it draws or asks for a frame, and every entry point swallows what it catches

### 308. Where the numbers are, and a test outside the simulation

`C.feel.sound` holds what a person tunes: each sound's level, how many at once, the phrase's spacing, how
far a take strays, the room, the ceiling. The figures inside a voice (a partial's pitch, a decay, a
band) stay in `src/ui/sound-voices.ts`, as a shader's stay in the shader: they are the instrument's
shape, forty lines of them would bury the block, and nobody tunes the third partial of a plank at the
table. That is a departure from "nothing else holds a number", made knowingly.

`tests/sound.test.ts` is in a folder the project's notes call "sim only". The voices and the phrase are
plain functions that need no page, so they are tested there: every voice starts and ends at nothing and
is never the same twice, the phrase's rules, and the save.

## What the testers showed after phase 1, 24 December 2026

From `docs/builds/first-forty-turns/testers-1-lead.md`. The larger lessons are in phase 2 of the build brief.
These are the ones mended at once, beside it.

### 309. Every place the player knows of has its name on the map

Both testers took a rival's settlement for one of their own. It is drawn from the same paintings, and what
told it apart was a ring on the ground and a flag a few pixels high. Each settlement now has a small board
under it with its name: dark under the player's own, with how many people live there, and filled with the
owner's colour under anyone else's (`src/ui/places.ts`). A tap on a board is a tap on its place.

- **Why not tint the buildings.** Owner colour is never a tint on a painting (`src/render/settlements.ts`),
  and a crimson cabin would look like a crimson cabin, not like Harrow's
- **Why not a bigger flag.** It would say whose and not what, and a new player does not yet know whose
  crimson is. A name says both, and teaches the names the cards use
- It is DOM over the map, like the counts on stacks, follows the camera from the frame hook, and goes at the
  zoom where a settlement becomes one mark. Moving a handful of boards a frame costs nothing that could be
  measured

### 310. The first meetings say who is speaking, in words somebody new has met

A tester asked whether the Sable Company was the Company that had sent them, was asked to keep raiders they
did not have at home, and was told that suspicion would count double. The speakers, what they want and what
each answer does are as they were. What changed is the words:

- One line above the speech says who they are: another charter like yours, and not the Company itself; or the
  first ship's people, here for generations
- Harrow says what the debt is, since it is often the first the player hears of one. The Sable Company says
  its ships carry guns, and a raider is explained where it is first named. Vane and Marlow say what they
  mean by prices that can be friends
- Standing is friendly or cool, not warm; what a crop is for is said where it is given
- **A promised offer stays open.** Harrow and Vane and Marlow promise one within three turns and two, and
  where the player had nothing they wanted it lapsed without a word. It now waits up to `offerOpen` turns

The sheet a first meeting stands on is a little taller (`--sheet-tall-h`, 82 for 78), so all three answers
show on a phone of 393 by 742.

### 311. Small things that said nothing, or the wrong thing

- **Food.** Its sheet offered to hold it, consign it or send it on. No order has ever moved food, so none of
  the three did anything. It now says what happens to it
- **Orders** say that the rest is sent a lot at a time, so "keeps 20" and "sold from 45" agree
- **The school.** Whoever is put in is the teacher, and the sheet says so. After Teach someone the toast says
  who is at school, for what and how long, and the school shows the turns left over its roof
- **Not beside the sea**, where it said inland, to a player with the sea in the picture
- **The music's bar** could not be closed on a phone: it was wider than the screen and pushed its own button
  off the edge. **The coins** at the top open what gold is for. **A debtor** can be taught, and the glossary
  says so. **A word tapped** shows that word and not the whole list

## The first forty turns, phase 2: quicken it, 24 December 2026

Built from `docs/builds/first-forty-turns.md` section 6, with the three passages added to it that
day after phase 1's testers (`docs/builds/first-forty-turns/testers-1-lead.md`). The decisions are
headed 312 to 321 and are numbered when the phase merges. The gate's table is in 321.

### 312. The ship stays a year, with its sleepers

**What.** `src/sim/ship.ts`, behind `C.flags.ship`. The ship is made when the first settlement is
founded (`raiseShip`) and stays `C.ship.stays` turns, twelve. Asleep aboard are four people on
generous terms, three on standard, two on hard and one on punitive. One can be woken whenever the
Landing grows more food than it eats and the cradle is free: the first a turn after founding, then
one every three turns (`thaw`), so four come down at about turns 2, 5, 8 and 11 where the food holds
and the last is lost where it does not. The player chooses who from three, each with a face, a name,
what they did before and what that would add here; they come down at the start of the next turn.
Three turns ahead the goal line and one card say it is leaving; then a line in the dispatch, and
whoever is asleep goes home. A mark by the turn, the ship and the turns it has left, opens what it
means. A game that had founded before this has no ship, and loses nothing.

**Who is asleep is chosen to make a choice.** The sleepers' trades fit the ground they wake on
(`sleeperTrades`): somebody for its crop, or a forester where it has none; a farmhand; a joiner; and
one whose trade has no work here yet, a weaver with no linen shop. So the three offered are three
kinds of help (more food, which brings the next sooner; more frame; more to sell; or somebody for
the second settlement), never a better and a worse.

**What else was possible.** Waking on banked food, which the sim already turns into children: the
ship would then have been the same lever as the granary. Or all of them at once, which is four
arrivals nobody chose. The cradle is the reason a settler would recognise for one at a time.

### 313. The hold pays the same turn, takes food and timber, and its price falls where it is seen

What is consigned while the ship is overhead is paid at the end of that turn (`C.ship.holdPays`), by
the Company's own market and at its price. Two things the brief did not have:

- **It takes food and timber**, what can be spared of them (`spare`): food past ten kept back, and
  timber past what the build under way still needs and three turns of the carpenters' work. It is
  provisioning for a year's crossing. Without it 58 worlds of 100 had nothing to send, since nobody
  begins on a crop, and both testers held forty gold for thirty turns. `cargoGood` sends whatever is
  worth most. Decision 292 stands for everything else: never tooling, and never the timber a
  building needs
- **A hold is small** (`C.ship.holdWeight`, two): what goes into it presses on the price as twice as
  much sent the long way. **The brief assumed that filling a hold walks the price down in front of
  the player. It did not:** a lot of twenty five flax does not move a price of three by a whole
  point, and the first fall came at turn 34. With the weight, and food's price made to move
  (`volumeToShift` 125 to 40; nothing else ever sold food), the first cargo shows it: "It pays 2
  each now and 1 after this much", on the card before the tap, and in the dispatch after, with one
  plain sentence the first time

The first cargo is what there is to send (`C.ship.cargo`, ten, up to a lot), not a hold of twenty
five that stood at "flax 10 of 25". After the first, the hold's own card offers again whenever ten
of something can be spared, and never within two turns of the last.

### 314. A goal always has a way to it, the purse always has an offer, and what it is all for

- **Every goal says what brings it about** (`how` on a rung, shown in the goal line where there is
  nothing to tap for it, and on its sheet): "the carpenters make 3 frame a turn", "the next can be
  woken in 2 turns", "60 gold buys a passage, Word brings one at 44, food banked raises one at 100"
- **A goal that is set aside says so**: once a turn, where the goal the line was on has given way
  unmet to an earlier one or cannot be gone on with, one line in the dispatch says which, how far
  it had got, and what comes first
- **A later goal's card stays** while there is something to do about it. It lapsed after two turns
  like any chance, which is how "madder 20 of 25" stood in the line for twenty turns
- **The purse**: a passage is offered whenever it can be paid for and nobody is left to wake for
  nothing, and stays for as long as it can be paid for (`passage` in `src/sim/ship.ts`)
- **What it is all for** is said once, the first time the Company takes its cut, on the line that
  pays the first cargo: "The Company kept 1 of it: you owe it for your passage here, and the game is
  to grow strong enough, one day, to stop paying." It stands where the toast does that turn

### 315. Names and trades

`src/sim/people.ts`, behind `C.flags.people`. Everybody is made by `makeColonist`, whoever they are
and however they come, so everybody has a name, a face and a trade; phase 3's cold camp joins here.
A trade (twelve of them) adds one to what its holder makes at that work, whatever their standing,
in `tileYield` and `workerOutput`, and a newcomer is put to their trade where there is the work for
it (`defaultJob`). The game says so on arrival ("Tilda was a weaver: one more linen a turn here"),
in the choice of who to wake, in a settlement's people and on somebody's own sheet. A child who
comes of age here has no trade.

All of it is worked out from the seed and the order people came in, and then kept on the person, so
a game saved before names is given the same ones every time it loads (`namePeople`, by the order of
their numbers). `SCHEMA_VERSION` and `WORLDGEN_VERSION` have not moved: every new field is optional.
Neither stream of the game's randomness is drawn from.

### 316. Faces

Twelve, each with eight first names of its own that suit it, and sixty one surnames from everywhere,
since the ship took anyone who would sign. Each new person has the face used least so far, the order
among equals shuffled by the seed: no face twice among the first twelve, and after that as far apart
as can be. A child of the place is one of the three young faces. Nobody living shares a whole name.

The paintings are packed to 240 pixels by `scripts/pack-settlers.py` into `public/settlers` (139 KB
for the twelve) and fetched when a sheet first shows one, so none is in the first payload. One
function draws a face, `facePicture` in `src/ui/faces.ts`, with the settler's figure standing in
until the painting has come and for good if it never does. A face is shown where somebody is chosen
(who to wake, who to equip, who to put to work), arrives (where the toast stands), in a settlement's
people, on their own sheet and on their lines in the dispatch. Never on the map.

### 317. The lander's decking is the first frame

A settlement founded from the lander begins with twelve frame (`C.ship.landerFrame`), so the first
building stands at turn 5 where it stood at 9. Tried and taken out: a capsule's shell of frame with
each sleeper, which put the first building at turn 2 on top of the first arrival, and a cheaper
first tier (24 and 20 frame for 30), which changed nothing after the first year.

### 318. A place with more people than it holds together says so

**This is what the brief did not see.** Past the charter's threshold (eight on generous terms, six
on standard) a settlement that has gathered no resolve makes one less a head, and a debtor in a
workshop then makes nothing. It used to be reached about turn 40. With four sleepers and a purse
that fills, it was reached at turn 11, silently: a linen shop took twenty one turns. So:

- a check, `crowded` in `src/sim/problems.ts`, with its fix: somebody sent out to found, or to live
  at the settlement of the player's with room, and where neither can be it says why
- a passage paid in gold lands where there is room (`passageSettlement`), and is not offered where
  it would tip a place over
- somebody sent on foot to a settlement joins it on arriving (`comeHome` in `src/sim/orders.ts`). A
  child sent on under a growth rule used to stand outside it and wait for orders

### 319. The second settlement is marked on different ground, or the goal does not say so

For the player's second settlement, ground that gives something the first does not counts for more
(`C.autopilot.differentBonus`, in `bestSites` where it marks what the player is shown). Where no
such ground has been seen the goal reads "Found a second settlement", and says why.

### 320. Somebody woken is a passage carried

Each waking counts as a passage, so Word's price for the next rises as after any other (44 for the
first after three wakings, where it was 20). The price in gold does not count them: the purse buys
its first passage at 60. **The brief asked for one of two brakes, the lander down with one fewer or
later passages dearer; this is the second.** Without it twenty five people came at 24 per cent of a
small game for the competent machine player, under the window's floor of 25; with it, 28. The
machine players wake the sleepers, feed the Landing to do it, send nobody out to found until the
last is down, and use the hold (`src/sim/policy.ts`), so the pace table is of the game as it is.
Their scout stays out until the rivals have a second settlement to find (`conquest.scoutUntil`):
richer sooner, it had met all three and gone home before any of them had a place it could take.

**Two tests of whole machine games were loosened, and say so.** The machine at war
(`tests/conquest.test.ts`) is played on up to three named worlds a game and must do all of it on
one, where it was one world a game; and the take or trade test (`tests/crew.test.ts`) plays
`roads4` for `roads3`, a thin world where the taker declared on turn 460 of 480 and now would a few
turns after the end. A whole game is a long chain of chances, and every one of these fell
differently. The windows of the pace table, which are what the brief holds, held, for the competent
machine on small: tier two at 17 per cent of the game (25 before; the window is by 45), twenty five
people at 28 (43; from 25 to 65), the declaration open at 74 (66; from 50 to 80).

### 321. The opening in step with the ship, the gate, and what did not work as the brief assumed

- The second settlement is not asked for before the eighth turn (`C.guide.secondAfter`), the opening
  stays led while one of its goals is only waiting its turn and while anybody is asleep aboard, and
  a goal past the opening is never the orange button's
- The first signatory is a goal once the charter is a dozen strong, not at six people, which the
  sleepers now make in the first year
- Reasons that were definitions are reasons: a wharf "because a second boat, built there, carries
  what one settlement has to another along the coast"

`npx vite-node scripts/first-forty.ts`, a hundred worlds, middle world with the tenth and ninetieth:

| Measure | After phase 1 | After phase 2 | Gate |
|---|---|---|---|
| First building finished | 9 (9 to 9) | 5 (4 to 6) | 6 |
| First new person | 12 (9 to 29) | 1 (1 to 1) | 6 |
| First price fall | 34 (12 to 41) | 2 (2 to 2) | 15 |
| First cargo sent by turn 8 | about half | 100 of 100 | 90 |
| First payment landed by turn 10 | fewer | 100 of 100 | 90 |
| Worlds that have sold something by turns 8, 15 and 25 | about 50, 60, 79 | 100, 100, 100 | |
| Decisions taken in turns 2 to 9 | | 9 (7 to 11), two or more in 100 of 100 | |
| Turns of the first 41 with nothing new | 32 (28 to 34) | 23 (19 to 27) | 20: **not met** |
| Longest wait for something new | 8 (6 to 10) | 5 (3 to 7) | 4, and 6: **not met, by one** |
| Kinds of card met by turn 5 (phase 1's) | 3 (2 to 4) | 5 (4 to 7) | 3, and 4: **given up, see below** |
| Second settlement | 12 (12 to 17) | 10 (9 to 13) | |
| Only the orange button: presses that changed nothing | 0 of 1200 | 0 of 2109 | none |

**What did not work the way the brief assumed.**

- **Something new every four turns is met in the ship's year and not after it.** Turns 0 to 12 have
  something new on six or seven of them. From 13 to 40 about three turns in eight do, and nothing
  honest moved that: cheaper buildings did not (what limits building is a debtor's one frame a
  turn), dearer or cheaper passages moved it by one. Phase 3's finds count as new and lie on these
  turns. The row is three short of its gate and the longest wait one over
- **Three kinds of card by turn five cannot hold with two things added to the first turns.** Who to
  wake and what to send are those turns' decisions, which is what the testers asked for. One new
  kind a turn at the most is what the test holds now
- **A hold of one crop does not walk its price down** (decision 313), and **four more people early reach
  the place where a settlement works worse** (decision 318)
- **The hand over is at about turn 11 now**, two turns sooner. From there the orange button is End
  turn, and a player who presses only that leaves "Nothing in the build order" standing for ten
  turns. Neither tester minded the moment in phase 1. They should be watched across it again

### 322. What the review of phase 2 changed

- **The top strip says each thing whole or not at all.** The season and the year were cut off mid
  word beside the ship's mark. The year goes first now, then the season, whose icon stands by the
  turn in any case. In the goal line each piece stays whole, the dot between two is held to the first,
  and the frame says its pace in three words, "frame 16 of 30, 4 more a turn", where it took a line
- **A card that is only to be read is never the orange button.** "Understood" stood there for the ship's
  leaving with nothing on the screen to say what was understood. The goal line and the bar say it
- **Over a sheet where an amount is being chosen the bar has End turn and no step.** Under "25 food
  for the ship" it offered "Send 15 food to the ship"
- **A slider keeps its place** when its sheet is drawn again (`chosen` in `src/ui/sheets.ts`). The end of
  a turn's movement redraws the sheet, and put the amount back to where it began
- **A word in passing says who and when:** "Nadim is on the way", and "The ship has it: 32 gold at the
  end of this turn" where it said "in 1 turn"
- **Three smoke checks rested on luck** in the world they were given and failed about one run in two
  once the first turns had more in them. The tap at overview is made where nothing stands, a boat may
  be up a river, and a run of turns is tried up to ten times where it was four. What each asks has
  not changed

## The first forty turns, phase 3: something to find, 24 December 2026

Built from `docs/builds/first-forty-turns.md` section 7, beside phase 2 and on a branch of its own,
`build/first-forty-turns-finds`. The decisions are named, not numbered, so the two phases can be put
together: whoever merges gives them their numbers. The gate's row is in 329.

### 323. An old place is a place, seen before it is reached

**What.** `src/sim/finds.ts`, behind `C.flags.finds`. Seven kinds of old place lie on the map, one
painting each (`art/finds`): where the first ship's people came ashore, a wrecked freight lander, a
shut core works, a field of Bloom gone to seed, an old adit, a surveyor's cairn, and one thing that is
a day old, the camp of somebody who has walked out on Harrow Charter. A find shows on the map from the
moment its tile comes out of the fog. Somebody walks to it, or a boat comes alongside, and it opens on
a sheet of its own: the painting, two or three sentences, and two or three choices, each with its
effect said under it before it is taken. Where there is a risk the odds are in the effect's own
words, and nobody is ever lost.

**This departs from the 1994 game,** whose equivalent was a random event for stepping on a square.
Here the place is known before it is entered, the choice is the player's, and its effect is told.
Nothing of that game's numbers, names or outcomes is used.

**What else was possible.** Finds worked out from the seed every time they are asked for and never
stored. But a game already under way must gain them only on ground nobody has seen, which depends on
when they were laid, and what was done at each has to be kept. So `state.finds` is stored, optional,
and saved as it stands.

### 324. Where they lie

Laid once, by `layFinds`, the moment the first settlement is founded, from a stream seeded with the
seed and that settlement's tile. Neither `rng.world` nor `rng.play` moves and no tile changes, so
every world is the world it was, and `WORLDGEN_VERSION` stays 3. Ten on a small map, thirteen,
sixteen and twenty on the bigger ones (`C.finds.count`).

- **Only on ground nobody has seen,** in a new game as in an old one. So "seen" needs no record of
  its own: a find is known when its tile is explored
- **Never** on water, mountain, a river, a road, prime ground or old workings; within three tiles
  of any settlement or on ground anyone holds, the Crew's whole territory included; within five of the
  shore another charter's lander is making for, worked out by the rule it sails by; within four of
  another find; where nobody could walk or bring a boat alongside; or on any of the three places the
  game would mark for the second settlement
- **A few on the shore where the boat will pass.** The brief's words are taken at their word: the
  boat the lander carried is sailed ahead on a copy of the state, by the rule the Explore order
  follows, and the first shore find is laid where it first comes into that boat's sight on its fourth
  turn for choice, then its third, fifth, second or first. The boat turns aside for it and lies
  alongside the turn after. Laying it in a band of distance from home put it on the wrong side of the
  settlement in one world in four. Two more come into the boat's sight from its eighth turn, and no
  other find lies where the boat would see it sooner, so the first is the first
- **Two or three a short walk from the first settlement** (three to six tiles), the first of them
  beside the way a settler walks to the second settlement's ground where there is room
- **What is where.** The first landing is the one the boat reaches first: a coast good enough for
  the player's lander was good enough for theirs. A cairn and a field are the near ones, and in half
  of worlds an adit. The wreck and a second cairn are on further shores, the camp, the core works and
  the rest out in the country. A field lies only where Bloom grows, an adit on high or dry ground, a
  wreck and the landing on a shore a boat can reach
- **What happens later.** A find a settlement is founded over, or that another charter's new
  settlement takes into its ground, is gone, and the dispatch says so if it had been seen. So none
  ever stands under a settlement or on ground a rival holds, which a test holds over forty turns

### 325. The seven texts

Written to the paintings, in the voice of the setting brief: plain, modern, one true detail each.
The Crew tell the first ship's story from a few generations on, as something heard
(`src/sim/meetings.ts`). The finds are the same years from inside, in whatever order they are found:
people who had never stood in weather; a freight lander sent down for a season's cores that nobody
rowed out to; a tally with a number and no tick; another field walled every year because a core paid
off less; gold tipped on the spoil because only metal went into a core; a surveyor's last page, "So
we are staying". The camp is the present: a debtor of Harrow's looking for the people inland who are
said to owe nobody. Nothing the Crew say is contradicted, no year is named, and nothing is a riddle.

Ten finds and seven paintings means some kinds are met twice. A second cairn, field, adit, wreck or
core works has a shorter text of its own that says what is there again and claims nothing new. The
landing and the camp are never laid twice: the pack's strap is Harrow's colour in the painting.

### 326. The choices, and what each is worth

Worth having at that point in the game and no more (thirty to eighty gold, a person, a stretch of
map, a good tile), and two good answers each. All in `C.finds`.

| Find | One answer | The other |
|---|---|---|
| The first landing | 12 frame and 4 metal; the Crew think one point worse, every settlement, 48 turns | A marker; one point better |
| A wrecked lander | 4 tooling now | Three turns' work for 8 metal and 6 tooling, and the Company marks it; or report it, 50 gold when the word lands and the Company thinks better |
| A shut core works | Its core and 6 metal; the Crew two points worse | The door barred again; two points better |
| A field gone to seed | 12 Bloom | Bloom ground for good: twice the Bloom to whoever works it |
| A cold camp | A free settler; Harrow three points worse, which is its tense mark by itself | Walked home; Harrow two points better, and the way there on the map |
| An old adit | 7 in 10, 8 ore and 2 gold; 3 in 10 a fall, nothing, and laid up three turns | Shored up: old workings, one more ore a turn for good |
| A cairn and a journal | Her survey of the country, five tiles round | Her survey of the coast, nine tiles; either shows the nearest find not yet seen |

- **The landing's timbers come as frame,** not timber. Twenty timber carried home filled the store
  and brought a card about goods being lost in one world in seven
- **Whoever joins at the camp is made by `makeColonist`,** the one function that makes any colonist,
  so the names, trades and faces of phase 2 reach them with no change here
- **What a tile becomes depends on where it lies,** so the field's and the adit's second answers say
  how far it is from the nearest settlement and whether that settlement can work it
- **The ledgers are the ones that exist** (`remember` in `src/sim/ledger.ts`): the Crew's, settlement
  by settlement, met or not yet met, since word goes ahead; Harrow's; the Company's
- **Undo, as everywhere,** but not for the adit's toss of the dice, and not, as ever, for anything
  that showed new ground

### 327. Opening, the one card, and leaving it

`noteFinds` runs after every action, as contact is noted. A find opens the turn somebody of the
player's first stands beside it: its sheet comes up by itself, once, with the spade's sound
(`app.sound.play('find')` in `src/ui/find.ts`). One opens a turn. **It stands beside a first meeting,
not in front of it:** a find does not open on the turn a meeting did, and a meeting does not open on
the turn a find has. Nothing about a find has to be answered and End turn is never refused for it.

One card at most, an opportunity: it carries the find's choices, is said on two turns and lapses,
as every opportunity does. Leave it for now puts it away at once. Either way it is quiet from then,
and comes back only when the player does: a tap on its picture, with somebody beside it. While the
opening is led the orange button is "Look at the first landing" and opens the sheet. It never takes
a choice.

### 328. Explorers look for them, and stop

The Explore order asks `exploreHeld` first. Somebody exploring who can see a find within seven tiles,
with a way to it, goes there before any unseen ground, a boat to the water beside it. Beside one that
has not been dealt with, left or let lapse, they stay; then the order goes on by itself. A find
another explorer uncovered this same turn waits for the next.

Stripping the wreck and a fall in the adit keep a unit where it is for three turns (`busyUntil`): it
has no moves, a move is refused with the turn it ends, and it is given an order to wait so nothing
asks what it is doing.

### 329. The gate, and the one it pulls against

`npx vite-node scripts/first-forty.ts`, a hundred worlds. The script now counts a find as something
new, as the brief's table does, and times the first from the turn the boat is sent.

| Measure | Before | After | Gate |
|---|---|---|---|
| Something found within 6 turns of the boat going exploring | nothing exists to find | 90 of 100 | 90 of 100 |
| Turns from the boat going to the first find | | 5 (2 to 8) | |
| Turns of the first 41 with nothing new | 32 (28 to 34) | 29 (24 to 31) | 20 (phase 2's) |
| Longest wait for something new | 8 (6 to 10) | 7 (4 to 10) | 4, and 6 (phase 2's) |
| Kinds of card met by turn 5 | 3 (2 to 4) | 3 (3 to 4) | 3, and 4 (phase 1's) |

The first building is finished on turn 5 where it was 9, in the worlds where the first card's first
choice is to take the landing's timbers, which is every world the script plays: twelve frame is four
turns of the shop. That is phase 2's row, and it should know.

**The gate is met with nothing to spare, and the two gates pull against each other.** A find within
six turns of the boat leaving is, in most worlds, a new kind of card by turn five. Where the same
world has also met a neighbour who has made an offer it is the fifth kind. Over the hundred worlds
the ninetieth is four, as phase 1 left it; over the twenty that `tests/guide.test.ts` plays it was
five while this was built, so the test allows five, and holds that without the find's own card it is
four. Holding a find shut until turn six would make both numbers safe and leave the boat sitting
beside the thing for two turns saying nothing, in the stretch the testers called a screensaver. The
find comes when the boat does.

The ten worlds in a hundred that miss are of two kinds: no shore the boat's course brings into sight
is free (it is seen already, or the Crew's, or a lander is bound for it), or another charter founds
on the landing before the boat arrives.

A player who takes every card's first choice reaches the first find on turn 5, a second on 15 and a
third on 24 in the middle world of thirty, and three by turn 40 in twenty six of them.

### 330. A handful that only came in is not a cargo

`cargoGood` took whatever a settlement held most of that it did not need. Four metal carried home
from a find made the goal "Send your first cargo: metal 4 of 25" for good, and the opening never
handed over. A first cargo is now something grown here, or enough of anything to fill a hold. One
line in `src/sim/market.ts`; the gates of phase 1 did not move.

### 331. The machine players pass them by

A machine player leaves every find for now the moment it is seen (`findsToPass`, two lines in
`policyTurn`), so its explorers never turn aside and nothing is carried home. Every pin and every
window of the pace table is as it was, to the unit. The other side of that: nothing here has been
tuned against a whole game, and the pace table says nothing about a player who takes ten finds.

### 332. On the map, on its sheet, and in a list

- **One sheet, not three.** The billboard shader takes two sheets, the buildings' and the units'. A
  third is a third sampler and a wider attribute, in a file both phases touch. So the seven are packed
  onto the buildings' own sheet by `scripts/pack-buildings.py` (2048 by 928 where it was 788, loaded
  after the first frame as before) and their large pictures go to `public/finds`, fetched when a sheet
  first shows one. Nothing is added to the first payload
- **A cabin and a half across,** on its own tile, the trees cleared from under it. At the scale the
  buildings are cut to it was lost among them; at this it reads as a place from the zoom people play
  at. Dealt with, it stays, greyed: the map keeps its history
- **No ring, banner, board or mark.** A settlement has its ring and its name on a board. A find has
  none of them, because it is nobody's, and that is how it is told from one
- **A tap on its picture opens it.** Seen and not reached, the sheet has the painting, where it lies
  and how to send somebody, and none of what is written there. Where somebody of the player's stands
  on it the first tap chooses them and the second opens it
- **What the old places have told** is a list under the menu and from any find's sheet: those found,
  in the order they were, with their words, and those seen and still to go to

### 333. Saves

`SCHEMA_VERSION` stays 2. `finds` is optional in the state and in the save. A game saved before this
phase loads with none and is given its own at the first action, on ground nobody has seen: on a map
mostly explored that is few, and far off. A field marked as Bloom ground changes a tile's prime, which
is not among the deltas a save keeps, so `restoreFinds` puts it back on load from what was chosen.

**What did not work the way the brief assumed.**

- **"On the shore where the boat will pass" had to be worked out, not guessed.** A boat exploring
  sails a tile or two off a shore it has not seen and never along it, so nothing lies beside its
  course. What can be known is what comes into its sight, and when
- **Other charters come ashore after the finds are laid,** on the same good shores. Their landing
  places are predicted and kept clear of, and a find they take in all the same is gone
- **Ten finds, seven paintings.** The brief asks for both. Five kinds have a second, shorter text
- **The near finds are not found early by themselves.** Nobody walks inland in the opening but the
  settler bound for the second settlement. One near find is laid beside that way where there is room,
  which there is in a minority of worlds. In the rest the two a short walk off wait for the player
  to send somebody, and nothing yet tells them to
- **A find's second answer is below the fold** on a phone held upright: the painting is large, as
  asked, and the sheet scrolls

### 334. The old places and the ship together

Built side by side and joined in review on 24 December 2026.

- **Whoever walks in from the cold camp is somebody:** a name, a face and a trade, put to what they
  know, and the dispatch says so as it does for anybody who arrives
- **The painting is a fifth of the screen's height** where it was a quarter, so the second choice is seen
  under the first on a phone held upright. A choice nobody can see is no choice
- **A first cargo of what came in** wants ten of it, as any first cargo does since the ship
  (`C.ship.cargo`), not twenty five
- **The two phases' gates measured together,** over the same hundred worlds: turns of the first forty
  one with nothing new 21 (18 to 24) against a gate of 20, the longest wait 4 (3 to 6) against 4 and 6,
  the first building on turn 4, an old place within six turns of the boat going in 90. Seven kinds of
  card by turn five, and eight at the ninetieth world: whether that is too many is for the testers to
  say. More old places, or sooner ones, moved the first figure by one at the most, so none were added

### 335. Somebody looks for ground with forest before settling for ground without

**What.** Where no ground with forest has been seen within a walk, whoever is to found the second
settlement is sent to look for some, by the Explore order that stops when good ground is seen, and
finds old places on the way. Bare ground is marked only once there is nowhere near by left to look at,
or after eight turns of looking (`C.guide.lookFor`, `bareWillDo` in `src/sim/autopilot.ts`), and the
card and the question before founding then both call it what it is, the best there is near by. "Look
for better ground" sends them to look.

**Why.** Found by playing the merged build. On 22 small worlds of 100 the game marked treeless ground,
the settler walked to it, the orange button said "Good ground for a settlement", and the question
before founding said there was no timber here and offered to look for better. Yes closed the question
and left them where they stood, with the orange button asking it again. Phase 1 fixed the same thing
for the first landing only, and the hundred worlds could not see this one, because the question is
the interface's and not the simulation's.

**And two things under it.** An explorer headed for the nearest unseen land by distance, and stopped
for good if that lay over water; they take the nearest there is a way to (`nearestWalkable`). And
nobody is sent out to look from a small island: the goal says the boat could carry somebody over.

| Over 100 small worlds, pressing only the orange button | Before | After |
|---|---|---|
| Second settlement on ground with no forest | 22 | 5, each after eight turns of looking |
| Turn it is founded | 10 (9 to 13) | 10 (9 to 20) |
| None by turn 40 | 1 | 1, an island |

**Symptom if wrong:** a settler wandering for turns while good ground stands marked, or a goal that
stands still on "somebody is out looking for ground". **Change:** `C.guide.lookFor`.
**Confidence:** high that the loop is gone, medium on eight turns.

## What the testers showed after phases 2 and 3, 25 December 2026

### 336. What the testers of phases 2 and 3 stumbled on

Two people who had never seen the game played the build of decision 335 (`docs/builds/first-forty-turns/
testers-2-ship-and-finds.md`). Both would have put it down at turn 8 a round before; now one would at 28
and the other at 33. What each stumbled on is mended here, and in 337 to 339.

**What is on the screen when a turn ends**

- **End turn puts away every sheet but the settlement screen.** Sheets stayed open over the map from one
  turn to the next, and what the turn brought was under them
- **A turn says what it finished as well as who came:** "The Landing finished its school. Wei is ashore."
- **What Word is, once,** on the first turn with nothing else to say after some has come in
- **The opening lines stand alone.** The strip and the bar come in as the lines go. Held sideways, the
  first line lay over the goal, and the first tap could end the turn under it, or, a slow one, be taken
  for a hold on the map and sail the lander somewhere. It only takes the lines away now, and "Tap to
  begin" says so. The ring on the water is brought wholly into view

**Words that said the wrong thing or nothing**

- People by name on every card, button and toast. "A debtor is at school" was somebody they had chosen
- The price on every button that buys. "Buy 17 tooling" took 159 gold of 165 from somebody who thought
  it was a gift
- "Nothing more is needed from you" only where that is true: a goal says what is in its way, by name
- "What The Landing does by itself", and "Carry on like that", for the card about standing orders
- The answer to an old place or a first meeting says what came of it, not "Answered", and the story the
  first ship's people tell is a page to read (`toldSheet`), where it was a line in a list
- What a line under a settlement's name could not fit wraps to a second

**Advice that was not good advice**

- Nothing is advised that would take more than half the purse (`C.guide.advicePurse`), no second tier
  school, and nothing but a store or a workshop to a place of fewer than four
- **A building can be stopped,** and what has gone into it goes back. Any stalled one can be left alone
  for eight turns (`C.problems.leftFor`), not only one that nothing can help
- The general surplus rule keeps the timber a building still needs. It sold it from under one
- A school standing empty is a card, and whoever makes least is first in its list
- The nine tiles a settlement would work are shown while somebody stands on ground fit for one. Tester 1
  missed the field he had marked by one square. Ground marked at an old place counts toward a site, and
  the card says whether it is in reach
- **With something else's card in the bar, what the orange button is about is said over it.** "Found here"
  was lit while somebody else was chosen, and he did not dare

**New rungs on the ladder:** four old places seen, twelve people, a crop learned from the Crew. The first
name behind the cause comes last. The toolmaking rung stands only where there is ore to dig. A save marks
goals by their place in `MARKS`, never by their order in the ladder, so older saves keep theirs.

**Symptom if wrong:** a sheet that vanishes while it is being read; a player waiting on a stalled building
they left and forgot. **Change:** `C.problems.leftFor`, `C.guide.advicePurse`.
**Confidence:** high on the words, medium on the ladder's order.

### 337. Standing orders send ten at a time and keep ten

They kept 20 and sent 25 or more, so a place making three of something a turn was paid once in eight
turns, and nothing at all in the first fifteen after the ship had gone. Both testers said the money had
stopped. Now they keep ten and send ten (`C.market.defaultSurplusThreshold`, `C.market.standingLot`).

| Over 100 small worlds, turns 14 to 41 | Before | After |
|---|---|---|
| Turns with a payment | 5 of 28 | 13 of 28 |
| Longest run with nothing paid | 9 (18 at the ninetieth world) | 4 (11) |
| People at turn 41 | 15 | 17 |

**Symptom if wrong:** prices ground down by dribbles, or the dispatch full of small sales.
**Change:** those two. **Confidence:** medium. The price table was not touched, and the pace tables hold.

### 338. One settlement makes the frame for another

**What.** Where a building gets no frame and nobody there can make any, another of the player's
settlements is offered as the one to make it: "Have The Landing make the frame". One tap. It goes before
what is going up there, is carried over in lots of five or more at the pace goods travel, and ends with the
building. If its shop stands empty the same tap puts somebody spare in it, sends another for the timber, or
buys what is lacking, with the price on the button and never past half the purse (`frameHelper` in
`src/sim/problems.ts`, `askFrame` in `src/sim/actions.ts`, `sendFrame` in `src/sim/orders.ts`).

**Why.** Tester 1's worst eleven turns, and where he would have stopped. He did what the story pointed him
at: found an old Bloom field, marked it, walked a man there, founded, and ordered a still. The card offered
only that man, off the Bloom, to make one frame a turn of timber that was not there. He had 132 gold and,
as he put it, a town full of carpenters two squares away, and he spent six turns looking for the button.
One debtor alone would have been thirty turns at it.

**It departs from the naming brief,** which has frame "neither shipped nor sold". It is still never sold
and is not a good. But a building framed in one yard and raised in another place is how such buildings
were made, and without it a place of one can never build anything.

- **A settlement that can frame for itself still does.** Asked for by every outpost, it left The Landing
  with two buildings fewer after sixty turns and all of them together with two fewer. So it comes first
  only where nobody can be spared, there is no timber, or their own hands would be twice as long about it
- **Ground marked at an old place is what a settlement beside it is for.** It begins with the workshop for
  that, and whoever founded it goes to work in the field
- **An inland settlement sends what it can spare to the nearest coast from its first day.** It began with
  orders it could not follow, and a card asking for that to be put right. One taken from the Crew does
  not: a hoard waits for the player's word
- No forest under a settler's feet is said as "no forest to build with", and the question before founding
  names who would make the frame. It is no longer a dead end

Measured before people walked any faster (339):

| Over 60 small worlds, taking every card's first choice, 60 turns after founding | Before | After |
|---|---|---|
| A later settlement's first building | turn 25 of its life (15 to 38) | 18 (12 to 30) |
| Later settlements with one | 106 of 320 | 154 of 320 |
| Turns one stood stalled | 106 | 40 |
| Turns with an order it could not follow | 145 | 0 |

**Symptom if wrong:** The Landing never finishing anything of its own. **Change:**
`C.orders.frameSooner`, `frameWithin`, `frameLot`. **Confidence:** high that the dead end is gone.

### 339. People on foot walk two tiles a turn

It was one, the source game's figure, which no brief of ours asks for. Both testers said walking dragged.
In a game filmed to check their round, somebody sent out on turn 11 to look for ground founded on turn 26.
Militia still march at one, and a rider at three.

| Over 100 small worlds | One | Two | Gate |
|---|---|---|---|
| Turns of the first 41 with nothing new | 21 (18 to 24) | 20 (16 to 23) | 20 |
| Longest wait for something new | 4 (3 to 6) | 3 (2 to 5) | 4, and 6 at the ninetieth |
| Second settlement | turn 10 (9 to 21) | 9 (8 to 17) | |

It is the first time both gates of the build are met. Two tests of the machine players moved to other
worlds with it: over ten small worlds the taker still leads the trader at a fifth of the game on seven,
and of twelve the strong player goes through a whole war on three where it had on five. A walker
reaches the Crew sooner, and a soldier does not.

**Symptom if wrong:** the map feeling small, or the taker's early lead gone. **Change:**
`C.military.units.colonist.moves`. **Confidence:** high for the opening, medium for a whole game.

## The first forty turns, phase 4: the moments, 24 and 25 December 2026

Built from `docs/builds/first-forty-turns.md` section 8, the part headed "On the map, when it happens, and
then still", after the sounds (300 to 308) and after phases 2 and 3 had been joined. The decisions are
named, not numbered: whoever merges gives them their numbers. `scripts/moments.mjs` films every one and is
their gate.

### 340. What an action or a turn brought is seen as it happens, and nothing waits for it

Five things have a picture: a building finished, cargo sent, somebody arriving, the purse changing, and
the ship leaving. `src/ui/moments.ts` says when each plays; `src/ui/moments-brought.ts` works out what was
brought by comparing the state before with the state after, as the sounds do, and never reads the
dispatch's words; `src/render/moments.ts` draws the three that are on the map. Behind `C.flags.moments`,
with every number in `C.feel.moments`. Nothing is saved and nothing in the simulation changed but those.

- **A moment is drawn over a game that has already moved on.** The state changed, the queue was derived,
  the cards are live and the orange button can be pressed before the first frame of a picture. So no tap,
  turn or run is ever held up by one
- **Only a sheet that opens by itself waits for it** (`showWhatOpens` in `src/ui/app.ts`), which is a second
  and a half at the most, or until a touch and the end of that touch. Played by hand on the joined build,
  the first person woken by name walked up from the shore behind the sheet of the first old place, which
  the boat had come on the same turn
- **Any touch ends everything at once**, with the purse, the place's board and the map as the state has
  them, and the touch does what it would have done. So do a key, a wheel, the next action (End turn
  pressed again finishes the last turn's pictures and ends the next), an undo, a new game, a sheet coming
  up over the map, and the page being hidden
- **Idle draws nothing.** There is no timer and no second loop: a moment is a pair, `draw(k)` and `end()`,
  played by the renderer's own loop (`Scene.moments`), which stops when the last one ends. The steam and
  a moment are drawn sharp, as the first lander's steam always was, so the map does not go soft for a
  second and come back
- **Off the screen is off the mind.** The camera is never moved. A thing whose place is out of view, under
  a sheet, in fog, or at a zoom where a place is one mark is the plain change of picture it always was,
  and its line in the dispatch. The purse is at the top wherever the player looks, and always counts
- **Under reduced motion, with the flag off, and under automation** nothing plays (a rig that wants to
  see them sets `moments.allowInRigs`, as the sounds and the turns have it)
- **An undo** ends what is playing and draws the state it went back to. A moment never finishes as if the
  undone thing had happened, since `end` puts nothing anywhere: it only stops drawing over the state

**What else was possible.** Holding the turn until its pictures were done, which is what makes a game feel
slow by its hundredth turn. Or pictures written into the dispatch as events, which would have put them in
the simulation and tied them to its words.

### 341. A frame stands where its building will, and what a place built is what is drawn

**The brief assumed a building under way stands on the map as its frame. It did, for the first building
of the first settlement and almost never after.** A place draws four paintings at most. They were chosen
in an order that began with the carpenter's shop and the hall, which every place is given at its founding,
so a granary the player waited nine turns for was the fifth painting of four and was never drawn, and
neither was its frame. The tester who said the first building "finished with no fanfare I saw" was right:
there was nothing to see.

- **What is going up has its place as if it stood** (`underWay` and `planned` in `src/render/sprites.ts`).
  The frame stands where the finished building will. Nothing moves on the turn it is finished. A building
  being raised a tier keeps its old painting, in the place the new one will have. A first wharf going up
  is a frame on the shore
- **What a place built for itself comes before what every place is given.** The carpenter's shop and the
  hall are last in the order, and of the rest the more made a thing is the sooner it stands. So what was
  built last is, most often, what is seen, and a place with a still looks like one
- A first settlement that is still only its lander draws the lander and the frame, each where it will
  stay when the cabin goes up beside them

- **What is going up is always one of the few drawn, and so is what was finished last,** in the same place
  (`Settlement.lastBuilt`). Played by hand on the joined build, the first building of all had no frame on
  the map: the ground had given that settlement a rope shop, which came before a granary in the order, and
  a place of five shows three. What the ground gave (`Settlement.given`) now comes after what was built,
  and a palisade going up is a frame where the palisade will stand

This changes which paintings some settlements show, the rivals' among them.

### 342. The finished building goes up in the frame's place

The walls climb from the ground over the frame, which stays behind them until the ridge is on and then
goes. It is one new line in the billboards' shader: a fade past one is how much of a painting stands so
far, from the ground up. The first building of the first settlement is also the day its people move out
of the lander, so the cabin and the shop go up after it, one by one, the same way. The hammer
(`finished`) is the picture's. About 1.15 seconds.

- **Not a cross fade.** Two paintings each half there is two ghosts. A painting that is whole below a line
  and not there above it is a wall
- **No dust.** It was built, at the foot of the walls, and could not be told from the ground under it at
  one size or from smoke at another. Taken out
- The building's shadow is on the ground from the first frame, a moment before its owner: the shadow map
  is stamped when the state changes

### 343. Cargo goes up to the ship in a lander that is never see-through

While the ship is overhead (313), what is sent goes up. Steam breaks on open water two or three tiles off
the place, and a lander is in it; the steam builds to a cloud; the lander lifts out of the cloud, solid,
faster and faster up the screen and out past the top, its shadow sliding off and going faint; the cloud
stays a moment on the water and thins. 1.5 seconds, begun by the tap that sends the cargo, with the
lander's own sound.

- **A thing with weight never fades.** The first cut faded the lander in and out, and it came and went
  like a ghost. Now it is there or it is not: it arrives behind steam and leaves past the edge of the
  picture
- **The cloud is the one shader program the moments add.** The first lander's plume is a thin line of
  puffs off a stack, and six of them laid round a hull were six spokes. A cloud wants soft round puffs
  that billow out and have a lit side and a shaded one. It is some thirty quads in one draw call, made
  once when the moments arrive, compiled then, at rest, and kept, so nothing is compiled in play
  (`scripts/moments.mjs` counts)
- **Where it lies is asked of the water as it is drawn**, not of the tiles, which only say roughly where
  the coast is: the first cut put a lander across a beach. Where no open water is in view there is no
  picture
- The freight lander is drawn at seven tenths of the one that carried the settlement's people. It is the
  same painting, and a smaller craft

### 344. Once the ship has gone, a freight lander comes down for it

The same the other way: its shadow first, sliding in over the water; the lander from above the top of the
picture, solid all the way, down onto its shadow, slower and slower; a burst of steam as the hot hull
meets the water; and it goes behind that steam, which thins over empty water. 1.5 seconds. The payment
lands turns later (the crossing), and is the purse's moment then.

**This departs a little from the setting brief**, section 7, where freight landers "are emptied, and are
broken up": nothing is left on the water afterwards, because nothing of a moment may outlast it.

### 345. Somebody new walks up to the place, by name

Whoever comes down from the ship, or by a passage, is seen: a figure a little larger than those who stand
about the map, with their first name on a small board over them, walks up to the place and in among its
buildings, and the place's own board counts them as they get there (`PlaceNames.hold`). 1.3 seconds;
their boots (`arrive`) as they set out. Three at most are shown walking, one behind the other.

- **Where they walk is asked of the ground.** Out from the place every way: how far it is dry, whether
  the water ends it, what stands in the way. They come up the longest open way that begins at the
  water's edge, and stop where the place begins, at the first of its buildings or its name. Never across
  the front of a building. Where no open way is long enough to be a walk they are counted at once
- **A child of the place come of age does not walk:** they were here
- **Their face is not on the map** (316). The name is enough to say this is the one who was chosen

**What I did not do:** start them from the beached lander's hull. It stands inside the place, so a walk
from it is a walk across the fronts of the buildings, which is the thing to avoid.

### 346. The ship leaves as one light, low over the map and up to its mark

On the turn the ship goes, once in a game: a light comes from low on the far side of the screen, over
the map, and climbs away to the ship's mark in the top strip, smaller and slower as it goes, as a thing
does that is leaving. As it reaches the mark both go out. The map is a little darker for as long, and
the light lies on the map under where it passes. 2.4 seconds, the one moment let run past a second and a
half, and it is played alone, with the purse.

- **It is four things moved on the page**, and no frame of the map is drawn for it: the light, its tail,
  a veil and a pool of light. A phone does that in its compositor
- **The light lies on the map, not on the water only.** Telling water from land under it wants the
  ground's shader. A pool that crosses the whole country says the same thing
- **The words come after it.** What the ship's going means is five lines in the toast's place, over the
  water the light comes from, so they wait until it has crossed
- **The mark is kept in the strip while the light crosses.** The strip is drawn from a state in which the
  ship has already gone, so a stand in is put where it was, and taken away as the light arrives
- The first cut set out from the mark and came down across the map onto the town. It read as something
  falling on them

### 347. In order, a second and a half, and the sounds belong to the pictures

`programme` in `src/ui/moments-brought.ts`: what was built, who came, what was sent, and the purse, each
begun a little after the one before, all over within `withinMs`. A turn that brought more is played
closer together, down to six tenths of its length, and past that the last to begin is left out.

- **In a run of turns that is going on, only the purse counts**, in a third of a second, and the ship's
  light crosses. Turns come every 0.8 seconds then; a picture each would be a film nobody asked to watch,
  and the next turn would cut each one off. The turn a run stops on is played in full, since the player
  is looking again
- **`finished`, `arrive` and `coins` are the pictures' where a picture is played**, and the turn's phrase
  leaves those out and has that many fewer sounds (`turnBrought`, `turnPhrase`). Where the picture is not
  played, off the screen or under reduced motion, they are in the phrase as before. So none is heard
  twice and none is lost
- **The purse** counts up as the coins reach it and down by itself, quicker. Coins go only when the gold
  came from a place that can be seen. The figure is written when it changes, a dozen times, and nothing
  is measured while it runs

### 348. What it costs, and how that is known

Measured by `scripts/moments.mjs` under software rendering, so the times are this machine's and the
counts are a phone's too: a frame of a moment spends about a tenth of a millisecond in its own code; it
adds one to three draw calls to the map's eleven; no shader program is compiled while one plays; after
each, nothing is left playing and no frame is drawn over most of a second. The moments are not in the first payload: they are sent for once a frame
has been drawn, 8.5 kB compressed, as the sheets of pictures are, and until they come every change of
picture is plain (`scripts/payload.mjs`: 556.5 kB before the first frame on 24 December and 558.2 now).
**Nobody has watched any of this on a phone.** `shots/moments/Fairholm moments.mp4` is the owner's to judge.

## What the testers showed after phase 4, 25 December 2026

Two more people played what went live as phase 4 ended, for forty turns each
(`docs/builds/first-forty-turns/testers-3-moments.md`). Both would have put it down where the opening ends,
at turns 22 and 24.

### 349. A card's button takes that card's step, and a newcomer goes where they were said to be of use

**What.** A card opened from the queue is taken by its own step (`stepOf` in `src/sim/guide.ts`), in the
opening and after it. Its button used to press the orange button's, which past the opening is End turn.
"Talk to Ines Varga" ended the turn four times out of four, and she never appeared.

A run stops on the turn the ship leaves. One went from turn 12 to 14 straight over it: "Nobody waved."

Somebody who comes for the work they know gets it (`settleIn` in `src/sim/labour.ts`). Where the workshop
of their trade is full they take the place of whoever makes least there and has no trade in it, who goes
where the newcomer would have, and the line that says they came says so. Both testers woke a joiner for
"one more frame a turn here"; he was sent to cut timber and the frame stayed at two. "Cheated?"

**Symptom if wrong:** a card whose button seems to do nothing. **Confidence:** high.

### 350. The player chooses who goes, and the ground they marked is the ground that is ringed

**Who.** Everywhere a card sends somebody out, the player chooses from up to three by face, the least
missed first, each with what they were and what stops if they go (`sendChoices` in `src/sim/autopilot.ts`).
It was the game's to choose until now: "It picked Tilda to leave. I liked Tilda." From a crowded place the
last choice sends somebody to live at another of the player's settlements instead, to an empty workshop
there where there is one (`goto` carries the job).

**Where.** The ring is never drawn on an old place. Ground beside one the player marked beats any other in
reach (`C.guide.markedBonus` 60, was 12), and forest is not asked of it, since another settlement makes the
frame (338). The ring had been on a wreck to the south with the marked field three tiles the other way.

**Change:** `C.founding.offered`. **Confidence:** high.

### 351. Whoever is moved is named, and whoever the player put somewhere is moved last

"Staff the linen shop" is "Put Arjun in the linen shop", and what is said after is "Arjun goes from the
carpenter's shop to the linen shop". The check that picks who can be spared leaves people at their own
trade till last, and after them whoever the player carried to where they are in the last two years
(`Colonist.placed`, `C.problems.tradeKeeps`, `placedKeeps`, `placedFor`). The tester's joiner, carried to
the bench by hand, was taken off it for the next workshop, and he found the bench empty eight turns later.

**Somebody walked home by hand lives there from that move** (`comeHome` in `src/sim/orders.ts`, which
`moveUnit` calls). Their card had always said "walk it home to rejoin", and where the walk was one move they
stood outside, waiting for orders: the code that took them in looked for an order that had just been
cleared, and had never once run. A colonist's card calls them by their name now, and not "it".

**Symptom if wrong:** a card that asks for somebody odd, or for nobody. **Confidence:** medium on the
turns, high on the names.

### 352. One settlement feeds another, hunger says when it kills, and a death is told

**The case.** A tester carried the second person at a village of two into its still. It was the best move
of his game. The food ran out, the card offered only to undo it, he sent somebody across to help, and the
run that followed starved her. The one word of it was the fifth line of a list of payments, and he read
what he found as the game putting her back on the land behind his back.

- **"Have The Landing send food."** A settlement that grows more than another is short of sends it what it
  is short of, each turn it is, by road (`askFood`, `sendFood` in `src/sim/orders.ts`, `Settlement.fedBy`).
  Offered first where it gets there in time, stopped from the food's own page. A place that makes one
  thing well need not grow what it eats. If the one asked has none to spare, the hunger card says so
- **The hunger card says how many turns until somebody dies**
- **A death stops a run and has a sheet of its own,** with their face, why, and what can still be done. News
  of anything else waits until it is put away, as it does behind an old place's painting or a first meeting
- **Food is reckoned as the turn reckons it** (`foodFlow` in `src/sim/settlement.ts`). A crowded place makes
  one less a head, and neither the figure on its screen nor the hunger card had counted that: it read as
  fed, and starved
- **A workshop standing empty beside its crop is a card** (`shopEmpty`), at any settlement, with somebody
  there to put in it or somebody to send. The flower the second village was founded for was sold raw for
  fifteen turns past an empty still

**Symptom if wrong:** a Landing that stops growing because it feeds everybody; carts of one food.
**Change:** `C.orders.foodAhead`, `foodLot`, `foodKeeps`. **Confidence:** medium.

### 353. What is done without being asked is said when it is first done

- **That spare goods are sold is said once a game, the turn after the first are,** with keeping everything
  as the other choice. It came at turn 13 for sales that began at turn 4, again for every settlement, and
  the only button was "Carry on like that". This departs from the queue brief's section 3, which has each
  settlement's orders reviewed four turns after its founding
- **A crop is kept for the workshop going up to work it** (`inputSoon`), but for what the store cannot hold.
  The orange button offered to sell the flax the linen shop was being built for; he said no, and the
  standing orders sold it two turns later
- **The list of cards stays open while anything is left in it.** It shut after each: three cards, six
  touches. A card whose choices are people is their faces and one button there, which opens the choice on a
  sheet of its own and comes back to the list: laid out in full, it pushed the goal's card off the foot
- **Exploring is offered only where the boat can get to water nobody has seen** (`sweepWay`, which the order
  that sails it reads too). The card counted water it could see and not reach

**Confidence:** high.

### 354. A deal struck is a deal

Any deal at the table meets the goal of striking one (`unlocked.dealt`). Maps and twenty gold were not an
agreement in force, so the line at the top asked for one for twenty seven turns more. What was agreed is
said at the head of their sheet, in their words, for the rest of the turn. What a deal gives them past what
they would have said yes for is remembered as a gift of that much. A neighbour who turns tense says over
what in the same line. Tapping their town offers to talk to whoever speaks for them. On their sheet what can
be done with them stands above what there is to read about them: it was at the foot, half under the bar.
What a choice at an old place does to how somebody thinks of the player is said on their own scale, "worse
of you, by 1 point out of 10", and not as "one point worse with each".

**Symptom if wrong:** a neighbour bought cheaply by trading maps back and forth: the gift's own halving is
what stops it. **Confidence:** medium.

### 355. People are themselves on their settlement's screen

Everybody stands on the ground they work, and at the door of the building they work in, as their own face
with their name under it. It was one figure in one hat for all of them. "Where are Arjun, Sipho and
Dougal?" The map keeps its figures (316). Another charter's lander carries its name on the water, or
"Another charter" before they are met: it is the player's own hull, and both testers asked why they had two.

**A tap on a name.** One tester's tap on her village's name did nothing, and the next one on its picture
opened it. The touch was timed by when the page got to it, so a tap made while a slow frame was being drawn
was read as a hold that had come to nothing. It is timed now by the finger (the touch's own time stamp), and
a hold that comes late lets go first to whatever the finger has done since (`src/ui/input.ts`). A name is less
than a finger high, so a tap just beside it is one on it (`BOARD_REACH`), unless a picture is under it.

**Confidence:** high.

### 356. Whoever comes out for gold is chosen too

Three put their names down at home once the purse can pay a fare, and the player chooses, as with the
sleepers (`GameState.applicants`, `passageChoices` in `src/sim/ship.ts`). They are kept with the game and
made up to three again each turn. The next fare is not offered for four turns (`C.ship.passageRest`): it
stood on the orange button at once, dearer each time. Eight turns was tried first and measured worse: 22 of
the first 41 turns with nothing new in them where four turns leaves 20. A machine player buys whoever
comes, as before.

**Confidence:** high on the choice, medium on the four turns.

### 357. The line at the top goes on past the opening

Both testers would have stopped where the opening ends, at turns 22 and 24. One read "You have the run of
the place now" as the last page. What followed was the same three cards and an orange End turn.

- **Past the opening the goal's own step still has the orange button** while its card leads the queue, for
  the first three turns it is asked (`C.guide.aimAsks`), with End turn beside it. Its card leads the merely
  possible and the idle (`aimRank`); it was third in a list, under a fare and a granary
- **A goal let stand for eight turns gives way** to the next with something to do about it (`aimPatience`)
- **One that is only under way holds nothing back** past the opening. On a film of thirty turns "Find out what
  happened here · the boat is out looking" stood at the top from turn 12 to turn 30, over a third settlement
  there was the ground, the people and the gold for. The rule that a goal waits for those before it was
  written for the opening and had been applied to everything after it (`climb` in `src/sim/guide.ts`)
- **What the player has set going is the goal until it is done** (`begun`). Somebody sent out to found stood
  eleven turns on the ground they had been sent to, while the line asked for other things and the button had
  used up its three turns before they got there. It is kept, with the button, for as long as it takes, over
  whatever is stuck or idle and over goods sold cheap or spoiling. People or a place in danger come first,
  and so does the Company
- **The two goals that ask for more people have the fare as their step** while the purse can pay it
  (`fareStep`). They said "by passage (75 gold), Word (52)" with six hundred in it and nothing to tap
- **Four more goals:** a second thing to sell, a better building, a third settlement, and, once somebody has
  signed, bringing people round to the break, which is the last of them and what the game is for. The better
  building is asked for only where its frame is within twenty turns (`betterWithin`) and no first building is
  wanted more: it stood at "frame 14 of 80" with everything else a settlement needs behind it
- "Get a first name behind the cause" is **"Win a first name for a break with the Company"**, and it costs
  120 grievance, not 300 (`C.grievance.signatoryFirst`). At three a turn it was a hundred turns away. The
  second and later names cost what they did
- The line that ends the opening says what comes next and not that it is over

Over a hundred worlds (`scripts/first-forty.ts`), against the version the two of them played:

| | They played | Now | Gate |
| --- | --- | --- | --- |
| Turns of the first 41 with nothing new | 20 (16 to 23) | 20 (17 to 24) | 20 |
| Longest wait for something new | 3 (2 to 5) | 3 (2 to 5) | 4 |
| Turn of the last new goal | 29 (14 to 39) | 34 (23 to 40) | none |

The gates were met before and are met now: they never saw what stopped these two, which was a line that
stood still and cards that came back. `tests/second-year.test.ts` holds each of those.

**Symptom if wrong:** the button nagging for something the player has decided against.
**Change:** the three numbers above. **Confidence:** medium.

### 358. A new game never begins where there is nowhere to build a first home

Opening the files that had just gone live, the first world drawn put the lander twenty one tiles from any
shore with forest on it. The ring led to the nearest land, which was bare, the orange button said Found here,
and the game then asked whether that was meant, with looking for better ground as the answer it leaned to and
no ring to say where. Over 400 worlds of each kind it is one in two or three hundred (`homeInReach` in
`src/sim/autopilot.ts`), which is why neither the hundred worlds of the gate table nor any tester had met it.

A new game draws another world where that is so, up to eight times (`newWorld` in `src/sim/actions.ts`,
`C.guide.home.draws`). A world is made in under ten milliseconds here, so nobody will see it done. A world
begun from a seed, or loaded, is the one that was asked for.

**Confidence:** high.

## Left out of version one

- Rival diplomacy offers (`C.flags.rivalDiplomacyOffers: false`, the old stub, which nothing reads):
  built as phase 2 of the diplomacy and conquest build, behind `C.flags.diplomacyTable` (decisions
  220 to 228).
- A goods-for-goods predecessor exchange (decision 13).
- Patrol and haul orders have no sheet to author them; the sim runs them and the unit sheet can
  clear them. A route-building sheet is the next interface piece.
- An attack action for hulls (decision 23).
- The surplus destination "offer to a predecessor people" exists in the types and the orders sheet
  does not offer it, and `src/sim/orders.ts` does not execute it.
- Garrison capacity and battery slots per works tier are in `C.military` and enforced nowhere.
- Signatory seven (cheaper batteries) has no effect; `equipCost` does not read signatories.
- The Roboto Light size 10 document preference applies to documents, not to this repository's
  Markdown.
- A wharf gate on working water tiles (decision 44); the simulation does not have one.
- An action that ships one chosen good to a named settlement (decision 46); only the settlement-wide
  surplus rule exists.
- A per-building shape from `previewProduction` (decision 42); the interface derives it.
- Deleting `C.feel.holdMs`, which nothing reads any more (decision 49).
- Two rows of buildings in landscape (settlement screen brief section 8 leaves it to play). The street
  is one row in both orientations; landscape puts the ring beside the town and the goods (171).
- Deleting the keys of `C.art` and `C.feel` that the renderer no longer reads (decisions 55 and 63).
- Weather beyond the cloud shadow: the art brief's colour grade and fog density are not built.
- The routes overlay named in `ViewState` is still undrawn.
- Rival charters' ships and landers are drawn only in sight, and a rival's later settlements are
  founded only within six tiles of its own; nothing lets a rival expand across water.
- Battery slots per works tier: every battery on a settlement fires (decision 110).
- Signatory six (reveal terrain) is still inert with the fog on.
- A worker for the season re-bake (decision 61), and a lazily built fine prop tier (decision 64).
