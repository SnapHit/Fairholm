// The interface core. Interaction brief sections 2 to 6, onboarding brief throughout, and the
// settlement screen and layout brief section 1: the map fills the viewport at all times, with two
// thin strips over it. The queue is a compact bar carrying its top item and a count; tapping it
// expands the list and resolving or dismissing collapses it again. Sheets slide up over the map and
// go away by a tap outside them or a swipe down. There are no confirmation dialogs: anything within
// a turn can be undone.

import type { GameState, DerivedQueue, QueueGroup, QueueItem, QueueChoice, Settings, Settlement, BuildingLine, Unit, DispatchKind } from '../sim/state'
import { applyAction, createGame, fixAll, type Action } from '../sim/actions'
import { deriveQueue, unitLabel, bulkFix } from '../sim/queue'
import { SYSTEMS } from '../sim/systems'
import { SEASON_NAMES, season, year } from '../sim/turn'
import { randomSeed, playRng } from '../sim/rng'
import { C } from '../sim/constants'
import { findPath, maxMoves } from '../sim/units'
import { neighbours8, isLand, dist } from '../sim/worldgen'
import { frameWords } from '../sim/problems'
import { passageCost } from '../sim/labour'
import { foundingProblem } from '../sim/settlement'
import { openingAction, homeScore, bestSites, woodedSite, bareWillDo, markedReach, siteReport } from '../sim/autopilot'
import { foodComing } from '../sim/orders'
import { nextStep, stepOf, goodGroundHere, type NextStep } from '../sim/guide'
import { overhead, turnsLeft } from '../sim/ship'
import { firstName } from '../sim/people'
import { facePicture } from './faces'
import { planRoute, type RoutePlan, type Route } from '../sim/route'
import type { HaulStop, UnitOrder } from '../sim/state'
import { authoringCard } from './card'

/** A haul circuit or a patrol being planned: the unit it is for, the stops so far, and for a haul
 *  the risk posture (rival charters brief section 8). Nothing is written to the state until Save. */
export interface Authoring {
  unit: number
  kind: 'haul' | 'patrol'
  stops: HaulStop[]
  tiles: number[]
  risk: 'avoid' | 'run' | 'escort'
}
import { Scene } from '../render/scene'
import { pick, tileUnderPoint } from '../render/picking'
import { Input } from './input'
import { MusicPlayer } from './audio'
import { Sound } from './sound'
import { mountStackCounts, type StackCounts } from './stacks'
import { mountPlaceNames, type PlaceNames } from './places'
import type { Moments } from './moments'
import { mountSiegeMarks, type SiegeMarks } from './war'
import { mountRouteLayer, type RouteLayer } from './route'
import { called, unitCard, passengerCard, tileCard, type Card } from './card'
import { h, clear, append, button, row, muted, fmt, plural } from './dom'
import { renderSheet, taughtTo, type SheetSpec } from './sheets'
import { ownSettlements, ringCells, buildingSlots, goodWord, lostNow, workWords, type RingCell, type BuildingSlot } from './selectors'
import type { CarryTarget } from './carry'
import { SHEET_DISMISS_PX, TAP_MIN_PX, NARROW_PX, GOAL_LINE_CHARS, NARROWEST_PX, RUN_SUMMARY_LINES, RUN_SUMMARY_MS, GOAL_TOAST_MS, BAR_TITLE_CHARS, TOAST_GAP_PX, DESCENT, SHORT_PORTRAIT_PX, SHORE_TAP_PX, RING_ROOM_PX, OPENS_AFTER_TOUCH_MS, BOARD_REACH, installTheme } from './theme'
import { fitZoom, fromClient, refit } from './fit'
import { mountFullscreen } from './fullscreen'
import { installIcons, icon, isGood, SEASON_ICONS, type IconName } from './icons'
import { goodMark, queueIcon, dispatchIcon, UNITS_SHEET, unitPiece } from './pictures'
import { drawnSize } from '../render/units'
import { mountOpening, type Opening } from './opening'
import { TurnRunner, queueKeys, stopsRun } from './turns'
import * as Save from '../io/save'
import * as Telemetry from '../io/telemetry'
import { term } from './glossary'
import { partyBadge, demandDone } from './diplomacy'
import { diplomacyOf, recordOf } from '../sim/ledger'
import { meetingScript } from '../sim/meetings'
import { companyOn, firstDemand } from '../sim/company'
import type { PartyId, Deal } from '../sim/state'
import { setDraft } from './table'
import { showFind, takeFind, leaveFind } from './find'
import { findAt, findsOf } from '../sim/finds'

/** A passenger's step from the lander onto the shore beside it, plotted as a route is and drawn as a
 *  boarding is, the other way: the disembark action, which puts the next one off on that tile. */
export type AshoreRoute = Route & { ashore: true; aboard: number | null }
/** What a hold has plotted: a route the simulation planned, or a passenger's step ashore. */
export type UiRoute = RoutePlan | AshoreRoute

/** Sheets that take the whole display rather than sliding up over part of it. */
function isFullScreenSheet(spec: SheetSpec): boolean {
  return spec.kind === 'settlement'
}

export class App {
  state: GameState
  scene: Scene
  input: Input
  music: MusicPlayer
  sound: Sound
  /** What an action or a turn brought, seen when it happens (src/ui/moments.ts). Sent for after
   *  the first frame, as the sheets of pictures are: null until it has come. */
  moments: Moments | null = null
  queue: DerivedQueue = { shown: [], folded: [], crisis: false }
  /** The one next step, worked out with the queue (src/sim/guide.ts): the goal line at the top, the
   *  card the bar leads with and the orange button all read this, so they cannot disagree. */
  next: NextStep = { goal: { id: 'charter', words: '', why: '', progress: null, waiting: false, how: null, ship: null }, led: false, card: null, button: null }
  /** Where the map stood before a sheet lifted a place into the strip above itself: when the sheet
   *  goes the map goes back there, unless the player has moved it since. A first meeting took the
   *  map to the stranger's shore and left it there, and a sheet over the new settlement left it under
   *  the top strip with the rest of the screen empty sea (DECISIONS.md 295). */
  private lifted: { cx: number; cz: number; zoom: number } | null = null
  sheet: SheetSpec = { kind: 'queue' }
  sheetHistory: SheetSpec[] = []
  undoStack: { snapshot: GameState; label: string }[] = []
  /** The route the active unit's hold is aiming, or the reason there is none: nothing has moved,
   *  and letting go commits it. Feel brief section 4. */
  route: UiRoute | null = null
  /** The tile looked at with a tap when no unit is selected: its card shows in the queue bar's place. */
  focusTile: number | null = null
  /** A passenger chosen from the lander's detail to go ashore: which one, by their place in the
   *  lander's list, or null for the next one off. A hold on the shore beside the lander then plots
   *  their step ashore. */
  passenger: { lander: number; aboard: number | null } | null = null
  /** The colonist being placed, while the player is choosing where they should work. */
  pick: { settlement: number; colonist: number } | null = null
  private sheetKey = ''
  /** Whether the picked colonist is being carried by a finger rather than picked by a tap. */
  carrying = false
  /** The tile the founding control is looking at: the shore the lander would beach on, or the
   *  ground a colonist stands on. The map paints the ring it would work while this is set. */
  foundTarget: number | null = null
  /** Where to hold, shown on the water to a player whose lander has not sailed this turn. */
  coachEl!: HTMLElement
  /** The marks on the shore beside the lander: every place it could beach or put someone off. */
  shoreEl!: HTMLElement
  /** The five lines over the opening shot, while they are up. */
  opening: Opening | null = null
  /** Whether the queue is showing its list rather than just its top item. */
  queueExpanded = false
  root: HTMLElement
  canvas: HTMLCanvasElement
  hud: HTMLElement
  sheetEl: HTMLElement
  sheetBody: HTMLElement
  scrim: HTMLElement
  queuebar: HTMLElement
  toastEl: HTMLElement
  /** What the turns that ran on by themselves brought, above the bar once a run stops (decision 196). */
  runEl: HTMLElement
  /** The turn before the run under way began, so its summary covers what came after. */
  private runFrom: number | null = null
  ring: HTMLElement
  overlayEl: HTMLElement
  audioStrip: HTMLElement
  /** The full screen button, while the page is not full screen and could be (decision 282). */
  fullscreenEl: HTMLElement
  turnStartedAt = performance.now()
  private toastTimer: number | null = null
  /** Turns that run on by themselves while nothing new needs the player (src/ui/turns.ts). */
  turns: TurnRunner
  private stacks: StackCounts
  private places: PlaceNames
  /** The marks over settlements besieged, fallen, held or bitter (src/ui/war.ts). */
  private sieges: SiegeMarks
  private routeLayer: RouteLayer
  /** The ground marked for the chosen colonist, as a key, so the overlay is painted only when it changes. */
  private sitesKey = ''
  /** The first meeting whose sheet has been put in front of the player, so it comes up by itself
   *  once and can then be put away; the card at the top of the queue still carries its answers. */
  private meetingShown: PartyId | null = null
  /** The fallen settlement whose sheet is up, and those whose sheet has come up by itself already. */
  private fallShown: number | null = null
  /** The Company's first demand whose sheet has been put in front of the player, by the turn it
   *  came: the assessor is met at it, and his sheet comes up by itself once. */
  private demandShown: number | null = null
  private fallsSeen = new Set<number>()

  constructor(root: HTMLElement, state: GameState, resumed: boolean, notice: string | null = null) {
    installTheme()
    // laid out at the window's own size when the browser lays the page out wider (decision 281)
    refit()
    // the icons' one sprite, before anything that draws an icon renders
    installIcons()
    this.root = root
    this.state = state
    this.canvas = h('canvas', { id: 'map' }) as HTMLCanvasElement
    this.hud = h('div', { id: 'hud' })
    // pointerdown rather than click: a tap on the map that opens a sheet puts the scrim up under
    // the finger before the browser's click arrives, and a click handler here closed the sheet
    // the same tap had opened. A dismissing tap begins on the scrim; the browser's click does not
    this.scrim = h('div', { id: 'scrim', onPointerdown: (e: PointerEvent) => {
      // with the lander's detail up, a tap on a marked shore above it looks at that shore instead
      const r = this.canvas.getBoundingClientRect()
      const mark = this.sheet.kind === 'unit' ? this.shoreMarkAt(fromClient(e.clientX - r.left), fromClient(e.clientY - r.top)) : null
      if (mark !== null) this.chooseShore(mark)
      else this.closeSheet()
    } })
    this.sheetBody = h('div', { class: 'body' })
    this.sheetEl = h('div', { id: 'sheet' }, h('div', { class: 'grip' }), this.sheetBody)
    this.queuebar = h('div', { id: 'queuebar' })
    this.toastEl = h('div', { id: 'toast' })
    this.runEl = h('div', { id: 'runsum' })
    this.ring = h('div', { id: 'holdring' })
    this.coachEl = h('div', { id: 'coach', 'aria-hidden': 'true' }, h('i', { class: 'pulse' }), h('span', { class: 'say' }, 'Hold here'))
    this.shoreEl = h('div', { id: 'shore', 'aria-hidden': 'true' })
    this.overlayEl = h('div', { id: 'overlay' })
    this.audioStrip = h('div', { id: 'audio' })
    // the full screen button last, so the stylesheet can place it by what is showing before it
    this.fullscreenEl = mountFullscreen(root)
    root.append(this.canvas, this.hud, this.shoreEl, this.coachEl, this.audioStrip, this.scrim, this.sheetEl, this.queuebar, this.runEl, this.ring, this.toastEl, this.overlayEl, this.fullscreenEl)
    this.attachSheetSwipe()
    // the shell never scrolls: it hides its overflow, but a browser bringing a control into view, or
    // a focused field, can still scroll it, and then every tap lands a little off the map it meant
    root.addEventListener('scroll', () => { if (root.scrollTop || root.scrollLeft) { root.scrollTop = 0; root.scrollLeft = 0 } })
    this.scene = new Scene(this.canvas)
    this.places = mountPlaceNames(root, this.scene)
    this.stacks = mountStackCounts(root, this.scene)
    this.sieges = mountSiegeMarks(root, this.scene)
    this.routeLayer = mountRouteLayer(root, this.scene)
    this.scene.onFrame = () => { this.places.place(); this.stacks.place(); this.sieges.place(); this.routeLayer.place(); this.placeCoach(); this.placeShore() }
    this.music = new MusicPlayer(state.settings.audio)
    this.music.onChange = (a) => { this.state.settings.audio = { ...this.state.settings.audio, ...a }; this.renderAudio() }
    this.input = new Input(this.canvas, this.scene.cam, {
      onTap: (x, y) => this.tap(x, y),
      onDoubleTap: (x, y) => this.doubleTap(x, y),
      onHold: (x, y) => this.hold(x, y),
      onAim: (x, y) => this.aimMove(x, y),
      onRelease: (x, y) => this.release(x, y),
      onAimCancel: () => this.cancelAim(),
      onHoldProgress: (x, y, k) => this.holdRing(x, y, k),
      onGesture: (a) => { if (a) this.lifted = null; this.scene.setGesture(a) },
      onFirstInteraction: () => this.music.unlock(),
    })
    // the first tap anywhere starts the music; every tap after it quietly rescues a refused start
    document.addEventListener('pointerdown', () => this.music.unlock(), { capture: true })
    // the music's strip lies over the goal line, so a touch anywhere else puts it away
    document.addEventListener('pointerdown', (e) => { if (!this.audioStrip.contains(e.target as Node)) this.audioStrip.classList.remove('open') }, { capture: true, passive: true })
    // the sounds of things happening wake at the same tap, and wait for nothing (src/ui/sound.ts)
    this.sound = new Sound(() => this.state.settings.sound)
    document.addEventListener('pointerdown', () => this.sound.unlock(), { capture: true, passive: true })
    // what is seen happening: not in the first payload. It is sent for once a frame has been drawn,
    // and compiles its one program then, at rest, so nothing is compiled in play
    const self = this
    const mount = () => import('./moments').then((m) => {
      this.moments = new m.Moments({
        get state() { return self.state }, scene: this.scene, sound: this.sound, root, hud: this.hud,
        places: () => this.places, freeArea: () => this.freeArea(),
        mapCovered: () => (this.sheetShowing() && this.sheet.kind !== 'queue') || this.overlayEl.classList.contains('show') || !!this.opening?.showing,
        // what opens by itself lets them be seen first; after a touch it waits for the touch to be over
        // too, or a sheet would come up under the finger and be answered by it
        ended: (touched) => { window.setTimeout(() => this.showWhatOpens(), touched ? OPENS_AFTER_TOUCH_MS : 0) },
      })
    }).catch(() => { /* without it every change of picture is plain, as it was */ })
    requestAnimationFrame(() => requestAnimationFrame(mount))
    // turns running on by themselves stop at any touch, key or wheel, before anything else hears it
    const app = this
    this.turns = new TurnRunner({
      get queue() { return app.queue },
      allowed: () => this.turnsMayRun(),
      led: () => this.next.led,
      mayRunOn: () => this.mayRunOn(),
      // the ship's leaving is watched, not run past (decision 349)
      // nor is somebody lost (decision 352)
      news: () => this.state.ship?.left === this.state.turn || lostNow(this.state).length > 0,
      atRest: () => this.atRest(),
      endTurnForRunner: () => this.endTurn('runner'),
      renderBar: () => this.renderQueueBar(),
      runStopped: (turns, why) => this.showRunSummary(turns, why),
    })
    for (const ev of ['pointerdown', 'keydown', 'wheel'] as const) document.addEventListener(ev, () => this.turns.interrupt(), { capture: true, passive: true })
    // a touch anywhere but on it puts what the turns brought away (decision 205)
    // (not the touch that stopped the run and brought it up)
    document.addEventListener('pointerdown', (e) => { if (!this.runEl.contains(e.target as Node) && performance.now() - this.runShownAt > 400) this.hideRunSummary() }, { capture: true, passive: true })
    new ResizeObserver(() => this.layout()).observe(root)
    // a turn of the phone can settle the browser's scale after the root has its new size; a pinch
    // changes the scale too and leaves the fit as it was, so only a changed fit lays out again
    window.visualViewport?.addEventListener('resize', () => { if (refit()) this.layout() })
    window.addEventListener('resize', () => { if (refit()) this.layout() })
    this.layout()
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save() })
    Save.requestPersistence()
    this.scene.rebuild(this.state, 'full')
    this.scene.warm()
    if (!resumed && !this.state.settlements.length) this.beginArrival()
    else {
      this.scene.cam.centreOn(this.homeTile(), C.feel.zoom.working)
      this.refresh()
      this.chooseLander()
      if (resumed) this.showReturnScreen()
    }
    if (notice) this.toast(notice)
  }

  /** Where the camera goes home to: the first settlement, else the lander, else where it came down. */
  homeTile(): number {
    const s = this.state
    const lander = s.units.find(u => u.owner === 0 && u.kind === 'lander')
    return s.settlements.find(x => x.owner === 0)?.tile ?? lander?.tile ?? s.charters[0].landing
  }

  // ---- layout ---------------------------------------------------------------------------------
  /** The map is the whole viewport, portrait and landscape alike. Nothing is parked over it. */
  layout() {
    refit()
    const w = this.root.clientWidth, hh = this.root.clientHeight
    this.root.classList.toggle('landscape', w > hh * 1.2)
    this.root.classList.toggle('short', hh >= w && hh <= SHORT_PORTRAIT_PX)
    this.canvas.style.width = w + 'px'
    this.canvas.style.height = hh + 'px'
    this.scene.resize(w, hh)
    if (this.queuebar) this.updateInset()
  }

  // ---- arrival ----------------------------------------------------------------------------------
  /** The opening: a fresh game at sea. The camera settles on the lander at working zoom, the queue
   *  bar is there as always, the five lines fade in over the shot, and the first tap anywhere is the
   *  player's: it takes the lines away and starts the music, and nothing was ever blocked. */
  beginArrival() {
    this.scene.cam.centreOn(this.homeTile(), C.feel.zoom.working)
    // the lander below the lines, so it comes down into clear water (decision 204): the view is
    // centred that many rows of tiles north of it
    {
      const home = this.homeTile(), w = this.state.world.width
      const x = (home % w) + 0.5, z = Math.floor(home / w) + 0.5
      const [, y0] = this.scene.cam.worldToScreen(x, z)
      const [, y1] = this.scene.cam.worldToScreen(x, z + 1)
      const rows = Math.round(((DESCENT.landerAtY - 0.5) * this.root.clientHeight) / Math.max(1, Math.abs(y1 - y0)))
      const north = Math.max(0, Math.floor(home / w) - rows) * w + (home % w)
      if (rows > 0) this.scene.cam.centreOn(north, C.feel.zoom.working)
    }
    this.scene.requestDraw()
    this.sheet = { kind: 'queue' }
    this.queueExpanded = false
    this.foundTarget = null
    this.scene.foundPreview = null
    this.opening?.dismiss()
    // the lander comes down under its parachute while the lines fade in, and is on the water only
    // once it has (decision 204); the lines gone, it is chosen, so its card says what to do (202)
    const lander = this.state.units.find(u => u.owner === 0 && u.kind === 'lander')
    if (lander) this.scene.hideForDescent(lander.id)
    this.opening = mountOpening(this.root, () => window.setTimeout(() => this.chooseLander(true), 0), lander ? {
      target: () => this.onScreen(lander.id),
      landed: () => this.scene.revealAfterDescent(DESCENT.revealMs),
    } : undefined)
    Telemetry.newGame()
    this.refresh()
  }

  /** The voyage played by the machine, for the rigs and the smoke test: sail to the best coast and
   *  found, ending turns as it goes, through the same actions a player would take. Resolves to the
   *  turn the first settlement was founded on, or -1 if forty turns were not enough. */
  async autoplayOpening(maxTurns = 40): Promise<number> {
    this.opening?.dismiss()
    for (let i = 0; i < maxTurns; i++) {
      if (this.state.settlements.some(x => x.owner === 0)) return this.state.turn
      let guard = 0
      for (;;) {
        const a = openingAction(this.state)
        if (!a || guard++ > 4) break
        if (a.t === 'found') { await this.found(a.unit, a.tile, true); break }
        if (a.t === 'moveUnit') { if (!(await this.moveTo(a.unit, a.path[a.path.length - 1]))) break; continue }
        if (!this.dispatch(a)) break
      }
      if (this.state.settlements.some(x => x.owner === 0)) return this.state.turn
      this.endTurn()
    }
    return -1
  }

  // ---- founding ---------------------------------------------------------------------------------
  /** Look at a tile with the founding control: the map paints the ring a settlement there would
   *  work, in bone where it may be founded and in the loss colour where it may not. */
  setFoundTarget(tile: number | null) {
    this.foundTarget = tile
    this.scene.foundPreview = tile === null ? null : { tile, legal: foundingProblem(this.state, tile) === null }
    this.scene.updateOverlay(this.state)
    this.scene.requestDraw()
    this.renderSheet()
    if (tile !== null) this.showAboveSheet(tile)
  }

  /** Bring a tile into the strip of map left above the sheet, so what the sheet is talking about can
   *  be seen while it is open. In landscape the sheet is beside the map and nothing need move. */
  showAboveSheet(tile: number) {
    const hold = this.holdPoint()
    if (hold === null) return
    if (this.sheetShowing() && !isFullScreenSheet(this.sheet)) { if (this.lifted === null) { const v = this.scene.cam.view; this.lifted = { cx: v.cx, cz: v.cz, zoom: v.zoom } } } else this.lifted = null
    const w = this.state.world.width
    const cam = this.scene.cam
    const zoom = Math.max(cam.view.zoom, C.feel.zoom.working)
    const tx = (tile % w) + 0.5, tz = Math.floor(tile / w) + 0.5
    // the camera's centre sits as far from the tile as the free map's middle sits from the screen's
    this.scene.glideToPoint(tx + (this.canvas.clientWidth / 2 - hold[0]) / zoom, tz + (this.canvas.clientHeight / 2 - hold[1]) / zoom, zoom)
  }

  /** Found a settlement with a unit: a colonist where it stands, the lander on the shore beside it.
   *  The lander's founding is the beaching, drawn over a second and a half while the state has
   *  already moved on; the settlement screen opens when it is done. Resolves to whether it happened.
   *  On ground with no forest in sight it asks first, unless `sure`. */
  found(unitId: number, tile?: number, sure = false): Promise<boolean> {
    // a move still being drawn ends first, so the beaching starts where the lander really is
    this.scene.finishMove()
    this.releaseUi()
    const s = this.state
    const u = s.units.find(x => x.id === unitId)
    if (!u) return Promise.resolve(false)
    const lander = u.kind === 'lander'
    const shore = tile ?? u.tile
    if (!sure && foundingProblem(s, shore) === null && siteReport(s, shore).forest === 0) return this.askNoTimber(unitId, tile, shore)

    const from = this.scene.unitPositions.get(unitId) ?? [(u.tile % s.world.width) + 0.5, Math.floor(u.tile / s.world.width) + 0.5]
    // the ids the action will give the settlement and the boat, so the first frame after it draws
    // them at nothing rather than letting them pop in
    if (lander) this.scene.prepareBeaching(s.settlements.length, s.nextId)
    const first = !s.settlements.some(x => x.owner === 0)
    const ok = this.dispatch({ t: 'found', unit: unitId, tile }, first ? `${C.lander.firstName} founded` : 'Settlement founded')
    this.foundTarget = null
    this.scene.foundPreview = null
    this.scene.cam.view.activeUnit = null
    if (!ok) { this.scene.beaching = false; this.scene.updateOverlay(this.state); this.scene.requestDraw(); this.renderSheet(); return Promise.resolve(false) }
    const st = this.state.settlements.find(x => x.owner === 0 && x.tile === shore)
    this.scene.cam.view.selectedTile = shore
    this.paintRoute()
    if (!lander || !st) { if (st) this.open({ kind: 'settlement', id: st.id }); this.afterSelect(); return Promise.resolve(true) }
    return new Promise(resolve => {
      this.scene.animateBeaching(this.state, from, shore, () => {
        // the first settlement stays on the map, in the middle of it, with one thing asked: its first
        // building. Its screen, every number of it at once, opened here until 24 December 2026, and
        // somebody new took it for a wall (DECISIONS.md 295). A tap on the settlement still opens it
        if (first && this.next.led) { this.lifted = null; this.focus(shore); this.scene.cam.view.selectedTile = shore }
        else this.open({ kind: 'settlement', id: st.id })
        this.afterSelect()
        resolve(true)
      })
    })
  }

  /** The one question the game asks before acting (decision 206). Founding cannot be undone once
   *  turns have passed, and a settlement with no forest can build nothing without buying timber, so
   *  a slip of the thumb here costs the whole game. Everywhere else, undo instead. */
  private askNoTimber(unitId: number, tile: number | undefined, shore: number): Promise<boolean> {
    const s = this.state
    const r = siteReport(s, shore)
    const other = s.settlements.some(x => x.owner === 0)
    // somebody on foot may have ground with forest to walk to, or ground near by still to look at; with
    // neither, this is the best there is, and the question says so and does not send them away from it
    const u = s.units.find(x => x.id === unitId)
    const walker = u !== undefined && u.kind === 'colonist' && other
    const marked = walker && markedReach(s, shore)
    const best = walker && (marked || bareWillDo(s, u))
    const from = s.settlements.filter(x => x.owner === 0).sort((a, b) => dist(s.world.width, a.tile, shore) - dist(s.world.width, b.tile, shore))[0]?.name ?? ''
    const look = walker && !best && woodedSite(s, u) === undefined
    const why = marked
      ? `There is no forest round the place you marked. ${from} would make the frame for what is built here, and carry it over.`
      : best
      ? `None of the ground near by has forest, and this is the best of it. ${from} would make the frame for what is built here, and carry it over.`
      : other
        ? `None of the ground around here has forest. ${from} would have to make the frame for everything built here, and carry it over.`
        : 'None of the ground around here has forest. Without timber nothing can be built, and every plank would have to be bought.'
    const fog = r.unseen ? ` ${plural(r.unseen, 'tile')} around it ${r.unseen === 1 ? 'is' : 'are'} still unseen.` : ''
    return new Promise(resolve => {
      const found = (label: string, cls: string) => button(label, () => { this.hideScreen(); void this.found(unitId, tile, true).then(resolve) }, cls)
      const box = h('div', { class: 'screen ask' },
        h('h1', {}, 'No timber here'),
        h('p', { class: 'lead' }, why + fog),
        h('div', { class: 'choices' },
          // not only closing the question: where there is better ground to sail for, the ring goes
          // there (docs/builds/first-forty-turns.md section 5)
          // (and somebody on foot goes and looks: until 24 December 2026 the question closed, they stood
          // where they were, and the orange button asked it again. Decision 335)
          best ? found('Found here', 'primary') : null,
          best
            ? button('Not yet', () => { this.hideScreen(); resolve(false) }, 'ghost')
            : button('Look for better ground', () => { this.hideScreen(); resolve(false); if (look) this.dispatch({ t: 'setUnitOrder', unit: unitId, order: { kind: 'explore', until: 'site' } }, 'Looking for better ground'); else if (this.holdStep()) this.showSailing() }, 'primary'),
          best ? null : found('Found here anyway', 'ghost'),
        ),
      )
      this.showScreen(box)
    })
  }

  // ---- state changes -----------------------------------------------------------------------------
  /** What an action has set going, where its button's own words do not say it: who is at school, what
   *  for and how long. Null where the button said it all. */
  private doneWords(a: Action, before: GameState | null): string | null {
    // who went from what to what: "Set to still" and "Staff the linen shop" never said (decision 351)
    if (a.t === 'assignWorker' && before) {
      const st = this.state.settlements[a.settlement], c = before.settlements[a.settlement]?.colonists[a.colonist]
      if (!st || !c?.name) return null
      const from = workWords(before.settlements[a.settlement], c.job), to = workWords(st, a.job)
      return a.job.kind === 'idle' ? `${firstName(c)} stands down${from ? ` from ${from}` : ''}.` : from ? `${firstName(c)} goes from ${from} to ${to}.` : `${firstName(c)} goes to ${to}.`
    }
    // food on the road: how much of it, and when it is there (decision 352)
    if (a.t === 'askFood') {
      const st = this.state.settlements[a.settlement], from = a.from !== null ? this.state.settlements[a.from] : null
      const road = st && from ? foodComing(this.state, st) : null
      return !st ? null : !from ? `${st.name} feeds itself from now on.` : road ? `${from.name} sends ${road.amount} food now, there in ${plural(road.turns, 'turn')}, and what ${st.name} is short of from now on.` : `${from.name} sends what ${st.name} is short of from now on.`
    }
    // whoever is woken is not down yet, and the count on the map does not move till they are
    if (a.t === 'wake') { const c = this.state.ship?.coming.find(x => x.id === a.sleeper); return c ? `${firstName(c)} is on the way down, and comes ashore next turn.` : null }
    // who makes the frame, and when the last of it is there (decision 338)
    if (a.t === 'askFrame') return frameWords(this.state, this.state.settlements[a.settlement])
    if (a.t !== 'educate') return null
    const st = this.state.settlements[a.settlement], c = st?.colonists[a.colonist]
    if (!st?.education || !c) return null
    const now = c.name ? firstName(c) : c.standing === 'contracted' ? 'Somebody under contract' : c.standing === 'free' ? 'Somebody free' : 'A debtor'
    return `${now} is at school: ${taughtTo(c)} in ${plural(st.education.turnsLeft, 'turn')}, and working meanwhile.`
  }

  /** Apply an action. Throws are swallowed into a toast; nothing happened. Returns success. */
  dispatch(a: Action, undoLabel?: string): boolean {
    // a move still being drawn is drawn to its end before anything else happens, and so is a moment
    this.scene.endRunningMove()
    this.moments?.finish()
    const was = a.t === 'endTurn' ? null : this.moments?.mark() ?? null
    const undoable = undoLabel !== undefined && a.t !== 'endTurn'
    let snapshot: GameState | null = null
    if (undoable) snapshot = structuredClone(this.state)
    const known = undoable ? this.state.world.tiles.reduce((n, t) => n + (t.explored ? 1 : 0), 0) : 0
    const unitsBefore = a.t === 'equip' ? new Set(this.state.units.map(u => u.id)) : null
    const said = this.state.dispatch.length
    try {
      applyAction(this.state, a)
    } catch (e) {
      this.toast((e as Error).message)
      return false
    }
    // ground once seen stays seen: an action that showed new ground cannot be undone, or a move,
    // a look and an undo would be a free scout
    const revealed = undoable && this.state.world.tiles.reduce((n, t) => n + (t.explored ? 1 : 0), 0) > known
    if (snapshot && !revealed) {
      this.undoStack.push({ snapshot, label: undoLabel! })
      if (this.undoStack.length > 8) this.undoStack.shift()
      this.toast(this.doneWords(a, snapshot) ?? undoLabel!, () => this.undo())
    } else if (revealed) {
      // and nothing before it can be undone either, or undoing that would take the new ground with it
      this.undoStack = []
      this.toast(undoLabel!)
    }
    // a goal of the ladder met by this is seen to be done: its line, with a tick, in the toast's place
    // (one met as a turn ends is a line in what the turn brought)
    const met = a.t === 'endTurn' ? undefined : this.state.dispatch.slice(said).filter(d => d.kind === 'goal').pop()
    if (met) this.toastGoal(met.text, undoable && !revealed ? () => this.undo() : undefined)
    // somebody who came by it is seen, with what they are good for: whoever a passage brought had no name
    // and no face when they came (decision 356)
    const came = a.t === 'endTurn' ? undefined : this.state.dispatch.slice(said).filter(d => d.kind === 'growth' && d.face !== undefined && a.t !== 'wake').pop()
    if (came) this.toastNews(came.text.split(/(?<=\.) /).slice(0, 2).join(' '), facePicture(came.face, 'var(--toast-face)'), undoable && !revealed ? () => this.undo() : undefined)
    this.noteTelemetry(a)
    this.sound.acted(a, this.state)
    this.route = null
    this.scene.rebuild(this.state, 'dynamic')
    this.refresh()
    // someone sent out on foot, from a card or the equip sheet: the sheets go, they are chosen on the
    // map, and the best ground within a walk is marked while they are (DECISIONS.md 195)
    if (unitsBefore && a.t === 'equip' && a.as === 'colonist') {
      const u = this.state.units.find(x => !unitsBefore.has(x.id) && x.owner === 0 && x.kind === 'colonist')
      if (u) {
        this.closeSheet()
        this.select(u.id)
        // the camera goes between them and the best ground, so both are in view; nothing else is chosen
        const best = this.scene.siteMarks?.[0]
        const w = this.state.world.width
        const mid = best === undefined ? u.tile : Math.round((Math.floor(u.tile / w) + Math.floor(best / w)) / 2) * w + Math.round(((u.tile % w) + (best % w)) / 2)
        this.scene.glideTo(mid, Math.max(this.scene.cam.view.zoom, C.feel.zoom.working))
        this.afterSelect()
      }
    }
    if (a.t !== 'endTurn') this.turns.acted()
    this.moments?.acted(was, a)
    return true
  }

  undo() {
    const u = this.undoStack.pop()
    if (!u) return
    this.scene.finishMove()
    this.moments?.finish()
    this.releaseUi()
    // keep the play RNG moving so an undo never replays the same dice
    const play = this.state.rng.play
    this.state = u.snapshot
    this.state.rng.play = play
    this.route = null
    this.pick = null
    this.foundTarget = null
    this.scene.foundPreview = null
    this.scene.beaching = false
    this.scene.rebuild(this.state, 'dynamic')
    this.refresh()
    this.toast('Undone')
  }

  /** End the turn. `by` says who pressed: the player, whose ended turn then carries on by itself
   *  while nothing new needs them, or the runner doing it for them (src/ui/turns.ts). */
  endTurn(by: 'player' | 'runner' = 'player') {
    if (this.state.declaration?.won || this.state.declaration?.lost) return
    // a first meeting is answered before the turn ends, the way the lander's course is set before
    // it does (decision 203): the turn is refused with the reason, and the meeting comes back up
    if (this.meetingOpen() !== null) { this.turns.stop(); this.showMeeting(true); return }
    // whatever was being read is put away with the turn, so that what the turn brings is seen on the
    // map: both testers found last turn's sheet still in the way, turn after turn. A settlement's own
    // screen is somewhere to be, and stays
    if (this.sheetShowing() && !isFullScreenSheet(this.sheet)) this.closeSheet()
    const q = this.queue
    // what the player let stand when they let the turn go
    const seen = queueKeys(q)
    if (by === 'player') this.turns.stop()
    const seconds = (performance.now() - this.turnStartedAt) / 1000
    const before = this.state.turn
    // a run's summary covers the turns after the one the player let go, or the first the runner ended
    if (by === 'player' || this.runFrom === null) this.runFrom = before
    this.hideRunSummary()
    // the player's units with somewhere to go keep going in the turn, and are drawn going: where
    // each stood and the path it meant to take, so the tiles it went through can be drawn after
    this.scene.endRunningMove()
    const going = this.state.units.filter(u => u.owner === 0 && (u.path.length > 0 || (u.order !== null && u.order.kind !== 'garrison' && u.order.kind !== 'reserve' && u.order.kind !== 'screen')))
      .map(u => ({ id: u.id, tile: u.tile, path: [...u.path], lander: u.kind === 'lander' }))
    if (going.length) { this.scene.prepareMove(this.state, going.map(g => g.id)); this.holdUi(this.scene.cam.view.activeUnit) }
    const heard = this.sound.mark(this.state)
    const was = this.moments?.mark() ?? null
    this.turning = true
    this.dispatch({ t: 'endTurn' })
    this.turning = false
    if (this.state.turn === before) { this.scene.cancelMove(); this.releaseUi(); this.turns.stop(); return }
    // what the turn brought is seen, and the sounds its pictures carry are theirs (src/ui/moments.ts);
    // in a run that is going on only the purse counts
    const shown = this.moments?.turned(was, by === 'runner' && !stopsRun(this.queue, seen) && this.mayRunOn()) ?? new Set<never>()
    this.sound.turned(heard, this.state, seen, this.queue, by, shown)
    // an Undo offered before the turn ended has nothing left to undo
    if (this.undoStack.length) this.toastEl.classList.remove('show')
    if (going.length) {
      const trails = going.map(g => {
        const u = this.state.units.find(x => x.id === g.id)
        return { id: g.id, trail: u && u.tile !== g.tile ? trailOf(this.state, g.tile, g.path, u.tile, u) : [] }
      }).filter(t => t.trail.length > 1)
      const lander = going.find(g => g.lander && trails.some(t => t.id === g.id))
      const follow = lander?.id ?? (trails.some(t => t.id === this.scene.cam.view.activeUnit) ? this.scene.cam.view.activeUnit : null)
      this.scene.animateMoves(this.state, trails, follow, this.holdPoint(), () => { this.releaseUi(); this.afterSelect() })
    }
    this.undoStack = []
    Telemetry.turnEnded(this.state.turn, q.shown.length + q.folded.length, seconds)
    this.turnStartedAt = performance.now()
    this.scene.advanceClouds()
    this.scene.applySeason(this.state)
    this.scene.requestDraw()
    this.save()
    // a sheet on a thing that no longer exists closes
    if (this.sheet.kind === 'unit' && !this.state.units.some(u => u.id === (this.sheet as { id: number }).id)) this.sheet = { kind: 'queue' }
    if (this.foundTarget !== null) { this.scene.foundPreview = { tile: this.foundTarget, legal: foundingProblem(this.state, this.foundTarget) === null }; this.scene.updateOverlay(this.state) }
    this.refresh()
    this.chooseLander()
    if (this.state.declaration?.won) this.showEnd(true)
    else if (this.state.declaration?.lost) this.showEnd(false)
    else if (this.state.turn >= this.state.settings.turns) this.showEnd(null)
    if (by === 'player') this.turns.ended(seen)
    this.tellTurn()
  }

  /** What a turn brought that is worth a moment of its own, where the toast stands (decision 316): what
   *  the Company's cut is all for, the first time it is taken; the ship's leaving; or somebody who
   *  arrived, with their face and what they did before. One at most, the first of those. */
  private tellTurn(late = false) {
    const fresh = this.state.dispatch.filter(d => d.turn === this.state.turn)
    const owed = fresh.find(d => d.kind === 'company' && d.text.includes('you owe it for your passage'))
    const left = fresh.find(d => d.kind === 'event' && d.text.startsWith('The ship has left'))
    const came = fresh.find(d => d.kind === 'growth' && d.face !== undefined && !d.text.includes('is being woken'))
    // a building finished is said too, before whoever came the same turn: it went by unsaid, and a
    // building is five turns' waiting
    const up = fresh.find(d => d.kind === 'build' && d.text.includes(' finished its '))
    const d = owed ?? left ?? came ?? up
    if (!d) { this.tellWord(); return }
    // the ship's light crosses the map first, with nothing over it, and then the words come (decision 346)
    if (d === left && !late && this.moments && !this.moments.rest) {
      const s = this.state, turn = s.turn
      window.setTimeout(() => { if (this.state === s && s.turn === turn && !this.sheetShowing()) this.tellTurn(true) }, C.feel.moments.light.ms)
      return
    }
    // a toast is two sentences at the most: the rest is in the dispatch
    const first = (text: string, n: number) => text.split(/(?<=\.) /).slice(0, n).join(' ')
    const words = d === came && up ? `${first(up.text, 1)} ${first(came.text, 1)}` : first(d.text, 2)
    this.toastNews(words, d.face !== undefined ? facePicture(d.face, 'var(--toast-face)') : icon(owed ? 'coin' : left ? 'ship' : 'frame', 'pill'))
  }

  /** News, with what it is about at its head, up for as long as a goal met is. */
  private toastNews(words: string, lead: Element, undo?: () => void) {
    // not over somebody's death, a painting or a face: said when that has been put away
    if (!undo && ['lost', 'find', 'meeting', 'fall', 'demand'].includes(this.sheet.kind)) { this.heldNews = { words, lead }; return }
    this.news = undo ? null : { words, lead }
    this.toast(words, undo)
    this.toastEl.classList.add('goal', 'news')
    this.toastEl.prepend(lead)
    if (this.toastTimer !== null) clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), GOAL_TOAST_MS)
  }

  /** The news being said, while it is, and news put by until a sheet that came up over it is closed: who had
   *  come ashore lay across the painting of the old place they had come up on (decision 353). */
  private news: { words: string; lead: Element } | null = null
  private heldNews: { words: string; lead: Element } | null = null

  /** What Word is, on the first turn with nothing else to say once some has come in: a figure beside an
   *  envelope in the top strip that neither tester of phase 3 ever worked out (decision 336). Once a game. */
  private tellWord() {
    const ch = this.state.charters[0]
    if (ch.word < 1 || ch.explained['wordTold'] || this.sheetShowing()) return
    try { applyAction(this.state, { t: 'markExplained', key: 'wordTold' }) } catch { return }
    this.toastNews(`${fmt(ch.word)} Word: what is said of you back home. At ${passageCost(this.state)}, somebody comes out to join you, and it costs you nothing.`, icon('word', 'pill'))
  }

  // ---- first meetings ----------------------------------------------------------------------------
  /** The party whose first meeting is open and waiting for an answer, or null. */
  meetingOpen(): PartyId | null {
    return C.flags.diplomacy ? diplomacyOf(this.state).meeting : null
  }

  /** Put the first meeting that is open in front of the player: its sheet over the map, and the
   *  camera gliding to frame the place above it. By itself this happens once a meeting, when it
   *  opens and the screen is free; `again` is the player asking (End turn refused, or the bar's
   *  Answer), which brings it back and says why. A meeting answered or gone takes its sheet with it. */
  showMeeting(again = false) {
    const id = this.meetingOpen()
    if (id === null) {
      this.meetingShown = null
      if (this.sheet.kind === 'meeting') this.closeSheet()
      return
    }
    if (!again && this.meetingShown === id) return
    // not over a move being drawn, a full screen, the opening or the settlement screen: it comes up
    // when they are done
    if (this.heldFor !== null || this.overlayEl.classList.contains('show') || this.opening?.showing) return
    if (!again && this.sheetShowing() && isFullScreenSheet(this.sheet)) return
    this.meetingShown = id
    this.turns.stop()
    this.open({ kind: 'meeting', party: id })
    const at = recordOf(this.state, id).at
    if (at !== null) this.showAboveSheet(at)
    if (again) this.toast('A first meeting is answered before the turn ends.')
  }

  /** Put a settlement that has just fallen in front of the player: its sheet over the map, and the
   *  camera gliding to frame the place above it (mockup 5). By itself this happens once a fall, the
   *  moment it falls and the screen is free; put away, its card in the queue carries the same three
   *  choices, and nothing is lost by leaving it: it is held until the player says otherwise. */
  showFall() {
    if (!C.flags.diplomacy || !C.flags.diplomacyWar) return
    const falls = diplomacyOf(this.state).falls
    if (this.fallShown !== null && !falls.includes(this.fallShown)) {
      if (this.sheet.kind === 'fall' && this.sheet.settlement === this.fallShown) this.closeSheet()
      this.fallShown = null
    }
    const next = falls.find(f => !this.fallsSeen.has(f))
    for (const f of [...this.fallsSeen]) if (!falls.includes(f)) this.fallsSeen.delete(f)
    if (next === undefined || this.meetingOpen() !== null) return
    if (this.heldFor !== null || this.overlayEl.classList.contains('show') || this.opening?.showing) return
    if (this.sheetShowing() && this.sheet.kind !== 'queue') return
    const st = this.state.settlements[next]
    if (!st) return
    this.fallsSeen.add(next)
    this.fallShown = next
    this.turns.stop()
    this.open({ kind: 'fall', settlement: next })
    this.showAboveSheet(st.tile)
  }

  /** Put the assessor in front of the player at the Company's first demand, at which he is met: his
   *  sheet over the map, once, when the screen is free. Unlike a first meeting it need not be
   *  answered before the turn ends: a demand has its own deadline, and silence is acceptance. Put
   *  away, its card in the queue carries the same answers. Later demands are cards only. */
  showDemand() {
    const d = this.state.company.demand
    if (!d || !companyOn() || !firstDemand(this.state)) {
      if (!d && this.sheet.kind === 'demand' && this.demandShown !== null) this.closeSheet()
      if (!d) this.demandShown = null
      return
    }
    if (this.demandShown === d.turnOffered || this.meetingOpen() !== null) return
    if (this.heldFor !== null || this.overlayEl.classList.contains('show') || this.opening?.showing) return
    if (this.sheetShowing() && this.sheet.kind !== 'queue') return
    this.demandShown = d.turnOffered
    this.turns.stop()
    this.open({ kind: 'demand' })
  }

  /** What opens by itself when the screen is free: a first meeting, a place that has fallen, the
   *  assessor's first demand, an old place somebody has reached. What the turn brought is seen on the map
   *  first, which is a second and a half at the most and over at a touch (decision 340): somebody woken by
   *  name walked up from the shore behind the sheet of a place the boat had come on. */
  private showWhatOpens() {
    if (this.turning || (this.moments && !this.moments.rest)) return
    if (this.showLost()) return
    const up = this.sheetShowing()
    this.showMeeting()
    this.showFall()
    this.showDemand()
    this.showFind()
    // one of them came up over news still being said: it is said again when the sheet has gone
    if (!up && this.sheetShowing() && this.news && this.toastEl.classList.contains('news') && this.toastEl.classList.contains('show')) { this.heldNews = this.news; this.toastEl.classList.remove('show') }
  }

  /** Somebody who died as the turn ended is told on a sheet of their own, once, before anything else the
   *  turn brought: a tester's cleverest move starved one of two people, and the only word of it was the
   *  fifth line of a list of payments (decision 352). Answers whether it is up. */
  private showLost(): boolean {
    if (this.mourned === this.state.turn || !lostNow(this.state).length) return this.sheet.kind === 'lost'
    if (this.news && this.toastEl.classList.contains('show')) this.heldNews = this.news
    if (this.heldFor !== null || this.overlayEl.classList.contains('show') || this.opening?.showing) return false
    this.mourned = this.state.turn
    this.turns.stop()
    this.hideRunSummary()
    this.toastEl.classList.remove('show')
    this.open({ kind: 'lost' })
    return true
  }
  /** The turn whose dead have been told of. Not kept in a save: told again on the turn it is loaded. */
  private mourned = -1

  /** Put an old place somebody has just reached in front of the player, once, when the screen is
   *  free and no first meeting is waiting (src/ui/find.ts). */
  showFind() {
    if (this.meetingOpen() !== null || this.heldFor !== null || this.overlayEl.classList.contains('show') || this.opening?.showing) return
    if (this.sheetShowing() && this.sheet.kind !== 'queue') return
    showFind(this)
  }

  /** Sit down at the table with a party: with a deal already on it where one is given (their own
   *  offer, to change; an agent, to place), or with whatever was being built there before. */
  openTable(party: PartyId, deal?: Deal) {
    if (deal) setDraft(party, deal)
    this.open({ kind: 'table', party })
  }

  /** Answer word from a party: what it came to is said under their face, where "Refuse" was all that
   *  came of refusing a neighbour (decision 354). */
  answerWord(it: QueueItem, c: QueueChoice) {
    if (!this.dispatch(c.action as Action, c.label) || !c.hint || it.party === undefined) return
    const undo = this.undoStack.length ? () => this.undo() : undefined
    this.toastNews(`${c.label}. ${c.hint.split(/(?<=\.) /).slice(0, 2).join(' ')}`, partyBadge(this.state, it.party, '', true), undo)
  }

  /** Answer the open meeting by one of its answers. One action, with Undo unless it showed new ground. */
  answerMeeting(choice: number) {
    const id = this.meetingOpen()
    const effect = id !== null ? meetingScript(this.state, id)?.answers[choice]?.effect : undefined
    const heard = id !== null ? recordOf(this.state, id).told.length : 0
    // what it came to, in its first sentence, where the toast said "Answered"
    if (!this.dispatch({ t: 'answerMeeting', choice }, effect?.split(/(?<=\.) /)[0] ?? 'Answered')) return
    if (this.sheet.kind === 'meeting') this.closeSheet()
    // a part of the first ship's story is read in the words it was told in: it went to the dispatch
    // unread, and the one who had asked for it saw a map and no story (DECISIONS.md 336)
    const told = id !== null ? recordOf(this.state, id).told : []
    if (id !== null && told.length > heard) this.open({ kind: 'told', party: id, part: told[told.length - 1] })
  }

  /** Whether turns may run on by themselves: the player's setting, a game still going, and not a
   *  rig or the smoke test driving the game, unless a check asks for it. */
  private turnsMayRun(): boolean {
    const s = this.state
    if (s.settings.autoTurns === false) return false
    if (s.declaration?.won || s.declaration?.lost || s.turn >= s.settings.turns || s.turn === 0) return false
    if (navigator.webdriver && !this.turns.allowInRigs) return false
    return true
  }

  /** Whether turns may go by without the player now. While the opening is being led, only while
   *  somebody of theirs is on the way somewhere and there is no next step to take: a quiet turn does
   *  not end itself, and a run stops when they get there (DECISIONS.md 296). After it, as before. */
  private mayRunOn(): boolean {
    if (!this.next.led) return true
    if (this.next.button) return false
    return this.state.units.some(u => u.owner === 0 && (u.path.length > 0 || u.order?.kind === 'goto'))
  }

  /** Whether the screen is at rest, so a turn may end by itself: no sheet open past the queue bar,
   *  no screen or the opening lines up, no move being drawn, nothing being aimed or picked. */
  private atRest(): boolean {
    if (this.sheetShowing() || this.heldFor !== null) return false
    if (this.overlayEl.classList.contains('show') || this.opening?.showing) return false
    if (this.route !== null || this.pick !== null || this.passenger?.aboard != null || this.authoring !== null) return false
    if (document.hidden) return false
    return true
  }

  save() {
    Save.writeLocal(this.state)
    Save.writeLastSettings(this.state.settings)
  }

  newGame(partial: Partial<Settings>) {
    this.scene.finishMove()
    this.moments?.finish()
    this.releaseUi()
    const seed = randomSeed(playRng(Date.now()))
    const settings: Partial<Settings> = { ...partial, audio: this.state.settings.audio, sound: this.state.settings.sound, firstGame: false }
    const s = createGame(seed, settings, Date.now())
    Save.clearLocal()
    this.state = s
    this.undoStack = []
    this.route = null
    this.pick = null
    this.sheetHistory = []
    this.scene.cam.view.selectedTile = null
    this.scene.cam.view.activeUnit = null
    this.scene.rebuild(this.state, 'full')
    this.beginArrival()
  }

  async importSave(file: File) {
    try {
      const save = await Save.importFromFile(file)
      const s = Save.fromSave(save, Date.now())
      this.scene.finishMove()
      this.moments?.finish()
      this.releaseUi()
      this.state = s
      this.undoStack = []
      this.route = null
      this.pick = null
      this.scene.cam.view.selectedTile = null
      this.scene.cam.view.activeUnit = null
      this.scene.rebuild(this.state, 'full')
      this.scene.cam.centreOn(this.homeTile(), C.feel.zoom.working)
      this.sheet = { kind: 'queue' }
      this.queueExpanded = false
      this.save()
      this.refresh()
      this.toast('Game imported')
    } catch (e) {
      // in plain words: an old version's save, or a file that is not a save at all
      console.warn('Could not import', e)
      this.toast(e instanceof Save.SaveVersionError ? e.plain : 'That file could not be opened. It may not be a Fairholm save.')
    }
  }

  // ---- input routing ---------------------------------------------------------------------------
  tap(px: number, py: number) {
    const s = this.state
    const v = this.scene.cam.view
    const p = pick(s, this.scene.cam, px, py, this.scene.unitPositions, this.picturesForPicking(), TAP_MIN_PX)
    // a tap on the board a place's name is on is a tap on the place (src/ui/places.ts)
    // or just beside it, where no picture is under the finger: a board is less than a finger high
    const named = this.places.at(px, py) ?? (p.unit === null && p.settlement === null && p.predecessor === null ? this.places.at(px, py, BOARD_REACH) : null)
    if (named !== null) Object.assign(p, { unit: null, tile: named, settlement: s.settlements.find(x => x.tile === named)?.id ?? null, predecessor: s.predecessors.find(x => !x.gone && x.tile === named)?.id ?? null })
    if (p.unit !== null || p.settlement !== null || p.predecessor !== null || p.tile !== null) this.sound.play('choose')
    this.aimNotice = null
    // planning a circuit or a patrol: every tap on the map is a stop, and nothing else happens
    if (this.authoring) { this.authoringTap(p.tile, p.settlement); return }
    // a marked shore beside the chosen lander: look at that one, whatever picture lies over it
    const mark = this.shoreMarkAt(px, py)
    if (mark !== null) { this.chooseShore(mark); return }
    // any other tap puts a plotted route away first
    const hadRoute = this.route !== null
    if (hadRoute) this.clearRoute(false)
    const selected = v.activeUnit !== null ? s.units.find(x => x.id === v.activeUnit) : undefined
    if (p.unit !== null) {
      const u = s.units.find(x => x.id === p.unit)!
      if (u.owner === 0) { this.tapOwnUnit(u, selected); return }
      // another's unit: a look at its tile
      this.lookAt(u.tile)
      return
    }
    if (p.settlement !== null) {
      const st = s.settlements.find(x => x.id === p.settlement)!
      // one that has fallen and waits on the player opens its sheet
      if (st.owner !== 0 && C.flags.diplomacyWar && diplomacyOf(s).falls.includes(st.id)) { this.deselect(false); this.open({ kind: 'fall', settlement: st.id }); this.showAboveSheet(st.tile); return }
      if (st.owner !== 0) { this.lookAt(st.tile); return }
      this.deselect(false)
      v.selectedTile = st.tile
      this.open({ kind: 'settlement', id: st.id })
      this.afterSelect()
      return
    }
    if (p.predecessor !== null) {
      // their sheet is short, and a unit chosen beside them stays chosen, so it can trade or learn
      const pr = s.predecessors[p.predecessor]
      if (!selected) { this.deselect(false); v.selectedTile = pr.tile }
      this.open({ kind: 'predecessor', id: pr.id })
      this.afterSelect()
      return
    }
    // an old place the player has seen: its sheet, unless somebody of theirs stands on it and is not
    // yet chosen, when the first tap chooses them and the second opens it
    const old = p.tile !== null ? findAt(s, p.tile) : undefined
    if (old && (selected?.tile === old.tile || !s.units.some(x => x.tile === old.tile && x.owner === 0))) { this.open({ kind: 'find', id: old.id }); this.showAboveSheet(old.tile); return }
    // no picture under the finger, and no mark: the tile. A unit of the player's standing on it is
    // tapped as if on its picture, so the water under the lander's hull is the lander too
    const standing = p.tile !== null ? s.units.find(x => x.tile === p.tile && x.owner === 0 && this.scene.unitPositions.has(x.id)) : undefined
    if (standing) { this.tapOwnUnit(standing, selected); return }
    // empty map. With a route showing, the tap only puts it away and the unit stays chosen, ready
    // for another hold; with a unit or a passenger chosen, it lets go
    if (hadRoute && selected) { this.renderQueueBar(); this.renderSheet(); this.afterSelect(); return }
    if (selected || this.passenger) { this.deselect(); return }
    // a tile: its card, or, tapped again, away with it
    if (p.tile !== null) { this.lookAt(this.focusTile === p.tile ? null : p.tile); return }
    // a tap below working zoom on nothing: everything away, the map the whole screen again
    this.deselect(false)
    this.closeSheet()
    this.afterSelect()
  }

  /** A tap on a unit of the player's: the chosen unit again, or the stack it stands in, lets it
   *  go; a stack with nothing chosen opens the chooser, feel brief section 3; anything else is
   *  chosen. */
  private tapOwnUnit(u: Unit, selected: Unit | undefined) {
    const v = this.scene.cam.view
    const stack = this.state.units.filter(x => x.tile === u.tile && x.owner === 0)
    if (selected && (selected.id === u.id || (stack.length > 1 && selected.tile === u.tile))) { this.deselect(); return }
    if (stack.length > 1 && !selected) {
      this.passenger = null
      this.focusTile = null
      v.selectedTile = u.tile
      this.open({ kind: 'stack', tile: u.tile })
      this.renderQueueBar()
      this.afterSelect()
      return
    }
    this.select(u.id)
  }

  /** The pictures as the scene last drew them, for a tap to be measured against. */
  private picturesForPicking() {
    const scene = this.scene
    return { units: scene.unitPictures, settlements: scene.settlementPictures, shown: scene.drawnClose, cover: scene.pictureCover.bind(scene) }
  }

  // ---- authoring a circuit or a patrol ---------------------------------------------------------
  /** A route being planned for a unit, DECISIONS.md 161: while it is up, a tap on one of the
   *  player's settlements adds a stop to a haul circuit, a tap on any tile adds a point to a patrol,
   *  and holds plot nothing. Save sets the unit's order; nothing is written until then. */
  authoring: Authoring | null = null

  beginAuthoring(unitId: number, kind: 'haul' | 'patrol') {
    const u = this.state.units.find(x => x.id === unitId && x.owner === 0)
    if (!u) return
    const existing = u.order && u.order.kind === kind ? u.order : null
    this.authoring = {
      unit: unitId, kind,
      stops: existing && existing.kind === 'haul' ? existing.stops.map(st => ({ settlement: st.settlement, load: { ...st.load }, unload: { ...st.unload } })) : [],
      tiles: existing && existing.kind === 'patrol' ? [...existing.tiles] : [],
      risk: existing && existing.kind === 'haul' ? existing.risk : 'avoid',
    }
    this.closeSheet()
    this.select(unitId)
    this.paintCircuit()
    this.toast(kind === 'haul' ? 'Tap your settlements in the order the circuit should visit them.' : 'Tap the tiles the patrol should walk between.')
  }

  /** The stops as tiles, for the drawing. */
  private circuitTiles(): number[] {
    const a = this.authoring
    if (!a) return []
    return a.kind === 'haul' ? a.stops.map(st => this.state.settlements[st.settlement]?.tile).filter((x): x is number => x !== undefined) : a.tiles
  }

  paintCircuit() {
    this.routeLayer.showCircuit(this.state, this.authoring ? this.circuitTiles() : null)
    this.scene.requestDraw()
  }

  /** A tap while authoring: a stop added, or an existing one taken away again. */
  private authoringTap(tile: number | null, settlement: number | null) {
    const a = this.authoring!
    if (a.kind === 'haul') {
      const st = settlement !== null ? this.state.settlements[settlement] : tile !== null ? this.state.settlements.find(x => x.tile === tile) : undefined
      if (!st || st.owner !== 0) { this.toast('A haul circuit stops only at your own settlements.'); return }
      const i = a.stops.findIndex(x => x.settlement === st.id)
      if (i >= 0 && i === a.stops.length - 1) a.stops.splice(i, 1)
      else if (i >= 0) { this.toast(`${st.name} is already stop ${i + 1}. Tap the last stop to take it off.`); return }
      else a.stops.push({ settlement: st.id, load: {}, unload: {} })
    } else {
      if (tile === null) return
      const i = a.tiles.indexOf(tile)
      if (i >= 0 && i === a.tiles.length - 1) a.tiles.splice(i, 1)
      else if (i >= 0) { this.toast('That is already on the patrol. Tap the last point to take it off.'); return }
      else a.tiles.push(tile)
    }
    this.paintCircuit()
    this.renderQueueBar()
    this.renderSheet()
  }

  /** Save: the order is set on the unit and begins next turn, however many moves it has now. */
  saveAuthoring(): boolean {
    const a = this.authoring
    if (!a) return false
    const u = this.state.units.find(x => x.id === a.unit)
    if (!u) { this.cancelAuthoring(); return false }
    const order: UnitOrder | null = a.kind === 'haul'
      ? (a.stops.length >= 2 ? { kind: 'haul', stops: a.stops, next: 0, risk: a.risk } : null)
      : (a.tiles.length >= 2 ? { kind: 'patrol', tiles: a.tiles, next: 0 } : null)
    if (!order) { this.toast(a.kind === 'haul' ? 'A circuit needs two stops at least.' : 'A patrol needs two points at least.'); return false }
    const ok = this.dispatch({ t: 'setUnitOrder', unit: u.id, order }, a.kind === 'haul' ? 'Haul circuit set' : 'Patrol set')
    if (!ok) return false
    this.authoring = null
    this.paintCircuit()
    this.renderQueueBar()
    this.renderSheet()
    return true
  }

  cancelAuthoring() {
    if (!this.authoring) return
    this.authoring = null
    this.paintCircuit()
    if (this.sheet.kind === 'authoring') this.closeSheet()
    this.renderQueueBar()
    this.renderSheet()
  }

  /** Choose a unit of the player's: its card takes the queue bar's place, its ring and outline go
   *  on the map, and the camera moves only if the unit would be covered. Any sheet slides away. */
  /** The water to hold, while the next step is to sail the lander there (DECISIONS.md 203 and 289):
   *  a turn's sailing toward the nearest shore that would make a good first home. Null otherwise. */
  mustSail(): number | null {
    const does = this.opening?.showing ? null : this.next.button?.does
    if (!does || does.kind !== 'show') return null
    const u = this.state.units.find(x => x.id === does.unit)
    return u && u.kind === 'lander' ? does.tile : null
  }

  /** Where the next step asks for a hold, and by whom: the ring's place. Null when the step is not
   *  one of the three gestures. */
  private holdStep(): { unit: number; tile: number; say: string } | null {
    if (this.opening?.showing) return null
    const does = this.next.button?.does
    if (does && does.kind === 'show') return does
    // or the hold a card was asked to show, until whoever it is about sets off
    const u = this.asked ? this.state.units.find(x => x.id === this.asked!.unit) : undefined
    if (this.asked && (!u || u.tile === this.asked.tile || u.path.length > 0)) this.asked = null
    return this.asked
  }

  /** The ring where a hold would send the chosen unit, kept over its tile as the map moves: on the
   *  water for the lander, on the marked ground for somebody walking out to found. Only while the unit
   *  the step is about is the one chosen: a hold moves whatever is chosen, so with nothing or
   *  something else chosen the ring would point at a gesture that does not do it (decision 206). The
   *  orange button chooses the unit again and brings the ring back. */
  placeCoach() {
    const hold = this.holdStep()
    const chosen = !!hold && this.scene.cam.view.activeUnit === hold.unit
    const tile = this.heldFor === null && chosen && !this.aim && !this.scene.moving ? hold!.tile : null
    this.coachEl.classList.toggle('show', tile !== null)
    if (tile === null) return
    const w = this.state.world.width
    const [sx, sy] = this.scene.cam.worldToScreen((tile % w) + 0.5, Math.floor(tile / w) + 0.5)
    this.coachEl.style.left = `${sx}px`
    this.coachEl.style.top = `${sy}px`
    this.bringRingIn(hold!, sx, sy)
  }

  /** The ring on the water, brought wholly into view by itself the first time it is put somewhere, and
   *  then left: it stood half off the edge in the first picture of the game anybody saw, with its words
   *  cut (decision 336). For the lander only, before there is anything else to be looking at. */
  private bringRingIn(hold: { unit: number; tile: number }, x: number, y: number) {
    const u = this.state.units.find(o => o.id === hold.unit)
    if (!u || u.kind !== 'lander' || this.sheetShowing()) return
    // (once for where the lander is as well as where the ring is: the map follows the lander as it sails)
    const key = `${u.id}:${u.tile}:${hold.tile}`
    if (this.ringPut === key) return
    this.ringPut = key
    const f = this.freeArea(), m = RING_ROOM_PX
    if (x >= f.left + m && x <= f.right - m && y >= f.top + m && y <= f.bottom - m) return
    const w = this.state.world.width
    const mid = Math.round((Math.floor(u.tile / w) + Math.floor(hold.tile / w)) / 2) * w + Math.round(((u.tile % w) + (hold.tile % w)) / 2)
    this.scene.glideTo(mid, this.scene.cam.view.zoom)
  }

  /** The shore beside the chosen lander, every tile of it that someone could stand on: where it can
   *  beach, and where a scout can be put off. Empty while anything else is chosen (DECISIONS.md 285). */
  shoreMarks(): number[] {
    const s = this.state
    const u = this.scene.cam.view.activeUnit !== null ? s.units.find(x => x.id === this.scene.cam.view.activeUnit) : undefined
    if (!u || u.owner !== 0 || u.kind !== 'lander' || !u.aboard.length || this.opening?.showing) return []
    return neighbours8(s.world.width, s.world.height, u.tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].explored && s.world.tiles[n].terrain !== 'mountain')
  }

  /** The marked shore under a point of the map, or null: the nearest mark within half a tile, or a
   *  finger's width where the tiles are smaller. A mark is drawn over the lander's picture and is
   *  tapped before it. */
  private shoreMarkAt(px: number, py: number): number | null {
    const w = this.state.world.width
    let best: number | null = null
    let near = Math.max(SHORE_TAP_PX, this.scene.cam.view.zoom / 2)
    for (const t of this.shoreMarks()) {
      const [x, y] = this.scene.cam.worldToScreen((t % w) + 0.5, Math.floor(t / w) + 0.5)
      const d = Math.hypot(x - px, y - py)
      if (d < near) { near = d; best = t }
    }
    return best
  }

  /** Look at a marked shore: the one Found here and Send a scout would use. Nothing is committed. */
  private chooseShore(tile: number) {
    if (this.route !== null) this.clearRoute(false)
    this.aimAt(tile)
    this.renderQueueBar()
    this.renderSheet()
    this.afterSelect()
    this.placeShore()
  }

  /** The marks kept over their tiles as the map moves: a ring on each shore, and a flag on the one
   *  looked at. Not while a finger aims, or while anything is being drawn moving. */
  placeShore() {
    const marks = this.aim || this.scene.moving || this.scene.beaching ? [] : this.shoreMarks()
    const key = marks.map(t => `${t}${t === this.foundTarget ? '*' : ''}`).join(',')
    if (this.shoreEl.dataset.key !== key) {
      this.shoreEl.dataset.key = key
      this.shoreEl.replaceChildren(...marks.map(t => h('span', { class: 'mark' + (t === this.foundTarget ? ' on' : ''), 'data-tile': String(t) }, h('i', {}))))
    }
    if (!marks.length) return
    const w = this.state.world.width
    marks.forEach((t, i) => {
      const [x, y] = this.scene.cam.worldToScreen((t % w) + 0.5, Math.floor(t / w) + 0.5)
      const el = this.shoreEl.children[i] as HTMLElement
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    })
  }

  /** The orange button while the next step is a hold: the unit chosen, the map brought round to it and
   *  the ring, the ring pulsing again and the phone buzzing, and the card saying what to do. No move is
   *  ever made for the player: the one gesture stays the only way to move (feel brief section 4). */
  showSailing() {
    const hold = this.holdStep()
    const u = hold ? this.state.units.find(x => x.id === hold.unit) : undefined
    if (!hold || !u) return
    if (this.sheetShowing()) this.closeSheet()
    this.select(u.id)
    const w = this.state.world.width
    const mid = Math.round((Math.floor(u.tile / w) + Math.floor(hold.tile / w)) / 2) * w + Math.round(((u.tile % w) + (hold.tile % w)) / 2)
    this.scene.glideTo(mid, Math.max(this.scene.cam.view.zoom, C.feel.zoom.working))
    this.aimNotice = hold.say
    this.coachEl.classList.remove('nudge')
    void this.coachEl.offsetWidth
    this.coachEl.classList.add('nudge')
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') { try { navigator.vibrate(C.feel.holdVibrateMs) } catch { /* not everywhere */ } }
    this.renderQueueBar()
    this.placeCoach()
  }

  /** Take the next step: what the orange button does (src/sim/guide.ts). One tap with its Undo where
   *  the step is an action; the choices put up where it is a choice; the ring where it is a hold; the
   *  meeting; or the card it is about. */
  takeStep(card?: QueueItem) {
    // a card opened from the queue takes its own step, whatever the orange button is (decision 349)
    const step = card ? { card, button: stepOf(card) } : this.next
    if (!step.button) { if (!card) this.endTurn(); return }
    const does = step.button.does
    switch (does.kind) {
      case 'show': this.asked = does; this.showSailing(); return
      case 'meet': this.showMeeting(true); return
      case 'choose': {
        this.open({ kind: 'step', key: does.key })
        const st = step.card?.settlement !== undefined ? this.state.settlements[step.card.settlement] : undefined
        if (st) this.showAboveSheet(st.tile)
        return
      }
      case 'card': {
        // a card that opens something of its own (a neighbour's sheet) opens it; anything else is
        // read where the cards are, with what each can do about it
        if (step.card && (step.card.key.startsWith('goal:') || step.card.group === 'find') && step.card.opens) this.openItem(step.card)
        else this.open({ kind: 'queue' })
        return
      }
      case 'act': {
        const a = does.action as Action
        // a step that is only to open something is noted as taken, and the thing is opened
        if (a.t === 'markExplained') { const it = step.card; try { applyAction(this.state, a) } catch { /* nothing to note */ } this.refresh(); if (it) { this.openItem(it); if (a.key === 'settlementSeen') this.toast('Carry a person onto other ground, or into a building, to change their work.') } return }
        // founding is drawn, and asks first where there is no forest
        if (a.t === 'found') { if (this.sheetShowing()) this.closeSheet(); void this.found(a.unit, a.tile); return }
        const paid = this.state.company.payments.length
        if (!this.dispatch(a, does.said)) return
        // a cargo says what it will fetch and when: there was nothing to watch otherwise
        const p = this.state.company.payments[paid]
        if (a.t === 'consign' && p && this.undoStack.length) {
          // (the ship overhead pays at the end of the turn, and freight when it lands)
          const up = overhead(this.state) !== null, gold = Math.round(p.gold)
          const words = up ? `${gold} gold at the end of this turn.` : `${gold} gold when it lands, in ${plural(p.due - this.state.turn, 'turn')}.`
          if (step.card?.key === 'goal:cargo') this.toastGoal(up ? `Your first cargo is up in the ship: ${words}` : `Your first cargo is on its way: ${words}`, () => this.undo())
          else this.toast(up ? `The ship has it: ${words}` : `Sent. ${words}`, () => this.undo())
        }
        // what the step was about is brought into view, where it is on the map
        if (a.t === 'setUnitOrder') { const u = this.state.units.find(x => x.id === a.unit); if (u && !this.sheetShowing()) this.keepInView(u.tile) }
        return
      }
    }
  }

  /** Where a unit stands on the screen and how wide it is drawn there, in CSS pixels: the middle of
   *  its picture, for something drawn over the map to come down onto it. */
  onScreen(unitId: number): { x: number; y: number; w: number } | null {
    const u = this.state.units.find(x => x.id === unitId)
    const piece = u ? UNITS_SHEET.pieces[unitPiece(u.kind) ?? ''] : undefined
    if (!u || !piece) return null
    const w = this.state.world.width
    const x = (u.tile % w) + 0.5, z = Math.floor(u.tile / w) + 0.5
    const [sx, sy] = this.scene.cam.worldToScreen(x, z)
    const [sx2] = this.scene.cam.worldToScreen(x + 1, z)
    const tile = Math.abs(sx2 - sx)
    const size = drawnSize(piece)
    return { x: sx, y: sy - size.height * tile * 0.5, w: size.width * tile }
  }

  /** Before the first settlement, the lander chosen whenever nothing else is, so the card under the
   *  map always says what to do next: hold where to sail, and let go (decision 202). */
  chooseLander(showWay = false) {
    if (this.state.settlements.some(x => x.owner === 0) || this.opening?.showing) return
    if (this.scene.cam.view.activeUnit !== null) return
    const lander = this.state.units.find(u => u.owner === 0 && u.kind === 'lander')
    if (!lander) return
    this.select(lander.id)
    // as the opening goes, the view takes in the lander and the ring on the water it is to hold
    const to = showWay ? this.mustSail() : null
    if (to !== null) {
      const w = this.state.world.width
      const mid = Math.round((Math.floor(lander.tile / w) + Math.floor(to / w)) / 2) * w + Math.round(((lander.tile % w) + (to % w)) / 2)
      this.scene.glideTo(mid, Math.max(this.scene.cam.view.zoom, C.feel.zoom.working))
    }
  }

  select(id: number) {
    const u = this.state.units.find(x => x.id === id)
    if (!u) return
    const v = this.scene.cam.view
    this.endAim()
    this.aimNotice = null
    this.route = null
    this.passenger = null
    this.focusTile = null
    v.activeUnit = id
    v.selectedTile = u.tile
    if (this.sheetShowing() && !isFullScreenSheet(this.sheet)) { this.lifted = null; this.closeSheet() }
    this.aimFounding()
    this.renderQueueBar()
    this.afterSelect()
    this.keepUnitInView(u.tile)
  }

  /** More, from the card: the full detail, with what it is about kept on the map above it. */
  openMore(spec: SheetSpec, tile: number) {
    this.open(spec)
    this.keepInView(tile)
  }

  /** Choose the lander's next one off, from its detail: the sheet goes away, the passenger's card
   *  comes up, and a hold on the shore beside the lander plots their step ashore. */
  choosePassenger(landerId: number, aboard: number | null = null) {
    const lander = this.state.units.find(x => x.id === landerId && x.kind === 'lander')
    if (!lander || !lander.aboard.length) return
    this.closeSheet()
    this.select(landerId)
    this.passenger = { lander: landerId, aboard }
    this.renderQueueBar()
    this.afterSelect()
  }

  /** Send a passenger ashore from the lander onto a shore tile beside it: the one chosen, or the
   *  next one off. The one who steps off is chosen in their place. The passenger shortcut: with the
   *  lander chosen, a hold on the shore offers this on the card beside Found here. */
  sendAshore(landerId: number, tile: number, aboard: number | null = null): boolean {
    const before = new Set(this.state.units.map(x => x.id))
    this.route = null
    this.passenger = null
    const a: Action = aboard === null ? { t: 'disembark', unit: landerId, tile } : { t: 'disembark', unit: landerId, tile, aboard }
    if (!this.dispatch(a, 'Went ashore')) { this.renderQueueBar(); this.afterSelect(); return false }
    const off = this.state.units.find(x => !before.has(x.id) && x.tile === tile)
    if (off) this.select(off.id)
    else { this.renderQueueBar(); this.afterSelect() }
    return true
  }

  /** Back aboard the lander from the shore beside it, and the lander chosen, ready to sail or found. */
  goAboard(unitId: number, landerId: number) {
    if (this.dispatch({ t: 'embark', unit: unitId, lander: landerId }, 'Came aboard')) this.select(landerId)
  }

  /** Let the chosen unit, passenger or tile go, and give the queue bar back. */
  deselect(render = true) {
    const v = this.scene.cam.view
    this.endAim()
    this.aimNotice = null
    if (this.authoring) { this.authoring = null; this.paintCircuit() }
    v.activeUnit = null
    v.selectedTile = null
    this.route = null
    this.passenger = null
    this.focusTile = null
    if (this.foundTarget !== null) { this.foundTarget = null; this.scene.foundPreview = null; this.scene.updateOverlay(this.state) }
    if (render) {
      if (this.sheet.kind === 'unit' || this.sheet.kind === 'tile' || this.sheet.kind === 'stack') this.closeSheet()
      this.renderQueueBar()
      this.afterSelect()
    }
  }

  /** Look at a tile: a small card, not a sheet, in the queue bar's place. Null puts it away. */
  lookAt(tile: number | null) {
    this.deselect(false)
    this.focusTile = tile
    this.scene.cam.view.selectedTile = tile
    if (this.sheetShowing() && !isFullScreenSheet(this.sheet)) this.closeSheet()
    this.renderQueueBar()
    this.afterSelect()
    if (tile !== null) this.keepInView(tile)
  }

  /** The lander beside land looks at the best shore it could found on, so the card can offer to
   *  found there; a hold on another shore beside it moves the look there. */
  private aimFounding() {
    const s = this.state
    const v = this.scene.cam.view
    const u = v.activeUnit !== null ? s.units.find(x => x.id === v.activeUnit) : undefined
    const w = s.world.width, h = s.world.height
    // anything but the lander keeps only a look at founding where it stands, asked for from its detail
    // (but for somebody on foot whose card offers Found here on good ground: the nine tiles it would work
    // are shown, since what is in reach is the choice. One tester marked a field for her second
    // settlement and founded a tile too far from it to use it, DECISIONS.md 336)
    if (u && u.kind === 'colonist' && !u.order && !u.path.length && s.settlements.some(x => x.owner === 0) && goodGroundHere(s, u)) {
      if (this.foundTarget !== u.tile || !this.scene.foundPreview) { this.foundTarget = u.tile; this.scene.foundPreview = { tile: u.tile, legal: true }; this.scene.updateOverlay(s); this.scene.requestDraw() }
      return
    }
    if (!u || u.kind !== 'lander') { if (this.foundTarget !== null) { this.foundTarget = null; this.scene.foundPreview = null; this.scene.updateOverlay(s) } return }
    const shore = neighbours8(w, h, u.tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].explored)
    if (this.foundTarget !== null && shore.includes(this.foundTarget)) return
    // the best of those there as a first home: forest to build with counts for a good deal (289)
    const legal = shore.filter(n => foundingProblem(s, n) === null).sort((a, b) => homeScore(s, b) - homeScore(s, a))
    // with nowhere to found, somewhere a scout could still step off
    const t = legal[0] ?? this.shoreMarks()[0] ?? null
    if (t === this.foundTarget) return
    this.foundTarget = t
    this.scene.foundPreview = t === null ? null : { tile: t, legal: legal.length > 0 }
    this.scene.updateOverlay(s)
    this.scene.requestDraw()
  }

  private afterSelect() {
    this.scene.updateRings(this.state)
    this.paintRoute()
    this.paintSites()
    this.scene.requestDraw()
  }

  /** While a colonist of the player's is chosen and standing with nowhere to go, the best ground
   *  for a settlement within a walk is marked on the map, the best brightest; the marks go when
   *  they are let go or set off. A mode tied to the choice, not data on the map (art direction
   *  brief section 11, DECISIONS.md 195). */
  private paintSites() {
    const s = this.state
    const v = this.scene.cam.view
    const u = v.activeUnit !== null ? s.units.find(x => x.id === v.activeUnit && x.owner === 0) : undefined
    // (none while the ground underfoot is the answer: two lots of marked squares said nothing to anybody)
    const marks = u && u.kind === 'colonist' && !u.order && u.path.length === 0 && s.settlements.some(x => x.owner === 0) && !goodGroundHere(s, u)
      ? bestSites(s, { tile: u.tile }, C.founding.ringed, { spread: C.founding.ringSpread, walk: true, seen: true }) : []
    const key = marks.join(',')
    if (key === this.sitesKey) return
    this.sitesKey = key
    this.scene.siteMarks = marks.length ? marks : null
    this.scene.updateOverlay(s)
    // the chosen colonist's card says to hold a mark once there are marks to hold
    this.renderQueueBar()
  }

  /** Draw the plotted route, or take it away. */
  paintRoute() {
    const r = this.route
    const u = r ? this.state.units.find(x => x.id === r.unit) : undefined
    // the shore beside the lander is marked by the founding ring, not crossed out
    const drawn = r && u && (r.ok || r.shore === null) ? r : null
    this.routeLayer.show(this.state, drawn, u ? u.tile : -1)
  }

  /** Plot where a unit of the player's would go if sent to a tile, and show it: the route on the map
   *  with where each turn ends, and a line on the card, or why it cannot go. Nothing moves. */
  plot(u: Unit, tile: number) {
    this.scene.endRunningMove()
    const r = planRoute(this.state, u, tile)
    this.route = r
    // the selection stays on the unit; the route's own end marks the tile held
    this.scene.cam.view.selectedTile = u.tile
    this.scene.cam.view.activeUnit = u.id
    // the lander holding the shore beside it: the founding control looks at that shore instead
    if (!r.ok && r.shore !== null) this.aimAt(r.shore)
    else if (this.foundTarget !== null && u.kind === 'lander') this.aimFounding()
    this.renderQueueBar()
    this.renderSheet()
    this.afterSelect()
    // while the finger aims, the camera stays where the finger left it: moving the map under a
    // finger would move the aim
    if (!this.aim) this.keepRouteInView()
  }

  /** The founding look on one shore, without moving the camera: it is beside the lander, which is in
   *  view. */
  private aimAt(tile: number) {
    this.foundTarget = tile
    this.scene.foundPreview = { tile, legal: foundingProblem(this.state, tile) === null }
    this.scene.updateOverlay(this.state)
  }

  /** A passenger's step ashore, plotted: only onto known ground beside the lander that is not a
   *  mountain, which is where the disembark action will put them. The last one aboard may go too,
   *  and the card says what that costs: the lander cannot found until someone is back aboard. */
  private plotAshore(tile: number) {
    const s = this.state, w = s.world.width, h = s.world.height
    const p = this.passenger
    const lander = p ? s.units.find(x => x.id === p.lander && x.kind === 'lander') : undefined
    if (!p || !lander) { this.passenger = null; this.renderQueueBar(); return }
    const t = s.world.tiles[tile]
    const no = (words: string): UiRoute => ({ ok: false, unit: lander.id, end: tile, problem: 'noWay', words, shore: null })
    this.route = tile === lander.tile ? no('Hold the shore beside the lander to send them ashore.')
      : !neighbours8(w, h, lander.tile).includes(tile) ? no('From the lander they can step only onto the shore beside it.')
      : t.terrain === 'water' || !t.explored ? no('Hold the shore beside the lander: there is no ground there to stand on.')
      : t.terrain === 'mountain' ? no('Not onto a mountain. Hold other ground beside the lander.')
      : { ok: true, ashore: true, aboard: p.aboard, unit: lander.id, end: tile, kind: 'board', path: [], unseen: [], turnEnds: [], arrives: 1, odds: null, declares: null, target: null, startsNextTurn: false }
    this.renderQueueBar()
    this.afterSelect()
  }

  /** Put the plotted route away. */
  clearRoute(render = true) {
    const r = this.route
    this.route = null
    // a shore the route pointed the founding control at goes back to the lander's own choice
    if (r && !r.ok && r.shore !== null) this.aimFounding()
    this.paintRoute()
    if (render) { this.renderQueueBar(); this.renderSheet(); this.scene.requestDraw() }
  }

  /** The release: the route shown, as the move, the attack or the boarding it is. A walk that ends
   *  beside the target takes the last step only if there is movement left this turn; otherwise the
   *  unit waits beside it, and the last step is the player's to hold and let go again. */
  async commitRoute(): Promise<boolean> {
    const r = this.route
    if (!r || !r.ok) return false
    const u = this.state.units.find(x => x.id === r.unit)
    if (!u) { this.clearRoute(); return false }
    this.route = null
    // a passenger's step ashore: the one chosen stands on that shore, and is the one chosen now
    if ('ashore' in r) return this.sendAshore(u.id, r.end, r.aboard)
    if (r.kind === 'move') return this.moveTo(u.id, r.end)
    if (r.path.length && !(await this.moveTo(u.id, r.path[r.path.length - 1]))) return false
    const w = this.state.world.width, h = this.state.world.height
    const nu = this.state.units.find(x => x.id === u.id)
    if (!nu || !neighbours8(w, h, nu.tile).includes(r.end)) return true
    if (r.kind === 'attack') {
      if (nu.moves <= 0) { this.toast('Beside them, with no moves left. The attack waits for next turn.'); return true }
      this.commitAttack(nu.id, r.end)
      return true
    }
    const lander = this.state.units.find(x => x.tile === r.end && x.owner === 0 && x.kind === 'lander')
    if (lander) this.dispatch({ t: 'embark', unit: nu.id, lander: lander.id }, 'Came aboard')
    this.afterSelect()
    return true
  }

  /** The map left free between the top strip and whatever covers the bottom (the card, the queue
   *  bar or a sheet), or beside a sheet on a phone held sideways, in pixels. */
  private freeArea(): { left: number; top: number; right: number; bottom: number } {
    const W = this.root.clientWidth, H = this.root.clientHeight
    const top = fromClient(this.hud.getBoundingClientRect().height)
    const sheet = this.sheetShowing() && !isFullScreenSheet(this.sheet)
    if (this.root.classList.contains('landscape') && sheet) return { left: 0, top, right: W - this.sheetEl.offsetWidth, bottom: H - this.queuebar.offsetHeight }
    const cover = Math.max(this.queuebar.offsetHeight, sheet ? this.sheetEl.offsetHeight : 0)
    return { left: 0, top, right: W, bottom: H - cover }
  }

  /** Keep a tile on the map rather than under the card or a sheet, moving the camera only if it must. */
  private keepInView(tile: number) {
    const w = this.state.world.width
    const [sx, sy] = this.scene.cam.worldToScreen((tile % w) + 0.5, Math.floor(tile / w) + 0.5)
    const f = this.freeArea()
    const m = C.feel.routeEndHitPx
    if (sx < f.left + m || sx > f.right - m || sy < f.top + m || sy > f.bottom - m) this.showAboveSheet(tile)
  }

  /** Keep the chosen unit in view, and for the lander every shore it could be sent to as well: a
   *  marked shore off the edge of the screen is one the player does not know is there. */
  private keepUnitInView(tile: number) {
    const w = this.state.world.width
    const f = this.freeArea()
    const out = this.shoreMarks().some(t => {
      const [x, y] = this.scene.cam.worldToScreen((t % w) + 0.5, Math.floor(t / w) + 0.5)
      return x < f.left + SHORE_TAP_PX || x > f.right - SHORE_TAP_PX || y < f.top + SHORE_TAP_PX || y > f.bottom - SHORE_TAP_PX
    })
    if (out) this.showAboveSheet(tile)
    else this.keepInView(tile)
  }

  /** Keep the selected unit and the whole of a plotted route on the free map: nothing moves if it is
   *  all there already; otherwise the camera centres it, or, where it is too long for the screen,
   *  brings its end into view. */
  private keepRouteInView() {
    const r = this.route
    const u = r ? this.state.units.find(x => x.id === r.unit) : undefined
    if (!r || !u) return
    const w = this.state.world.width
    const tiles = [u.tile, ...(r.ok ? r.path : []), r.end]
    const pts = tiles.map(t => this.scene.cam.worldToScreen((t % w) + 0.5, Math.floor(t / w) + 0.5))
    const f = this.freeArea()
    const m = C.feel.routeEndHitPx
    const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0]))
    const y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1]))
    if (x0 >= f.left + m && x1 <= f.right - m && y0 >= f.top + m && y1 <= f.bottom - m) return
    const zoom = this.scene.cam.view.zoom
    if (x1 - x0 > f.right - f.left - 2 * m || y1 - y0 > f.bottom - f.top - 2 * m) { this.keepInView(r.end); return }
    // the route's middle to the free map's middle
    const [mx, mz] = this.scene.cam.screenToWorld((x0 + x1) / 2, (y0 + y1) / 2)
    const cx = (f.left + f.right) / 2, cy = (f.top + f.bottom) / 2
    this.scene.glideToPoint(mx + (this.canvas.clientWidth / 2 - cx) / zoom, mz + (this.canvas.clientHeight / 2 - cy) / zoom, zoom)
  }

  doubleTap(px: number, py: number) {
    const z = this.scene.cam.view.zoom
    const target = z >= C.feel.zoom.working * 0.8 ? C.feel.zoom.overview : C.feel.zoom.working
    const t = tileUnderPoint(this.state, this.scene.cam, px, py)
    if (t !== null) this.scene.glideTo(t, target)
    else this.scene.cam.setZoomAt(px, py, target)
    this.scene.requestDraw()
  }

  // ---- the movement gesture: hold aims, release moves ------------------------------------------
  /** What the finger is aiming while a hold is engaged, DECISIONS.md 163: the unit, the tile under
   *  the finger, where the finger is, the attack whose odds have been showing and since when, and
   *  the frame loop that scrolls the map when the finger holds near its edge. Null between
   *  gestures. */
  private aim: { unit: number; tile: number | null; px: number; py: number; attackOn: number | null; attackSince: number; raf: number | null } | null = null
  /** A word for the card after a release that moved nothing, such as an attack let go too soon. */
  aimNotice: string | null = null
  /** The hold a card opened from the queue was asked to show, once the orange button is End turn. */
  private asked: { unit: number; tile: number; say: string } | null = null
  /** While a turn is being worked out: nothing opens until what it brought has been started. */
  private turning = false
  /** Where the ring on the water was last put, so it is brought into view once for each place. */
  private ringPut = ''

  /** The hold has engaged. With one of the player's units chosen, the route to the tile under the
   *  finger shows and moves nothing; the finger re-aims it; letting go moves. It works at any zoom
   *  where the route can be read, below the one where ordinary taps reach tiles, because the route
   *  shows where the finger is before anything is committed. With nothing chosen, a hold is a tap.
   *  Returns whether a route is now being aimed. */
  hold(px: number, py: number): boolean {
    const s = this.state
    const v = this.scene.cam.view
    const u = v.activeUnit !== null ? s.units.find(x => x.id === v.activeUnit) : undefined
    this.aimNotice = null
    // while a circuit is being planned a hold plots nothing: taps add stops
    if (this.authoring) { this.toast(this.authoring.kind === 'haul' ? 'Tap a settlement to add a stop. Save when the circuit is complete.' : 'Tap a tile to add a point. Save when the patrol is complete.'); return false }
    if (u && u.owner === 0 && v.zoom >= C.feel.routeHoldFloor) {
      this.scene.endRunningMove()
      this.aim = { unit: u.id, tile: null, px, py, attackOn: null, attackSince: 0, raf: null }
      // the moment the hold engages, felt as well as seen, where the device can
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') { try { navigator.vibrate(C.feel.holdVibrateMs) } catch { /* not everywhere */ } }
      this.sound.play('hold')
      // the renderer draws continuously while the finger is down, as it does for any gesture
      this.scene.setGesture(true)
      this.aimAtPoint(px, py)
      this.edgeScroll()
      return true
    }
    this.tap(px, py)
    return false
  }

  /** The tile the finger is over, as a hold reads it: a finger on a unit's picture is on the tile
   *  that unit stands on, so the lander held by a colonist is boarding even where its hull hangs
   *  over the next tile, a militia holding an enemy's picture is the attack, and a release on the
   *  chosen unit's own figure is on its own tile, the cancel, rather than on the tile its picture
   *  stands in front of. */
  private tileUnderFinger(px: number, py: number, u: Unit): number | null {
    const s = this.state
    const held = pick(s, this.scene.cam, px, py, this.scene.unitPositions, this.picturesForPicking(), 0, false).unit
    if (held === u.id) return u.tile
    const other = held !== null ? s.units.find(x => x.id === held) : undefined
    return other ? other.tile : tileUnderPoint(s, this.scene.cam, px, py)
  }

  /** Aim at where the finger is: plot the route there when the tile under it has changed, and keep
   *  track of how long an attack's odds have been on the screen. */
  private aimAtPoint(px: number, py: number) {
    const a = this.aim
    if (!a) return
    a.px = px; a.py = py
    const u = this.state.units.find(x => x.id === a.unit)
    if (!u) { this.cancelAim(); return }
    const t = this.tileUnderFinger(px, py, u)
    if (t === null || t === a.tile) return
    a.tile = t
    // a passenger chosen: the hold aims their step ashore rather than the lander's course
    if (this.passenger && this.passenger.lander === u.id) this.plotAshore(t)
    else this.plot(u, t)
    const r = this.route
    if (r && r.ok && r.kind === 'attack') {
      if (a.attackOn !== r.end) { a.attackOn = r.end; a.attackSince = performance.now() }
    } else a.attackOn = null
  }

  /** The finger moved while aiming. */
  aimMove(px: number, py: number) {
    if (!this.aim) return
    this.aimAtPoint(px, py)
  }

  /** While the finger holds near an edge of the visible map, the map scrolls that way and the aim
   *  follows what comes under the finger, so a destination off the screen is reached in one
   *  gesture. The card and the top strip are not edges: a finger over them scrolls nothing. */
  private edgeScroll() {
    const a = this.aim
    if (!a) return
    const f = this.freeArea()
    const band = C.feel.edgeScrollPx, speed = C.feel.edgeScrollSpeed
    const inside = a.px >= f.left && a.px <= f.right && a.py >= f.top && a.py <= f.bottom
    let dx = 0, dy = 0
    if (inside) {
      if (a.px < f.left + band) dx = (f.left + band - a.px) / band
      else if (a.px > f.right - band) dx = -(a.px - (f.right - band)) / band
      if (a.py < f.top + band) dy = (f.top + band - a.py) / band
      else if (a.py > f.bottom - band) dy = -(a.py - (f.bottom - band)) / band
    }
    if (dx !== 0 || dy !== 0) {
      this.scene.cam.panPixels(dx * speed, dy * speed)
      this.scene.requestDraw()
      // what is under the finger has changed, though the finger has not moved
      const u = this.state.units.find(x => x.id === a.unit)
      if (u) { const t = this.tileUnderFinger(a.px, a.py, u); if (t !== null && t !== a.tile) this.aimAtPoint(a.px, a.py) }
    }
    a.raf = requestAnimationFrame(() => this.edgeScroll())
  }

  private endAim() {
    const a = this.aim
    if (!a) return
    if (a.raf !== null) cancelAnimationFrame(a.raf)
    this.aim = null
    this.scene.setGesture(false)
  }

  /** The aim abandoned: a second finger, or the pointer lost. Nothing moves and nothing is kept. */
  cancelAim() {
    if (!this.aim) return
    this.endAim()
    this.route = null
    this.aimFounding()
    this.paintRoute()
    this.renderQueueBar()
    this.renderSheet()
    this.afterSelect()
  }

  /** Whether a point on the screen is over the interface rather than the map: the top strip, the
   *  card or the queue bar, a sheet, the audio strip, the full screen button. A release there
   *  cancels. */
  private overInterface(px: number, py: number): boolean {
    // the point is in the interface's pixels and the rects in the browser's (decision 281)
    const r = this.canvas.getBoundingClientRect()
    const x = r.left + px * fitZoom, y = r.top + py * fitZoom
    const covers = (el: HTMLElement) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom }
    if (covers(this.hud) || covers(this.queuebar) || covers(this.fullscreenEl)) return true
    if (this.sheetShowing() && covers(this.sheetEl)) return true
    if (this.audioStrip.classList.contains('open') && covers(this.audioStrip)) return true
    return false
  }

  /** Letting go. The route shown at this moment is what happens, unless the release is a cancel:
   *  over the interface, on the unit's own tile, on a tile that cannot be reached (the card keeps
   *  saying why), or on an enemy whose odds have not been on the screen for the attack dwell (the
   *  card says to hold a moment longer). */
  release(px: number, py: number) {
    const a = this.aim
    if (!a) return
    this.aimAtPoint(px, py)
    const r = this.route
    const u = this.state.units.find(x => x.id === a.unit)
    const held = a.attackOn !== null ? performance.now() - a.attackSince : 0
    this.endAim()
    const cancel = (notice: string | null, keepRoute: boolean) => {
      if (!keepRoute) this.route = null
      this.aimNotice = notice
      this.aimFounding()
      this.paintRoute()
      this.renderQueueBar()
      this.renderSheet()
      this.afterSelect()
    }
    if (!u) { cancel(null, false); return }
    if (this.overInterface(px, py)) { cancel(null, false); return }
    const t = this.tileUnderFinger(px, py, u)
    if (t === null || t === u.tile) { cancel(null, false); return }
    if (!r || !r.ok) { cancel(null, true); return }
    if (r.kind === 'attack' && held < C.feel.attackDwellMs) { cancel('Hold a moment longer to attack.', false); return }
    void this.commitRoute()
  }

  /** Move a unit of the player's toward a tile: as far as it can this turn, along the path planned
   *  on what is known, stopping where unseen land turns out to be in the way. Called by a route
   *  being committed, never by a gesture directly. The move
   *  is drawn travelling, the fog lifting along the way, the camera following; it resolves when
   *  the drawing is done, with whether the unit moved at all. */
  moveTo(unitId: number, tile: number): Promise<boolean> {
    const u = this.state.units.find(x => x.id === unitId)
    if (!u) return Promise.resolve(false)
    const planned = findPath(this.state, u, u.tile, tile)
    if (!planned || !planned.length) { this.toast('No way through'); return Promise.resolve(false) }
    const start = u.tile
    this.scene.prepareMove(this.state, [unitId])
    this.holdUi(unitId)
    // a unit with no moves left is given the way to go next turn, and the toast says so
    const ok = this.dispatch({ t: 'moveUnit', unit: unitId, path: planned }, u.moves > 0 ? `${called(u)} is on the way` : `${called(u)} will go next turn`)
    const nu = this.state.units.find(x => x.id === unitId)
    // walked home, or to live at another of the player's places: there is nobody on the map to follow or to choose
    if (ok && !nu) { this.scene.cancelMove(); this.releaseUi(); this.deselect(); return Promise.resolve(true) }
    // the unit stays chosen through its move, and its card catches up when the drawing is done
    if (!ok || !nu || nu.tile === start) { this.scene.cancelMove(); this.releaseUi(); if (ok && nu) { this.scene.cam.view.activeUnit = unitId; this.renderQueueBar(); this.afterSelect() } return Promise.resolve(ok) }
    this.scene.cam.view.selectedTile = nu.tile
    this.scene.cam.view.activeUnit = unitId
    this.afterSelect()
    const trail = trailOf(this.state, start, planned, nu.tile, nu)
    return new Promise(resolve => {
      this.scene.animateMoves(this.state, [{ id: unitId, trail }], unitId, this.holdPoint(), () => {
        this.releaseUi()
        this.afterSelect()
        const at = this.state.units.find(x => x.id === unitId)
        if (at && this.scene.cam.view.activeUnit === unitId) this.keepUnitInView(at.tile)
        resolve(true)
      })
    })
  }

  /** Where on the screen, in pixels from the map's top left, the thing being looked at should sit:
   *  the middle of the map left above the sheet, or beside it on a phone held sideways, or null for
   *  the screen's middle when the sheet is put away. Measured where the sheet will be once it has
   *  slid in, not where it is part way through sliding. */
  holdPoint(): [number, number] | null {
    if (isFullScreenSheet(this.sheet) && this.sheetShowing()) return null
    const f = this.freeArea()
    if (f.right - f.left < 80 || f.bottom - f.top < 40) return null
    return [(f.left + f.right) / 2, (f.top + f.bottom) / 2]
  }

  /** Tell the camera how much of the screen the sheet and the queue bar cover, so it can carry the
   *  map's edge up to them rather than leave what is being looked at behind them. */
  private updateInset() {
    const cam = this.scene.cam
    // at sea before the first landing, the lander may sit in the middle of the picture even near
    // the map's edge; after it, the map covers the screen as always
    cam.overhang = this.state.settlements.some(x => x.owner === 0) ? 0 : C.feel.openingOverhang
    const bar = this.queuebar.offsetHeight
    this.root.style.setProperty('--bar-cover', bar + 'px')
    const showing = this.sheetShowing() && !isFullScreenSheet(this.sheet)
    // a toast still up moves with the sheet under it
    if (this.toastEl.classList.contains('show')) this.placeToast()
    if (!showing) { cam.inset = { right: 0, bottom: bar }; return }
    if (this.root.classList.contains('landscape')) cam.inset = { right: this.sheetEl.offsetWidth, bottom: 0 }
    else cam.inset = { right: 0, bottom: Math.max(bar, this.sheetEl.offsetHeight) }
  }

  commitAttack(unitId: number, tile: number) {
    const u = this.state.units.find(x => x.id === unitId)
    if (!u) return
    this.dispatch({ t: 'attack', unit: unitId, tile }, `${unitLabel(u.kind)} attacked`)
    this.afterSelect()
  }

  /** The ring that fills under the finger from the first frame of a hold. Nothing is plotted until
   *  it is full, so a hold let go early, or turned into a pan, leaves everything as it was. */
  holdRing(px: number, py: number, k: number) {
    if (k < 0) { this.ring.style.display = 'none'; return }
    const r = this.canvas.getBoundingClientRect()
    this.ring.style.display = 'block'
    this.ring.style.left = (fromClient(r.left) + px) + 'px'
    this.ring.style.top = (fromClient(r.top) + py) + 'px'
    this.ring.style.setProperty('--k', String(k))
  }

  // ---- sheets ----------------------------------------------------------------------------------
  open(spec: SheetSpec) {
    if (spec.kind === 'queue') this.queueExpanded = true
    if (JSON.stringify(spec) === JSON.stringify(this.sheet)) { this.renderSheet(); return }
    if (this.sheet.kind !== 'queue') this.sheetHistory.push(this.sheet)
    if (this.sheetHistory.length > 12) this.sheetHistory.shift()
    if (spec.kind !== 'settlement' || (this.sheet.kind === 'settlement' && this.sheet.id !== spec.id)) this.pick = null
    this.sheet = spec
    if (spec.kind === 'glossary') Telemetry.glossaryTap()
    // the settlement's screen opened, by whatever way: the goal that asks for it is met
    if (spec.kind === 'settlement' && !this.state.charters[0].explained['settlementSeen'] && this.state.settlements.some(x => x.owner === 0)) { try { applyAction(this.state, { t: 'markExplained', key: 'settlementSeen' }) } catch { /* nothing to note */ } }
    if (spec.kind === 'fold') Telemetry.foldOpened(this.state.turn)
    this.renderSheet()
  }

  /** The sheet's back arrow: the sheet it was opened from, or, with none, the queue's list if that
   *  is where it came from, else the map again with whatever is chosen still chosen. */
  back() {
    const prev = this.sheetHistory.pop()
    if (!prev && !this.queueExpanded) { this.closeSheet(); return }
    this.sheet = prev ?? { kind: 'queue' }
    this.renderSheet()
  }

  /** Put every sheet away and give the map the whole screen back. What is chosen stays chosen, and
   *  its card comes back; the founding look stays on the lander's shore while the lander is chosen. */
  closeSheet() {
    this.sheet = { kind: 'queue' }
    this.sheetHistory = []
    this.queueExpanded = false
    this.pick = null
    const v = this.scene.cam.view
    const lander = v.activeUnit !== null && this.state.units.some(u => u.id === v.activeUnit && u.kind === 'lander')
    if (lander) { this.aimFounding(); this.scene.requestDraw() }
    else if (this.foundTarget !== null) { this.foundTarget = null; this.scene.foundPreview = null; this.scene.updateOverlay(this.state); this.scene.requestDraw() }
    this.renderSheet()
    // a meeting that opened behind the settlement screen comes up once the map is back
    this.showWhatOpens()
    if (this.heldNews && !this.sheetShowing()) { const n = this.heldNews; this.heldNews = null; this.toastNews(n.words, n.lead) }
    // the map goes back to where it stood before a sheet moved it (see `lifted`); a unit chosen from
    // the sheet, or a settler just sent out, has its own place to be shown and keeps it
    if (this.lifted !== null && !this.sheetShowing()) { const b = this.lifted; this.lifted = null; this.scene.glideToPoint(b.cx, b.cz, b.zoom) }
  }

  /** Whether the sheet is showing at all. At rest it is not, and the map is the whole screen. */
  private sheetShowing(): boolean {
    return this.sheet.kind !== 'queue' || this.queueExpanded
  }

  focus(tile: number) {
    this.scene.cam.view.selectedTile = tile
    const z = this.scene.cam.view.zoom
    this.scene.glideTo(tile, Math.max(z, C.feel.zoom.working))
    this.afterSelect()
  }

  /** Open the thing a queue item points at. */
  openItem(it: QueueItem) {
    // a unit's item chooses the unit: the queue goes away, its card comes up, the camera goes to it
    const unit = it.unit !== undefined ? this.state.units.find(u => u.id === it.unit && u.owner === 0) : undefined
    if (unit) { this.closeSheet(); this.select(unit.id); this.focus(unit.tile); return }
    if (it.tile !== undefined) this.focus(it.tile)
    else if (it.settlement !== undefined) this.focus(this.state.settlements[it.settlement].tile)
    switch (it.opens) {
      case 'meeting': if (it.party !== undefined) { this.open({ kind: 'meeting', party: it.party }); if (it.tile !== undefined) this.showAboveSheet(it.tile) } return
      case 'party': if (it.party !== undefined) this.open({ kind: 'party', party: it.party }); return
      case 'find': { const id = Number(it.key.split(':')[1]); this.open({ kind: 'find', id }); if (it.tile !== undefined) this.showAboveSheet(it.tile); return }
      case 'fall': { const id = Number(it.key.split(':')[1]); this.open({ kind: 'fall', settlement: id }); if (it.tile !== undefined) this.showAboveSheet(it.tile); return }
      case 'table': {
        if (it.party === undefined) return
        // an offer of theirs opens the table with their deal on it, to change; a warning opens it bare
        const m = it.key.startsWith('word:') ? diplomacyOf(this.state).messages.find(x => `word:${x.id}` === it.key) : undefined
        this.openTable(it.party, m?.deal)
        return
      }
      case 'settlement': if (it.settlement !== undefined) this.open({ kind: 'settlement', id: it.settlement }); return
      case 'market': this.open({ kind: 'market', settlement: it.settlement ?? 0 }); return
      case 'demand': this.open({ kind: 'demand' }); return
      case 'signatories': this.open({ kind: 'signatories' }); return
      case 'predecessor': this.open({ kind: 'predecessor', id: it.party?.startsWith('crew:') ? Number(it.party.split(':')[1]) : it.tile !== undefined ? (this.state.predecessors.find(p => p.tile === it.tile)?.id ?? 0) : 0 }); return
      case 'declaration': this.open({ kind: 'declaration' }); return
      case 'orders': if (it.settlement !== undefined) this.open({ kind: 'orders', settlement: it.settlement }); return
      case 'build': if (it.settlement !== undefined) this.open({ kind: 'build', settlement: it.settlement }); return
      case 'school': if (it.settlement !== undefined) this.open({ kind: 'educate', settlement: it.settlement }); return
      default: if (it.settlement !== undefined) this.open({ kind: 'settlement', id: it.settlement })
    }
  }

  // ---- the settlement screen ---------------------------------------------------------------------
  /** Previous or next settlement, from the header's arrows or a swipe across the ring. */
  gotoSettlement(step: number) {
    if (this.sheet.kind !== 'settlement') return
    const own = ownSettlements(this.state)
    if (own.length < 2) return
    const at = own.findIndex(x => x.id === (this.sheet as { id: number }).id)
    const to = own[(at + step + own.length) % own.length]
    this.pick = null
    this.sheet = { kind: 'settlement', id: to.id }
    this.focus(to.tile)
    this.renderSheet()
  }

  /** Hold a colonist, so every place they would be useful lights up. Tapping them again lets go. */
  pickColonist(st: Settlement, colonist: number | null) {
    if (colonist !== null) this.sound.play('choose')
    this.pick = colonist === null || (this.pick && this.pick.settlement === st.id && this.pick.colonist === colonist)
      ? null
      : { settlement: st.id, colonist }
    this.renderSheet()
  }

  /** A tap on a ring cell. With someone held, it places them; otherwise it asks who should work it. */
  settlementTapTile(st: Settlement, cell: RingCell) {
    if (cell.tile === null) return
    if (this.pick && this.pick.settlement === st.id) {
      const good = cell.best?.good
      if (!cell.available || !good) { this.toast(cell.reason ?? 'Not workable.'); return }
      // somewhere someone already works: ask rather than fail, so the swap is one more tap
      if (cell.worker && cell.worker.index !== this.pick.colonist) { this.open({ kind: 'assignTile', settlement: st.id, tile: cell.tile }); return }
      this.dispatch({ t: 'assignWorker', settlement: st.id, colonist: this.pick.colonist, job: { kind: 'tile', tile: cell.tile, good }, hand: true }, `Set to ${good}`)
      this.pick = null
      this.renderSheet()
      return
    }
    if (cell.centre) { this.toast('The settlement works its own ground for nothing.'); return }
    if (!cell.available && !cell.worker) { this.toast(cell.reason ?? 'Nothing to work here.'); return }
    this.open({ kind: 'assignTile', settlement: st.id, tile: cell.tile })
  }

  /** A tap on a building slot. Unbuilt slots go into the build order instead. */
  settlementTapSlot(st: Settlement, slot: BuildingSlot) {
    if (!slot.built) {
      const b = slot.option
      if (!b) return
      if (slot.gate) { this.toast(slot.gate); return }
      if (b.imported) this.dispatch({ t: 'buyImported', settlement: st.id, line: b.line }, 'Imported machine bought')
      else this.dispatch({ t: 'setBuildOrder', settlement: st.id, queue: [...st.buildQueue, { line: b.line, tier: b.tier }] }, `${slot.name} queued`)
      return
    }
    if (slot.capacity === 0) { this.toast(`${slot.name}: ${slot.conversion}.`); return }
    if (this.pick && this.pick.settlement === st.id) {
      if (slot.workers.length >= slot.capacity) { this.open({ kind: 'assignBuilding', settlement: st.id, line: slot.line }); return }
      this.dispatch({ t: 'assignWorker', settlement: st.id, colonist: this.pick.colonist, job: { kind: 'building', line: slot.line }, hand: true }, `Set to ${slot.name}`)
      this.pick = null
      this.renderSheet()
      return
    }
    this.open({ kind: 'assignBuilding', settlement: st.id, line: slot.line })
  }

  /** A figure picked up on the settlement screen: every place that can take them is marked. */
  carryStart(settlement: number, colonist: number) {
    this.pick = { settlement, colonist }
    this.carrying = true
    this.renderSheet()
  }

  /** A figure put down (decision 206): on a tile or a building they go to work there, taking the
   *  place of whoever was there, who goes where they came from; on the idle they stand down. Put
   *  down anywhere else, or where they already are, nothing changes. */
  carryEnd(settlement: number, colonist: number, to: CarryTarget | null) {
    this.pick = null
    this.carrying = false
    const s = this.state
    const st = s.settlements[settlement]
    const c = st?.colonists[colonist]
    if (!st || !c || !to) { this.renderSheet(); return }
    if ('idle' in to) {
      if (c.job.kind === 'idle' || !this.place(settlement, colonist, { kind: 'idle' }, 'Stood down')) this.renderSheet()
      return
    }
    if ('tile' in to) {
      const cell = ringCells(s, st).find(x => x.tile === to.tile)
      if (!cell || cell.worker?.index === colonist) { this.renderSheet(); return }
      if (cell.centre) { this.toast('The settlement works its own ground for nothing.'); this.renderSheet(); return }
      const good = cell.worker?.good ?? (cell.available ? cell.best?.good : undefined)
      if (!good) { this.toast(cell.reason ?? 'Nothing to work here.'); this.renderSheet(); return }
      if (!this.place(settlement, colonist, { kind: 'tile', tile: to.tile, good }, `Set to ${goodWord(good).toLowerCase()}`, cell.worker?.index)) this.renderSheet()
      return
    }
    const slot = buildingSlots(s, st).find(x => x.line === to.line)
    if (!slot || slot.workers.some(w => w.index === colonist)) { this.renderSheet(); return }
    if (!slot.built || slot.capacity === 0) { this.toast(slot.built ? `${slot.name}: ${slot.conversion}.` : `${slot.name} is not built yet.`); this.renderSheet(); return }
    const full = slot.workers.length >= slot.capacity
    if (!this.place(settlement, colonist, { kind: 'building', line: to.line }, `Set to ${slot.name.toLowerCase()}`, full ? slot.workers[slot.workers.length - 1].index : undefined)) this.renderSheet()
  }

  /** Move one colonist to a tile or a building, swapping with whoever is there. */
  assign(settlement: number, colonist: number, job: { kind: 'tile'; tile: number; good: import('../sim/state').TileGood } | { kind: 'building'; line: BuildingLine } | { kind: 'idle' }, label: string, swapWith?: number) {
    if (this.place(settlement, colonist, job, label, swapWith)) this.back()
  }

  /** The change of work under assign and a carried figure, with one undo. Returns whether it happened. */
  private place(settlement: number, colonist: number, job: { kind: 'tile'; tile: number; good: import('../sim/state').TileGood } | { kind: 'building'; line: BuildingLine } | { kind: 'idle' }, label: string, swapWith?: number): boolean {
    const st = this.state.settlements[settlement]
    if (!st) return false
    if (swapWith !== undefined && swapWith !== colonist) {
      const theirs = st.colonists[colonist]?.job
      const mine = st.colonists[swapWith]?.job
      if (theirs && mine) {
        // move the sitting worker out of the way first, so the tile is free when the other arrives
        const snapshot = structuredClone(this.state)
        try {
          applyAction(this.state, { t: 'assignWorker', settlement, colonist: swapWith, job: { kind: 'idle' } })
          applyAction(this.state, { t: 'assignWorker', settlement, colonist, job, hand: true })
          applyAction(this.state, { t: 'assignWorker', settlement, colonist: swapWith, job: theirs })
        } catch (e) {
          this.state = snapshot
          this.toast((e as Error).message)
          return false
        }
        this.undoStack.push({ snapshot, label })
        if (this.undoStack.length > 8) this.undoStack.shift()
        const now = this.state.settlements[settlement], a = now.colonists[colonist], b = now.colonists[swapWith]
        this.toast(a.name && b.name ? `${firstName(a)} goes to ${workWords(now, job) || 'nothing for now'}, and ${firstName(b)} to ${workWords(now, theirs) || 'nothing for now'}.` : label, () => this.undo())
        this.scene.rebuild(this.state, 'dynamic')
        this.refresh()
        return true
      }
    }
    return this.dispatch({ t: 'assignWorker', settlement, colonist, job, hand: true }, label)
  }

  // ---- rendering -------------------------------------------------------------------------------
  refresh() {
    // a route belongs to the state it was plotted on; a state that has moved on has dropped it
    if (this.route && !this.state.units.some(u => u.id === this.route!.unit)) this.route = null
    // a unit that is gone, founded or lost, is no longer chosen; nor is a passenger with no one aboard
    const v = this.scene.cam.view
    if (v.activeUnit !== null && !this.state.units.some(u => u.id === v.activeUnit && u.owner === 0)) { v.activeUnit = null; this.passenger = null; this.scene.updateRings(this.state) }
    if (this.passenger && !this.state.units.some(u => u.id === this.passenger!.lander && u.aboard.length > 0)) this.passenger = null
    if (this.heldFor === null) this.aimFounding()
    this.paintRoute()
    this.queue = deriveQueue(this.state, SYSTEMS)
    this.next = nextStep(this.state, this.queue)
    this.places.rebuild(this.state)
    this.stacks.rebuild(this.state)
    this.sieges.rebuild(this.state)
    this.renderHud()
    this.renderQueueBar()
    this.placeCoach()
    this.placeShore()
    this.renderSheet()
    this.renderAudio()
    this.showWhatOpens()
  }

  renderHud() {
    const s = this.state
    clear(this.hud)
    const ch = s.charters[0]
    const ship = overhead(s)
    const shipLeft = turnsLeft(s)
    const goal = this.next.goal
    const room = Math.floor(GOAL_LINE_CHARS * Math.max(1, this.root.clientWidth / NARROWEST_PX))
    const fits = (more: string) => goal.words.length + (goal.progress ? goal.progress.length + 3 : 0) + more.length + 3 <= room
    const pieces: [string, string][] = [['words', goal.words]]
    if (goal.progress) pieces.push(['prog', goal.progress])
    if (goal.waiting && goal.how && !goal.ship && fits(goal.how)) pieces.push(['how', goal.how])
    if (goal.ship) { if (fits(goal.ship)) pieces.push(['leaving', goal.ship]); else pieces.unshift(['leaving', goal.ship]) }
    // each figure is its icon and its number, and opens its glossary entry; the word is said to a
    // screen reader and is one tap away for everyone else (art direction brief section 11a)
    const figure = (key: string, name: IconName, value: string, word: string) =>
      h('span', { class: 'term fig', role: 'button', 'aria-label': word, onClick: () => this.open({ kind: 'glossary', key }) }, icon(name, 'hud'), h('span', { class: 'u' }, value))
    this.hud.append(
      // the goal the player is on, and how far along it is where that helps (src/sim/guide.ts)
      // where there is nothing to tap for it this turn it says what brings it about, so a goal that
      // stands still is never a line with a number and no way to it (decision 314)
      // (the line is three lines at the most, about `GOAL_LINE_CHARS` letters on the narrowest phone
      // and more on a wider one: the way is said where it fits, and is on the goal's sheet where it
      // does not; and the ship's leaving, which cannot wait, goes first where it would be cut off)
      h('div', { class: 'intent', role: 'button', onClick: () => this.open({ kind: 'intent' }) },
        // (the dot between two of them is held inside the first, so a line never begins with one)
        pieces.map(([cls, words], i) => [i ? ' ' : null, h('span', { class: cls }, words, i < pieces.length - 1 ? '\u00a0·' : null)])),
      // the clock keeps to one line and gives up the end of its words before it wraps; the purse
      // takes the far end of that line, or the start of one of its own when there is no room
      h('div', { class: 'status' },
        h('span', { class: 'clock' },
          h('button', { class: 'menu', type: 'button', 'aria-label': 'menu', onClick: () => this.open({ kind: 'menu' }) }, '⋯'),
          figure('turn', SEASON_ICONS[season(s.turn)], `Turn ${s.turn}`, `Turn ${s.turn}, ${SEASON_NAMES[season(s.turn)]}`),
          // the ship overhead and the turns it has left, by the turn: a tap says what it means (decision 312)
          ship ? h('span', { class: 'term fig ship' + (shipLeft <= C.ship.warns ? ' leaving' : ''), role: 'button', 'aria-label': `The ship overhead leaves in ${plural(shipLeft, 'turn')}, with ${ship.asleep.length} asleep aboard`, onClick: () => this.open({ kind: 'glossary', key: 'ship' }) }, icon('ship', 'hud'), h('span', { class: 'u' }, String(shipLeft))) : null,
          // whole or not at all: the year goes first, then the season, where there is no room for them
          h('span', { class: 'when muted' }, h('i', {}), h('span', {}, SEASON_NAMES[season(s.turn)]), h('span', {}, `, year ${year(s.turn)}`)),
        ),
        h('span', { class: 'purse' },
          figure('gold', 'coin', fmt(ch.gold), `${fmt(ch.gold)} gold`),
          figure('word', 'word', fmt(ch.word), `${fmt(ch.word)} Word`),
        ),
      ),
    )
    this.moments?.dressHud()
  }

  /** The bar along the bottom. At rest it is the queue: one line carrying its top item and a count,
   *  and the turn. While a unit, a passenger or a tile is chosen and no sheet is up, the slim card
   *  takes its place, with End turn where it always is. Layout brief section 1. */
  renderQueueBar() {
    if (this.heldFor !== null) return
    const s = this.state
    clear(this.queuebar)
    const q = this.queue
    const ended = s.declaration?.won || s.declaration?.lost || s.turn >= s.settings.turns
    const run = this.turns.state
    // a run that a sheet or a screen is holding up is not running: the bar says so only while the
    // turns really are going by (until 24 December 2026 it read "Turns running on" behind an open
    // market for as long as the market stayed open)
    const running = run.armed && !this.sheetShowing() && !this.overlayEl.classList.contains('show')
    // the next step, while the opening is led and there is one: the orange button, in words that say
    // what will happen. End turn stands beside it, plain, always there (DECISIONS.md 291)
    const offered = !ended && !running && !this.opening?.showing ? this.next.button : null
    // with the step's own sheet up, the choices or the meeting, the bar does not say it a second time;
    // nor over a sheet with an amount being chosen, where its orange button would be the wrong amount
    const own = offered !== null && this.sheetShowing() && ((offered.does.kind === 'choose' && this.sheet.kind === 'step') || (offered.does.kind === 'meet' && this.sheet.kind === 'meeting') || (offered.does.kind === 'card' && this.sheet.kind === 'find') || this.sheet.kind === 'consign' || this.sheet.kind === 'buy')
    const step = own ? null : offered
    let turn: HTMLElement
    if (ended) turn = button('Over', () => this.showEnd(s.declaration?.won ? true : s.declaration?.lost ? false : null), 'primary end')
    else if (running) {
      // turns running on by themselves: the button stops them, its foot filling toward the next turn
      turn = button('Stop', () => this.turns.stop(), 'primary end running' + (run.leftMs !== null ? ' counting' : ''))
      turn.setAttribute('aria-label', 'Turns are running on by themselves. Stop them.')
      // drawn again part way through, the bar carries on from where it had got to
      if (run.leftMs !== null) { turn.style.setProperty('--run-ms', `${run.waitMs}ms`); turn.style.setProperty('--run-from', `${Math.round(run.leftMs - run.waitMs)}ms`) }
    } else if (!offered && this.meetingOpen() !== null) {
      // a first meeting must be answered first: the orange button brings it back up (decision 210)
      turn = button('Answer', () => this.showMeeting(true), 'primary end')
      turn.setAttribute('aria-label', 'A first meeting is answered before the turn ends. Show it.')
    } else turn = button('End turn', () => this.endTurn(), offered ? 'end plain' : 'primary end')
    const card = this.sheetShowing() ? null : this.currentCard()
    // where the card of what is chosen already has the step as one of its own actions (Found here),
    // that action is the orange one and no second button says the same thing
    // (and only where the step is about whoever is chosen: it lit Found here on the card of somebody
    // walking to live at another settlement, while the one to found stood elsewhere)
    const chosen = this.scene.cam.view.activeUnit
    const about = this.next.card
    const theirs = about?.unit !== undefined && about.unit !== chosen
    const mine = step && card && !theirs ? card.actions.find(b => b.textContent === step.label) : undefined
    // with something else's card in the bar, what the step is about is said over the button: "Ship
    // surplus to The Landing" and "Learn" stood there with nothing to say whose or why
    const over = step && card && about && (theirs || about.unit === undefined) ? about.title : null
    if (mine) { mine.classList.remove('go'); mine.classList.add('primary', 'step') }
    const stepRow = step && !mine
      ? h('div', { class: 'step-row' }, over ? h('div', { class: 'step-about' }, over) : null, button(step.label, () => this.takeStep(), 'primary step'), turn)
      : null
    this.queuebar.classList.toggle('carded', card !== null)
    this.queuebar.classList.toggle('led', stepRow !== null)
    if (card) {
      // one row when there is nothing to do but look, a second for the actions when there is; End
      // turn is at the bottom right either way, where it is in the queue bar
      const one = card.actions.length === 0
      append(this.queuebar, [
        h('div', { class: 'uc-head' },
          h('div', { class: 'uc-text' },
            h('div', { class: 'uc-title' }, h('span', { class: 't' }, card.title), card.tag ? (card.tagAction ? h('button', { class: 'tag act', type: 'button', onClick: card.tagAction }, card.tag) : h('span', { class: 'tag' }, card.tag)) : null),
            h('div', { class: 'uc-line' + (card.warn ? ' warn' : '') }, card.line),
          ),
          card.more ? button('More', card.more, 'small ghost more') : null,
          one && !stepRow ? turn : null,
        ),
        // (on the narrowest phones two actions and End turn are a tight row as well)
        one ? null : h('div', { class: 'uc-actions' + (card.actions.length >= 3 || (card.actions.length === 2 && !stepRow && this.root.clientWidth < NARROW_PX) ? ' tight' : '') }, ...card.actions, stepRow ? null : h('span', { class: 'spacer' }), stepRow ? null : turn),
        stepRow,
      ])
    } else {
      const total = q.shown.reduce((a, g) => a + g.items.length, 0) + q.folded.reduce((a, g) => a + g.items.length, 0)
      // the card the bar leads with is the one the step is about, which is the top of the queue but
      // for a card with nothing to tap on it
      const lead = this.next.card
      const top = (lead ? q.shown.find(g => g.items.includes(lead)) : undefined) ?? q.shown[0]
      const typeClass = top ? (top.group === 'goal' || top.group === 'aim' ? 'goal' : ['', 'loss', 'company', 'stuck', 'idle', 'chance'][top.type]) : ''
      const icn = top ? queueIcon(s, top.group, top.items[0]?.key ?? '', 'pill') : null
      const waiting = !top && this.next.goal.waiting && this.next.goal.progress
      append(this.queuebar, [
        h('button', { class: 'top', type: 'button', onClick: () => { if (this.queueExpanded && this.sheet.kind === 'queue') this.closeSheet(); else this.open({ kind: 'queue' }) } },
          h('span', { class: 'mark ' + typeClass }),
          icn,
          h('span', { class: 'what' + (top ? '' : ' quiet') }, top ? barTitle(this, top) : running ? 'Turns running on' : waiting ? 'Nothing needs you this turn' : 'A quiet turn'),
          total > 1 ? h('span', { class: 'count', 'aria-label': `and ${plural(total - 1, 'more thing')}` }, `+${total - 1}`) : null,
        ),
        stepRow ?? turn,
      ])
    }
    this.updateInset()
  }

  /** The card for what is chosen, or null for the queue bar. */
  private currentCard(): Card | null {
    const s = this.state
    const v = this.scene.cam.view
    if (this.authoring) return authoringCard(this, s, this.authoring)
    const u = v.activeUnit !== null ? s.units.find(x => x.id === v.activeUnit && x.owner === 0) : undefined
    if (u && this.passenger && this.passenger.lander === u.id && u.aboard.length) return passengerCard(this, s, u)
    if (u) return unitCard(this, s, u)
    if (this.focusTile !== null) return tileCard(this, s, this.focusTile)
    return null
  }

  /** The unit whose move is being drawn, or minus one for a turn's moves with none in particular:
   *  until the drawing ends, its sheet and the queue go on showing what was true before the move,
   *  so neither tells of a coast the picture has not reached yet. Null when nothing is held. */
  private heldFor: number | null = null

  private holdUi(unit: number | null) {
    this.heldFor = unit ?? -1
    // the card's own controls wait for the drawing too; End turn does not
    this.queuebar.classList.add('held')
  }

  /** The move has been drawn: the sheet and the queue catch up with it. */
  private releaseUi() {
    if (this.heldFor === null) return
    this.heldFor = null
    this.sheetEl.classList.remove('held')
    this.queuebar.classList.remove('held')
    // the lander may have come in beside a shore: the founding look goes to it now, not before the
    // picture of the lander gets there
    this.aimFounding()
    this.renderSheet()
    // a meeting that opened while the move was being drawn comes up now that it has been
    this.showWhatOpens()
  }

  private sheetHeld(): boolean {
    if (this.heldFor === null || !this.sheetShowing()) return false
    return this.sheet.kind === 'queue' || (this.sheet.kind === 'unit' && this.sheet.id === this.heldFor)
  }

  renderSheet() {
    // held while a move is drawn, and not touchable either, so nothing in it acts twice
    if (this.sheetHeld()) { this.sheetEl.classList.add('held'); return }
    this.sheetEl.classList.remove('held')
    const showing = this.sheetShowing()
    const full = showing && isFullScreenSheet(this.sheet)
    // a sheet over the whole display hides the map, so the map draws nothing until it goes
    this.scene.setCovered(full)
    this.sheetEl.classList.toggle('open', showing)
    this.sheetEl.classList.toggle('full', full)
    this.sheetEl.classList.toggle('tall', showing && (this.sheet.kind === 'meeting' || this.sheet.kind === 'told' || this.sheet.kind === 'find' || this.sheet.kind === 'table' || this.sheet.kind === 'term' || this.sheet.kind === 'war'))
    this.sheetEl.classList.toggle('taller', showing && this.sheet.kind === 'demand' && companyOn())
    this.sheetEl.classList.toggle('fallen', showing && this.sheet.kind === 'fall')
    // every sheet over the map, a unit's full detail included, goes away with a tap on the map: the
    // map is reached again with that one tap, and the card the detail grew from comes back
    this.scrim.classList.toggle('show', showing && !full)
    // the same sheet drawn again keeps where it was scrolled to, its street and shelf included, so a
    // figure picked up halfway down the street is still under the finger
    const key = showing ? JSON.stringify(this.sheet) : ''
    const same = key !== '' && key === this.sheetKey
    const kept = same ? { top: this.sheetBody.scrollTop, sides: SIDEWAYS.map(q => this.sheetBody.querySelector(q)?.scrollLeft ?? 0) } : null
    this.sheetKey = key
    clear(this.sheetBody)
    this.sheetBody.scrollTop = 0
    this.sheetEl.style.transform = ''
    if (showing) {
      if (this.sheet.kind === 'queue') this.sheetBody.append(this.renderQueue())
      else this.sheetBody.append(renderSheet(this, this.sheet))
    }
    if (kept) {
      this.sheetBody.scrollTop = kept.top
      SIDEWAYS.forEach((q, i) => { const el = this.sheetBody.querySelector(q); if (el) el.scrollLeft = kept.sides[i] })
    }
    // the bar is the card when nothing is up and the queue bar when a sheet is
    this.renderQueueBar()
    this.updateInset()
  }

  /** A swipe down on the grip puts the sheet away, per section 1 of the layout brief. */
  private attachSheetSwipe() {
    const grip = this.sheetEl.querySelector('.grip') as HTMLElement
    let y0 = 0, id: number | null = null
    grip.addEventListener('pointerdown', (e: PointerEvent) => {
      id = e.pointerId; y0 = e.clientY
      this.sheetEl.classList.add('dragging')
      try { grip.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    })
    grip.addEventListener('pointermove', (e: PointerEvent) => {
      if (id !== e.pointerId) return
      const dy = Math.max(0, fromClient(e.clientY - y0))
      this.sheetEl.style.transform = `translateY(${dy}px)`
    })
    const end = (e: PointerEvent) => {
      if (id !== e.pointerId) return
      id = null
      this.sheetEl.classList.remove('dragging')
      this.sheetEl.style.transform = ''
      if (fromClient(e.clientY - y0) >= SHEET_DISMISS_PX) this.closeSheet()
    }
    grip.addEventListener('pointerup', end)
    grip.addEventListener('pointercancel', end)
  }

  renderQueue(): HTMLElement {
    const q = this.queue
    const s = this.state
    const panel = h('div', { class: 'panel' })
    panel.append(h('div', { class: 'row' },
      h('span', { class: 'section-title' }, 'The queue'),
      h('span', { class: 'spacer', style: { flex: '1' } }),
      button('Dispatch', () => this.open({ kind: 'dispatch' }), 'small ghost'),
      button('Close', () => this.closeSheet(), 'small ghost'),
    ))
    if (q.crisis) panel.append(h('div', { class: 'crisis' }, 'More losses than fit. Work from the top.'))
    if (q.shown.length === 0) {
      panel.append(h('div', { class: 'quiet' }, h('div', { class: 'card-title' }, 'A quiet turn'), h('div', { class: 'card-body' }, 'Nothing needs you. End the turn when you are ready.')))
    }
    for (const g of q.shown) panel.append(this.renderGroup(g))
    if (q.folded.length) {
      const n = q.folded.reduce((a, g) => a + g.items.length, 0)
      panel.append(h('div', { class: 'fold tappable', onClick: () => this.open({ kind: 'fold' }) }, `${plural(n, 'more thing')} folded beneath`))
    }
    // the explain sentence for anything shown the first time is marked as read now
    for (const g of q.shown) if (g.explain && !s.charters[0].explained[g.group]) {
      try { applyAction(s, { t: 'markExplained', key: g.group }) } catch { /* ignore */ }
    }
    return panel
  }

  renderGroup(g: QueueGroup): HTMLElement {
    const typeClass = ['', 'loss', 'company', 'stuck', 'idle', 'chance'][g.type]
    const single = g.items.length === 1 ? g.items[0] : null
    // led by an icon for its kind where one fits (build brief phase 4); the coloured edge stays
    // a card about a party is led by its speaker's badge (build brief "diplomacy and conquest")
    const lead = single?.party !== undefined ? partyBadge(this.state, single.party, '', g.group === 'firstMeeting') : queueIcon(this.state, g.group, (single ?? g.items[0])?.key ?? '')
    const main = h('div', { class: 'card-main' })
    const card = h('div', { class: 'card ' + typeClass + (lead ? ' led' : '') }, lead ? h('span', { class: 'card-lead' }, lead) : null, main)
    main.append(h('div', { class: 'card-title' }, g.title))
    main.append(h('div', { class: 'card-body' }, this.withTerms(g.body)))
    if (g.explain) main.append(h('div', { class: 'explain' }, g.explain))
    const actions = h('div', { class: 'card-actions' })
    if (single && g.group === 'firstMeeting') {
      // a first meeting's answers, each with its line of effect, the same as on its sheet
      actions.classList.add('answers')
      single.choices.forEach((c, i) => actions.append(h('button', { class: 'answer', type: 'button', onClick: () => this.resolved(() => this.answerMeeting(i)) }, h('b', {}, c.label), c.hint ? h('span', {}, c.hint) : null)))
    } else if (single && g.group === 'find') {
      // an old place: its choices, each with what it does, the same as on its sheet
      actions.classList.add('answers')
      const f = findsOf(this.state).find(x => `find:${x.id}` === single.key)
      for (const c of single.choices) {
        const choice = (c.action as { choice: string }).choice
        if (f && choice !== 'leave') actions.append(h('button', { class: 'answer', type: 'button', onClick: () => this.resolved(() => takeFind(this, f, choice, c.label)) }, h('b', {}, c.label), c.hint ? h('span', {}, c.hint) : null))
      }
      actions.append(button('Show it', () => this.openItem(single), 'small ghost'))
      if (f) actions.append(button('Leave it for now', () => this.resolved(() => leaveFind(this, f)), 'small ghost'))
    } else if (single && (g.group === 'fall' || g.group === 'surrender')) {
      // a settlement that has fallen, or asks for terms: its answers, each with what it does, as on its sheet
      actions.classList.add('answers')
      for (const c of single.choices) actions.append(h('button', { class: 'answer', type: 'button', onClick: () => this.resolved(() => this.dispatch(c.action as Action, c.label)) }, h('b', {}, c.label), c.hint ? h('span', {}, c.hint) : null))
      actions.append(button(g.group === 'fall' ? 'Show it' : 'Open their sheet', () => this.openItem(single), 'small ghost'))
    } else if (single && g.group === 'demand' && single.party !== undefined) {
      // the assessor's demand: its answers, each with what it does, the same as on his sheet
      actions.classList.add('answers')
      for (const c of single.choices) actions.append(h('button', { class: 'answer', type: 'button', onClick: () => this.resolved(() => this.dispatch(c.action as Action, demandDone(c.action))) }, h('b', {}, c.label), c.hint ? h('span', {}, c.hint) : null))
      actions.append(button('Hear him out', () => this.openItem(single), 'small ghost'))
    } else if (single && single.key.startsWith('word:')) {
      // word with a deadline: its answers, each with what it does, and the table for an offer
      actions.classList.add('answers')
      for (const c of single.choices) actions.append(h('button', { class: 'answer', type: 'button', onClick: () => this.resolved(() => this.answerWord(single, c)) }, h('b', {}, c.label), c.hint ? h('span', {}, c.hint) : null))
      actions.append(button(g.group === 'ultimatum' ? 'Offer something else at the table' : single.opens === 'table' ? 'Change it at the table' : 'Open their sheet', () => this.openItem({ ...single, tile: undefined }), 'small ghost'))
    } else if (single && single.step?.choose && single.choices.some(c => c.face !== undefined)) {
      // a choice of people is made on its own sheet: three faces and their words, laid out here, pushed every
      // other card off the foot of the list. Here they are small, on the button's own line
      actions.append(
        h('span', { class: 'faces-row', 'aria-hidden': 'true' }, single.choices.filter(c => c.face !== undefined).map(c => facePicture(c.face, 'var(--row-face)'))),
        button(single.step.label, () => this.open({ kind: 'step', key: single.key }), 'small primary'))
    } else if (single && single.step?.choose) {
      // the goal's choice, each answer with what it brings, the same as on its own sheet
      actions.classList.add('answers')
      for (const c of single.choices) actions.append(h('button', { class: 'answer', type: 'button', onClick: () => this.resolved(() => this.dispatch(c.action as Action, c.label)) }, h('b', {}, c.label), c.hint ? h('span', {}, c.hint) : null))
      if (single.opens === 'build') actions.append(button('See everything it could build', () => this.openItem(single), 'small ghost'))
    } else if (single && single.step && (single.step.show || !single.choices.length || (single.choices[0].action as Action).t === 'found')) {
      // a step that is a hold, a founding or a sheet of its own is taken as the orange button takes it
      actions.append(button(single.step.label, () => { this.closeSheet(); this.takeStep(single) }, 'small primary'))
    } else if (single) {
      for (const c of single.choices) actions.append(button(c.label, () => { this.resolved(() => this.dispatch(c.action as Action, c.label)) }, 'small'))
      actions.append(button(single.opens || single.settlement !== undefined || single.unit !== undefined || single.tile !== undefined ? 'Open' : 'Dismiss', () => {
        if (single.opens || single.settlement !== undefined || single.unit !== undefined || single.tile !== undefined) this.openItem(single)
        else this.resolved(() => this.dispatch({ t: 'dismiss', key: single.key }))
      }, 'small ghost'))
    } else {
      // every card in the group fixed with one tap, as one step to undo (decision 198)
      const all = this.fixAllButton(g)
      if (all) actions.append(all)
      actions.append(button(`Open ${g.items.length}`, () => this.open({ kind: 'group', group: g.group }), 'small ghost'))
    }
    main.append(actions)
    return card
  }

  /** The one tap that does a whole group, or null where the group has none (bulkFix in the queue). */
  fixAllButton(g: QueueGroup): HTMLElement | null {
    const bulk = bulkFix(g)
    if (!bulk) return null
    return button(bulk.label, () => this.resolved(() => this.doGroup(bulk.keys, bulk.same)), 'small')
  }

  /** Take the first fix of each card, each read afresh after the one before, since a fix can change
   *  what the next card offers or end it. One Undo puts them all back. */
  doGroup(keys: string[], same: string | null) {
    this.scene.endRunningMove()
    const snapshot = structuredClone(this.state)
    const known = this.state.world.tiles.reduce((n, t) => n + (t.explored ? 1 : 0), 0)
    const taken = fixAll(this.state, keys)
    if (!taken.length) return
    for (const t of new Set(taken.map(a => a.t))) this.noteTelemetry(taken.find(a => a.t === t)!)
    const done = taken.length
    const all = done === keys.length ? `all ${done}` : `${done} of ${keys.length}`
    const label = same ? `${same}, ${all}` : `Fixed ${all}`
    // as with one action: ground newly seen cannot be undone (see dispatch)
    if (this.state.world.tiles.reduce((n, t) => n + (t.explored ? 1 : 0), 0) > known) {
      this.undoStack = []
      this.toast(label)
    } else {
      this.undoStack.push({ snapshot, label })
      if (this.undoStack.length > 8) this.undoStack.shift()
      this.toast(label, () => this.undo())
    }
    this.route = null
    this.scene.rebuild(this.state, 'dynamic')
    this.refresh()
    this.turns.acted()
  }

  /** The first consignment, the first settlement and the second, counted once each. */
  private noteTelemetry(a: Action) {
    if (a.t === 'consign') { if (this.state.telemetry.firstConsignment === this.state.turn) Telemetry.firstConsignment(this.state.turn) }
    if (a.t === 'found') {
      if (this.state.telemetry.founded === this.state.turn && this.state.settlements.filter(x => x.owner === 0).length === 1) Telemetry.founded(this.state.turn)
      if (this.state.telemetry.secondSettlement === this.state.turn) Telemetry.secondSettlement(this.state.turn)
    }
  }

  /** A choice made on its own sheet: back to the list it was opened from while anything is left in that, and
   *  else to the map. Whoever is chosen on the map by it keeps the screen. */
  answered() {
    if (this.queueExpanded && this.sheet.kind !== 'queue' && this.queue.shown.length && this.scene.cam.view.activeUnit === null) { this.sheetHistory = []; this.sheet = { kind: 'queue' }; this.renderSheet(); this.renderQueueBar(); return }
    this.closeSheet()
  }

  /** A card answered from the list: the list stays while anything else is in it, and with the last of it
   *  the map comes back. It shut after every one, and three cards were six touches (decision 353). */
  private resolved(act: () => void) {
    act()
    if (this.sheet.kind !== 'queue' || !this.queueExpanded) return
    if (!this.queue.shown.length || this.scene.cam.view.activeUnit !== null) this.queueExpanded = false
    this.renderSheet()
    this.renderQueueBar()
  }

  /** Wrap known glossary terms in tappable spans. A good's word has the good's icon before it, at the
   *  size of the words, and the two never wrap apart (art direction brief section 11a). Gold is the
   *  exception: in a sentence it is as often the treasury's money as the good dug from a seam, and
   *  the nugget beside "62 gold due" would say the wrong thing. */
  withTerms(text: string): (HTMLElement | string)[] {
    const out: (HTMLElement | string)[] = []
    const re = /\b([A-Za-z][a-z]+)\b/g
    let last = 0, m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      const word = m[1]
      const key = word.toLowerCase()
      const t = term(key)
      // a dye shop is a building, not the dye: only the good itself is a link
      if (t && !text.startsWith(' shop', m.index + word.length)) {
        out.push(text.slice(last, m.index))
        const link = h('span', { class: 'term', onClick: (e: Event) => { e.stopPropagation(); this.open({ kind: 'glossary', key }) } }, word)
        out.push(isGood(key) && key !== 'gold' ? h('span', { class: 'ic-word' }, goodMark(key), link) : link)
        last = m.index + word.length
      }
    }
    out.push(text.slice(last))
    return out
  }

  renderAudio() {
    clear(this.audioStrip)
    const a = this.music.state
    const icon = h('button', { class: 'speaker' + (a.on && !a.muted ? '' : ' off'), type: 'button', 'aria-label': 'music', onClick: () => { this.music.unlock(); this.audioStrip.classList.toggle('open') } }, a.on && !a.muted ? '♪' : '♪̸')
    const strip = h('div', { class: 'strip' },
      button(a.on ? 'Pause' : 'Play', () => this.music.toggleOn(), 'small'),
      button('Next', () => this.music.skip(), 'small'),
      button(a.muted ? 'Unmute' : 'Mute', () => this.music.toggleMute(), 'small'),
      h('input', { type: 'range', min: 0, max: 100, value: Math.round(a.volume * 100), onInput: (e: Event) => this.music.setVolume(Number((e.target as HTMLInputElement).value) / 100) }),
      h('span', { class: 'muted track' }, this.music.trackName),
    )
    this.audioStrip.append(icon, strip)
  }

  toast(text: string, undo?: () => void) {
    clear(this.toastEl)
    this.toastEl.classList.remove('goal', 'news')
    this.toastEl.append(h('span', {}, text))
    if (undo) this.toastEl.append(button('Undo', () => { undo(); }, 'small'))
    this.toastEl.classList.add('show')
    this.placeToast()
    if (this.toastTimer !== null) clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), undo ? 5000 : 3000)
  }

  /** A goal met: its line with a tick, where the toast stands, a little longer than a toast stays. */
  toastGoal(text: string, undo?: () => void) {
    this.toast(text, undo)
    this.toastEl.classList.add('goal')
    this.toastEl.prepend(icon('tick', 'pill'))
    if (this.toastTimer !== null) clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), GOAL_TOAST_MS)
  }

  /** Where the toast sits, so that it never lies over something to press (DECISIONS.md 273). With
   *  no sheet up it is above the bar, as the stylesheet has it. Over a sheet in portrait it is above
   *  the sheet, on the map, and under the top strip where a tall sheet leaves less room than that.
   *  With the phone held sideways the sheet is a panel on the right, and the toast keeps to the map
   *  beside it. */
  private placeToast() {
    const t = this.toastEl.style
    t.removeProperty('bottom'); t.removeProperty('left'); t.removeProperty('max-width'); t.removeProperty('top')
    if (!this.sheetShowing()) return
    // on the settlement screen it stands under the header, over the top of the ring's picture: above
    // the bar it lay over the stock numbers, which are what a player is reading there
    if (isFullScreenSheet(this.sheet)) {
      if (this.root.classList.contains('landscape')) return
      const head = this.sheetEl.querySelector('.st-head') as HTMLElement | null
      const figs = this.sheetEl.querySelector('.st-figs, .st-note') as HTMLElement | null
      const under = Math.max(head ? head.offsetTop + head.offsetHeight : 0, figs ? figs.offsetTop + figs.offsetHeight : 0)
      if (under > 0) { t.top = `${Math.round(under + TOAST_GAP_PX)}px`; t.bottom = 'auto' }
      return
    }
    if (this.root.classList.contains('landscape')) {
      const free = this.root.clientWidth - this.sheetEl.offsetWidth
      t.left = `${Math.round(free / 2)}px`
      t.maxWidth = `${Math.max(0, Math.round(free - 2 * TOAST_GAP_PX))}px`
      return
    }
    const above = this.sheetEl.offsetHeight + TOAST_GAP_PX
    const most = this.root.clientHeight - this.hud.offsetHeight - this.toastEl.offsetHeight
    t.bottom = `${Math.round(Math.max(this.queuebar.offsetHeight + TOAST_GAP_PX, Math.min(above, most)))}px`
  }

  /** What the turns that ran on by themselves brought: how many passed, the buildings finished,
   *  the people come, the payments landed and the rest of what the dispatch said, the most telling
   *  four, and what stopped the run. Stays until put away, a sheet is opened on it, or the next turn
   *  ends (decision 196). */
  showRunSummary(turns: number, why: QueueItem | 'touch' | null) {
    const s = this.state
    const from = this.runFrom ?? s.turn - turns
    this.runFrom = null
    const passed = s.turn - from
    if (passed < 1) return
    // (a word said as the last of its turns ended is in the list, and stood over it saying the same)
    if (this.toastEl.classList.contains('news')) this.toastEl.classList.remove('show')
    const order: DispatchKind[] = ['goal', 'build', 'growth', 'event', 'war', 'rival', 'predecessor', 'company', 'loss', 'resolved']
    // the same line on several turns is one line, saying on how many
    const seen = new Map<string, { d: (typeof s.dispatch)[number]; n: number }>()
    for (const d of s.dispatch) {
      if (d.turn <= from || d.turn > s.turn || !order.includes(d.kind)) continue
      const was = seen.get(d.text)
      if (was) was.n++
      else seen.set(d.text, { d, n: 1 })
    }
    const gone = (d: (typeof s.dispatch)[number]) => d.kind === 'loss' && d.face !== undefined ? -1 : order.indexOf(d.kind)
    const told = [...seen.values()].sort((a, b) => gone(a.d) - gone(b.d))
    // one turn that brought nothing worth a line is not worth a card: the player has just ended it
    // and is looking at what stopped it (DECISIONS.md 205)
    if (passed < 2 && !told.length) return
    const shown = told.slice(0, RUN_SUMMARY_LINES)
    const more = told.length - shown.length
    const line = (lead: Element | null, text: string, cls = '') => h('div', { class: 'line led ' + cls }, lead, h('span', {}, text))
    clear(this.runEl)
    const main = h('div', { class: 'card-main' },
      // by the turn it has come to, which the counter at the top shows: "2 turns ran on" did not
      // match it, because the turn the player ended was one of them
      h('div', { class: 'card-title' }, passed === 1 ? 'What the turn brought' : `What ${passed} turns brought, to turn ${s.turn}`),
      ...(shown.length ? shown.map(({ d, n }) => line(d.face !== undefined ? facePicture(d.face, 'var(--line-face)') : dispatchIcon(s, d.kind, d.text, 'pill'), n > 1 ? `${d.text.replace(/\.$/, '')}, on ${n} turns.` : d.text)) : [h('div', { class: 'line quiet' }, 'Nothing came of note.')]),
      more > 0 ? h('div', { class: 'line more' }, `And ${plural(more, 'more thing')} in the dispatch.`) : null,
      why === 'touch' ? line(null, 'Stopped at your touch.', 'stop')
        : why ? line(queueIcon(s, why.group, why.key, 'pill'), `Stopped: ${why.title}`, 'stop') : null,
      h('div', { class: 'line hint' }, 'Tap for the dispatch, the record of every turn. This goes by itself.'),
    )
    // nothing to decide: a tap opens the dispatch, any other touch or a few seconds put it away
    this.runEl.append(h('button', { class: 'card chance led', type: 'button', onClick: () => { this.hideRunSummary(); this.open({ kind: 'dispatch' }) } }, h('span', { class: 'card-lead' }, icon('sun', 'tile')), main))
    this.runEl.classList.add('show')
    this.runShownAt = performance.now()
    if (this.runTimer !== null) clearTimeout(this.runTimer)
    this.runTimer = window.setTimeout(() => this.hideRunSummary(), RUN_SUMMARY_MS)
  }
  private runTimer: number | null = null
  private runShownAt = 0

  hideRunSummary() {
    if (!this.runEl.classList.contains('show')) return
    this.runEl.classList.remove('show')
    clear(this.runEl)
  }

  // ---- screens --------------------------------------------------------------------------------
  showReturnScreen() {
    const s = this.state
    const last = s.dispatch.filter(d => d.turn === s.turn).slice(-3)
    const three = this.queue.shown.slice(0, 3)
    // the season leads the date, and each line what moved and what waits leads with its kind's icon
    const led = (lead: SVGSVGElement | null, text: string) => h('div', { class: 'line' + (lead ? ' led' : '') }, lead, h('span', {}, text))
    const box = h('div', { class: 'screen' },
      h('h1', {}, 'Fairholm'),
      h('p', { class: 'muted when' }, icon(SEASON_ICONS[season(s.turn)], 'tile'), h('span', {}, `Turn ${s.turn}, year ${year(s.turn)}, ${SEASON_NAMES[season(s.turn)]}.`)),
      h('p', { class: 'lead' }, s.intent),
      last.length ? h('div', {}, h('div', { class: 'card-title' }, 'What moved'), last.map(d => led(dispatchIcon(s, d.kind, d.text, 'pill'), d.text))) : null,
      three.length ? h('div', {}, h('div', { class: 'card-title' }, 'Three things'), three.map(g => led(queueIcon(s, g.group, g.items[0]?.key ?? '', 'pill'), g.title))) : h('p', {}, 'A quiet turn waits.'),
      row(button('Continue', () => this.hideScreen(), 'primary'), button('Start again', () => { this.hideScreen(); this.open({ kind: 'newgame' }) }, 'ghost')),
    )
    this.showScreen(box)
  }

  showEnd(won: boolean | null) {
    const s = this.state
    const title = won === true ? 'The charter is torn up' : won === false ? 'The charter holds' : 'The end of the charter'
    const body = won === true ? 'The recall fleet is spent. Fairholm answers to no one across the sea.'
      : won === false ? 'The Company retook the Landing. Fairholm is a Company holding again.'
      : `${s.settings.turns} turns are done. ${s.declaration?.declared ? 'The war was not finished.' : 'The charter was never torn up.'}`
    const box = h('div', { class: 'screen' },
      h('h1', {}, title),
      h('p', { class: 'lead' }, body),
      h('p', { class: 'muted' }, `${plural(s.settlements.filter(x => x.owner === 0).length, 'settlement')}, ${s.charters[0].signatories.length} signatories, ${Math.round(s.charters[0].grievanceTotal)} grievance gathered.`),
      row(button('Keep looking', () => this.hideScreen(), 'ghost'), button('Start again', () => { this.hideScreen(); this.open({ kind: 'newgame' }) }, 'primary')),
    )
    this.showScreen(box)
  }

  showScreen(el: HTMLElement) {
    clear(this.overlayEl)
    this.overlayEl.append(el)
    this.overlayEl.classList.add('show')
    this.input.enabled = false
  }
  hideScreen() {
    this.overlayEl.classList.remove('show')
    clear(this.overlayEl)
    this.input.enabled = true
    this.refresh()
  }
}

/** The parts of a sheet that scroll sideways, kept where they were when the sheet is drawn again. */
const SIDEWAYS = ['.st-town', '.st-goods']

/** The queue bar's title for its top group: the group's, unless a lone problem's would not fit on a
 *  phone, when it is the problem's few words and its settlement, or the few words alone. */
function barTitle(app: App, g: QueueGroup): string {
  const one = g.items.length === 1 ? g.items[0] : null
  if (!one?.short || g.title.length <= BAR_TITLE_CHARS) return g.title
  const st = one.settlement !== undefined ? app.state.settlements[one.settlement] : undefined
  const at = st ? `${one.short} at ${st.name}` : one.short
  return at.length <= BAR_TITLE_CHARS ? at : one.short
}

/** The tiles a unit went through in a move, from where it stood: the planned path up to where it
 *  stopped. Where it stopped is not on the plan (it was planned again in the turn), the way it would
 *  go now from where it stood to where it is stands in for it. */
function trailOf(s: GameState, start: number, planned: number[], end: number, u: import('../sim/state').Unit): number[] {
  const k = planned.indexOf(end)
  if (k >= 0) return [start, ...planned.slice(0, k + 1)]
  const again = findPath(s, { ...u, tile: start }, start, end)
  return again && again.length ? [start, ...again] : [start, end]
}
