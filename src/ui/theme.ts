// The one file that holds the look. Every colour, space, radius, size, weight, border and duration
// the interface uses is declared here and nowhere else. The stylesheet reads them as custom
// properties and the few numbers the gesture code needs are exported as named values, so the two
// never drift apart. Changing the whole appearance of Fairholm means editing this file only.
//
// Art direction brief section 9 for the palette the map already uses; settlement screen brief
// section 6 for "no chrome, no borders, no frames"; feel brief section 4 for the hold.

import { GRID, hexRgb } from '../render/look'

// ---- numbers the interface code needs by name ---------------------------------------------------
// These are the same values the custom properties below are built from, so there is one source.

/** Tap and hold before a move or an attack commits. Feel brief section 4 said 250 ms; two beats
 *  longer stops it firing by accident without making the player wait in the dark, because the ring
 *  fills under the finger from the first frame. Tune here. */
export const HOLD_MS = 450

/** A horizontal drag on the ring this far, with little vertical movement, changes settlement. */
export const SWIPE_PX = 56
export const SWIPE_SLOP_PX = 40

/** Dragging a sheet down this far by its handle dismisses it. */
export const SHEET_DISMISS_PX = 72

/** Nothing the player must hit is ever smaller than this. Feel brief section 5. */
export const TAP_MIN_PX = 44

/** When a phone's browser lays the page out at least this many times as wide as the window it shows
 *  it in, the interface is zoomed back up to its own size (src/ui/fit.ts, DECISIONS.md 281). Chrome's
 *  Desktop site lays out 980 pixels wide whatever the screen: a phone held upright is 2.3 to 3 times
 *  as narrow, the same phone held sideways 1.1 to 1.2 and a tablet upright about 1.2, which are left
 *  as they are. */
export const FIT_FROM_RATIO = 1.5

/** A phone held upright and no taller than this is a short one, and a few sheets sit closer on it
 *  (DECISIONS.md 278): between a 640 phone and a 742 one. Read from the interface's own size, so it
 *  holds when the root is zoomed (decision 281). */
export const SHORT_PORTRAIT_PX = 680

/** The route under the finger (src/ui/route.ts). Its end is a ring the size of the tile and never
 *  smaller than this radius, so it reads from under a thumb; each turn's end is a numbered disc of
 *  this radius; an attack's odds sit in a pill this tall above the end. */
export const ROUTE_END_TILE = 0.42
export const ROUTE_END_MIN_PX = 15
export const ROUTE_TURN_PX = 11
export const ROUTE_ODDS_H_PX = 22

/** The opening's five lines, onboarding brief section 2: one fades in every two seconds or so, each
 *  over this long, and the first tap anywhere takes them all away over the same time. */
export const OPENING_LINE_MS = 3500
export const OPENING_FADE_MS = 900
/** Each opening line's own fade in, slow enough to arrive rather than appear. */
export const OPENING_LINE_FADE_MS = 1400
/** The first line comes this long after the frame, so it arrives over the picture rather than with it. */
export const OPENING_FIRST_MS = 400

/** The lander coming down under its parachute while the lines fade in (DECISIONS.md 204). It falls in
 *  stages, one as each line fades in, along an arc from high on the right to where the lander lies,
 *  shrinking as it falls away from the eye, and splashes down a beat after the last line is in. */
export const DESCENT = {
  /** Where it starts, as shares of the screen, and how wide: a share of the screen, at most so many pixels. */
  startX: 0.78, startY: 0.1, startW: 0.55, maxStartPx: 320,
  /** How far the arc bows out to the right of a straight fall, as a share of the screen's width. */
  bulge: 0.14,
  /** How far along the arc it has come as each line begins to fade in. */
  stages: [0, 0.16, 0.36, 0.58, 0.8],
  /** From the last line fully in to splashdown. */
  settleMs: 1400,
  /** The fade out into the lander on the water, and the lander's fade in on the water. */
  outMs: 1100, revealMs: 1400,
  /** In the picture: the middle of the capsule, which comes down onto the lander, as shares of its
   *  width and height; the share of its width the capsule takes; and the canopy, which it swings from. */
  anchorX: 0.33, anchorY: 0.8, capsule: 0.7, swingFrom: '66% 0%',
  /** The swing under the canopy, in degrees, dying away as it comes down; and how solid it is drawn. */
  swayDeg: 5, opacity: 0.95,
  /** The ring on the water at splashdown. */
  splashMs: 1600,
  /** Where on the screen the lander lies during the opening, as a share of its height: below the
   *  lines, so it comes down into clear water. */
  landerAtY: 0.7,
}

/** Version 2's ring cell and building slot. The settlement screen no longer uses them (version 3
 *  sizes its ring from the space it has); the founding preview's ring and the full screens still
 *  measure by them. */
/** Carrying a colonist on the settlement screen (decision 206): how far a finger moves on a figure
 *  before it is a carry rather than a tap, how near the street's edge it must come to scroll it, and
 *  how far the street scrolls each frame while it is held there, and how long after letting go a
 *  stray click is not taken for a tap; how much larger the carried figure is drawn, and how far its
 *  feet stand over the finger. */
export const CARRY = { startPx: 8, edgePx: 48, edgeStepPx: 9, clickGuardMs: 400, lift: 1.25, footPx: 14 }

export const RING_CELL_PX = 88
export const SLOT_W_PX = 56

/** How many ring pictures are kept drawn, so that going to the next settlement and back draws
 *  nothing. Each is a canvas of up to about two megabytes at the picture's largest. */
export const RING_PICTURES_KEPT = 4

/** The town, settlement screen brief section 2: how many doors tall the street's height stands
 *  for, so every building is drawn at one scale (the paintings are each cut so a door is one height,
 *  scripts/pack-buildings.py; the tallest that is not drawn to fit, the warehouse, is 7.9 of them);
 *  where in that height the ground line is, as a share of it; and how tall a person on the street is
 *  drawn, in doors. A person at a door's true height is too small to tell a master from a debtor
 *  by, or to pick up with a finger, so the street's people stand two and a half doors tall, as the
 *  map's stand three (DECISIONS.md 264). */
export const STREET_DOORS = 7.9
export const STREET_GROUND = 0.8
export const STREET_PERSON_DOORS = 2.5

/** The goods on the settlement screen: a store this full, or about to be, is drawn warm. */
export const STORE_WARM = 0.8

/** A figure sent somewhere settles in over this long, settlement screen brief section 3: under two
 *  hundred milliseconds, once, and then nothing on the screen moves. */
export const SETTLE_MS = 160

/** Turns that run on by themselves (src/ui/turns.ts, DECISIONS.md 190). A quiet turn, after the
 *  player has done something and nothing is left in the queue, ends after this long, which leaves
 *  time to touch the screen and keep the turn, or to undo what was just done. Between turns of a
 *  run, after the last move has been drawn, the map rests this long so each turn can be seen. */
export const AUTO_TURN_QUIET_MS = 2500
export const AUTO_TURN_PAUSE_MS = 800
/** The lines of the dispatch a run's summary shows before "and N more" (decision 196). */
export const RUN_SUMMARY_LINES = 4
/** How long it stays before it goes by itself (decision 205). */
export const RUN_SUMMARY_MS = 7000
/** A phone narrower than this is a narrow one: a card's two actions and End turn sit closer on it. */
export const NARROW_PX = 360
/** The goal line at the top is three lines at the most: about this many letters on the narrowest phone
 *  the game is laid out for, which is this wide, and more in step on a wider one (decision 314). */
export const GOAL_LINE_CHARS = 78
export const NARROWEST_PX = 320
/** How long a goal met stays in the toast's place, with its tick. */
export const GOAL_TOAST_MS = 6000
/** The longest title the queue bar shows whole on a phone; a problem past it shows its short form
 *  and its settlement, or the short form alone (decision 196). */
export const BAR_TITLE_CHARS = 30
/** How far the toast keeps from the sheet it sits above, and from the edges of the map beside a
 *  sheet with the phone held sideways (decision 273). */
export const TOAST_GAP_PX = 8

/** How near a finger must land to a marked shore beside the lander to choose it, at zooms where half
 *  a tile is less than this (decision 285). */
export const SHORE_TAP_PX = 24

/** How the table says what a party asks of a deal, from how much more than its cost it must be worth
 *  to them (decision 279): the first row at or above their factor gives the words. */
export const WANT_WORDS: ReadonlyArray<readonly [number, string]> = [
  [1.05, 'no more than it costs them'],
  [1.15, 'a little more than it costs them'],
  [1.3, 'about a quarter more than it costs them'],
  [1.42, 'about a third more than it costs them'],
  [1.65, 'about half as much again as it costs them'],
  [2.25, 'about twice what it costs them'],
  [Infinity, 'far more than it costs them'],
]

/** A tile's sheet leads with the place itself, small, drawn by the map's renderer: a box this many
 *  rem square, showing this many tiles across with the tile in the middle (build brief phase 3). */
export const PLACE_BOX_REM = 4.5
export const PLACE_TILES_SHOWN = 1.6

/** A colour from the map's look as a CSS colour at some opacity. */
function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexRgb(hex).map(v => Math.round(v * 255))
  return `rgba(${r},${g},${b},${alpha})`
}

// ---- the tokens ---------------------------------------------------------------------------------

export const TOKENS: Record<string, string> = {
  // Surfaces. The map is the picture; everything over it is dark, warm and quiet.
  '--surface-base': '#17181a',
  '--surface-panel': '#22252a',
  '--surface-raised': '#2e3238',
  '--surface-sunk': '#1b1d21',
  '--surface-veil': 'rgba(23,24,26,0.72)',        // the top strip's gradient, over the map
  '--surface-bar': 'rgba(23,24,26,0.88)',         // the queue bar, over the map
  '--surface-scrim': 'rgba(23,24,26,0.35)',       // behind a sheet, tap to dismiss
  '--surface-screen': 'rgba(23,24,26,0.9)',       // a full screen over everything
  '--surface-tint': 'rgba(255,255,255,0.04)',     // the press state
  '--surface-water': '#123f44',                   // the canvas before the first frame

  // Ink
  '--ink': '#e9e2cc',
  '--ink-dim': '#b9b2a0',
  '--ink-faint': 'rgba(233,226,204,0.45)',
  /** The line under a word or a figure that opens when it is tapped: there, and no louder than that. */
  '--term-line': 'rgba(233,226,204,0.26)',
  '--ink-on-accent': '#2a1a0a',

  // Accent and meaning
  '--accent': '#ff9a3c',
  '--accent-soft': 'rgba(255,154,60,0.12)',
  '--teal': '#1e5f66',
  '--loss': '#d8553e',
  '--loss-soft': 'rgba(216,85,62,0.18)',
  /** What a turn adds, set against --loss for what it takes away: the palette's own green. */
  '--gain': 'var(--chance)',
  '--company': '#c9a24a',
  '--stuck': '#8fa3b5',
  '--idle': '#7f8a6a',
  '--chance': '#6fb7a0',
  '--warn': '#e3a44a',
  /** The Crew's two roads (build brief "diplomacy and conquest", mockup 6): the edge of the card
   *  that trades, the palette's own green, and of the card that takes, the danger line. */
  '--road-trade': 'var(--chance)',
  '--road-take': 'var(--danger-line)',
  '--danger-surface': '#6a2a22',
  '--danger-line': '#8a3a2e',

  // The plotted route over the map: a bone line on a dark halo so it reads on grass and sea alike,
  // dotted where nobody has seen the ground, the loss colour for an attack's last step
  '--route-line': '#e9e2cc',
  '--route-halo': 'rgba(23,24,26,0.6)',
  '--route-width': '4px',
  '--route-halo-width': '8px',
  '--route-guess-width': '3.5px',
  '--route-guess-dash': '1 7',
  '--route-strike-dash': '7 5',

  // Lines. Used sparingly: the settlement screen has none at all.
  '--line': '#3a3f46',
  '--line-soft': 'rgba(58,63,70,0.6)',
  '--line-hair': '1px',
  '--line-accent': '4px',
  '--ring-track': 'rgba(233,226,204,0.25)',

  // Space
  '--space-1': '2px',
  '--space-2': '4px',
  '--space-3': '6px',
  '--space-4': '8px',
  '--space-5': '10px',
  '--space-6': '12px',
  '--space-7': '16px',
  '--space-8': '20px',

  // Radius
  '--radius-sm': '6px',
  '--radius-md': '10px',
  '--radius-lg': '16px',
  '--radius-pill': '999px',
  /** The count on a stacked tile: a small pill, under the thumb's notice and over a figure's. */
  '--stack-badge': '1.125rem',

  // Type. In rem, so the whole interface follows the reader's own font size rather than ignoring
  // it. The numbers in brackets are what each comes to at the usual 16px root.
  // Two faces and two jobs (DECISIONS.md 288). Titles and names are cut like a painted sign: Sansita
  // (Omnibus-Type), a sans whose strokes swell at their ends. Everything read is plain and open:
  // Figtree (Erik Kennedy). Self hosted, OFL. A face that sits large or small on its body is brought
  // level by the two scales, so nothing else in the interface knows which face is in use.
  '--font': '"Figtree", system-ui, sans-serif',
  '--font-display': '"Sansita", "Figtree", system-ui, sans-serif',
  '--type-scale': '1',
  '--title-scale': '1.2',
  '--plate-scale': '1.04',
  '--text-micro': 'calc(0.6875rem * var(--type-scale))',   // 11
  '--text-tiny': 'calc(0.75rem * var(--type-scale))',      // 12
  '--text-small': 'calc(0.8125rem * var(--type-scale))',   // 13
  '--text-body': 'calc(0.9375rem * var(--type-scale))',    // 15
  '--text-lead': 'calc(1rem * var(--type-scale))',         // 16
  '--text-title': 'calc(1.0625rem * var(--type-scale))',   // 17
  '--text-head': 'calc(1.125rem * var(--type-scale))',     // 18
  '--text-display': 'calc(1.625rem * var(--type-scale))',  // 26
  /** The title face's sizes: a building's board, a card or the goal, a sheet, a name, a whole screen. */
  '--head-plate': 'calc(0.8125rem * var(--plate-scale))',  // 13
  '--head-card': 'calc(1rem * var(--title-scale))',        // 16
  '--head-sheet': 'calc(1.125rem * var(--title-scale))',   // 18
  '--head-name': 'calc(1.1875rem * var(--title-scale))',   // 19
  '--head-screen': 'calc(1.5rem * var(--title-scale))',    // 24
  /** The goal over the map: a title, but never so large that a narrow phone cuts it short. */
  '--head-goal': 'clamp(var(--text-body), 4.9vw, var(--head-card))',
  /** What hangs below the line, kept clear where a title is clipped. */
  '--head-tail': '0.18em',
  /** The opening's lines: the display face a size down, because at twenty-six a sentence wraps to
   *  three rows on a phone and five of them covered the picture they are meant to sit over. */
  '--text-opening': '1.375rem',  // 22
  '--weight-normal': '400',
  /** The title face's weight, and the air between its letters. */
  '--weight-display': '700',
  '--display-tracking': '0',
  '--weight-medium': '500',
  '--weight-strong': '700',
  '--leading': '1.35',
  '--leading-tight': '1.1',

  // Shadow and depth
  '--shadow-sheet': '0 -8px 28px rgba(0,0,0,0.45)',
  '--shadow-text': '0 1px 2px rgba(0,0,0,0.6)',

  // Icons, art direction brief section 11a: one drawing at every size, standing on the panel with no
  // plate behind it. In rem, so they follow the reader's own font size: in a yield pill, in the top
  // strip, on the goods shelf, on a board or catalogue tile, and at the head of a sheet. In a sentence
  // in em, so an icon is as tall as the words beside it and a little more, and dropped below their
  // baseline by as much as each drawing leaves under its feet, so it stands on the line.
  '--ic-inline': '1.3em',
  '--ic-inline-drop': '-0.3em',
  '--ic-pill': '1.0625rem',      // 17
  '--ic-hud': '1.25rem',         // 20
  '--ic-shelf': '2.125rem',      // 34
  '--ic-tile': '2.5rem',         // 40
  '--ic-hero': '4rem',           // 64
  /** A faint pill's icon: what a tile could make, not what it makes. */
  '--ic-faint': '0.55',
  /** Over the map an icon carries the same shadow the words there do, so it reads on pale ground. */
  '--ic-over-map': 'drop-shadow(0 1px 1.5px rgba(0,0,0,0.7))',

  // Sizes
  '--tap-min': `${TAP_MIN_PX}px`,
  '--control-h': '40px',
  '--control-h-small': '34px',
  '--control-h-tiny': '26px',
  '--speaker': '36px',
  '--hold-ring': '56px',
  // the ring on the water where a first time player is shown to hold (decision 203)
  '--coach-ring': '60px',
  '--coach-line': '3px',
  '--coach-gap': '8px',
  '--coach-glow': 'rgba(255,154,60,0.75)',
  '--coach-shade': 'rgba(0,0,0,0.35)',
  '--coach-ms': '1600ms',
  '--coach-small': '0.82',
  '--coach-big': '1.12',
  '--coach-nudge': '1.6',
  // the marks on the shore beside the lander: a ring on each, a flagged disc on the one looked at
  // (decision 285)
  '--shore-ring': '34px',
  '--shore-on': '44px',
  '--shore-fill': 'rgba(16,20,24,0.45)',
  '--shore-ms': '1800ms',
  // the ring on the water where the lander comes down (decision 204)
  '--splash-ink': 'rgba(242,236,224,0.85)',
  '--splash-flat': '0.45',
  '--splash-grow': '2.2',
  '--splash-ms': '1600ms',
  '--hold-ring-hole': '22px',
  // one per cent of the window across and down. The units themselves, except while the root is
  // zoomed to fit a page laid out wider than the screen, when a zoom would scale them as well and
  // src/ui/fit.ts writes them as the window's own size in pixels (DECISIONS.md 281)
  '--vw': '1vw',
  '--vh': '1vh',
  '--sheet-max-h': 'calc(var(--vh) * 72)',
  '--sheet-tall-h': 'calc(var(--vh) * 78)',        // a first meeting: the speaker, their words and three answers over the bar
  '--sheet-taller-h': 'calc(var(--vh) * 87)',      // the assessor's demand: the same, and four answers; no place on the map to show above it
  '--runsum-max-h': 'calc(var(--vh) * 50)',       // what the turns that ran on brought, at most half the screen
  // the full screen button (DECISIONS.md 282): a pill in the accent that breathes, and a ring that
  // goes out from it and fades, once a beat; with reduced motion it glows and stays still
  '--fs-ms': '1800ms',
  '--fs-breathe': '1.06',
  '--fs-ping': '1.45',
  '--fs-ring': '3px',
  '--fs-glow': 'rgba(255,154,60,0.7)',
  '--fs-glow-blur': '18px',
  '--fs-shadow': '0 4px 14px rgba(0,0,0,0.45)',
  '--bar-h': '56px',
  '--sheet-handle-h': '22px',
  '--strip-fade': '64px',

  // The settlement screen, version 3. The ring is a square between --ring-min and --ring-max, as
  // wide as the screen allows unless that would push the town or the goods off it; the town is at
  // least --town-min tall, its buildings standing in --lot-art-min to --lot-art-max of it.
  '--ring-cell': `${RING_CELL_PX}px`,
  '--slot-w': `${SLOT_W_PX}px`,
  '--st-gap': '6px',
  // the line that says what is grown here and what for, and the room it takes from the ring: none
  // where there is no line (decision 287)
  '--grown-h': '36px',
  '--grown-tall': '44px',
  '--grown-room': '0px',
  /** The settlement's name in the header shrinks with the header's width on a narrow screen. */
  '--name-cqw': '3.9cqw',
  '--ring-min': '216px',
  '--ring-max': '420px',
  '--lot-art-min': '68px',
  '--lot-art-max': '120px',
  // a board of two lines, with its rule, its padding and the gap over it
  '--lot-name-h': 'calc(var(--head-plate) * var(--leading-tight) * 2 + var(--space-5))',
  '--town-min': 'calc(var(--lot-art-min) + var(--lot-name-h) + var(--space-4))',
  '--lot-ground-share': String(STREET_GROUND),
  /** How far in front of a building's foot its people stand, as a share of the street's height. */
  '--lot-door-drop': '0.09',
  /** How far the street's stagger lifts a building at most, the gap between buildings, how much of a
   *  building's height the ground shows behind, and over how much of that the ground fades in. */
  '--lot-stagger': '6px',
  '--street-gap': '10px',
  '--street-band': '0.3',
  '--street-fade': '45%',
  '--street-hold': '78%',
  /** A plot that could be built on: its width and height as shares of the street's height. */
  '--plot-w': '0.62',
  '--plot-h': '0.3',
  '--plot-line': 'rgba(233,226,204,0.4)',
  '--plot-fill': 'rgba(233,226,204,0.05)',
  /** A built building's nameplate (decision 206): a dark board with a warm rule along its top, so the
   *  name reads as a sign hung on the street rather than a caption. */
  /** The shadow under a colonist carried across the settlement screen. */
  '--shadow-carry': 'rgba(0,0,0,0.55)',
  '--plate-bg': 'rgba(23,24,26,0.86)',
  '--plate-line': 'rgba(233,226,204,0.22)',
  '--plate-rule': 'rgba(255,154,60,0.7)',
  /** The goods shelf, settlement screen brief section 2: each good's icon stands on one shared shelf
   *  (a soft band in the raised surface colour under the row, lit from above like the drawings), its
   *  stock under it in large figures with the change this turn beside them, and under those the bar
   *  for how full its store is, plain, warm or spoiling, with a tick where the surplus rule starts to
   *  sell. The row's height, a good's least width, the shelf's thickness, and how far an icon's feet
   *  sit into it. */
  '--goods-h': '4.375rem',
  '--good-w': '3.5rem',
  '--shelf-h': '0.5rem',
  '--shelf-sink': '0.3125rem',
  '--shelf-top': '#40464f',
  '--shelf-front': 'var(--surface-raised)',
  '--shelf-under': 'rgba(0,0,0,0.28)',
  '--stock-size': 'var(--text-lead)',
  '--fill-h': '4px',
  '--fill-track': 'rgba(233,226,204,0.14)',
  '--fill-plain': 'var(--ink-dim)',
  '--fill-warm': 'var(--warn)',
  '--fill-spoils': 'var(--loss)',
  /** The tick on a fullness bar where a rule acts: how wide, and how far it stands past the bar. */
  '--tick-w': '2px',
  '--tick-over': '3px',
  '--tick': 'var(--ink)',
  /** Meters in a sheet (src/ui/meters.ts): a wide bar; a price gauge's track, the marker at today's
   *  price and the dark edge that lifts it off the track, the gap shaded between the price and where
   *  it would stand with nothing sold, the fall a consignment would cause, hatched, the opening
   *  price's tick, and the width the floor and the ceiling take at the ends. */
  '--bar-wide-h': '8px',
  '--gauge-h': '6px',
  '--gauge-wide-h': '8px',
  '--gauge-knob': '12px',
  '--gauge-wide-knob': '16px',
  '--gauge-knob-edge': 'rgba(23,24,26,0.85)',
  '--gauge-now': 'var(--ink)',
  '--gauge-gap': 'rgba(216,85,62,0.85)',
  '--gauge-fall': 'repeating-linear-gradient(135deg, rgba(216,85,62,0.6) 0 3px, transparent 3px 6px)',
  '--gauge-open': 'var(--ink-dim)',
  '--gauge-end-w': '1.25rem',
  /** The market board: goods two across, three on a sheet at least BOARD_THREE_ACROSS_PX wide, each on
   *  a soft ground of its own and this far apart. */
  '--board-cols': '2',
  '--board-tile': 'rgba(233,226,204,0.045)',
  '--board-gap': '8px',
  /** A sheet led by a picture: the box the picture stands in at the sheet's head. */
  '--hero-box': '4rem',
  /** A face (src/ui/faces.ts): at the head of somebody's own sheet, and beside a choice that is a person. */
  '--hero-face': '5.5rem',
  '--choice-face': '4.5rem',
  '--toast-face': '3.25rem',
  /** Pictures in sheets, build brief phase 3. Buildings stand in boxes this tall at one scale: on a
   *  catalogue card, under way, queued, and in a row of a list. People are drawn this tall: in a row
   *  of a list and on a tile of a grid of people. A unit is drawn at its own size against a person
   *  this tall: at the head of its sheet, on an equip card, and on the hulls sheet, where a trader
   *  stands three people to its masthead; and the hull's box. */
  '--card-pic-h': '4.5rem',
  '--underway-h': '5.5rem',
  '--queued-h': '3.5rem',
  '--row-building-h': '2.75rem',
  '--row-building-w': '3.75rem',
  '--row-figure-h': '2.75rem',
  '--tile-figure-h': '3rem',
  '--person-tile-w': '5rem',
  '--hero-person': '3.5rem',
  '--card-person': '2.75rem',
  '--hull-person': '1.6rem',
  '--hull-box-w': '6.5rem',
  '--hull-box-h': '5rem',
  '--qitem-w': '5.5rem',
  /** A person's box in a list, as a share of the figure's height, and where in it the feet stand; an
   *  equip card's box, in people, tall enough for an outrider. */
  '--person-box-w': '0.75',
  '--person-feet-x': '45%',
  '--person-feet-y': '96%',
  '--unit-card-box': '1.4',
  /** The actions at the end of a person's row take at most this share of it. */
  '--acts-max': '50%',
  /** The place itself at the head of a tile's sheet (PLACE_BOX_REM above), and how wide the
   *  numbers stand in a tally of what is made and held. */
  '--place-box': `${PLACE_BOX_REM}rem`,
  '--tally-num-w': '2.5rem',
  /** Something that cannot be had yet is drawn this faint, and says why on a tap. */
  '--gated': '0.45',
  /** A count of a few things as pips: their size, the gap between them, whole and hollow. */
  '--pip': '7px',
  '--pip-gap': '3px',
  '--pip-on': 'var(--ink)',
  '--pip-off': 'rgba(233,226,204,0.2)',
  /** Progress toward something being built or taught, and what a turn makes. */
  '--progress': 'var(--accent)',
  '--made': 'var(--gain)',
  /** Tallies of the whole charter, build brief phase 4: how many seals a row holds and how faint an
   *  unsigned one is; the relation track's width and its steps; the recall fleet's hulls, drawn
   *  against a person this tall and this far apart, and a wave's soldiers against a person this tall. */
  '--seals': '12',
  '--seal-faint': '0.28',
  '--relation-w': '9rem',
  '--relation-dot': '12px',
  '--fleet-person': '0.42rem',
  '--fleet-gap': '3px',
  '--wave-person': '1rem',
  /** Diplomacy (src/ui/diplomacy.ts, DECISIONS.md 216). The speaker at the head of a first meeting:
   *  the band they stand in, and the height the whole figure is drawn at, so the band's foot cuts
   *  it at the waist. A party's badge, in a list and at the head of its sheet, and the ring round
   *  it. The standing meter: its track from hostile to close, and the knob. A ledger's columns. */
  '--portrait-band': '10rem',      // 160
  '--portrait-figure': '15.5rem',  // 248: the head and shoulders to the waist fill the band
  '--portrait-w': '10.25rem',
  '--badge': '3rem',               // 48
  '--badge-large': '3.75rem',      // 60
  '--badge-ring': '2px',
  '--badge-blank': 'rgba(233,226,204,0.08)',
  '--standing-h': '6px',
  '--standing-knob': '16px',
  '--standing-track': 'linear-gradient(90deg, var(--loss) 0%, var(--warn) 42%, #a9ad7c 62%, var(--chance) 100%)',
  '--ledger-weight-w': '2.25rem',
  '--ledger-lasts-w': '6.75rem',
  '--chip-peace': 'rgba(111,183,160,0.18)',
  '--chip-tense': 'rgba(227,164,74,0.2)',
  '--chip-war': 'rgba(216,85,62,0.24)',
  '--answer-line': 'rgba(233,226,204,0.16)',
  '--banner-w': '0.6rem',          // the party's small banner beside its name at a meeting and a fall
  '--banner-h': '0.95rem',
  '--banner-drop': '2px',
  '--banner-edge': 'rgba(233,226,204,0.6)',
  /** War (src/ui/war.ts, DECISIONS.md 236). The badge at the head of a fallen settlement's sheet;
   *  the war meter's track, their way to yours; and the marks over the map: a siege, a place fallen
   *  or held, bitter people. */
  '--badge-huge': '6.25rem',       // 100
  '--war-track': 'linear-gradient(90deg, var(--loss) 0%, #8b7d6a 50%, var(--chance) 100%)',
  '--siege-mark-lift': '0.25rem',
  '--siege-hold-w': '3rem',
  '--siege-hold-h': '3px',
  '--siege-mark-yours': 'rgba(27,58,50,0.94)',
  '--siege-mark-theirs': 'rgba(84,31,24,0.94)',
  '--siege-mark-bitter': 'rgba(74,54,22,0.94)',
  /** The table (src/ui/table.ts, DECISIONS.md 227): the balance's track, plain so that the knob and
   *  the word carry the meaning; the box that names the one change that would tip a deal; the
   *  speech of the party across it; and the width a term's worth to them is set in. */
  '--balance-track': 'rgba(233,226,204,0.16)',
  '--tip-surface': '#3b3329',
  '--says-surface': 'rgba(233,226,204,0.07)',
  '--term-worth-w': '2.75rem',
  /** The arrow between what goes into a building and what comes out: its width and its line. */
  '--into-w': '0.875rem',
  '--into-h': '0.625',
  '--into-stroke': '1.7',
  '--cell-gap': '4px',
  '--ring-radius': '5px',
  '--worker-dot': '14px',
  '--furrow': 'rgba(0,0,0,0.14)',
  /** The ring over the map's picture: hairlines in the map's own grid colour, and the veil over a
   *  tile that cannot be worked. */
  '--ring-hairline': rgba(GRID.colour, 0.42),
  '--ring-veil': 'rgba(23,24,26,0.58)',
  /** A figure on a ring tile: its height as a share of the tile, and where its feet stand. */
  '--ring-figure': '46cqh',
  '--ring-feet-x': '40%',
  '--ring-feet-y': '87%',
  /** Under a figure's feet, and the chevrons of its standing: bone on a dark halo, in the chevron
   *  drawing's own units. */
  '--foot-shadow': 'rgba(0,0,0,0.42)',
  // a settler on the settlement screen is lifted off the ground and the buildings with a pale rim
  // and a pool of light at the feet, so brown clothes never sink into brown timber or soil
  '--figure-rim': 'rgba(255,244,224,0.95)',
  '--figure-rim-w': '1.2px',
  '--figure-pool': 'rgba(255,238,205,0.6)',
  '--chev-halo': 'rgba(23,24,26,0.9)',
  '--chev-halo-w': '3.6',
  '--chev-ink-w': '1.7',
  /** The shadow under a figure's feet, the chevrons beside them (a 10 by 16 drawing), how far a
   *  figure drops as it settles in, all as shares of the figure's height; and a frame's progress bar
   *  as a share of the frame's width. */
  '--foot-w': '0.5',
  '--foot-h': '0.14',
  '--chev-x': '0.2',
  '--chev-h': '0.34',
  '--chev-w': '0.2125',
  '--settle-drop': '0.22',
  '--progress-w': '0.7',
  /** The small pills that say what something makes, and the faint one for what it could. */
  '--pill-bg': 'rgba(23,24,26,0.82)',
  '--pill-faint-bg': 'rgba(23,24,26,0.55)',
  '--settle-ms': `${SETTLE_MS}ms`,

  // Motion
  '--hold-ms': `${HOLD_MS}ms`,
  /** The End turn button while turns run on: a bar along its foot fills toward the next turn. */
  '--run-bar-h': '4px',
  '--run-bar': 'rgba(23,24,26,0.55)',
  '--slide-ms': '180ms',
  '--fade-ms': '200ms',
  '--opening-fade-ms': `${OPENING_FADE_MS}ms`,
  '--opening-line-fade-ms': `${OPENING_LINE_FADE_MS}ms`,
  /** The lines of the opening sit this far down the screen, as a share of its height, and are
   *  this wide at most. They lie over the haze above the lander, never over a control. */
  '--opening-top': '14%',
  '--opening-width': '30rem',
  '--shadow-opening': '0 1px 2px rgba(0,0,0,0.7), 0 0 18px rgba(0,0,0,0.45)',
  '--ease': 'cubic-bezier(0.2, 0.7, 0.3, 1)',

  // Safe areas, so nothing sits under a notch or a home bar
  '--safe-top': 'env(safe-area-inset-top, 0px)',
  '--safe-bottom': 'env(safe-area-inset-bottom, 0px)',
  '--safe-left': 'env(safe-area-inset-left, 0px)',
  '--safe-right': 'env(safe-area-inset-right, 0px)',

}

/** The market board puts three goods across from a sheet this wide, and two below it (build brief
 *  phase 2). A width a container query asks about cannot be a custom property, so this one rule is
 *  written by installTheme rather than the stylesheet. */
export const BOARD_THREE_ACROSS_PX = 600

/** One face for titles and one for reading, with what brings them level. `files` is what is fetched. */
export interface TypeSet { name: string; tokens: Record<string, string>; files: { family: string; weight: string; file: string }[] }

/** Four more pairs on trial beside the one the stylesheet carries, each reached by address (`?type=2`
 *  to `?type=5`) so the owner can play with each on his own phone and choose. Once he has, the chosen
 *  one's tokens go above, and this, src/ui/type.ts and public/fonts/trial go (DECISIONS.md 288). */
export const TYPE_TRIALS: Record<string, TypeSet> = {
  2: {
    name: 'Barlow',
    tokens: { '--font': '"Barlow", system-ui, sans-serif', '--font-display': '"Barlow Condensed", "Barlow", system-ui, sans-serif', '--type-scale': '1.03', '--title-scale': '1.36', '--plate-scale': '1.2', '--display-tracking': '0.005em' },
    files: [
      { family: 'Barlow', weight: '400', file: 'barlow-latin-400-normal' }, { family: 'Barlow', weight: '500', file: 'barlow-latin-500-normal' }, { family: 'Barlow', weight: '700', file: 'barlow-latin-700-normal' },
      { family: 'Barlow Condensed', weight: '700', file: 'barlow-condensed-latin-700-normal' },
    ],
  },
  3: {
    name: 'Jost',
    tokens: { '--font': '"Jost", system-ui, sans-serif', '--font-display': '"Jost", system-ui, sans-serif', '--type-scale': '1.06', '--title-scale': '1.14', '--plate-scale': '1.04', '--weight-display': '600', '--weight-strong': '600' },
    files: [{ family: 'Jost', weight: '400', file: 'jost-latin-400-normal' }, { family: 'Jost', weight: '500', file: 'jost-latin-500-normal' }, { family: 'Jost', weight: '600', file: 'jost-latin-600-normal' }],
  },
  4: {
    name: 'Proza',
    tokens: { '--font': '"Proza Libre", system-ui, sans-serif', '--font-display': '"Proza Libre", system-ui, sans-serif', '--type-scale': '0.94', '--title-scale': '1.08', '--plate-scale': '0.94', '--weight-display': '800', '--weight-strong': '800', '--display-tracking': '-0.005em' },
    files: [{ family: 'Proza Libre', weight: '400', file: 'proza-libre-latin-400-normal' }, { family: 'Proza Libre', weight: '500', file: 'proza-libre-latin-500-normal' }, { family: 'Proza Libre', weight: '800', file: 'proza-libre-latin-800-normal' }],
  },
  5: {
    name: 'Rubik',
    tokens: { '--font': '"Rubik", system-ui, sans-serif', '--font-display': '"Rubik", system-ui, sans-serif', '--type-scale': '0.97', '--title-scale': '1.06', '--plate-scale': '0.95', '--weight-display': '600', '--weight-strong': '600', '--display-tracking': '-0.005em' },
    files: [{ family: 'Rubik', weight: '400', file: 'rubik-latin-400-normal' }, { family: 'Rubik', weight: '500', file: 'rubik-latin-500-normal' }, { family: 'Rubik', weight: '600', file: 'rubik-latin-600-normal' }],
  },
}

/** Write the tokens onto the document root, and the one rule that needs a number of its own. Called
 *  once, before anything renders. */
export function installTheme(root: HTMLElement = document.documentElement) {
  for (const [k, v] of Object.entries(TOKENS)) root.style.setProperty(k, v)
  const doc = root.ownerDocument
  if (!doc.getElementById('theme-queries')) {
    const rule = doc.createElement('style')
    rule.id = 'theme-queries'
    rule.textContent = `@container sheet (min-width: ${BOARD_THREE_ACROSS_PX}px) { .board { --board-cols: 3; } }`
    doc.head.append(rule)
  }
}
