# Build brief: diplomacy and conquest

Written 11 December 2026 for a run of six coding sessions, one phase each. The design was agreed with
the owner in the proposal "Diplomacy and conquest" (https://claude.ai/artifact/34Cb9dzNwUXFYRoy4nGJLX);
everything it settled is restated here, so this file is enough on its own. `CLAUDE.md` overrides
anything here. Where this file and a design brief disagree, this file wins for the three passages it
replaces (section 2), and the design brief wins everywhere else.

The six mockups the owner approved are in `docs/builds/diplomacy-and-conquest/`. They show layout and
intent, not final words or numbers. Their portraits are stand-ins; the real paintings are in `art/`.

## 1. The goal

Make diplomacy and conquest a core facet of Fairholm. Every power on the map gets a face and a memory,
every relationship can be bargained over, and any settlement can change hands by treaty, by joining
you, or by force.

With the predecessors, the 1994 game's central choice comes back whole, in Fairholm's own form: take
what they hold for gold now, or befriend them for trade that keeps paying. A player who takes is
richer early; a player who trades is richer late; both can win. That trade-off is the feature the
owner asked for by name, and phase 4's gate tests it.

The finished run ships with its art in place and every screen polished on a phone. Nothing is left as
a stand-in.

## 2. What this changes in the design briefs

The owner reopened these on 11 December 2026. Each now carries one dated line beside the passage,
pointing here, in this repository and in the owner's Project. Nothing else in them was rewritten.

| Brief | Says today | From this build |
| --- | --- | --- |
| Rival charters, section 5 | "Diplomacy stays thin, deliberately": no treaty screens, agreements or alliances | Agreements, a deal table, and pacts between rivals, kept out of the queue (rule 1 below) |
| Setting and fiction, section 9 | With the predecessors, "competition and mutual need, never conquest" | Three roads: partners, joining you, or conquest |
| Remaining systems, section 5 | "No conquest layer": alarm never produces a settlement you can take | Alarm can end in raids and war, and their settlements can be taken |

Two stubs named in build specification section 12 are filled by this build: rival diplomacy offers,
and the predecessors' own name for themselves, settled as the Crew. That section and the naming
brief's section 11 carry dated lines saying so.

**Unchanged and load-bearing: legal constraint section 10.** The predecessors replace an indigenous
people, and conquering them is defensible only because they are the first ship's people: the same
people as the player, a few generations earlier, under a worse charter. Every painting, word and
mechanic keeps them that. No chiefs, tribes, villages, totems, feathers, beads, face paint or
"natives" anywhere, in code or copy. They have speakers, settlements, councils and wardens. If a
choice anywhere in this build would make them read as an indigenous culture, it is wrong, whatever
else it gains.

## 3. Rules that hold throughout

1. **Pulled, not pushed.** Diplomacy lives in sheets the player opens. Only what has a deadline
   reaches the queue: at most one open card per party, grouped like every other card, inside the
   queue's eight-card ceiling (turn queue brief section 6). A busy turn on a phone still takes about
   a minute
2. **Every feeling has a reason you can read.** A party's view of you is a ledger of what it remembers,
   each line with its weight and how long it lasts. No hidden mood, no hidden dice on standing
3. **Everyone wants something specific,** so a deal is always possible and never free
4. **Conquest is a road with costs:** people who did not choose you, neighbours who remember, and a
   Company that wants its cut
5. **The first ship's people stay people,** whichever road the player takes with them
6. The project's own rules, from `CLAUDE.md`: `/src/sim` stays headless; only `applyAction` writes
   state; every number in `C`; every interface token in `src/ui/theme.ts`; every system behind the
   `System` interface with a flag and a working no-op; no `Math.random` in `/sim`; the queue derived,
   never stored; Australian spelling, sentence case, no em or en dashes, none of the forbidden words,
   in code, comments, copy and commit messages
7. **The player's saved game keeps working.** `SCHEMA_VERSION` stays 2. Every new field is optional in
   the types and filled with its default in `fromSave` (the way `transits` and the predecessors'
   `store` are). Parties already seen in a loaded game are met at their next sighting, with the
   meeting
8. **The gestures do not change.** Tap selects; hold aims; release moves. An attack, a raid or a
   storming is a hold on the target with its odds shown, committed on release after half a second.
   No confirmation dialogs: undo instead. Declaring war is an action like any other and can be undone
   within the turn
9. **Nothing that is not working is silent.** Every new way to stall or waste (an agreement nobody can
   fill, a garrison too small, a siege with nothing besieging) is a check in `src/sim/problems.ts` with
   its fix as an ordinary action, and a test in `tests/problems.test.ts`. `tests/follower.test.ts` stays
   green: a player who only takes what the cards offer must still get somewhere

## 4. What exists

- `src/sim/rivals.ts`: three charters (index 1 to 3) with `relation` (peace, tense, war), `suspicion`,
  `strength`, abstract settlements (`abstractPop`), expansion and market footprint. Relations drift by
  chance from crowding and undercutting, and go to war on suspicion. Its only card ends "there is no
  one to talk to"
- `src/sim/predecessors.ts`: trade (premiums, a cap, anti-repetition, barter from a store), teaching
  one crop to one colonist, an agent, alarm, closure. `PREDECESSOR_NAMES` in `worldgen.ts`; four to
  fourteen settlements by map size; `teaches` cycles flax, hemp, madder, bloom
- `src/sim/military.ts`: fights are best of `C.military.exchanges` at A / (A + D); `attackOdds` feeds the
  route's odds; `takeSettlement` hands a rival settlement over empty (abstractPop 0). An attack on a
  rival is a declaration
- `src/sim/fleet.ts`: the declaration and its waves; wartime grievance buys one random rival's ships
- `src/sim/market.ts`: the Company's demand (Accept or Refuse, a deadline, an embargo on refusal)
- `src/sim/policy.ts`: three machine players (lazy, competent, strong) that play through `applyAction`.
  None of them deals with the predecessors today. `tests/pace.test.ts` prints the reachability table
- `src/ui/sheets.ts`: every sheet, including `rivalsSheet` ("The other charters") and
  `predecessorSheet`. `src/ui/app.ts`: the queue, cards and HUD. `src/ui/pictures.ts`: picture helpers
- `src/render/settlements.ts`: predecessor settlements are drawn as ochre roof boxes in a ring. Owner
  colour is a ring under a figure and a banner on a settlement, never a tint on the drawing
  (`src/render/units.ts`, top comment). Keep that
- `C.flags.rivalDiplomacyOffers: false`, the stub this build replaces
- `DECISIONS.md` runs to 207. Number on from 208

## 5. The art

Made in Gemini on 11 December 2026 with the game's existing art attached for style, approved by the
owner, keyed off magenta by `scripts/key-magenta.py`. Sources (1024 square jpeg) are in
`art/source/diplomacy/`; keyed rgba png, cropped to the figure, in `art/diplomacy/`. The prompts, and
how each was keyed, are in `art/source/diplomacy/prompts.md`. Do not regenerate or repaint any of them. If one fails at the size
it is used, crop or scale it and record why.

| File | What | Used for |
| --- | --- | --- |
| `portrait-harrow.png` | Ruth Calder, director of Harrow Charter | Her meetings, cards, sheet |
| `portrait-vane-marlow.png` | Tobias Marlow, director of Vane and Marlow | His |
| `portrait-sable.png` | Ines Varga, director of The Sable Company | Hers |
| `portrait-assessor.png` | The Company's assessor | Every demand from the first |
| `portrait-flax.png` | A speaker of the Crew, a woman in sailcloth | Speakers of settlements that teach flax |
| `portrait-hemp.png` | A speaker, an older man with a strut for a pole | Hemp settlements |
| `portrait-madder.png` | A speaker who leads the wardens | Madder settlements |
| `portrait-bloom.png` | A speaker who grows and distils Bloom | Bloom settlements |
| `predecessor-hall.png` | Their meeting hall, stone, timber and hull panel | The centre of every Crew settlement |
| `predecessor-house.png` | A house | Around it, more with size |
| `predecessor-bloom-frames.png` | Bloom drying frames and a still | Bloom settlements, and as wealth shows |
| `predecessor-wall.png` | A wall section with a gate and platform | Once a settlement fortifies |
| `warden.png` | A warden on foot | Their defenders, a land unit figure |
| `warden-mounted.png` | A mounted warden | Their mounted defenders |

- **Portraits** are packed to `public/portraits/<name>.webp`, 512 pixels tall, trimmed to the figure,
  and loaded only when a sheet first shows them, never in the initial payload. They are shown
  half-length, about 160 CSS pixels tall on a 393 wide phone, cut off at the waist by the sheet's
  edge. A small circular crop of the head is the party's badge in lists and on cards
- **Wardens** join the units sheet through `scripts/extract-sprites.py` (new `UNITS` rows, `keyed=True`,
  people 1.0 and 1.35 like the colonist and the outrider) and `scripts/clean-sprites.mjs`. Their ring
  is the predecessors' colour, `BUILD.predecessorRing`
- **Buildings** replace the ochre boxes: the hall at the centre, houses around it by size, frames where
  they grow Bloom, the wall once they fortify. Cut to the early settlement sheet's scale (`BUILDINGS`
  rows in `extract-sprites.py`) into a sheet of their own, then `index-sheet.py`
- **Speakers are by crop.** A settlement's speaker has the face of its crop and a name of its own from
  `SPEAKER_NAMES` (section 9), so on a small map, one settlement per crop, each face has one name
- **Owner colour** on rival settlements and units stays a banner and a ring. Nothing is recoloured
- **Icons**, about sixteen, drawn by the run into `src/ui/icons.svg` in the set's own style (read the
  existing symbols first): one per term (section 7), one per war aim (section 8), and a standing mark.
  Each is crisp at 20 pixels and says what it is in words to a screen reader

### The settlers' buildings

*Added 13 December 2026, at the owner's request, and placed in phase 6.* The player's settlements were
drawn from the seven early era pictures of `art/settlement-early.png` (plain cabins with the
checkerboard of their first cut still under them) and, from the middle era on, from the box-and-roof
kit in `src/render/settlements.ts`. Beside the Crew's paintings they read as chunky and unfinished,
and the owner asked for them to look as good as they can. Twenty-nine paintings were made in Gemini
on 13 December 2026 in the Crew paintings' style, in fresh timber, thatch, shingle and canvas so the
two peoples never look alike, with a middle era of stone footings and waterwheels and a late one of
brick, slate and chimneys. Sources (1024 square jpeg) are in `art/source/settlement/`, with the
prompts, how each was keyed and a contact sheet; keyed rgba png, cropped to the drawing, in
`art/settlement/`. Do not regenerate or repaint any of them.

| File | What | Used for |
| --- | --- | --- |
| `cabin.png` | A one-room log cabin, thatched | The dwelling of a young settlement |
| `bunkhouse.png` | A long log bunkhouse, thatched | The dwelling once it grows |
| `house.png` | A house of stone and timber | The dwelling in the middle era |
| `townhouse.png` | A brick town house | The dwelling in the late era |
| `frame.png` | A building going up | Anything being built |
| `carpenter.png` | Carpenter's shop with a sawpit | `carpenter`, first tier |
| `sawmill.png` | Sawmill with a waterwheel | `carpenter`, second tier |
| `smelter.png` | Clay bloomery under a lean-to | `smelter`, first tier |
| `foundry.png` | Foundry with a chimney and a waterwheel | `smelter`, second tier |
| `ironworks.png` | Brick ironworks with two chimneys | `smelter`, third tier |
| `toolworks.png` | A smithy | `toolworks` |
| `armoury.png` | Timber armoury with rifles in a rack | `armoury` |
| `linen.png` | Linen shop | `linenWorks`, first and second tiers |
| `mill.png` | Stone linen mill with a waterwheel | `linenWorks`, third tier; the rope mill may borrow it |
| `rope.png` | Ropewalk shed | `ropeWorks` |
| `dye.png` | Dye vats under a shed | `dyeWorks` |
| `still.png` | Copper still, Bloom in baskets | `still` |
| `finishing.png` | Workshop with cores glowing in a rack | `finishing` |
| `meeting.png` | Meeting house with a bell | `meeting` |
| `press.png` | Print shop | `press` |
| `school.png` | Schoolhouse | `school` |
| `granary.png` | Granary on posts | `storage`, first tier |
| `warehouse.png` | Two-storey warehouse with a crane | `storage`, second and third tiers |
| `stable.png` | Stable and paddock | `stable` |
| `wharf.png` | Jetty and goods shed on the water | `wharf`, first and second tiers |
| `shipyard.png` | Slipway with a hull in its frames | `wharf`, third tier |
| `palisade.png` | Timber stockade with a watch tower | `works`, every tier (no redoubt was painted) |
| `agent.png` | Agent's office with a flag | `agentOffice` |
| `consignment.png` | Consignment office with a hanging scale | `consignment` |

- **Every building line has its own picture** wherever a building is drawn: the street, the ring, the
  catalogue and the build sheets, through the one table that names them (`BUILDING_PICTURE` in
  `src/ui/pictures.ts`, which the settlement screen brief's "three sheets of six" was waiting for),
  by tier where the table gives one. A tier without a painting draws its line's, and its name
  carries the difference
- **Every settlement on the map is drawn from paintings, in every era**, the player's and the rivals'
  alike, and the box-and-roof kit goes. A dwelling by size and era, then the buildings that say what
  the place is for, in the order `piecesFor` already gives, at most four, never reshuffled from one
  draw to the next. The palisade stands among them once there are works. The wharf and the shipyard
  stand on the shore side, facing the water. A rival's settlement differs from the player's only by
  its banner and ring, and the Crew's are drawn from their own four
- **One scale.** Gemini drew every painting to fill its square, so a cabin came back as wide as the
  meeting house. Cut each so that its door is a colonist's height, so a cabin stands smaller than a
  hall and a mill larger than both. The Crew's buildings are cut to the same scale
- **The ground.** Each painting stands on a small patch of grass and dirt. On the map, soften that
  patch into the terrain (fade its edge, or trim it to the footprint) so a settlement reads as
  buildings on the land rather than islands; keep it where a building is shown on its own
- **Weight.** The map's sheets carry the pictures at the size the map draws them, and load after the
  first frame. The larger pictures the street and the sheets show are packed separately and loaded
  when the settlement screen first opens, like the portraits. Neither is in the initial payload

## 6. Meeting, standing and good faith (phase 1)

### Contact and the meeting

The first time any of your units, ships or settlements sees a party's settlement, unit or ship, that
party is met. The Company is met at its first demand. Meetings wait until the player's first
settlement stands, so the opening at sea stays clear, and come one a turn, nearest first.

A meeting is a sheet over the map. The camera glides to frame the place above the sheet; the speaker
is painted half-length at its top in their colour; their words; then two or three answers, each with
one line saying what it does. A first meeting must be answered: End turn is refused with that reason
until it is, the way the lander's course is (DECISIONS.md 203), and the turns that run on stop for it.
While it is open it is also the top card, with the same answers, so a player who only follows the cards
can answer it and closing the sheet never strands the turn. Mockup 1.

### Standing

Each party keeps a ledger about the player: lines of `{ reason, weight, until }`, where `until` is a
turn or "while it lasts" (re-derived each turn from the world: crowding, undercutting, war). Standing
is the sum, shown on the party's sheet as a meter and the ledger beneath it, newest first.

- Rivals: **peace** above -3, **tense** at -3 or below, **war** only when declared, by either side.
  A rival declares when its standing reaches -8 and gives a turn's warning (two with an agent there)
- The Crew, per settlement: **close** at 8 or above, **trusting** 2 to 7, **wary** -4 to 1, **hostile**
  at -5 or below. Their existing alarm stays and keeps its meaning (ground taken); hostile is the
  ledger, alarm is the ground. Both show
- The existing chance-driven drift in `rivals.ts` goes. Crowding, undercutting and suspicion become
  ledger lines; the war on suspicion stays, through accusations (section 7)

### Good faith

One record across every party: agreements kept and broken. Starts at 0, kept between -10 and 10. An
agreement that runs its length kept adds 1; one broken subtracts 2. Every party that has met you
carries a ledger line "your good faith", worth half your good faith, rounded toward zero.

### Temperaments

Each party weighs its lines by temperament. A line in its "moved most by" column counts double.

| Party | Moved most by | Wants most |
| --- | --- | --- |
| Harrow Charter | Ground: crowding, and lines crossed | Room, and lines kept |
| Vane and Marlow | Prices: undercutting, and contracts | Steady trade, and a share of your war if it pays |
| The Sable Company | Shipping: raids, both ways | Open water for its raiders |
| The Crew | The Company, and crowding | To be left alone by the Company, and goods they cannot make |
| The Company | Revenue | Its charge paid and its debt repaid |

### Sheets

- **Who you know** replaces "The other charters": every party met, as its badge, name, standing word
  and agreements in force. Parties glimpsed but not met show as blank banners. Below them, what the
  others have agreed among themselves. Tap one to open it. Mockup 2
- **A party's sheet**: face, standing meter and word, the ledger, agreements in force with turns left,
  what it wants and what it lives by, and four actions: make an offer, send a gift, place an agent,
  declare war. Phase 1 builds the sheet with gifts; the other three arrive with their phases and show
  as not yet until then. Mockup 3
- **The Crew settlement's sheet** extends `predecessorSheet`: the speaker, standing, their story so far
  ("2 of 8 parts heard"), what they teach and want, and, from phase 4, take or trade. Mockup 6

### Gifts

Gold or goods from a settlement's store or a unit's cargo. A gift worth 60 gold (the gold passage's
base price, the price of a person) is worth +1 for 24 turns. Each further gift to the same party within
24 turns is worth half the one before. Goods count at the Company's sell price, and at 1.25 times that
when they are among the party's wants.

## 7. The table, agents and word from the rivals (phase 2)

### The table

A deal is built term by term: what you give on one side, what you ask on the other. The party's face
answers as terms go on, and a balance shows how far the deal is from a yes. Propose, and it accepts,
refuses, or names the one term that would tip it, which one tap adds. Parties propose to you the same
way, as cards. Mockup 4.

| Term | What it does | Default length |
| --- | --- | --- |
| A line | Neither founds within 6 tiles of the other's settlements | 48 turns |
| Passage | Your units cross their ground without alarm or tension | 24 |
| Standing purchase | They buy or sell one good at a fixed price each turn, filled by your surplus rules: a third market | 24 |
| Swap | Goods for goods, once | Once |
| Gold | Once, or every turn as tribute, either way | Once, or 24 |
| Maps | Each shows the other what it has seen | Once |
| Agent | One of your colonists lives with them | While it lasts |
| Recall raiders | No unflagged raider of the giver's in the other's waters | 24 |
| Defence pact | Each joins the war if the other is attacked | 48 |
| Joint war | Both go to war with a named third party | Until peace |
| Truce, or peace on terms | Ends a war | Peace: 48 turns' truce first |
| Cede a settlement | Hand one over, for a price or as peace terms | Once |
| Pledge | Ships against the Company when you declare | Until the declaration |
| Guide, protection, tribute, joining | Terms only the Crew offer or take (section 9) | |

**How a party values a deal.** Every term has a worth in gold to each party; it accepts when what it
gets is worth at least what it gives times (1.2 minus 0.03 per point of standing), so a party at +6
takes an even deal and one at -3 wants 30 per cent over. Its own temperament doubles the worth of the
terms it is moved by. Starting worths, each derived so a term is worth about what it costs the giver:

- Gold, 1 for 1. Goods at the Company's sell price, 1.25 times among its wants
- A line: to Harrow 15 a turn of its length, to others 5. A turn of a line is roughly one tile of
  ground a rival might have founded on, and Harrow lives by ground
- Passage: 2 a turn. Standing purchase: the difference between its price and the Company's, times the
  amount, over its length, plus 3 a turn to Vane and Marlow, who live by contracts
- Maps: 1 per tile revealed to them. Agent: 40 to the host, who learns of you as you learn of them
- Recall raiders: to Sable 10 a turn, to others 4. Defence pact: 3 a turn for each settlement the
  other holds. Joint war: worth the war meter it adds, 20 per point (section 8)
- Cede a settlement: 150 per abstract person or colonist in it, plus its buildings at build cost
- Pledge: 400, the price of a recall fleet wave's worth of ships they may lose

**Keeping and breaking.** An agreement in force is a ledger line +2 with that party. Ending it early is
a break: -4 for 48 turns with that party and good faith down 2. A line crossed (founding inside it) or
a passage abused (attacking from it) is a break. A standing purchase you cannot fill for three turns
running is a problem card first, with its fix, and a break on the fourth.

**An ultimatum before war.** *Settled by the owner, 13 December 2026, after phase 3, and built in
phase 4.* Phases 1 and 2 found that one break with the party whose temperament weighs it double is war
at once (decisions 219, 228). No break starts a war by itself any more. Where a break would take a party
to war, it sends word with a deadline instead: an ultimatum, in its director's voice, that names a
price and what silence means, with six turns to answer. The price is gold, the sum a war to make you
pay would ask (30 gold for each of your people, 60 to 600, decision 232), and for a crossed line also
the line kept: the tiles inside it left unworked. Pay, and the break still counts in the ledger and in good faith, but standing stops
short of war and the matter is closed. Refuse, or let the deadline pass, and the war begins as it
does now, with that aim. The table can be opened from the card to offer goods or terms of the same
worth instead. The machine players pay when they can and the war would cost them more, and say no
otherwise. Every number goes in `C`, as a starting point with its reason, and is checked at the gate

### Word from the rivals

What cannot wait arrives as a card with a deadline: at most one open per party. Each says what silence
means. Deadlines are 3 turns unless said.

- **Demands.** When a ledger line of theirs is at its worst. Comply and lose something specific, or
  refuse and lose standing (-3 for 24 turns). Silence is a refusal
- **Accusations,** when suspicion reaches `C.rivals.tenseAt`. Deny it: suspicion halves, and if one of
  your unflagged raiders is caught by them within 24 turns, it is war. Recall your raiders: a recall
  agreement for 24 turns, suspicion to 0. Call their bluff: if none of your raiders has been seen by
  them in 24 turns, suspicion to 0 and they lose standing with everyone (-1 for 24); if one has, war.
  Silence is a denial
- **Offers.** A standing purchase, a swap, a truce while at war, and after turn one third of the game
  a pledge of ships. Silence declines
- **Warnings.** A turn's notice before a rival goes to war, two with an agent there. The card opens
  the table, where a deal may still stop it

The rivals deal with each other too: lines, pacts and wars between them, run by the same valuation
on abstract terms, shown in who you know. A player who has taken two settlements in 48 turns, or a
third of all the settlements on the map, finds the others signing a defence pact against them. A rival
at war with another may ask the player to join it (a joint war offer).

### Agents with rivals

An agent is a colonist living with a party, a term a rival must agree to. An agent with a rival shows
on its sheet what it plans (its next founding site, its arming, what it is short of), reveals every
ledger line, gives two turns' warning of war instead of one, and improves the terms it takes (the
acceptance factor above drops by a further 0.1). When standing falls to tense, agents are sent home,
by message, and walk back as colonists. Rival settlements stay abstract inside: an agent reports
intentions, never a settlement screen.

## 8. War and conquest (phase 3)

### War aims and the war meter

Declaring war names an aim: take a named settlement, push them off a stretch of coast (none of theirs
within 6 tiles of a named settlement of yours), make them pay (a sum the player names, up to 60 gold
for each of their abstract people, the price of a passage), or end their raiding. A rival that declares names one too, and says it.

A war meter runs from -10 to 10, starting at 0, shown on both sheets:

| Event | Meter |
| --- | --- |
| A fight won or lost against them | +1 or -1 |
| A ship of theirs taken or sunk, or yours | +2 or -2 |
| Each turn a blockade of theirs holds | +0.5, at most +3 a war |
| A settlement of theirs held, or yours held by them | +3 or -3 |
| A raid of theirs on your ground that succeeds | -1 |

They make peace on your terms when your aim is met or the meter reaches 5; they offer a truce, each
keeping what it holds, at -5, or after losing two settlements. Five is about five fights' net, or a
settlement and two fights: a short war that went one way. Either side can offer peace at any time on
the table; peace starts a 48 turn truce, which is a line in both ledgers.

### Siege and storming

A settlement is besieged while two of the attacker's armed land units stand beside it, or one and a
flagged armed ship blockading it. Each turn besieged, its hold falls by 1 / (4 + 2 x works tier):
four turns for an open settlement, eight behind tier 2 works. At zero it asks for terms: a card, take
it as it stands, with no fight. It can still be stormed at any time with a hold on it, at the odds
shown; a storming that wins against the last defender meets the people's resistance as today.

### When a settlement falls

The player chooses what happens to its people. Mockup 5.

1. **Keep them.** A rival's abstract people become colonists, one for every two, of standing free,
   with a bitter mark for 48 turns: half output, and a garrison of at least one armed unit needed.
   Three turns ungarrisoned and it rises: it goes back to its former owner, or, for the Crew, becomes
   their own again, hostile
2. **Let them go.** They walk to their own nearest settlement, whose abstract population takes them.
   You keep the buildings and the store, and every party that has met you gains +1 for 24 turns
3. **Hold it for the peace.** Occupy it without taking it: it stays theirs, works for no one, counts
   toward your aim and the meter, and can be handed back in the terms

Everyone you have met hears of every conquest: -2 for 48 turns with each, except a party at war with
the one conquered (+1). The Company takes a cut: a quarter of the store's worth at the Company's price,
paid at once, or charged against the next consignment when the purse is short. A charter that loses
its last settlement is finished here: its ships and units go home, and it shows in who you know as
gone.

## 9. The Crew: take or trade (phase 4)

### Who they are, in their own words

They call themselves **the Crew**: the first ship's crew, still calling themselves that generations
later. "Predecessors" stays the interface's word for them in menus and the glossary; when they speak
they say the Crew. Each settlement has a speaker, by crop, named from `SPEAKER_NAMES`:

`Wren, Hal, Isa, Oren, Bett, Corin, Dace, Elin, Fen, Gale, Hollis, Ives, Juno, Kit, Lark, Marlo,
Nell, Orrin, Pim, Quill`, the settlement's index into the list. Wren speaks for flax, Hal for hemp, Isa
for madder and Oren for Bloom on a small map, where there is one of each.

Each settlement keeps a population, 6 to 12, and a **hoard**: the cores and attar it never shipped to
the Company, cores 40 to 80 and attar 20 to 40. Both are derived by a hash of the settlement's id and
tile, not drawn from `rng.world`, so worldgen and `WORLDGEN_VERSION` are untouched and a loaded game
gets the same numbers as a new one.
At open prices that is about 1,000 to 2,000 gold. Derivation: a raid on one settlement should pay
about what trading with it pays over the first third of a small game, so a taker leads early and a
trader catches up as the trade compounds.

### Take

- **Raid.** A hold on the settlement with an armed unit, odds shown. Their **wardens** defend
  (1 + alarm x 3 of them, rounded down, militia strength; mounted ones as outriders). Win, and the
  raiders carry off half the hoard that is left to your nearest settlement's store, and leave. The
  Company pays its bounty, 8 gold a core (about half the open price), at once
- **Take it.** Beat the wardens and then the people's resistance, as for a rival settlement. The
  settlement is yours, with the rest of its hoard, its Bloom ground and its people, who are kept
  bitter as in section 8 (their teaching is not kept). The Company pays its bounty on the hoard's cores
- **Tribute.** A demand under threat, with an armed unit of yours beside them: their crop at their store
  rate and 2 cores a turn from the hoard while it lasts, for as long as their alarm stays above
  `alarmRefuse`. Each turn of tribute raises every Crew settlement's alarm by 0.01
- Any of these is a declaration against that settlement, and ends its teaching for you

### What taking costs

- Every Crew settlement hears: -3 for 96 turns with each, and alarm +0.3. Trade with you turns to
  refusal and then closure as alarm passes its existing thresholds
- The settlement raided fortifies: its wall goes up (works tier 1), its wardens are hardened, and what
  is left of its hoard is half what it was. Each raid makes the next one harder
- Hostile settlements raid your outlying ground within 3 tiles: improvements undone, a worked tile lost
  for a season
- A rival at tense or war with you may arm the nearest hostile Crew settlement: its wardens become
  hardened, and that rival's ledger gains nothing for it
- The Company pays its bounty, and your own people's grievance gathers at three quarters while a bounty
  was paid in the last 24 turns: it is hard to resent the Company while doing its work

### Trade

- The existing trade, plus premiums that grow with standing: +5 per cent per point of standing above
  0, up to +40 per cent, on top of `wealthPriceCap`
- **Guide**: a speaker sends someone with your unit: the fog lifts along its path and around good
  ground within 8 tiles of them. Costs a gift or a term
- **Protection paid in crop**: they post a warden at a settlement of yours within 6 tiles, for their
  crop at their store rate each turn
- Standing purchases, swaps and gifts as with a rival
- **Joining.** A settlement that trusts you asks to join you when four things hold: standing close (8
  or above), an agent has lived there 10 turns, alarm below 0.2, and no Crew settlement taken, raided
  or made to pay tribute by you in the last 96 turns. Its sheet counts them ("3 of 4 met"). Joining
  makes it your settlement: its people yours, of free standing, two of them masters of its crop, its
  teaching kept for every colonist you bring, and its wardens your units when you declare. The
  Company asks for more at once, because by its books they still owe: a demand for 200 gold or 5
  points on its charge

### The story

Each settlement holds one part of the first ship's story, told the first time the player asks "What
happened here?" or when standing first reaches trusting, in the order met. A settlement taken tells its
part about you instead, in the dispatch. Section 12 has the lines.

### The test

Two new machine players, `taker` and `trader`, each the competent policy plus one stance toward the
Crew. The taker raids, takes and demands tribute where its odds are 60 per cent or better. The trader
trades the Crew's wanted goods first, places agents, accepts guides and protection, and welcomes
joining. Played on small and standard at standard terms over three seeds:

- The taker's worth (gold, plus stores at the Company's price, plus 150 per colonist) leads the
  trader's at a fifth of the game
- The trader's leads the taker's by half the game, and stays ahead
- Both reach the declaration

Tune only the hoard, the bounty, the trade premium and the joining conditions to hit it, rerunning the
pace table before and after. Record every value and the table in `DECISIONS.md`.

## 10. The Company and the declaration (phase 5)

- **The assessor** is the face on every demand from the first, met then. A demand can be countered: pay
  part in goods at the Company's price (half the rise taken off for 200 gold's worth of goods), or buy
  time (the deadline moved 12 turns for 60 gold). Accept and Refuse stay
- The Company's cut of conquests and its bounty on cores (sections 8 and 9) are paid or charged here,
  each a dispatch line with the assessor's face
- **At the declaration, diplomacy pays out.** A rival with a pledge sends its ships, and the old random
  pick becomes the fallback for a rival at peace without one. Settlements that joined you field their
  wardens as your units. A bitter settlement you kept with no garrison opens its gates to the first
  wave that lands within 6 tiles of it: the wave takes it without a fight
- Gate: the pace table within tolerance, and a written playthrough of a whole small game by each of
  `taker` and `trader` in `/reports`, for the owner to read

## 11. Art and polish (phase 6)

Phase 6 runs as two sessions, the art first and then the polish.

### The art

- Every painting placed where section 5 says: the wardens where phase 5 left anything, and the
  Crew's buildings in place of the ochre boxes (the hall at the centre, houses by size, frames where
  they grow Bloom, the wall once they fortify)
- The settlers' buildings (section 5) everywhere a building of the player's or a rival's is drawn:
  the map in every era, the ring, the street, the catalogue and the build sheets. The box-and-roof
  kit and the seven early era pictures go
- The icons drawn
- Gate: shots of the map at working and overview zoom showing a settlement just founded, a grown
  one, a late one with a palisade and a wharf, a rival's and a Crew settlement, and the settlement
  screen with its ring and street, each at 393 by 742 and 320 wide. Panning stays as smooth as it
  was, and the initial payload stays inside the architecture brief's budget (section 4)

### The polish

- Every new sheet and card shot on a phone at 393 by 742 and at 320 wide, portrait and landscape, with
  a 20 pixel root font: nothing clips, nothing overlaps, every portrait crisp at device pixel ratio 2
  and 3. A rig, `scripts/shots-diplomacy.mjs`, modelled on `scripts/interface-pictures.mjs`, makes the
  games and the shots into `shots/diplomacy/`
- Every line read aloud once against section 12's register: plain, warm, short, modern
- What the reviews of phases 2 and 3 found and left for here:
  - the toast that carries Undo sits over a card's buttons
  - the table's worth line reads as arithmetic ("They want 1.11 times what they give: 2576",
    "Toward Harrow Charter: 0."); say it in words
  - at 320 wide the queue bar cuts a longer title short (decision 228), and at 320 by 640 the fall
    sheet's third choice is a scroll away (238)
  - the charter's colour swatch on the fall sheet and the meeting sheet reads as an empty box for The
    Sable Company, whose colour is near black: show the banner, or edge the swatch so it reads as a
    colour
- What phases 4 and 5 left for here: the older dispatch lines decision 263 names ("A A battery is
  now sworn" and the rest), and the titles that end in dots at 320 wide (decision 250)
- What the art left for here (decision 272): the street's name plates run into their neighbours
  ("IronworksManufactory"), and a settlement's ring shows an arc over the water at a harbour town
- The smoke checks pass three runs in a row (decision 237 made them reliable)

## 12. Lines

These set the voice. Draft every other line in it, and record new ones in `DECISIONS.md` only where a
choice was made. `{like this}` is filled in. Each answer's line of effect is shown under it.

### Harrow Charter, Ruth Calder

"Ruth Calder, Harrow Charter. We came down {direction} of you, on the same terms and the same debt.
This coast is big enough if we each keep to our side."

1. **Agreed, each to our side.** A line for 48 turns. They start warm (+2, 24 turns)
2. **We'll settle where the ground is good.** No line. They start cooler (-1, 24 turns), and crowding
   wears on them half as fast again for 24 turns
3. **Then let's trade.** Their first offer comes within 3 turns (+1, 12 turns)

### Vane and Marlow, Tobias Marlow

"Tobias Marlow, Vane and Marlow. We buy, we sell, and we keep our books straight. If your prices and
ours can be friends, so can we."

1. **Let's keep our prices friends.** They offer a standing purchase within 2 turns (+1, 24 turns)
2. **We'll sell where it pays.** Undercutting wears on them half as fast again for 24 turns
3. **Show us your maps and we'll show you ours.** Maps exchanged now (+1, 12 turns)

### The Sable Company, Ines Varga

"Ines Varga, the Sable Company. Our ships work this water. Keep your raiders off them and we'll keep
ours off yours."

1. **Agreed. No raiders in each other's waters.** Recall raiders both ways, 24 turns (+2, 24 turns)
2. **Our ships go where they please.** Suspicion counts double with them for 24 turns
3. **Who else is on this water?** She shows you where the other charters came ashore

### The Company's assessor

"I'm the Company's assessor for this coast. Your charge is going up {rise} points. I can take part of
it in goods, or give you time, at a price."

Accept. Pay part in goods. Buy time. Refuse.

### The Crew, a first meeting

Wren (flax): "You came down in a Company lander. We heard it come in. We stopped answering the Company
a long time ago, and we don't mean to start."

Hal (hemp): "That was a Company lander. Everyone a day's walk from here heard it. What does the
Company want with us now?"

Isa (madder): "I lead the wardens here, so I'll be plain. You came in a Company lander. We don't answer
to the Company, and we won't answer to you."

Oren (Bloom): "You'll have come about the Bloom. Everyone from the Company comes about the Bloom. Sit
down first."

The other speakers use the line of their crop. Answers, the same for all:

1. **We came on its charter. We're not here for it.** Their alarm from your ground nearby rises at
   three quarters for 48 turns (+1, 24 turns)
2. **We'd like to trade.** They name what they want most, and give a first gift of their crop
3. **What happened here?** Their part of the story, and the fog lifts 5 tiles around them

### The first ship's story, in the order met

1. "The ones who stepped off the ship had never met the ones who stepped on. A hundred years is four
   generations."
2. "It was a cook who found Bloom, looking for anything that would make the rations taste of
   something. The oil burned cleaner than anything we'd brought."
3. "The first cores came out of the stills by accident. Then on purpose. Then the Company wanted
   nothing else."
4. "The first cores went home in eight months instead of a hundred years. Everyone here can tell you
   what that felt like. None of us were there."
5. "The charter said a share of every core shipped went against our debt. Every year the share got
   smaller and the debt got bigger. You'll know how that goes."
6. "One season we kept the cores. Nobody decided it. The stills ran, and nobody carried the crates
   down to the ships."
7. "The Company sent a ship to ask why. We gave it food and water and nothing else, and it went home.
   That was the last time we answered."
8. "We kept every core we didn't send. They're still here, most of them. Now you know that too."

Beyond the eighth, settlements tell their own: "{name} was founded by people who walked out of
{older} when the stills there went quiet." A settlement taken tells this instead, in the dispatch:
"They tell it now as the year the Company's people came back, and took {name}."

### Cards and moments

- Harrow, a line crossed: "Your people are working {n} tiles inside our line. Pull them back." Pull
  them back. Refuse
- Vane and Marlow, undercutting: "You've been selling {good} under our price. Keep it above {price} for
  a year and we'll do the same." Agree. Refuse
- An accusation: "Our ships were hit by a raider without colours, and it came from your side of the
  coast." Deny it. Recall our raiders. Prove it
- A warning: "{charter} will be at war with you next turn. {reason}" Make an offer
- A fall: "{name} has fallen. {n} of {owner}'s people are inside. What happens to them is yours to
  decide." Keep them. Let them go. Hold it for the peace
- A charter finished: "{charter} has lost its last settlement here. Its ships and people are going
  home."
- A pact against you: "{a} and {b} have signed a defence pact. They name you as the reason."
- A raid: "Your {unit} raided {name} and carried off {cores} cores and {attar} attar. The Company paid
  {bounty} gold for the cores."
- Others hear: "Every Crew settlement has heard what happened at {name}."
- Joining: "{name} asks to join you. Its people would be yours, of free standing, its teaching would stay, and
  its wardens would stand with you when you declare." Welcome them. Not yet

## 13. Numbers

Every number above goes into `C`, grouped under `C.diplomacy`, `C.war`, `C.crew` (extending
`C.predecessors` is fine) and `C.company`, each commented with this brief's section. They are starting
points with their reasons given, not tuned. Tune at the gates, one group at a time, rerunning the pace
table before and after, and record what moved and why.

## 14. Phases and gates

Each phase ends at a gate it must pass before the next begins. Every phase keeps `npm run typecheck`,
`npm test` and `CHROMIUM=/opt/pw-browsers/chromium npm run smoke` green (the smoke test's boot check
fails in this sandbox's software renderer before and after; say if it got worse), and puts its systems
behind flags with working no-ops.

1. **Meeting and standing.** Contact, first meetings, the meeting sheet, ledgers, good faith, gifts,
   who you know, the party's sheet, the Crew sheet's speaker and story, the portraits packed, and old
   saves carried forward. Gate: tests pass; the
   follower test stays green with every meeting answered by its first choice; a schema 2 save written
   by the build before this one loads and plays on; every new screen shot on a phone
2. **The table.** Every term but the Crew's, deals proposed both ways, valuation, messages with
   deadlines, agents with rivals, the rivals' dealings with each other. Gate: the pace table within
   tolerance; the queue under its ceiling on a standard map with three rivals talking; a machine-played
   game makes and keeps agreements (the competent policy accepts offers whose worth to it is positive)
3. **War and conquest.** Aims, the meter, sieges and surrender, a fall's three choices, bitterness and
   risings, peace on terms, coalitions, the Company's cut. Gate: a machine player takes a rival
   settlement and makes peace, and whole games still finish
4. **The Crew: take or trade.** Their name and speakers, populations and hoards, wardens, raids, taking,
   tribute, guides, protection, joining, how the others answer, the grievance effect, `taker` and
   `trader`, and the ultimatum before war (section 7, settled 13 December 2026). Gate: section 9's
   test, and a break that would mean war sends an ultimatum, paid in one test and refused in another
5. **The Company and the declaration.** The assessor and counter-offers, the cut and the bounty
   reported, pledged ships, joined settlements fighting, bitter gates opening. Gate: the pace table,
   and the two written playthroughs
6. **Art and polish.** Section 11, in two sessions, the art first. Gate: the art's gate, the full set
   of phone screenshots, the smoke checks, and the commissioning session's review

## 15. How to work

- **Work on the branch `build/diplomacy`**, which the commissioning session creates from `main` and
  hands to each phase at its tip. Commit at the end of the phase, in as many commits as read well. Do
  not push and do not merge: the commissioning session reviews, runs the checks, pushes the branch to
  GitHub as a backup, and starts the next phase. Nothing reaches `main` or the live site until the end
- **Record every decision as you make it.** Every choice this brief does not settle becomes a numbered
  `DECISIONS.md` entry, from 208 on: what was chosen, what else was possible, and why, committed with
  the code that depends on it. Departures from the 1994 game are marked as such (`CLAUDE.md` rule 1).
  Update `TUNING.md` for new constants and `RISKS.md` for anything newly fragile
- **No subagents and no review workflows.** Review your own riskiest code by reading it
- No new dependencies. No change to the gestures, the queue's ceiling or the save schema version
- If this brief is wrong, say so in the report rather than working around it
- The final report of each phase is under 300 words: the commits, the gate's result with its numbers,
  what did not work the way this brief assumed, the new `DECISIONS.md` numbers, and the paths of the
  three screenshots that best show the phase
