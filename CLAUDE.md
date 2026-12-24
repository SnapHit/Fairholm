# Fairholm

A turn-based colony and trade game that runs in a browser on a phone. You arrive with nothing on a
generous coast, build from vulnerability to independence, and tear up the charter that paid your way.
Built with TypeScript, Vite and three.js; no UI framework; self-hosted on Cloudflare Pages.

## Four rules that override everything else

1. **The 1994 game is background only.** `docs/colonization-mechanics-brief.md` describes the
   source game so we know what to depart from. Never implement its numbers, names or mechanics.
   Every departure from that baseline is marked and justified in the briefs and in `DECISIONS.md`.
2. **Forbidden vocabulary, verbatim from the legal constraint, section 8.1.** None of the following
   may appear anywhere in the product, the code, the UI, the URL or any product-facing copy, and
   that includes variable names, comments, filenames and commit messages:
   - Liberty Bells
   - Founding Fathers, and the specific named list of them
   - Sons of Liberty
   - Royal Expeditionary Force
   - Tory sentiment or Rebel sentiment as mechanic labels
   - Custom House as a building name
   - Wagon Train as a unit name
   - Veteran Dragoons, Continental Army, Continental Cavalry as unit tiers
   - The ladder Petty Criminal, Indentured Servant, Free Colonist, Specialist
   - Colonization, in the title or anywhere in the product's marketing

   Also never name the original designer, publisher or rights holders, never use "inspired by" or
   "spiritual successor" framing, and never put the letters "col" in a domain, repository or handle.
   Use the unowned words instead: consignment, bulletin, grievance, muster, charter, dispatch, agent,
   hauler, works. Our ladder is debtor, contracted, free, master.
3. **Build order is fixed** (build specification section 13) and steps 1 to 9 are the floor:
   state and constants, worldgen, renderer basics, settlements, turn loop, market, queue, save with
   export and import, telemetry. Everything after is depth and is switched off rather than deleted.
4. **Every system sits behind the `System` interface** (`src/sim/turn.ts`) with a working no-op.
   An unfinished system is a flag set false in `C.flags` (`src/sim/constants.ts`); the game must
   still run with it off.

## Architecture that must not drift

- `/src/sim` imports nothing from `/render`, `/ui` or `window`. It runs headless and is tested that way.
- Nothing writes to `GameState` except `applyAction` in `src/sim/actions.ts`.
- Every number lives in the single block `C` in `src/sim/constants.ts`, grouped and commented with
  the brief and section it came from. Nothing else holds a number.
- Two RNG streams: `rng.world` (seeded from the seed, saved) and `rng.play` (seeded from
  `Date.now()`, never saved). `Math.random` appears nowhere in `/sim`.
- The queue is derived every turn and never stored. Only `settlement.conditions` is stored.
- The renderer draws on demand and continuously only during a gesture, momentum, a glide or the
  arrival animation. Idle draws nothing. It never rebuilds geometry during a gesture.
- Saves are seed plus deltas; the world is regenerated on load. `schemaVersion` and
  `worldgenVersion` are separate and both checked.
- TypeScript is stripped by esbuild; a type error never blocks a build. `npm run typecheck` checks.
- The renderer writes linear output, so the map and the settlement screen's ring (drawn into a
  render target) share every shader program and every colour. A colour three.js would itself
  convert, the clear colour or a built-in material's, goes through `displayColour` in
  `src/render/shading.ts`. `DECISIONS.md` 165.

## The three gestures

Pinch zooms (continuous, anchored on the centroid). Drag pans. Tap selects and inspects. Moving a
unit is one continuous gesture: press and hold the destination, and after the hold threshold the
route appears (turn markers, fog stretches, attack odds) with a short vibration where supported;
slide to re-aim and the route follows the finger live, scrolling the map when held near an edge;
let go to move along the route shown. A quick drag before the hold engages is still a pan; moving
14 px cancels it into one. **Tap selects; hold aims; release moves; nothing else commits a move.**
Releasing on the unit's own tile, over the card or the top strip, or on a tile that cannot be
reached moves nothing, and a second finger cancels into a pinch. An attack commits on release only
once its odds have been on screen for half a second. A release never founds: the card offers Found
here. This is the only way to move any unit, the lander included. No Go control, no tap on a route's
end, no drag and drop. No card moves a unit to a place; a card may give a standing order (wait,
explore, look for ground). Two buttons are the exception, one step each onto a tile the map already
marks: Send a scout, from the lander to the shore, and Go aboard (`DECISIONS.md` 286). Every shore the
chosen lander can use has a ring, and a tap on a ring only looks at it (285). No confirmation dialogs: undo instead, with one exception: founding where no forest is in sight
asks first (`DECISIONS.md` 206). Below 44 px a tile, tiles are not
tappable; a destination hold still works down to the overview zoom, because it commits nothing until
the release. A settlement sends someone out to found from its card or the equip sheet; while a
colonist is chosen, the best seen ground within a walk is marked (`DECISIONS.md` 195). On the settlement
screen a settler can be carried by a finger to a tile or a building (206); that is a change of work
inside a settlement, never a unit's move.

## Nothing that is not working is silent

Every way the game can stall or waste is one live check in `src/sim/problems.ts`, with its fix as an
ordinary action, read by both the queue and the settlement screen (`DECISIONS.md` 192). A new system
that can stall or waste adds its check there, and a test in `tests/problems.test.ts`.

**A building that cannot be framed where it stands is framed at another of the player's settlements**
(338): the card asks once, that settlement's shop makes it before its own, and it is carried over
(`askFrame`). A settlement that can frame for itself comes first. An inland settlement sends what it can
spare to the nearest coast from the day it is founded.

**No card offers a fix that changes nothing** (194): a check works out what its fix would do first,
and where nothing would help it says why. A check is quiet while the fix that ends it is on its way,
and a stall nothing can help can be left for now and comes back when something can (198). A group of
the same condition has one tap that does them all, with one undo (`bulkFix`, `fixAll`, 198). A raider
is a card only while a ship with cargo is within its reach; otherwise a line in the dispatch (197).
`tests/follower.test.ts` plays three worlds by the cards alone and must stay green (199): no tap may
leave its card as it was, and the top card must lead somewhere on nine turns in ten.
Food is reckoned by `foodFlow` in `src/sim/settlement.ts` and nowhere else; a settlement with food over can
be asked to feed one that is short (`askFood`, 352), so none need grow all it eats.

## One next step

One function decides the single most useful thing to do now, `nextStep` in `src/sim/guide.ts`, and the goal
line at the top, the card the bar leads with and the orange button all read it (`DECISIONS.md` 289 to 299).
The goals are a ladder worked out from the state; only that a rung was met is stored. The goal the player is
on is a card whose first choice is its step. While the opening is led, until the first nine goals are met,
the orange button is that step and End turn stands beside it, plain; after it the orange button is End turn,
but for the goal's own step while its card leads the queue, the first three turns it is asked. A goal let
stand for eight turns gives way to the next, one that is only under way holds nothing back, and one the
player has set going (`begun`) is kept until it is done (357). A card opened from the queue is taken by its
own step (`stepOf`), never by End turn (349). **A step never moves a unit:** where it is a move, the button
shows where to hold. A card that belongs to a later goal is held back (`holdsBack`); nothing lost, due or
stuck ever is. With something else's card in the bar, what the button is about is said over it. A save marks
the goals met by their place in `MARKS`: add a new one at its end, wherever it stands in the ladder. A new
early card says which goal it belongs to there, and `tests/guide.test.ts`, `tests/second-year.test.ts` and
`npx vite-node scripts/first-forty.ts` must hold.

## The ship overhead, and people

The ship that brought the player stays twelve turns after the first founding (`src/sim/ship.ts`,
`DECISIONS.md` 312 to 321). Until it leaves, what is consigned is paid at the end of the turn, food and
timber as well, and its sleepers can be woken one at a time while the Landing grows food to spare: **the
player chooses who**. Everybody is made by `makeColonist` in `src/sim/labour.ts`, and nowhere else, so
everybody has a name, a face and a trade (`src/sim/people.ts`); a trade adds one at that work. A face is
drawn by `facePicture` in `src/ui/faces.ts` and nowhere else, and never on the map; on a settlement's own
screen everybody stands where they work as their own face, with their name (355). **It is the player who
chooses people, by face, wherever somebody comes or goes:** who is woken, who is sent out, who comes for
gold (350, 356). Whoever a card moves is named on it and in what is said after, and whoever the player put
somewhere by hand is moved last (351). Every new field is optional and filled when an older save loads:
`SCHEMA_VERSION` stays 2.

## Old places

People lived here before anyone in the game arrived (`src/sim/finds.ts`, `DECISIONS.md` 323 to
333). Finds are laid once, at the first founding, by a stream of their own, on ground nobody has
seen: no world changes for them. **A find is a place, seen before it is reached:** its picture stands
on the map once its tile is out of the fog, and it opens when somebody stands beside it. Every choice
says what it does first, with its figures and any odds, and nobody is lost. One card at most, never
answered from the bar, and nothing nags: left or let lapse, it is quiet until the player comes back.
A machine player passes them all by, so the pace table is the game without them. A new kind of find
is a painting in `art/finds`, a line in `scripts/pack-buildings.py`, and its words and choices in
`findScript`; never name a choice `leave`.

## Moments

What an action or a turn brought is seen as it happens, and then the map is still (`src/ui/moments.ts`,
340 to 348 in `DECISIONS.md`): a building going up in its frame's place, the lander that
takes cargo, somebody walking up by name, the purse counting, the ship's light. **Nothing waits for a
picture, any touch ends it, and when the last one ends the draw loop stops.** They are worked out by
comparing the state before with after, never from the dispatch's words, and played by the renderer's
own loop: no timers. The camera is never moved for one; what happens out of view changes plainly. A
new one is a kind in `brought`, a place in `programme` and a pair of `draw` and `end`; its numbers go
in `C.feel.moments`, and `node scripts/moments.mjs` must hold. A thing with weight never fades.

## Turns run on

Turns end by themselves while nothing new needs the player (`src/ui/turns.ts`, `DECISIONS.md` 190):
a quiet turn after the player acts, and every turn after one the player ends, until the queue holds
something it did not, or something that grows worse each turn. Any touch stops a run, and so do the ship's
leaving and anybody's death, which has a sheet of its own (349, 352). While the
opening is led a quiet turn waits for the player, and a run lasts only while somebody is on the way
somewhere and no next step waits (296). Rigs drive
their own turns; the runner stays off under automation unless a check sets `turns.allowInRigs`.

## Repository layout

```
/src
  /sim      state, constants, rng, worldgen, actions, turn, market, settlement, labour,
            grievance, military, fleet, rivals, predecessors, naval, orders, queue, systems,
            autopilot (the voyage), policy (three machine players for whole games), diplomacy,
            ledger and meetings (who is met, what each party remembers and why, first meetings),
            table, word and between (deals and their worth, word with a deadline, the rivals'
            dealings with each other), war and conquest (aims, the war meter, sieges, what becomes
            of a settlement that falls, and how every war ends), crew and ultimatum (the Crew's
            hoards, wardens, raids, taking, tribute, guides, protection and joining; the price a
            break is made good at before it is war), company (the assessor's counter-offers to a
            demand, and what the declaration pays out), guide (the ladder of goals and the one
            next step the goal line, the top card and the orange button read), ship (the ship
            overhead: its hold, its sleepers and its leaving), people (names, faces and trades),
            finds (the old places: where
            they lie, what each says and offers, and how explorers come on them)
  /render   scene, terrain (with water), props, settlements, units, ribbons, camera, picking, palette,
            moments (a building going up, the lander and its steam, somebody walking: drawn, not timed),
            sprites and buildings-atlas (every settlement drawn from paintings, the settlers' and the
            Crew's, from one sheet loaded after the first frame), finds (the old places' paintings, on
            that sheet)
  /ui       app (store, hud, queue, landing, undo), sheets, input, audio, glossary, dom, style.css,
            places (the names of settlements, on the map),
            moments with moments-brought (what a turn brought, seen as it happens: when each plays,
            that a touch ends it, the purse, the ship's light),
            sound with sound-engine, sound-voices and sound-moments (the sounds of things happening,
            made in the browser and loaded on the first tap),
            settlement with ring, town and pictures (the settlement screen and its art seams),
            diplomacy (a first meeting, who you know, a party's sheet), table (a deal built
            term by term, word that is waiting, an agent's report), war (declaring with an aim,
            a war at the head of a party's sheet, a fall's three choices, the marks over a place),
            crew (take or trade on a Crew settlement's sheet, and what can be offered them),
            faces (the one place a settler's face is drawn, fetched when first shown),
            find (an old place's sheet, and the list of what they have told)
  /io       save (with export and import), telemetry
  main.ts   wiring only
/public/audio   the four tracks, streamed, never in the initial payload
/public/buildings  one painting per building for the street and the sheets, fetched as shown
/public/settlers   the twelve faces, packed by scripts/pack-settlers.py, fetched as shown
/public/finds   one painting per kind of old place, for its sheet, fetched as shown
/tests          vitest, sim only, but for sound.test.ts (the voices and a turn's phrase, which need no page)
                and moments.test.ts (what a turn brought and when each part plays, the same)
/scripts        smoke.mjs, a headless-browser run of the acceptance checks; the shot rigs;
                pack-buildings.py, the paintings in /art/settlement, /art/diplomacy and /art/finds cut to
                one scale; shots-finds.mjs, every old place on the map and on its sheet;
                payload.mjs, what the first frame loads;
                sounds.mjs, every sound measured, drawn and put in a film for the owner to hear;
                moments.mjs, every moment filmed a frame at a time and checked to leave the map at rest;
                playthrough.ts, a whole game by a machine player written to /reports;
                first-forty.ts, what the first forty turns are like for somebody new, over 100 worlds,
                with first-forty-film.mjs and first-forty-layout.mjs, which picture them on a phone,
                and ship-shots.mjs, the ship, the sleepers and the faces at five sizes
/reports        playthrough-small.txt, the dispatch of a whole small game, for reading, and the same
                game played by the taker and by the trader (playthrough-small-taker.txt, -trader.txt)
/docs           the seventeen design briefs (see docs/README.md); /docs/builds holds briefs for a
                single build session, which the design briefs outrank
```

## Commands

```
npm install
npm run dev          # Vite dev server
npm run build        # production build to /dist, deployable to Cloudflare Pages as a static site
npm run preview      # serve /dist
npm run typecheck    # tsc --noEmit
npm test             # vitest run
npm run smoke        # headless acceptance checks (needs: npx playwright install chromium)
```

## Authority

The seventeen briefs in `/docs` are the design. When code and a brief disagree, the brief is right
unless `DECISIONS.md` records why not. When two briefs disagree, the build specification and the
naming brief's corrections win. If a brief is wrong, say so rather than working around it.

## Tuning

Nothing has been tuned by a person at the table. Every value in `C` is a starting point, tuned
once against three machine players (`src/sim/policy.ts`, `tests/pace.test.ts`, `DECISIONS.md` 158
and 162) so that every era of the game is reachable. Tune at the table, in `constants.ts`, one group
at a time, rerun the pace table before and after, and never settle in design what can only be
found by playing. When the economy feels wrong, check the turn order in `src/sim/systems.ts`
against build specification section 6 before touching a constant.

## Acceptance checks (build specification section 15)

1. Loads and shows a coastline in about a second
2. Opens at sea in fog with the five lines; the first tap dismisses them, and the lander can be sailed to a coast and beached to found
3. Tiles are tappable at working zoom and not at overview
4. A worker can be assigned and output appears next turn
5. A quiet turn is one tap
6. Something can be consigned and the price visibly falls when a lot is dumped
7. Save, reload, and the game resumes at the same turn
8. Export produces a file; import restores it
9. Portrait and landscape both work
10. The tab can be backgrounded and restored without losing the WebGL context

`npm run smoke` exercises all ten in a headless mobile Chromium, and an eleventh: turns run on by
themselves and stop when something new needs the player. Check 5 takes the next steps the orange
button offers first, and then one tap ends the turn. Do it on a real phone as well.

## Deployments

Commit and push directly to main. Do not create a branch or open a pull request unless I explicitly ask for one.

The one exception is a long build run phase by phase from a brief in `docs/builds`. It works on a single
branch, `build/<name>`, which is pushed to GitHub as a backup after each phase and deleted once it
merges to main. Agreed for the diplomacy and conquest build on 11 December 2026. The first forty turns
build (`docs/builds/first-forty-turns.md`, agreed 24 December 2026) works the same way, except that each
phase merges to main and goes live as soon as it passes its gate.

The live site is https://fairholm.novlrgames.workers.dev/ (auto-deployed from main). Give this test URL in
every reply, so it can be checked each time.

## Writing conventions

Australian spelling. Sentence case in titles. No em or en dashes anywhere, in code comments or
copy; restructure the sentence instead. Everything the player reads is plain, warm and short.

See `DECISIONS.md` for every ambiguity resolved during the build and what was left out.
