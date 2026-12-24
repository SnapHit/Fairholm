# Risks: where the bodies are buried

Written by the builder immediately after the build, before anyone had played it. This is the
knowledge that is cheap to write down today and expensive to reconstruct later. It is blunt on
purpose. `DECISIONS.md` has the judgement calls; this has the doubts, the shortcuts, the couplings
the structure does not show, and the rules nothing enforces.

---

## 1. What I am least confident in, ranked

These are finished and might be wrong. Unfinished things are in the README and at the end of
`DECISIONS.md`.

1. **The pace of the whole economy.** Growth needs 160 banked food and a settlement banks two or
   three a turn, so a birth every sixty to eighty turns. Word needs a consignment and the first
   passage costs 30 Word at one point per ten units of standard value, so the first immigrant needs
   roughly 300 units of value consigned. The autopilot had five people at turn 226 on a small map.
   On a 300-turn map the population may never reach the size the buildings assume (the tier two gate
   is five people, tier three is nine). Nothing in the briefs was checked against a turn count; all
   the rates were set independently and never summed. `C.labour.granaryThreshold`, `eats`,
   `firstPassageWord`, `passageWordStep`, `difficulty.*.wordPerValue`. **Changed 3 October 2026**,
   decisions 151 to 158: measured with three machine policies over whole games and tuned to the
   milestones in decision 158. Pop 25 comes at two fifths of a small game now; the first colonist
   at eighteen turns. Still untouched by a person.

2. **Grievance is too slow to reach the declaration in a normal game.** Two meeting-house workers
   gather six a turn (cap twelve), resolve needs 250 per head, the gate is sixty per cent. A
   settlement of five doing nothing else reaches it on turn 126 (pinned in `tests/pins.test.ts`); a
   real settlement with two civic workers out of ten reaches it around turn 400. On small and
   standard maps the declaration is therefore something the player forces late or never sees. The
   fleet it produces is small in proportion: 750 grievance gives 5.8 units on generous terms. The
   endgame the fiction is built on may be unreachable in play. `C.grievance.perWorker`,
   `maxPerSettlement`, `perPopulationForResolve`, `declarationGate`. **Changed 3 October 2026**,
   decision 153: 150 a head, scaled by the per-size pace factor and the terms; the competent policy
   opens the declaration at two thirds of the game on every size.

3. **The recall fleet is a skirmish.** `fleetBase` 4 plus 0.004 per grievance point means twenty
   units needs four thousand grievance on standard terms. Most games will face one or two waves of
   five. The narrowing approach, the blockade, the breach and the intervention are all built for a
   war that lasts; the numbers produce one that does not. Intervention, accruing three per meeting
   house a turn toward 1200, effectively never fires (see decision 22). **Changed 3 October 2026**,
   decisions 154 and 155: with resolve retuned the fleet is sixteen to nineteen on small and the war
   four waves; intervention at 360 fires around the third wave. The competent policy wins its war on
   every size at standard terms, and loses on punitive.

4. **Rivals are passive.** Relations reach war only through suspicion from raiders caught in the act
   (0.2 each, war at 1.0) or the player attacking. Raiders appear with probability 0.03 a turn across
   all rivals and are caught only when they lose. In the twelve measured runs to turn 480 no rival
   ever left peace. The war-party code, the threat cards and the rival-side combat are therefore
   reachable in practice only by the player starting a war. Expansion, meanwhile, is set by a cap
   (decision 15). On hard and punitive the rivals all declare against their own Companies by turn
   480, which is probably too often (0.004 a turn after turn 150 compounds to near certainty).
   **Changed 3 October 2026**, decisions 149 and 156: expansion runs against a drag and the cap is a
   backstop; crowding at six tiles and undercutting their trade make a rival tense before halfway in
   every measured run. War still needs proof, and the rivals' own declarations are unchanged.

5. **The predecessor economy is tiny.** Their purse starts at zero, so the first sale is bounded by
   `(0 + 200) / price` units: ten units of a twenty-gold good. The purse refills three a turn. Teaching
   is the real value; trade will feel like a gesture. `C.predecessors.*` and the purse literals in
   `src/sim/predecessors.ts`.

6. **Combat odds.** The tables match the brief and are pinned by sampling, but the experience of
   best-of-three with degrade-not-die has not been felt. Three militia against one regular in the
   open is about a one in five chance each; the player may read that as hopeless rather than as
   "raise works and use cover".

7. **The consignment office and the surplus rule share one code path** in `src/sim/market.ts` and
   both sell everything above a threshold every turn. With the office, threshold is
   `min(orders threshold, 60)`. A settlement producing a hundred linen a turn will crash its own
   price every turn, automatically, and the queue will not say so because automatic sales are logged
   as dispatch events, not as queue items. This is the dumping lesson taught by a machine the player
   did not watch. **Addressed 3 October 2026**, decision 150: every automatic sale writes the price
   effect to the dispatch, and a type one card names a good the player's own standing orders have
   walked well down. What remains is tuning the card's two thresholds by play.

8. **The queue rank formula makes persistence cosmetic.** `typeWeight` steps are at least 100 apart
   and `persistenceBoost` is 0.15 a turn, so a condition never climbs a type by persisting; it only
   reorders within its type. That may be what the brief meant. If it is not, `C.queue.persistenceBoost`
   is the knob.

9. **The crisis flag is unreachable.** It fires when more than eight type-one groups are shown, but
   grouping collapses every settlement's hunger into one group, every spoilage into one, and so on.
   There are four type-one groups in the whole game (`hunger`, `spoilage`, `threat`, `unitContact`).
   The "more losses than fit" banner will never be seen.

10. **The audio player has never played audio.** It was written to the feel brief and typechecks;
    headless Chromium cannot exercise it. Autoplay policy, the crossfade at the wrap, the two-element
    handoff and the visibility pause are all untested in a browser with a speaker.

11. **Worldgen site descriptions and validation** were tested for existence, not for honesty. "Good
    timber, poor ore, a river" is computed from reach-two tiles; nobody has checked that it matches
    what the player sees on the ground.

12. **The voyage and the fog have not been played.** Added 2 October 2026, and changed the same day
    for the fast lander. The lander sails six tiles a turn and sees three, and the splashdown is five
    to eight tiles from a viable coast (decisions 114 and 115): land is in sight within a move or two
    on any heading toward it, and on the rig's seed six viable sites lie within a turn's sailing. A
    player who sails straight away from land first still has only the haze to tell them so. Whether
    the turns before founding now feel like choosing, or are over before anything was compared, was
    judged from headless screenshots on one seed and from measurement, not from play. The haze's
    colours, the frontier's softness and the move's pace (`MOVE.tileMs`) were judged the same way.
    `C.lander.*`, `C.worldgen.sightedWithinMoves`, `FOG` and `MOVE` in `src/render/look.ts`.

13. **Battery fire is the first implementation of a rule the brief calls "automatic".** Decision 110.
    Half a hit a battery a turn, four hits to drive the Company's escort off, no slot cap. A
    settlement with four batteries lifts a blockade in two turns on average; one with none never
    does. `C.naval.batteryFire`.

14. **The plotted route has not been played.** Added 2 October 2026. Every move is now a hold and
    then a tap on the route's end or Go (decisions 127 to 133). That is one more touch than the hold
    that used to commit, for the most common action in the game. Feel brief section 8 already names
    the fallback: shorten the hold and strengthen the feedback before anything else. Whether the
    numbered turn ends read at a glance, and whether `C.feel.routeHoldFloor` is the right zoom to stop
    accepting destination holds, were judged from headless screenshots on one seed.

### The first forty turns, phase 1 (24 December 2026)

- **The ladder's rungs are read from many systems.** `src/sim/guide.ts` asks the market, the
  problems, the ledger and the labour code whether each goal is met or open. A change to any of them
  can leave a rung open and unmet for good, and while any of the first nine is, the opening never
  hands over: the orange button stays the next step and turns never run on. It happened twice while
  this was built (a handful of a crop held as a gift; an agreement asked for on turn 1).
  `tests/guide.test.ts` checks the hand over on one world only. `scripts/first-forty.ts` does not
  print it; a scratch run over 37 worlds found none stuck
- **What is held back is a list of keys.** `holdsBack` knows the cards a goal replaces by their key
  and group. A new card about the boat, the first cargo or a settler walking out would show beside
  the goal's own and say the same thing twice
- **The step never moves a unit, by convention.** `nextStep` gives `show` for a hold, and the test
  checks no step's action is a move. A new rung whose first choice is a move would break the three
  gestures without any type saying so
- **`state.goals` is written by `noteGoals` after every action,** and filled silently when a save
  without it loads (`fromSave`). A rung added later is announced, with its tick, in games that met
  it long ago, unless its `met` gives no words for that case, as looking in does
- **The first settlement's jobs are set once, at founding.** `openingJobs` puts two in the
  carpenter's shop; nothing takes them out when the building is done but the card that says frame is
  not being asked for
- **A run of spoilage rewrites a line of the dispatch.** Anything that keeps a reference to a
  dispatch entry across turns (the written playthrough did) sees the old one go
- **The camera goes back where it was when a sheet closes,** if a sheet moved it. Choosing a unit
  from a sheet clears that; anything else that means to leave the map somewhere new while a sheet is
  up has to clear `lifted` as well
- **The bar is three rows with a unit's card up and a step waiting elsewhere.** It fits at 320 by
  640 with a 20 pixel root font (`scripts/first-forty-layout.mjs`), with little to spare

### The first forty turns, phase 2 (24 December 2026)

- **Something new every four turns is not met after the ship's year.** 23 quiet turns of 41 against
  a gate of 20, and a longest wait of 5 against 4 (`DECISIONS.md` 321). The ship fills turns 0
  to 12; nothing in this phase fills 13 to 40, and phase 3's finds are what is expected to
- **Nobody has chosen who to wake with a finger.** The three offered are three kinds of help by
  construction (`sleeperTrades`), and no person has said whether it feels like a choice or a quiz.
  If the farmhand is always taken first, the choice is thin
- **The hold is a second price rule.** `C.ship.holdWeight` presses twice as hard while the ship is
  overhead, so a crop sold hard in the first year is cheap for a season after. That is the lesson,
  and it may also read as being punished for doing what the card said
- **A crowded place was silent for the whole of the game before this** and is a card now (decision 318).
  Its fix sends somebody away, which is right and may feel like a rebuke the turn after the game
  gave them the people. The threshold itself has never been tuned at the table
- **Trades moved every pin a little.** One more a turn at the work somebody knew is small, and it
  is everywhere: the turn loop pin was recorded again and two machine games changed their winners'
  margins. The pace windows held
- **A face that does not load is a figure, not a gap,** and that has been seen only by blocking the
  file in a rig. Twelve faces are enough for the ship's year and thin by the fortieth person
- **The hand over is two turns sooner** and still a cliff: after it "Nothing in the build order"
  stands unpressed for as long as the player presses only the orange button

### The first forty turns, phase 3: the old places (24 December 2026)

Added with the finds (`DECISIONS.md` 323 to 333). In the order I would worry:

- **The gate is met with nothing to spare:** ninety worlds of a hundred. It rests on the boat doing,
  in the game, what a copy of it did at the founding (`boatCourse`). Anything that changes how a
  ship explores (`nearbyFrontier`, the hull's sight, a lighter's speed), or what is known at the
  founding, moves where the first find should have been laid, and nothing but the hundred worlds
  says so. `tests/finds.test.ts` holds nine of twelve
- **The copy is `structuredClone` of the whole state,** once, at the founding. It needs the state
  to stay plain data, which the project's first rule already asks
- **Nobody has read the seven texts on a phone but in pictures,** and nobody has played to a third
  find by hand. The choices' worth is a guess: no machine player takes one
- **The near finds wait to be noticed.** Nothing in the opening sends anybody inland, and a find seen
  from the boat on ground it cannot reach is one line in the dispatch
- **A unit kept at a find has no moves, by `findsSystem` running first** in the turn. Moved later in
  the list it would be zeroed after the orders had already walked it away. Its wait is an order of
  `reserve` put on it and taken off; an order given by hand meanwhile is the player's and stays
- **A find's choice named `leave` is the one that leaves it for now.** The core works' own second
  choice was called that for an hour and could not be taken. A new choice must not be
- **`cargoGood` changed for every game** (decision 330): a first cargo is grown here or fills a hold. A
  settlement that holds a few of several things and grows none has no first cargo goal now, where it
  had one that could not be met
- **The buildings' sheet is 928 pixels tall where it was 788.** The seven are on it because the
  billboard shader takes two sheets. A third kind of picture on the map wants the third sampler
- **The props are laid again when a find comes into sight,** so its tile is bare: one rebuild of the
  map's props each time, never in a gesture, but a cost the map did not have
- **Rivals are kept off the finds by a prediction** of where their landers are bound. Where it is
  wrong the find is simply gone when they found, seen or not
- **A game loaded from before this phase gets what unexplored ground is left.** Late in a game that
  is a few finds in corners, and the first landing may be a long way from where anybody landed

### After the opening (25 December 2026)

Added with decisions 349 to 357. In the order I would worry:

- **Nobody has played the second year since it was changed.** Both testers of phase 4 stopped wanting to at
  turns 22 and 24; what they stumbled on is mended, and whether the next forty turns now pull anybody along
  has been measured in goals and new things, not felt
- **A goal that gives way may take the player's own plan with it.** Eight turns is a guess (`aimPatience`).
  Somebody saving for a passage who sees the line change to something else may think it was cancelled. It
  comes back when nothing else is left to do about anything
- **Feeding one place from another can hide a mistake.** The hunger card is quiet while food is on the road,
  so a village that will never feed itself looks well. Its own screen says whose food it is, and the card
  says so if the feeder runs out
- **`placed` is a claim about what the player meant.** Everybody they put somewhere is moved last for two
  years. A player who arranges everybody by hand leaves the cards nobody they like to offer, and some will
  say nobody can be spared
- **The first name at 120 is cheap for a machine player too.** The pins and the pace table held, but the
  consignment office comes sooner in every game, and with it the easy selling
- **Applicants are people made before they are met.** Three stand in `GameState.applicants` for as long as
  the purse can pay, and count among the faces given out, so the same face is less often met twice
- **A walk home joins at once now** (`comeHome`, from `moveUnit`). It was meant to since the beginning, and the
  code that did it could never run: the order it looked for had just been cleared. Anything that walks a
  colonist on to a settlement's own tile for another reason would lose them into it

### The moments, which nobody has watched on a phone

Added 25 December 2026 with the moments (340 to 348 in `DECISIONS.md`). In the order I would
worry:

1. **Whether they look made.** Every one was judged from strips of still frames drawn by a software
   renderer, never in motion at sixty frames a second. The lander's cloud is the likeliest to look like a
   cartoon; the walls climbing a frame are the likeliest to look like a wipe. The owner's film
   (`shots/moments/Fairholm moments.mp4`) is the only test
2. **What they cost on a cheap phone.** A moment on the map draws the whole map sharp for a second and a
   half, as the first lander's steam does for fourteen. The rig counts draw calls and its own time, which
   are small; it cannot say what a full frame costs on a phone's graphics chip. If a moment stutters,
   draw it at the moving resolution: in `Scene.startLoop`, count `playing === 'map'` as moving
3. **Which paintings a settlement shows changed** (decision 341), for every place and every rival, so that a
   frame and its building share a place. A place that looked one way on 24 December may show a different
   two of its buildings now
4. **A settlement's pictures laid again in the middle of a building going up** (any action does it) are
   found again by where they stand. A place whose layout changes in that second and a half would lose the
   picture, not the building
5. **The ship's stand in mark** is put into the top strip by the moments, not by the strip's own code. If
   the strip's clock is rearranged, look at `standIn` in `src/ui/moments.ts`
6. **The film's sounds are laid where the game asked for them on this machine**, where a turn takes a
   tenth of a second to work out. On a phone they are nearer the pictures, not further

### The sounds, which nobody who built them has heard

Added 24 December 2026 with the sounds (`DECISIONS.md` 300 to 308). In the order I would worry:

1. **Whether they sound like what they are.** Each is a model of the thing that makes the noise, and
   every measurement in `scripts/sounds.mjs` holds, and none of that says a creak sounds like a rope. The
   measurements catch a sound that is too loud, too long, harsh, lost or like another. They cannot catch
   one that is merely unconvincing. The owner's film (`shots/sounds/Fairholm sounds.mp4`) is the only
   test of that. The musket and the saw are the two I trust least; the knocks and the coins most.
2. **An iPhone.** Everything was run in headless Chromium. Not tried on a phone: that a context made in
   the first tap starts on iOS Safari; that it comes back after a call (the state is `interrupted`
   there, and the next tap asks again); that `navigator.audioSession.type = 'playback'` lets the sounds
   through with the ring switch off as the music is let through, and does not change how the music
   behaves; that a buffer at 32 kHz is accepted (as far as I know only rates under 22.05 kHz were ever
   refused, by older Safari).
   If a context will not wake outside a tap after its twenty second rest, a turn's sounds in a run
   are dropped until the next tap: raise `C.feel.sound.restAfterMs`.
3. **The phone's speaker is a curve in a script**, one rough one. A real phone may ring where this one
   does not. The levels against the music are right to a few decibels at best.
4. **The phrase reads the dispatch's words** to tell a fight (`exchanges`). A line reworded goes silent, and
   nothing fails. An arrival is told by counting people, so it does not depend on words.
5. **Three calls will double** when phase 4's pictures arrive and call `arrive`, `coins` and `finished`
   themselves, unless they are taken out of `turnBrought` then. The header of `src/ui/sound.ts` says so.
6. **Memory.** About six megabytes of takes kept ready. Lower `C.feel.sound.takes` to two if a phone
   minds.

## 2. What was rushed, and what more room would have bought

- **The sheets.** Every sheet exists and is reachable, but none of them was designed. The settlement
  sheet is a long scroll of sections; the workers sheet sorts by yield with a regex on its own text
  (`workersSheet` in `src/ui/sheets.ts`, see the `sort` on `textContent`), which is fragile and
  slow. **3 October 2026:** the haul circuit and patrol are authored in a mode from the unit's
  detail (decision 161), the offer destination works (160), and a good aboard can be offered for
  gold or for each good the people have (160). What is still missing: one more day on the
  settlement sheet alone.
- **Rival behaviour.** Rivals grow numbers, found settlements, sell into the market, and at war spawn
  single militia. They have no ships, no improvers, no roads, no response to being attacked except
  more militia. Observable depth was the brief's instruction; this is shallower than observable.
- **The fleet's narrowing approach** is drawn now (decision 111): the landers through the fog and
  the plausible coast tinted, narrowing. What is not drawn is any hint of the heading before the
  first turn's narrowing, and the tint at a third of the approach is faint enough to miss.
- **Naval.** Engagement rules are a sketch. Player hulls cannot be ordered to attack. Raiders go
  home after one raid by being deleted. Blockade ships never move.
- **Onboarding beyond the queue.** The intent ladder (fed, first consignment, second settlement,
  refine) and the one-sentence explanations are in; there is no guidance on the first hold, no
  highlighting of the first tappable tile, and the five lines over the splashdown are the only
  scripted moment. The lander's queue card says to tap it, hold where to go to plot a course, and tap
  the course's end or Go; nothing shows which way land lies, by design.
- **The return screen's "what moved"** takes the last three dispatch entries of the current turn,
  which after a reload is usually empty because the save is written after the turn's dispatch is
  already in the log for the previous turn. It works; it is often thin.
- **Massive maps**, landscape on a real device, iOS Safari storage limits, and the export share sheet
  were not exercised.
- **Telemetry** has no reader but the menu footer.

## 3. Hidden coupling

Places where a change in one file breaks something in a distant file without the structure saying so.

- **The paintings of buildings (DECISIONS.md 264 to 270), 13 December 2026.** Four things are held
  together by hand. `scripts/pack-buildings.py` writes the map's sheet, the street's pictures and
  `src/render/buildings-atlas.ts` in one run; a painting changed in `art/` and not repacked leaves
  all three stale together, and nothing in the build says so. The door table in that script is
  thirty-three numbers read by eye, each good to about a tenth: a number moved changes that
  building's size on the map, in the ring, on the street and in every sheet at once.
  `LINE_PIECES` in `src/render/sprites.ts` names a painting for every line and tier, and
  `tests/buildings.test.ts` holds it to both tables; a new building line with no painting fails
  there. And the ground's fade is a test of colour (`soften`): a new painting whose roof is pale
  dirt coloured, or whose ground is not grass or dirt, will fade or not fade in the wrong place,
  which only `art/settlement/contact-map.jpg` shows
- **The map's sheet of buildings is 436 kB and is fetched whole after the first frame**, whatever
  the game holds, where the sheet it replaces was 79. A first game needs perhaps a third of it for
  its first hundred turns. Splitting the later eras' eight paintings into a sheet of their own,
  fetched when a settlement first needs one, would take about 150 kB off that; it wants a third
  sampler in `billboards.ts` (the silhouette pass assumes every building is on sheet nought) and a
  sheet that can arrive in the middle of a game. Until a sheet arrives its settlements are not
  drawn at working zoom: their ring and banner are, and the buildings appear when it lands
- **A painting's foot is a guess.** `anchorY` is four fifths of the way down every painting, the
  near corner of a building standing on a patch, and `anchorX` the middle of its lower third. The
  sort between a unit and a building, the tap on a settlement and the shadow each casts all read
  it. It was looked at on six settlements and never measured a painting at a time
- **Where a coastal settlement's buildings stand depends on the drawn coast**
  (`groundFor` reads `heightAt`). Worldgen that moves the shore's wobble moves harbour towns'
  buildings with it. They are found the same ground every time for the same world
- **The street's pictures are plain images**, fetched when first shown. On a slow connection a
  building's lot holds its place (its size is in the table) and is empty until its picture lands;
  nothing draws a stand-in

- **The problems read ahead of the turn (DECISIONS.md 192).** `previewFlows` in
  `src/sim/settlement.ts` mirrors `produce` in the same file, and the spoilage forecast in
  `src/sim/problems.ts` adds the standing orders' sales (`standingSale`, shared with the market
  step) and the ship rule's (`shipRuleState`, shared with the orders step). Change how production,
  consignment or shipping works without changing `previewFlows`, and a card warns of a loss that
  will not come, or misses one that will. The offer rule's one good a turn is not forecast.

- **Diplomacy's ledgers decide the rivals' relations (DECISIONS.md 208 to 215).** `Charter.relation`
  is still the field the war parties, the raiders, the route's odds and the fleet read, and with
  `C.flags.diplomacy` on it is written by `rivalTurn` in `src/sim/diplomacy.ts` from the sum of
  `ledger()`. A new line that holds "while it lasts", added to `ledger()` for any reason, moves
  relations and with them raids and war. An attack still sets `relation` to war directly in
  `src/sim/military.ts`; the ledger notices because it reads the field. Phase 3 should make that one
  path.
- **Contact reads what the fog writes.** A charter is sighted when a settlement of its own has
  `seen.turn` equal to this turn, a Crew settlement when its `seenTurn` is. Anything that sets
  `seen` to the current turn is a sighting, which is why a settlement shown on a map
  (`showSettlements` in `src/sim/meetings.ts`) is marked as seen the turn before. Sight by the
  player's settlements of a unit that walks past and out again within one turn is missed; the
  settlements of that charter will be seen soon enough.
- **A first meeting's answers are numbered as offered.** `answerMeeting` takes the place of an
  answer among those the script offers now, and two answers are left out until
  `C.flags.diplomacyTable` is on, so `PartyRecord.answer` from this phase names a different answer
  once phase 2 switches the flag. Nothing reads `answer` yet; whoever first does should store the
  answer's label or a key instead.
- **The old-save fixture.** `tests/fixtures/save-schema2-main-d7ffd8f.json` was written by the code
  on `main` at that commit and must never be regenerated by this branch: its worth is that an older
  build wrote it. If `WORLDGEN_VERSION` ever moves, the fixture is turned away by design and the
  test that loads it must be retired with a note, not patched.

- **A first meeting stops the turn in the interface, and so stops any rig that ends turns through
  it.** `App.endTurn` returns without ending the turn while a meeting is open (DECISIONS.md 210,
  216). The smoke test and the older shot rigs press End turn through the app and answer nothing;
  they pass today because their seeds meet nobody in the turns they play. A rig whose game sights
  someone must answer first (`app.answerMeeting(0)`), as `scripts/shots-diplomacy.mjs` does, or it
  will sit on one turn. The simulation's own `endTurn` action is not refused, so tests are safe.
- **The table's terms are spread over five places that must agree (DECISIONS.md 220 to 222).** A new
  term needs its kind in `TermKind` and where it sits in `TERM_SIDES`, its worth in `termWorth`, what
  bars it in `termProblem`, what striking it does in `strike`, its words in `termName` and
  `src/ui/table.ts` (`termLines`, `TERM_ICON`), and, if it lasts, its line in `termLine`
  (`src/sim/diplomacy.ts`), its names in `AGREED` and `agreementLong`. TypeScript catches a missing
  case in the switches that return, and not the ones that fall through
- **A deal's worth is read live, so an offer can go stale.** A rival's offer is weighed when it is
  sent; the card's Accept strikes it three turns later without weighing it again (what they offered,
  they stand by) but still refuses where a term can no longer be met, for want of goods or gold. The
  card then stays as it was until its time runs out
- **A promise reaches into three other systems.** A price kept up is checked in `consign` and
  `ordersSell` (`src/sim/market.ts`), in the spoilage check (`src/sim/problems.ts`) and in the
  rivals' coupled selling (`src/sim/rivals.ts`). Ground pulled back from is filtered in
  `workableTiles` (`src/sim/labour.ts`), which everything that assigns work reads. A place that
  sells or assigns without going through those would break a promise silently
- **War with a rival is decided in four places.** A rival declares in `rivalTurn`
  (`src/sim/diplomacy.ts`); an accusation, a raider caught and a pact stood by set it in
  `src/sim/word.ts`; a pact between rivals sets it in `src/sim/between.ts`; an attack and a joint
  war set it in `src/sim/military.ts` and `src/sim/table.ts`. What falls with the peace
  (`warEnds`) is swept up each turn by the `word` system rather than called from each, so it is a
  turn late where war comes by an action
- **The deal being built lives in the interface, not the state** (`drafts` in `src/ui/table.ts`), one
  a party. It survives Undo and a new game in the same tab; a stale term then shows as one they
  will not take, with the tap that removes it
- **The rivals' purses are `Charter.gold`**, which nothing used for a rival before. It gathers each
  turn in the `word` system and is capped by their people
- **The shot rig serves the source through Vite, so a file saved while it runs reloads the page**
  and the rig loses its game. Do not edit `src` during a run of `scripts/shots-diplomacy.mjs`
- **The portraits are found by name.** A party's painting is `public/portraits/<name>.webp` and its
  badge `<name>-badge.webp`, the names coming from `C.diplomacy.portraits`, the Crew's four crops and
  `assessor`. Nothing checks the files exist; a missing one is a broken picture in a sheet.
  `scripts/shots-diplomacy.mjs` fails on a picture that did not load.
- **A war's record trails the relation by up to a turn (DECISIONS.md 229 to 234).**
  `Charter.relation` is still set in the places listed above. The record in `diplomacy.wars` is
  begun at once where the player starts a war (`declareWar`, an attack, a joint war, a pact stood
  by) and otherwise by the `conquest` system at the end of the same turn, which also names the
  rival's aim and ends a record whose charter is no longer at war. Anything that sets a charter to
  war and reads `warWith` in the same step sees none; `moveMeter` does nothing without one
- **A settlement can now be owned by one charter and held by another.** `Settlement.owner` is
  whose it is; `occupied.by` is who holds it. Production, spoilage and the settlement's problems
  skip a settlement of the player's that is held; a rival's that is held does not grow. Everything
  else still reads `owner` alone: the map's banner, the crowding count, the founding spacing, a
  line's reach, the Company's wave targets. `holderOf` in `src/sim/war.ts` is the one place that
  answers "whose is it for now", and the siege, the fall and the aims go through it
- **A rival's conduct in a war is in `src/sim/military.ts` (`rivalMoves`, `rivalTarget`), its
  reasons in `src/sim/conquest.ts` (`rivalAim`, `sue`), and the two must agree** on when it has
  what it came for (`theyHaveWon` in `src/sim/war.ts`): `rivalTarget` sends its soldiers home at
  the same moment `sue` sends word. A change to one without the other gives a rival that asks for
  peace while still marching, or stands still and says nothing
- **Peace is struck through the table** (`strike` with a truce): it ends the war's record, settles
  what was held and sends their soldiers home. The two ways round the table (`plainPeace` in
  `src/sim/conquest.ts`, for a charter never met or brought in by a pact) repeat those steps by
  hand
- **The player's first settlement cannot be taken by a charter**, by three separate refusals:
  `rivalAim` never names it, `rivalMoves` never storms it, and the siege's turn ends the war on
  terms instead of letting it fall. The Company still takes it, which is how the game is lost
- **An empty settlement of the player's is possible** (a fall's people let go). Production,
  growth and the build order run with nobody in it; the `empty` check is what tells the player

- **Signatory indices are hard-coded in seven files.** `SIGNATORIES` in `src/sim/grievance.ts` is
  the list; its effects are checked by bare integers elsewhere: 0 and 9 in `src/sim/settlement.ts`
  (`buildable`), 1 in `src/sim/market.ts` (`buyPrice`), 3 in `src/sim/orders.ts`, 4 in
  `src/sim/settlement.ts` (`foundSettlement`), 7 and 8 in `src/sim/military.ts`, 11 in
  `src/sim/labour.ts` (both passage costs), 2, 5, 7 and 10 in `grievance.ts` itself, and the UI
  reads the list by index. Reordering the list, or inserting a thirteenth, silently changes what the
  signatories do. A named enum would fix it.
- **Forest placement, `forestClearsTo`, and the save's delta list must agree.** Worldgen places
  forest on ground that clearing changes on roughly twenty tiles of a standard map;
  `C.terrain.forestClearsTo` changes the terrain on clearing; `DELTA_FIELDS` in `src/io/save.ts`
  does not include `terrain`. So a cleared tile's new yields revert on the next load. This is a
  live bug, documented as an expected failure in `tests/pins.test.ts`. Fix in either place, but
  know that both places exist.
- **`C.flags` is copied into `state.flags` at creation and then ignored.** Every system's `enabled`
  and every sheet reads `C.flags`, the constant. A saved game's `flags` field controls nothing except
  `worldgenProblem`. Anyone who toggles a flag on a saved state and expects a change will be puzzled.
- **Queue group names are free strings shared by three files.** `src/sim/settlement.ts`,
  `orders.ts`, `grievance.ts`, `military.ts`, `naval.ts`, `predecessors.ts`, `rivals.ts`,
  `market.ts`, `fleet.ts` and `queue.ts` each invent group keys; `GROUP_TITLES` in `queue.ts` maps
  some of them to plural titles; `app.ts` marks `explained[group]` by the same string; the
  adversarial test lists them by name. A typo makes a new group with no plural title and no explain
  suppression, and nothing notices.
- **Condition keys are the same kind of string.** `settlement.conditions['buildBlocked']` is set in
  `settlement.ts` and read in `settlement.ts`; `orderBlocked` and `orderUnsatisfiable` are set and
  read in `orders.ts`; `hunger`, `spoilage`, `idle`, `reviewOrders`, `growthAsk`, `purposeLost` are
  set in one function and read in another. They are the only stored queue input and the save keeps
  them, so a renamed key strands old saves with a condition nothing clears.
- **`consume` sorts the colonist roster in place** when someone starves
  (`st.colonists.sort(...)` in `src/sim/settlement.ts`). The UI's workers sheet and the
  `assignWorker` and `educate` actions address colonists by array index. A starvation event while a
  sheet is open can reassign the wrong person. Also `defaultJob` and `autoAssign` depend on roster
  order for tie-breaks, so a sort changes who gets which tile.
- **`renderQueue` writes state during render.** `src/ui/app.ts` calls
  `applyAction(markExplained)` while building the queue panel so the explain sentence shows once.
  It goes through `applyAction`, so the rule holds technically, but it is a mutation inside a render
  and it is not undoable or snapshotted. A future "render is pure" assumption will break here.
- **The pristine-world cache in `src/io/save.ts`** keys on `settings` minus `audio`, `pace`,
  `firstGame`, `difficulty`, `turns` and `crossing`. If a new `Settings` field ever affects worldgen
  and is added to that exclusion list, two games with different worlds share a cached pristine and
  the delta diff is wrong. If it is not excluded, the cache just misses. The safe direction is to
  exclude nothing new.
- **`charter.unlocked` and `charter.explained` are `Record<string, boolean>`.** The onboarding
  gates (`market`, `orders`, `grievance`, `signatories`, `predecessors`, `rivals`, `military`,
  `naval`, `fleet`, `demands`) are strings set in nine files and read in the queue items. A typo
  means a system that never unlocks and never says why.
- **Settlement id equals array index; charter id equals array index.** `settlementOf`, the
  `settlement` field on queue items, `transits.to`, `orders.surplus.destination.settlement`,
  `growth.settlement`, `tile.worked` and every sheet assume it. Never remove or reorder a settlement;
  a captured settlement keeps its index and changes owner for exactly this reason.
- **Owner `-1` is the Company** everywhere, by convention: units, `isHostileTo`, `ownerName`, the
  renderer's colour lookup, the picking sheet's label. A new owner value (a fallen rival's Company
  holdings, say) would need every one of those touched; the renderer would crash on
  `s.charters[owner].colour`.
- **Difficulty's `startingColonists` are the lander's passengers.** `createGame` puts them aboard;
  `found` makes them the settlement. There is no spare colonist unit any more (decision 100). The
  grievance gate test depends on the five of standard terms.
- **`App.found` predicts the ids the `found` action will give the new settlement and the boat**
  (`settlements.length` and `nextId`) so the beaching can hold them at nothing before the action
  runs (decision 109). Anything that creates a settlement or a unit inside `found` before those two
  breaks the fade silently: the wrong pictures fade in.
- **The fog's visibility texture is written by the renderer from `tile.explored` and `sightMask`**
  after every state change, and `reveal` in `src/sim/fog.ts` is what sets `explored`. `applyAction`
  and `runTurn` both call `reveal`; a new way of moving a unit that bypasses `applyAction` leaves
  ground the unit stands on unexplored and drawn as haze under it.
- **The fleet cadence reads `waves.length`** to decide when the next wave is due; the win check
  reads the pool and the units. Both are in `fleet.ts` but `military.ts` removes Company units and
  `naval.ts` removes blockade ships, so the win condition is spread across three files.
- **Rivals' landers sail and found inside the rivals system** (`rivalVoyages`), by the autopilot in
  `src/sim/autopilot.ts`, which is also what the tests use to get a game ashore. A change to the
  autopilot's site score moves every pin at once and changes where every rival settles. They are as
  fast as the player and keep clear of the player's lander by `C.rivals.playerLanderClearance`
  (decision 124); on small maps one in thirty still comes ashore four tiles from the player.
- **`withTerms` in `app.ts` wraps any word that is a glossary key.** The glossary keys include
  every good, `turn`, `free`, `master`, `works`, `quality`. Adding a key such as `the` or `turn`
  variants would make every card a mess of dotted underlines; adding `free` already underlines the
  word free in ordinary prose.
- **`GOOD_NAMES`, `TERRAIN_NAMES`, `FOREST_NAMES`, `PRIME_NAMES`** in `src/ui/sheets.ts` and the
  building names in `C.buildings.lines` are the only place ids become words. A new good or prime
  with no entry renders as `undefined`.
- **The telemetry hook for turn seconds** reads the queue derived before the turn, so the "queue
  length per turn" metric is the queue the player saw, not the one produced. That is the right
  metric, but it is the opposite of what the name suggests.

- **The canvas writes linear output, and three.js's own conversions are compensated by hand**
  (decision 165). Every material on the map is one of our shaders, which write display values
  straight out and are never converted; the clear colour and the two built-in materials of the
  selection marks are passed through `displayColour` in `src/render/shading.ts`. A new built-in
  material, a scene background or a three.js fog added without it comes out darker on the map than
  its hex. The ring and the map would still agree with each other, which is the point of the switch,
  but both would be wrong.
- **The ring's props are the map's props only because every prop is placed from its own tile's
  seed** (decision 166). `buildProps` with a window places the twenty-five tiles round a settlement
  and gets exactly the map's props on them; a sequential random stream inside `buildProps`, or a
  prop whose placement depends on a tile outside the window, would make the ring's trees differ
  from the map's without any error.
- **The ring's terrain band assumes the index runs row by row** (`rowRange` in
  `src/render/terrain.ts`). Chunking or reordering the terrain's index without updating `rowRange`
  leaves the ring with holes in its ground.
- **Three interface mirrors of the turn's arithmetic.** `buildingOutputs` mirrors
  `previewProduction` (decision 42); `centreYield` mirrors the free yield of a settlement's own tile
  in `produce` (decision 169), which `previewProduction` leaves out; `goodsShelf` mirrors production
  less what the buildings work up (decision 173). A change to the turn's production must move all
  three, or the pills and the bars say something the turn does not do.
- **The ring picture's cache key** (decision 168) is everything found that changes the picture
  within a turn: the settlement, the turn, the size, the buildings drawn, the population, the units
  in view and the renderer's epoch. Anything missing shows a picture a turn stale. Known and left:
  which way a unit faces, and the drift of the cloud shadow, both cosmetic.
- **The map draws no frame while the settlement screen covers it** (`Scene.setCovered`, decision
  174). Work that waits for the next frame waits until the screen closes. The first shadow bake does,
  so a ring drawn after a context was restored behind the screen would have had no shadows, found by
  reading rather than seen; `drawRing` now does the bake itself. Anything new hung on `draw` needs
  the same thought.
- **The goods shelf's tick and the build catalogue mirror the simulation by hand.** Added 21
  November 2026. `ruleStarts` in `src/ui/selectors.ts` restates when three systems act on a good's
  surplus: the market system's consignment in `src/sim/market.ts` (the doubled keep for a building's
  input and for horses, the lot, the full store's minimum sale, the office's threshold, the goods a
  settlement-wide rule keeps), `shipSurplus` in `src/sim/orders.ts` and `offerSurplus` in
  `src/sim/predecessors.ts` (both a literal ten, mirrored as `SURPLUS_SHIPMENT_MIN`). `catalogue`
  restates the filters of `buildable` in `src/sim/settlement.ts` to say why a line is gated. Change
  any of them and the tick moves to the wrong place, or a gated card gives the wrong reason; nothing
  fails. `centreYield` and `goodsShelf` were already this kind of mirror (decisions 169 and 173).
- **A Crew settlement that is gone stays in the list (DECISIONS.md 239).** A settlement taken or
  joined keeps its place in `s.predecessors` with `gone` set, so that indices and saved ids hold.
  Every loop over the list has to skip it: trade, offers, the ledger's ground, the queue, the map,
  picking, the machine players. Phase 4 found each by search, and nothing but a test of the one
  loop would notice a new one that forgets. `stands(p)` in `src/sim/crew.ts` is the question to ask.
- **Hoards and people come from a hash of the id and tile (239).** `fraction` in `src/sim/rng.ts`.
  Change the label, the id or how worldgen places them and every hoard in every saved game changes
  with it, silently, unless that settlement had already stored one.
- **A break made good is a derived ledger line (246).** `settled` is worked out each time from the
  break still remembered and the mark set when it was paid; it is not stored as a weight. Anything
  that changes how standing is summed, or `warAt`, has to keep `breakBehind` in
  `src/sim/ultimatum.ts` agreeing with it, or a paid ultimatum is asked again or leads to war.
- **One card a party.** `rivalTurn` returns early while an ultimatum is open, so a charter with one
  waiting proposes nothing and warns of nothing else. A deadline lengthened in `C` silences it for
  as long.
- **The machine players' stance is module state.** `policyTurn(s, kind, { stance })` sets a
  variable in `src/sim/policy.ts` for the length of the call. Two games interleaved inside one call
  would share it; nothing does that today.
- **The fight with a warden is reckoned before word of it goes round (241).** `attackCrew` in
  `src/sim/military.ts` works out both strengths and only then calls `strikeAt`, which raises their
  alarm and so their wardens. Reorder them and the odds on screen are no longer the odds fought.
- **Crew word expires in the charters' loop.** `src/sim/word.ts` handles `join`, `joinDue` and
  `ultimatum` in the same expiry pass as a charter's proposals. A new kind of word from a party
  that is not a charter needs its own silence there, or silence does nothing.
- **The competent small game on the seed `pace` is won narrowly (259).** One draw more or fewer
  from the play stream before its war loses it the Landing. The pace test does not assert the win;
  the gate reads it off the table.
- **A charter's hull with `pledged` set is not a raider (DECISIONS.md 256).** `navalSystem` moves
  every hull a charter owns as a raider and skips these by that one field. Anything new that loops
  over a charter's ships (a blockade rule, an attack for hulls, sight) has to ask `isPledgedShip`,
  or the ships that came to help raid the player's lighter. They go home in `fleetSystem`, which
  must run before the naval turn in a turn their charter goes to war.
- **A warden has no colonist inside (257).** `disband` removes one and returns nothing; `degrade`
  sends one home. Code that turns a beaten or stood-down unit back into a person must not assume
  `u.colonist`. The interface offers Stand down only where there is one.
- **The assessor's goods are chosen by a rule the card restates (253).** `goodsForDemand` is read by
  the card, the sheet and the action, each afresh, so what is named is what is taken only while
  nothing changes the stores between the tap and the action. Nothing does within one action.
- **The charge can be a half point.** `points` in `src/sim/company.ts` shows it; the places that
  still round (the market sheet, the glossary, the Company's chip) show 6.5 as 7.
- **The dispatch's leading icon reads its sentences.** `dispatchIcon` in `src/ui/pictures.ts` finds
  the first good a line names, and "passage", "Word", "signed" and "declar" in its words. A line the
  simulation rewords may lose its icon or take another's. The cost is an icon, never a fact.

## 4. Invariants held by convention, not by types or tests

A future agent could violate any of these and neither the compiler nor the suite would notice.

- **`/src/sim` imports nothing from `/render`, `/ui`, `window` or `document`.** Enforced by a grep
  in the build notes and by the fact that the tests run in Node. There is no lint rule and no test
  that fails on a stray import of `three`.
- **Nothing writes to `GameState` except `applyAction`** (and the systems it runs through
  `endTurn`). The UI honours it; the tests do not (they mutate freely, by design); `App.undo`
  replaces the whole object; `App.newGame` and `importSave` do too. Nothing freezes the state.
- **The queue is derived, never stored.** `opportunitiesShown` and `settlement.conditions` are the
  only stored inputs. Anyone who adds a `queue` field to the state to "cache" it breaks the design
  and the save, and no test would catch it unless the stress test happened to differ.
- **Two RNG streams, and systems use only `ctx.rngPlay`.** A system that calls `next(s.rng.world)`
  during play advances the world stream, which is saved, and the next load regenerates a different
  world... no, it regenerates the same world because worldgen reseeds from the seed string, so the
  damage is silent: `rngWorld` in the save becomes meaningless. There is no test that `s.rng.world`
  is untouched after a turn; there should be.
- **Every number lives in `C`.** Violated already by: the layout split `0.58` in `app.ts`; the
  marker hit radius `18..34` in `picking.ts`; the arrival zoom `working * 0.75`; the surplus
  threshold chips `[20, 40, 60, 100, 150]` and the consign default of two lots in `sheets.ts`; the
  war-party chance `0.08` and cap `strength / 4` and the rival building chances in `rivals.ts`; the
  launch chance `0.6` and intervention accrual `3` in `fleet.ts`; the transit speeds `2` and `4` and
  the hostile radius `3` in `orders.ts`; the resist formula, the sack fraction `0.5` and the ambush
  terrain set in `military.ts`; the purse rule `(wealth + 200) / price`, the `0.35` and `0.1` wealth
  changes and the `+3` refill in `predecessors.ts`; the raider go-home rule in `naval.ts`; and most
  of the renderer's sizes and jitters. `TUNING.md` lists the ones that matter for play.
- **Settlement and charter ids equal their array indices.** See section 3.
- **`SIGNATORIES` order is the effect table.** See section 3.
- **`setStandingOrder` takes `value: unknown`** and stores it without checking its shape. A sheet
  bug writes a malformed surplus rule into the save forever.
- **Queue item keys are unique.** Assumed by dismiss and by the fold; violated today by the threat
  item (keyed by settlement, not by hostile unit), documented as an expected failure in
  `tests/pins.test.ts`.
- **Each queue group has a plural title in `GROUP_TITLES`** if it can hold more than one item.
  Groups without one fall back to "N items: first title".
- **`explain` is one sentence, shown once, per group.** Nothing checks it is one sentence.
- **The save schema.** `SCHEMA_VERSION` is 2 since the fog opening, and the local storage key
  carries it. `readLocal` also finds a save under any earlier key so that the boot can refuse it in
  words and clear it (decision 113). The next field added must either tolerate its absence or bump
  the version; nothing reminds anyone.
- **`forestClearsTo` agrees with worldgen's forest placement.** It does not, see section 3.
- **Garrison capacity and battery slots** (`C.military.garrisonCapacity`, `batterySlots`) are
  constants nothing reads. A tuner will change them and see nothing happen.
- **The forbidden vocabulary.** Enforced by a grep at build time and by whoever reads the diff.
- **No em or en dashes.** Convention.
- **The turn order in `src/sim/systems.ts`** matches build specification section 6. The fifty-turn
  pin in `tests/pins.test.ts` is the only thing that would notice a reordering, and it would notice
  it as a diff without saying why.

## 5. Where the code diverges from the briefs

Including the simplifications. Decisions with a number are explained in `DECISIONS.md`.

- **A door is not a colonist's height against the figures** (264). The paintings are cut to one
  door between themselves, as the diplomacy and conquest build brief asks; a figure on the map
  stands about three doors tall and one on the street two and a half.
- **Settlements are no longer a kit of roofs** (265). Art direction brief sections 6 and 10 still say
  they are, and the settlement screen brief still waits for three sheets of six; the build brief's
  section 5 replaced both at the owner's request without reopening them. Each wants a dated line.
- **The ironworks and the shipyard are drawn to fit the street**, at 0.88 of the one scale (267).
- **Hold-ring feedback is under the thumb.** The interface brief says selection feedback appears
  above the touch point, never under it. `#holdring` in `style.css` is centred on the contact point.
- **Player hulls cannot attack.** `attackWith` requires `isArmed`, which excludes hulls. The naval
  brief's "speed decides who can bring whom to action" is one-directional: raiders choose, the
  player never does.
- **Garrison caps and battery slots per works tier are not enforced.** Constants exist; nothing
  limits how many units sit inside a palisade or how many batteries count.
- **Signatory seven (cheaper batteries) grants nothing.** `equipCost` ignores signatories.
  Signatory six (reveal terrain) is still a no-op with the fog on; nothing reads it. The build
  specification said effects beyond the first four may be inert; the first four all work, and eight
  of the remaining eight work, with these two exceptions.
- **The clerk rule has no teeth.** `clerksRequired` only excuses that many idle colonists from the
  idle card. `clerkShortfall` is never read, so administrative overhead does not reduce output. The
  colonists brief describes it as a soft pressure on size; here it is a label.
- **The press worker adds half a share of grievance** on top of the press multiplier. The brief has
  the press as a multiplier only. Small, and in `grievanceGathered`.
- **Haggling is unlimited.** The brief allows one haggle per transaction; each offer action carries
  its own haggle flag and there is no memory, so a player can haggle every time. The success roll is
  play RNG so it cannot be save-scummed, which limits the damage.
- **Predecessor trade is gold, not kind** (decision 13). **The "offer to a predecessor people"
  surplus destination is never executed** by the orders system.
- **Transits are abstract** (decision 5); the turn-queue brief's haul circuits with a risk posture
  exist only for hand-equipped haulers, and no sheet authors a circuit.
- **Blockade is adjacency**: a hostile armed ship on a water tile beside a settlement, the
  Company's always, a rival's only when flagged (military brief section 9 as changed). **The Company
  sacks rather than holds** (decision 20). **Intervention** is a flat accrual (decision 22).
- **Rival declarations** on hard and punitive resolve by a coin weighted on strength, at random,
  with no war on the map. The rival charters brief describes a war the player can see.
- **The market's rival coupling** adds 0.3 of each rival's sales as pressure on two random goods a
  turn, not on the goods the rival actually produces. The brief's "market footprint" was by
  production; here rival production is abstract, so the goods are drawn from a fixed list.
- **Spoilage** applies to everything but food above the storage cap at the end of the turn, with no
  grace period. The remaining systems proposal implied a per-good rate; this is a hard cap.
- **Imported machines** fail on a rising chance with age; the proposal gave no curve, so it is
  linear in `consume`.
- **The narrowing approach** excludes a share of the remaining coast tiles each turn at random
  rather than by distance from the wave. The brief wanted the coast to rule itself out plausibly.
  What is drawn (decision 111) is honest about what the simulation knows, so the tint can shrink
  away from the landers rather than toward them.
- **Season affects only colour.** The session brief says so; some readers expected yields.
- **"Everything reachable lives in the bottom third."** The speaker icon and the intent line are
  at the top, per the feel brief's own exception for the speaker; the intent line is editable from
  the top.
- **The return screen** shows three queue titles and the last dispatch entries, not the brief's
  "what moved" as a narrative.
- **Overlays** are territory, yields and threat; the routes overlay named in `ViewState` is not
  drawn.

- **The Crew do not sit at the table, and a kept settlement of theirs that rises is not theirs
  again** (decisions 243 and 244). Both are where the diplomacy build's brief and the code part,
  and both are said in the phase 4 report for the owner to rule on.
- **Wardens are a number, not units** (240). Nothing of theirs stands on the map or on the units
  sheet until phase 6 draws them.
- **The settlement screen's far end shows land units only.** The brief names "a hull at the wharf"
  among the units standing there; hulls never stand on a settlement's tile (decision 101), so none
  is drawn. The brief carries a dated correction.
- **Food on the goods strip is the bank toward the next colonist**, not `stock.food`, which the
  simulation never fills (decision 173).

## 6. What the tests do not cover

Honestly: most of the product surface.

- **The entire interface** except the ten acceptance checks in `scripts/smoke.mjs`, which is not
  part of `npm test` and needs Playwright and a Chromium download. No test touches a sheet's
  contents, the glossary, the stacked-unit chooser, the hold ring, the path preview, the undo stack,
  the return screen, the end screens, the menu, import from a file, or landscape beyond "the class
  is set".
- **Audio.** Nothing, for the music. The sounds of things happening (24 December 2026) have
  `tests/sound.test.ts` for what is plain arithmetic, and `scripts/sounds.mjs`, which is not part of
  `npm test`: it measures each sound and taps the real page in a headless Chromium. Neither can hear.
- **The renderer** beyond "it drew frames without a page error and used nine draw calls". No
  screenshot comparison, no test of the LOD hysteresis, the deferred rebuild during a gesture, the
  overlays, or context loss in a real browser.
- **Predecessor actions.** Zero tests call `offer`, `learn` or `stationAgent`. The alarm and closure
  logic, the preference rotation and the gift are untested.
- **Naval.** Zero tests of `buildHull`, `engage`, raider spawning, repair, cargo capture. Battery
  fire, the blockade by adjacency and the wave's approach are tested in `tests/war.test.ts`.
- **Rival war parties, rival declarations, relations changing.** The rivals test checks counts and
  the absence of crashes only; in it no rival ever left peace.
- **Siege breach, sacking, the loss condition, the landing falling, capture.** The autopilot in
  `tests/systems.test.ts` happened to lose the landing once; nothing asserts the mechanism.
- **Intervention.** Never triggered in any run.
- **Education, imported machines, storage tiers, spoilage amounts, growth "send to", transits
  arriving and being blocked, standing orders changing output, review-orders, demands accepted and
  refused (effects on charge and embargo), embargo shield, signatory effects other than one and two.**
- **Worldgen fallbacks**: the promoted-cove path and the `worldgenProblem` flag are not exercised
  by a seed known to need them.
- **Massive maps.**
- **Export and import** in the sim tests (the smoke script covers them in the browser).
- **Telemetry counters**, including the two added for the opening (the turn the first settlement
  was founded and the turns at sea before it).
- **The renderer's fog**: that a unit out of sight is not drawn is asserted only through
  `unitVisible` in the simulation, not by reading a frame back.
- **Determinism of the world stream** across play (that `s.rng.world` is untouched by a turn).
- **The queue's opportunity lapsing** (`noteUnresolved` counting appearances) and the `dismiss`
  action's effect on subsequent turns.
- **Any balance claim whatsoever.** The pins say the formulas do what they did on this build; they
  say nothing about whether those numbers make a good game.
- **The settlement screen** has no unit test: `scripts/settlement-view.mjs` is its test, in a
  headless browser, with real touches for assigning, reassigning and picking, and its pictures are
  the evidence. It measures the ring's cost under a software renderer only; nothing has measured it
  on a cheap phone (decision 166).
