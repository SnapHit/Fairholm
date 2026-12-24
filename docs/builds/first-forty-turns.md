# Build brief: the first forty turns

Written 24 December 2026 for a run of four coding phases, one session each. The owner approved the plan
that day. `CLAUDE.md` overrides anything here. Where this file and a design brief disagree, this file
wins for the passages named in section 3, and the design brief wins everywhere else.

## 1. The goal

Somebody new, on a phone, with nobody to ask, knows what to do on every one of the first forty turns.
Something new happens every few turns. The country gives them reasons to go and look at it. What they
do answers back, in picture and in sound. At turn forty they want turn forty-one.

The owner has played the opening three times and stopped each time inside the first few minutes, at
something the tests could not see: text too small, a map that scrolled the wrong way, no way to choose
where to settle, a crop nobody explained. So the measure of this build is a person at a phone, not a
green test.

## 2. What is wrong, measured

`npx vite-node scripts/first-forty.ts` plays a hundred worlds on a first game's terms (small map,
generous charter) for a player who sails where the ring says, takes every card's first suggestion, and
walks settlers to marked ground. Turns count from founding. Middle world, with the tenth and ninetieth
of a hundred in brackets. **Run it before you start and after every change that touches the opening.**

| Measure | 24 December | Gate, and the phase that owns it |
| --- | --- | --- |
| The ring leads to ground with no forest | 57 of 100 | 3 or fewer (1) |
| Half or more of the people start on a cash crop | 47 of 100 | none (1) |
| Cards buy a good, then sell it within five turns | 57 of 100 | none (1) |
| Kinds of card met by turn 5 | 5 (4 to 7) | 3, and 4 at the ninetieth (1) |
| Turn of the last new goal | 13 (5 to 33) | goals still arriving at turn 40 here, and past turn 100 in a whole game (1) |
| Only the orange button pressed: nothing built after 40 turns | 100 of 100 | 5 or fewer, and a second settlement in 80 or more (1) |
| First building finished | 25 (15 to 36) | 12 after phase 1, 6 after phase 2 |
| First new person | 12 (5 to 27) | 6 (2) |
| First price fall | past 40 | 15 or sooner (2) |
| Turns of the first 41 with nothing new | 31 (27 to 35) | 20 or fewer (2) |
| Longest wait for something new | 8 (5 to 15) | 4, and 6 at the ninetieth (2) |
| Something found by whoever is out exploring | nothing exists to find | within 6 turns in 90 of 100 (3) |
| First cargo sent by turn 8 (added after phase 1) | about half of 100 | 90 of 100 (2) |
| First payment landed by turn 10 (added after phase 1) | fewer | 90 of 100 (2) |

New means a new person, building, settlement, meeting or find.

What the table does not say, seen on the screen the same day:

- The orange button is always End turn, whatever the game needs. A player who only pressed it had the
  same line, "Nothing in the build order", from turn 2 to turn 32, with four hundred gold unspent
- The ring takes a new player to a bare shore, and the game then says "No timber here". Its first
  button, "Look for better ground", closes the question and says nothing about where
- The first card after a founding is about the boat, in 97 of 100 worlds, not the settlement
- On the second turn the cards say to buy ten timber with all your gold, then to consign twenty timber
  for half the price. The goal line says to consign something, so it looks like the right thing to do
- The goal "Get The Landing fed. Put people on food and timber." is met before the player has touched
  anything, while four of the five people are growing flax or breeding horses
- "There is no free forest to cut" links the word free to a settler's standing
- "A lighter is awaiting orders" has a person's face for its icon
- In the written game (`reports/playthrough-small.txt`) half of the first hundred dispatch lines are the
  same line about spoilage, one a turn. The dispatch is meant to be the manual
- The Full screen button stands over the last row of buttons on a half height sheet

## 3. What this changes in the design briefs

| Brief | Says today | From this build |
| --- | --- | --- |
| Feel, input and audio, section 6 | "No sound effects in version one" | A small set, made in the browser, nothing downloaded (phase 4) |
| Onboarding, section 5 | Dumping is learned by turn 25 to 50, a second settlement by 50 to 90 | Both sooner: about 15, and 15 to 25 |
| Colonists and labour, section 3 | Four sources of people | A fifth: the sleepers still aboard the ship that brought you (phase 2) |
| Setting and fiction, section 7 | The crossing vessel holds off the planet and leaves | It stays a year after you found, and its hold and its sleepers are yours until it goes |
| Setting and fiction, section 10 | "The place is old": workings and ruins | Built at last (phase 3) |

Each phase adds one dated line beside the passage it changes, pointing here, in the repository's copy.

## 4. Rules that hold throughout

1. The project's own rules, from `CLAUDE.md`: `/src/sim` stays headless; only `applyAction` writes
   state; every number in `C`; every interface token in `src/ui/theme.ts`; every system behind the
   `System` interface with a flag and a working no-op; no `Math.random` in `/sim`; the queue derived,
   never stored; Australian spelling, sentence case, no em or en dashes, none of the forbidden words,
   in code, comments, copy and commit messages
2. **Saved games keep working.** `SCHEMA_VERSION` stays 2 and `WORLDGEN_VERSION` stays 3. Every new
   field is optional in the types and filled in `fromSave`. A game already under way gains what it can
   and loses nothing: one that has founded has no ship overhead, and its goals pick up at the first one
   not yet met
3. **The gestures do not change.** Tap selects; hold aims; release moves. No new way for a card to move a
   unit beyond the two in `DECISIONS.md` 286. A find is reached by walking to it
4. **Nothing silent, nothing useless** (`CLAUDE.md`, decisions 192 to 199). `tests/follower.test.ts` and
   `tests/problems.test.ts` stay green, and a new way to stall is a new check
5. **The later game holds.** The windows in `tests/pace.test.ts` for tier two, twenty five people, the
   declaration and the war do not move. The early ones may, with the new numbers and a reason
6. **No tutorial.** No overlay that blocks the game, no sequence of boxes, no arrow with a paragraph.
   The onboarding brief section 4.6 stands: the queue is the teacher, one line at a time
7. **The player is led, never trapped.** End turn can always be pressed. Anything the game suggests can
   be ignored, and it does not nag about the same thing twice in a row
8. **Diplomacy stays at the heart of the game.** Neighbours are met early. They are introduced after the
   player has a settlement under way, not taken away
9. **The type is not yours.** The commissioning session is changing the typeface on `main` while phase 1
   runs. Leave `@font-face`, `--font`, `--font-display`, the weights, the tracking and the text sizes
   alone, and do not write a face's name anywhere. Lay new things out so they survive a face ten per
   cent wider or narrower
10. No new dependencies

## 5. Phase 1: lead the player

**One next step.** One function in the simulation works out the single most useful thing for the player
to do now, from the state alone, never stored. The goal line, the top card and the orange button all
read it, so they can never disagree again. It gives the goal in a few words, why it is worth doing in
one sentence, the words for the button, and what the button does or opens.

- **The orange button is the next step** while there is one, in words that say what will happen: "Choose
  a building", "Send your first cargo", "Meet Ruth Calder". End turn stands beside it, plain, always
  there. When nothing needs the player, End turn is the orange one and a quiet turn is still one tap
- After the opening's goals are done the bar goes back to how it works today. Judge by play where that
  handover belongs, and record it
- It has to work at 320 wide, at 393, and sideways

**Goals that keep coming.** Replace `updateIntent` with a ladder worked out from the state. Each goal is
concrete, says how far along it is where that helps ("Fill the hold: 14 of 30"), is seen to be done (one
line in what the turn brought, with a tick), and hands over to the next. Draft, in order; change what
play shows to be wrong:

1. Find a coast with food and forest, and go ashore
2. Feed The Landing, with food to spare
3. Put up your first building
4. Send the boat to see what lies along the coast
5. Send your first cargo to the Company
6. Make something from what you grow (the shop its crop needs), because made goods pay far more
7. Bring out somebody new
8. Found a second settlement where the ground is different
9. Come to an agreement with a neighbour, once one has been met
10. Grow The Landing to eight people
11. Make your own tooling, or find where the ore is
12. Answer the Company's first demand, when it comes
13. Get names behind the cause: the first signatory
14. Then the real one, as today: you owe the Company for your passage, and you intend to stop owing them

A goal the ground makes impossible (no ore anywhere seen) is passed over, not shown as stuck.

**The ring leads somewhere good.** `sailHint` heads for the nearest coast. Send it to the nearest shore
that would make a good first home: food, forest, and fresh water where there is a choice. The voyage
stays one to three moves. The shore flagged beside the lander is the best of those there. Where the lander
lies beside bare ground, the card says so and the ring shows where to try next, and "Look for better
ground" puts the ring there instead of only closing the question.

**The settlement comes first.** People begin on food and timber, with one in the carpenter's shop as soon
as there is timber to work, and only those left over on a crop. The first card after founding is the
settlement's own: choose its first building, from two or three that suit this ground, each with one line
on what it brings and how many turns it takes. The boat comes after.

**One new thing at a time.** Hold each kind of card back until the one before it has been dealt with:
first building, then the boat, then the first cargo, then the shop that refines the crop, then the second
settlement, then its standing orders. A card about something going wrong is never held back. A rival met
in the first few turns waits until the first building is chosen, unless a unit of theirs stands beside
one of yours.

**Cards never contradict each other.** The first cargo is something the settlement does not need: never
timber, tooling or food while anything is being built or about to be. No card sells what another bought,
or spends what another is saving for. Make it a test over many worlds.

**And the small things** at the end of section 2: the free forest, the boat's icon, one line for a run of
spoilage ("Brightwater lost 14 hemp to spoilage over 14 turns"), the Full screen button clear of a
sheet's buttons.

**Teach the script the orange button.** `scripts/first-forty.ts` has a player who only ends turns. Add the
one who only ever presses the orange button, through the same function the interface uses, and hold the
two gates it owns.

Gate: the phase 1 rows of the table; typecheck, tests and smoke green; the pace windows held; new shots of
the first twelve turns at 393 by 742, at 320 by 640 and sideways.

*Phase 1 was built on 24 December 2026: `DECISIONS.md` 289 to 299 say what was chosen and what did
not work the way this section assumed, and 299 has the table after it. Three goals were added to the
draft above (look in on the settlement, a cargo of something made, meet a neighbour), and the goals
are worded to fit two lines on a narrow phone.*

## 6. Phase 2: quicken it

**The ship overhead.** The vessel that brought you holds off the planet and leaves (setting brief section
7). Nobody sees it land. For a year after you found, twelve turns, it is still up there:

- **Its hold takes your cargo.** What you consign while it is overhead is paid at the end of that turn,
  not after the crossing. The price moves as it always does, so filling a hold with one crop walks its
  price down in front of you. That is the dumping lesson, felt, by turn fifteen
- **Its sleepers are still aboard.** The lander carried the first of you. The rest are asleep in the ship,
  and one can be woken each time The Landing makes enough food for one more mouth than it has. **You
  choose who**: up to three are shown, each with a face, a name, what they did before, and one line. They
  come down the next turn
- **Then it goes.** Three turns' warning, in the goal line and one card, then a line in the dispatch.
  Whoever is still asleep goes home with it. From then freight takes as long as it does today
- A small mark by the turn says how many turns it has left, and a tap on it says what it means

Start from four sleepers on generous terms, three on standard, two on hard, one on punitive. Keep the
later milestones in their windows. If four more people early push them out, bring the lander down with one
fewer, or make later passages dearer, and say which.

**The loop, in every world, by turn ten** (added 24 December 2026, after phase 1's testers: see
`docs/builds/first-forty-turns/testers-1-lead.md`). Neither tester's first settlement had a crop. Both held
forty gold for thirty turns, and the one who got through it said the moment it clicked, "grow stuff,
consign it, get gold, buy a settler", was the first time the next turn was wanted, and thirty turns late. So:

- The ring and the flag weigh a crop the Company buys as well as forest and food, where one is in reach
- While the ship is overhead it is provisioning for a long crossing home, and it buys what any settlement
  can spare, food and timber included, at a price that falls like any other. So there is always something to
  send, and there is a reason for it
- The purse pays for something the player wants as soon as it is full enough, and that offer stays as long
  as it can be paid for. A passage was offered once in forty turns

**A goal always has a way to it** (added the same day). "Grow The Landing to 8 people" said nothing about
how, straight after the game had sent one of its five away, then vanished at four of eight. "Bloom 20 of 25"
stood for twenty turns under "Nothing more is needed from you". So: every goal says what brings it about,
where the player will read it and not behind a tap; its figure can be reached from where the player stands,
or the step is to send what there is; one that stands still says why and what would move it; and one that is
set aside says so.

**What it is all for** (added the same day). At turn eight a tester did not know what they were building
toward. By about then, at a moment that makes it true (the first time the Company takes its cut), say in one
plain sentence that the player owes the Company, and that the game is about being strong enough, one day, to
stop.

**People, not bodies.** Everybody has a name, from a list as mixed as a ship that took anyone who would
sign, and a trade: what they did before. A trade adds one to what they make at that work, whatever their
standing, and the game says so where it matters ("Tilda Marsh was a weaver: one more linen a turn"). Name
and trade show in the choice of who to wake, on arrival, on a settlement's people and on the settler's own
sheet, and the dispatch uses the name ("Tilda Marsh founded Fairholm"). In a saved game everybody already
there is given both, worked out from their number so they never change.

**Faces.** Painted portraits arrive in `art/settlers/` while this phase runs. Until they do, draw the
seam, one table from a face's number to its picture, with the settler's figure standing in. Portraits are
packed and loaded the way the directors' are, never in the first payload.

**Fill the gaps.** With the ship and the sleepers in, tune what is left so something new comes at least
every four turns: what the first two or three buildings cost, how long they take, the first passage after
the ship has gone, and when a neighbour is met. Give any early allowance a reason a settler would
recognise. Never fake it with a card that says something happened.

Gate: the phase 2 rows of the table; the pace windows held; everything else as phase 1.

## 7. Phase 3: something to find

**The place is old.** People lived here before anyone in this game arrived, and left things. Lay finds
over the country, worked out from the seed and from where the player founded, by a stream of their own, so
no world changes and `WORLDGEN_VERSION` stays where it is. In a game already under way they lie only on
ground nobody has seen. About ten on a small map, more on a bigger one, a few of them on the shore where
the boat will pass, and two or three within a short walk of the first settlement.

**A find is a place, seen before it is reached.** Its picture stands on the map from the moment it comes
into sight. Somebody walks to it, or the boat comes alongside, and it opens on a sheet of its own, like a
first meeting: the painting, two or three sentences, and two or three choices, each with its effect said
under it before it is taken. Nothing is a lucky dip. Where there is a risk, the odds are shown, as an
attack's are. Nobody is ever lost for good without the player having been told they might be.

| Find | Painting | The choice, roughly |
| --- | --- | --- |
| The first landing | `landing.png` | Take the timbers now, or raise a marker: the Crew remember who honoured it |
| A wrecked freight lander | `wreck.png` | Take what is loose, stay three turns and strip it for metal and tooling, or report it to the Company, which pays |
| A shut core works | `coreworks.png` | Carry off what the Company would pay well for, or leave it be, which the Crew hear of |
| A field gone to seed | `bloomfield.png` | Gather it now for gold, or mark it: it is Bloom ground for good |
| A cold camp | `camp.png` | Somebody from a rival's charter who has walked out: take them in, or see them home |
| An old adit | `adit.png` | Go in for ore or gold, with the odds of a fall that lays them up some turns, or mark it for later |
| A cairn and a journal | `cairn.png` | The country it describes is shown, and the way to the next find |

- Worth having at that point in the game, and no more: thirty to eighty gold, a little tooling or metal, a
  person, a stretch of map, a good tile. Never so much that not exploring is a mistake
- **Each one carries a piece of the first ship's story**, told in the order they are found, one or two
  sentences each, plain. Read what the Crew already tell in `src/sim/meetings.ts`. The finds tell the
  other half: what it looked like from inside, the year the ship's people stopped answering. Nothing the
  Crew say is contradicted
- **Explorers look for them.** The Explore order, on foot or by boat, stops beside a find and says so.
  One card at most, however many are in sight. A find seen and not yet reached can be sent to from there
  by holding it, as anywhere else
- The Crew, the rivals and the Company remember what was done, as lines in their ledgers, by the machinery
  that exists
- This departs from the 1994 game, whose equivalent was a random event for stepping on a square. Here the
  place is known before it is entered, the choice is the player's and its effect is told. Say so in the
  decision

The seven paintings arrive in `art/finds/` before this phase starts. Cut them for the map to the scale of
the settlements' sheet, and pack the large ones like the portraits.

Gate: the find row of the table; no find under a settlement or on ground a rival or the Crew hold; a
saved game from before this phase loads and plays on; shots of every find on the map and on its sheet.

*Phase 3 was built on 24 December 2026: `DECISIONS.md` 323 to 333 say what was chosen, 329
has the gate's row, and the end of 333 says what did not work the way this section assumed.*

## 8. Phase 4: make it answer back

**On the map, when it happens, and then still.** Idle still draws nothing. Each of these is short, can be
cut off by any touch, and is a plain change of picture under reduced motion:

- A building under way stands on the map as its frame, and the finished one goes up in its place
- Cargo that lands or is paid for is seen: a freight lander comes down off the coast with its steam, and
  the coins go to the count at the top, which runs up to its new figure
- Somebody new walks up from the shore to the settlement
- The ship's leaving is one light crossing the sky
- What a turn brought plays in order, a second and a half at the most, then hands over

**Sound.** The first the game has had besides its music. About fourteen, made in the browser by the Web
Audio API, nothing downloaded: choosing something, a hold taking, walking, oars, the lander on the water,
founding, setting someone to work, something being built, something finished, cargo sent, coins, a price
falling, somebody arriving, somebody wanting a word, a find, a turn ending.

- Wood, iron, canvas, rope and water, not beeps. Short, quiet and low, under the music and never fighting
  it. The same sound twice in a row is never exactly the same
- No sound before the first tap. A switch and a level of their own beside the music's, saved with it, on
  to begin with. Nothing under automation
- You cannot hear them, so measure them: render each offline and check its length, its loudest moment, its
  loudness against the music's, that it starts and ends at nothing, and that none is lost under another.
  Write to `shots/sounds/` one file that plays every one in turn, named, for the owner to listen to

Gate: the draw loop is still at rest when nothing is happening; the smoke checks; shots of each moment part
way through; the sound sheet.

## 9. Testers

Between phases the commissioning session gives the build to testers who have seen neither the code nor
this file. They get a picture of a phone and their own finger, are told only that it is a game about
settling a new country, and say what they think is going on, what they are trying to do and what puzzles
them. Their notes land in `docs/builds/first-forty-turns/`. **The confusions they share are part of the
next phase**, ahead of anything else in it. They find confusion. They do not find dullness, so do not read
their patience as approval.

## 10. How to work

- **Work in the worktree and on the branch you are given**, `build/first-forty-turns`. Commit in as many
  commits as read well. Do not push and do not merge. The commissioning session reviews, runs the checks,
  pushes, and puts each phase on the live site as it passes, so every phase must leave a game that can be
  played by the owner that afternoon
- **Record every decision as you make it**, numbered on in `DECISIONS.md`: what was chosen, what else was
  possible, and why. Update `TUNING.md` for new constants, `RISKS.md` for anything newly fragile, and
  `CLAUDE.md` where a lasting rule changes
- **Play it.** Use the rigs, look at the pictures, and judge them as somebody who has never seen the game.
  A gate met by a screen that is hard to read is not met
- The machine has two cores and no graphics card, and testers may be running on it. One browser rig at a
  time. Never edit the source while the smoke test runs
- No subagents. Review your own riskiest code by reading it
- If this brief is wrong, say so in the report rather than working around it
- The final report of a phase is under 300 words: the commits, the gate's table before and after, what did
  not work the way this brief assumed, the new decision numbers, and the paths of the three pictures that
  show the phase best

## 11. How it ended

All four phases are built and live, 25 December 2026: decisions 289 to 358. The table of section 2, on the last
of it:

| Measure | 24 December | Now | Gate |
| --- | --- | --- | --- |
| The ring leads to ground with no forest | 57 of 100 | 0 | 3 |
| Half or more of the people start on a cash crop | 47 of 100 | 0 | 0 |
| Cards buy a good, then sell it within five turns | 57 of 100 | 0 | 0 |
| Kinds of card met by turn 5 | 5 (4 to 7) | 7 (6 to 8) | 3: given up in phase 2 (decision 321) |
| Turn of the last new goal | 13 (5 to 33) | 34 (23 to 40), with goals still to come at turn 40 in 100 of 100 | arriving at 40 |
| Only the orange button: nothing built after 40 turns | 100 of 100 | 0, and a second settlement in 99 | 5, and 80 |
| First building finished | 25 (15 to 36) | 4 (2 to 5) | 6 |
| First new person | 12 (5 to 27) | 1 | 6 |
| First price fall | past 40 | 2 | 15 |
| Turns of the first 41 with nothing new | 31 (27 to 35) | 20 (17 to 24) | 20 |
| Longest wait for something new | 8 (5 to 15) | 3 (2 to 5) | 4 |
| Something found within 6 turns of going to look | nothing to find | 90 of 100 | 90 |
| First cargo by turn 8, first payment by turn 10 | about half | 100 and 100 | 90 |

**What this does not say.** Nobody has played any of it on a real phone, heard its sounds, or watched its
moments move at a phone's speed. The last two testers would have stopped at turns 22 and 24; what they
stumbled on is mended (349 to 357) and nobody new has played since.
