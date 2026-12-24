// The map's look. Every colour and every magnitude the renderer uses is declared here and nowhere
// else, the way src/ui/theme.ts holds the interface's. Two files rather than one because these are
// three-dimensional quantities and light colours that a CSS custom property cannot carry; between
// them they are the whole visual dress of the game. A component that holds a colour or a number is
// a bug, not a style.
//
// Art direction brief sections 8 and 9 for the direction, and section 2 for the constraint the whole
// thing works under: the camera looks straight down, so form has to arrive as light and shadow.
//
// The ground ramps below start from C.art.palette, which stays the summer reading. Winter is not a
// tint of it; each season is a palette of its own.

import { C } from '../sim/constants'
import type { TerrainId, ForestId, UnitKind } from '../sim/state'

export type RGB = [number, number, number]

export function hexRgb(h: string): RGB {
  const n = parseInt(h.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

// ---- the four seasons, each a complete palette ---------------------------------------------------

export interface SeasonLook {
  name: string
  /** The sun: a warm key at a low elevation, which is what makes a surface seen from above read as
   *  landscape rather than as a plan. Elevation in degrees above the horizon; low, because the length
   *  of a shadow is the height of the thing over the tangent of this, and on a phone a short shadow
   *  is no shadow.
   *
   *  Azimuth is measured in the ground plane from world +x, and the camera puts +x to the right of
   *  the screen and +z down it, so a negative azimuth near a hundred and sixty degrees is a sun over
   *  the player's left shoulder and shadows falling to the lower right. That is where it has to be:
   *  the paintings of the buildings carry their light in them from the upper left, and the whole
   *  map has to agree with them rather than the other way round. The season still swings it, but
   *  across thirty degrees rather than fifty. */
  keyColour: string
  keyStrength: number
  elevationDeg: number
  azimuthDeg: number
  /** The sky: a cool fill, so shadows read cold against warm light. */
  ambientColour: string
  ambientStrength: number
  /** How much a cast shadow takes away, and what colour is left in it. */
  shadowStrength: number
  shadowColour: string
  /** A rim of sunlight along the sun-facing edge of a canopy or a roof ridge. */
  rimStrength: number
  rimColour: string
  /** Contrast applied after lighting, to use the whole range rather than the middle of it. */
  contrast: number
  lift: number
  /** The ground, terrain by terrain. */
  ground: Record<TerrainId, string>
  canopy: Record<ForestId, string>
  shore: string
  water: string
  deepWater: string
  river: string
  road: string
  /** Bare rock and snow on the highest ground. */
  snow: string
  snowFrom: number
  /** Dead flat colour the frame is cleared to, beyond the edge of the map. */
  clear: string
  /** Sky colour the water reflects. */
  sky: string
  /** How strongly the detail textures show. */
  grainStrength: number
  rockStrength: number
  /** Unexplored ground, art brief section 10a: the sea's own blue-grey haze, deep far from anything
   *  known and brighter toward the edge of what is. Cool and quiet, so the five lines of the opening
   *  stay legible over it. */
  hazeDeep: string
  hazeEdge: string
}

const P = C.art.palette

export const SEASONS: SeasonLook[] = [
  {
    // new green: everything just come up, wet ground, a pale early sun
    name: 'new green',
    keyColour: '#ffe9bd', keyStrength: 1.62, elevationDeg: 15, azimuthDeg: -140,
    ambientColour: '#8fb2dc', ambientStrength: 0.36,
    shadowStrength: 0.74, shadowColour: '#5b78a2',
    rimStrength: 0.42, rimColour: '#fff3d2',
    contrast: 1.16, lift: -0.015,
    ground: {
      water: '#22646b', grassland: '#88b04c', plains: '#b4b455', downs: '#a4b262',
      marsh: '#5f8557', highland: '#9a9260', mountain: '#8b8175', dry: '#c9b273',
    },
    canopy: { lightWoodland: '#6d9c3e', deepTimber: '#3d7433', highlandForest: '#527a3c', coastalScrub: '#87984d' },
    shore: '#b0a883', water: '#22646b', deepWater: '#163f49', river: '#2f8189', road: '#cdbb8a',
    snow: '#e8e6da', snowFrom: 0.86,
    clear: '#0f2c33', sky: '#cfe2ea',
    grainStrength: 0.16, rockStrength: 0.22,
    hazeDeep: '#27363f', hazeEdge: '#5e7584',
  },
  {
    // deep summer: the fullest colour of the year, the sun at its highest, shadows short
    name: 'deep summer',
    keyColour: '#fff2cf', keyStrength: 1.70, elevationDeg: 19, azimuthDeg: -150,
    ambientColour: '#8db1d6', ambientStrength: 0.33,
    shadowStrength: 0.72, shadowColour: '#5d7396',
    rimStrength: 0.38, rimColour: '#fff6dd',
    contrast: 1.18, lift: -0.01,
    ground: {
      water: P.water, grassland: P.grassland, plains: P.plains, downs: P.downs,
      marsh: P.marsh, highland: P.highland, mountain: P.mountain, dry: P.dry,
    },
    canopy: { lightWoodland: P.lightWoodland, deepTimber: P.deepTimber, highlandForest: P.highlandForest, coastalScrub: P.coastalScrub },
    shore: P.shore, water: P.water, deepWater: P.deepWater, river: P.river, road: P.road,
    snow: P.snow, snowFrom: 0.92,
    clear: '#123c44', sky: '#d6e6ea',
    grainStrength: 0.17, rockStrength: 0.24,
    hazeDeep: '#283844', hazeEdge: '#617887',
  },
  {
    // the turn of the leaf: ochre and rust, a low amber sun and long shadows
    name: 'the turn of the leaf',
    keyColour: '#ffdca4', keyStrength: 1.66, elevationDeg: 13, azimuthDeg: -162,
    ambientColour: '#93a6cc', ambientStrength: 0.34,
    shadowStrength: 0.75, shadowColour: '#63668c',
    rimStrength: 0.46, rimColour: '#ffe6b4',
    contrast: 1.20, lift: -0.015,
    ground: {
      water: '#1d5c64', grassland: '#9d9c46', plains: '#c2a44c', downs: '#b29558',
      marsh: '#6c7c4d', highland: '#a7854f', mountain: '#8b7c6c', dry: '#d0a561',
    },
    canopy: { lightWoodland: '#a5823b', deepTimber: '#7e6d34', highlandForest: '#8c713b', coastalScrub: '#9d8c45' },
    shore: '#b6a47c', water: '#1d5c64', deepWater: '#123943', river: '#2a747c', road: '#c9b382',
    snow: '#e4e0d2', snowFrom: 0.84,
    clear: '#0e3239', sky: '#e0dcd0',
    grainStrength: 0.19, rockStrength: 0.26,
    hazeDeep: '#29343d', hazeEdge: '#657480',
  },
  {
    // bare ground: frost on the low country, snow on the high, a cold blue fill and a very low sun.
    // This is the season that has to look like winter rather than like summer with the colour turned
    // down, so the whole ramp moves, not the saturation.
    name: 'bare ground',
    keyColour: '#ffd7a2', keyStrength: 1.58, elevationDeg: 10, azimuthDeg: -172,
    ambientColour: '#8aa8d6', ambientStrength: 0.46,
    shadowStrength: 0.76, shadowColour: '#6880b0',
    rimStrength: 0.52, rimColour: '#ffe8c4',
    contrast: 1.14, lift: 0.02,
    ground: {
      water: '#1c414c', grassland: '#b3b3a0', plains: '#bdb9a6', downs: '#b6b4a4',
      marsh: '#8b968c', highland: '#cfd0cb', mountain: '#dee0dd', dry: '#c4b9a4',
    },
    canopy: { lightWoodland: '#7d7a68', deepTimber: '#4c5c4c', highlandForest: '#5b6b58', coastalScrub: '#8b8874' },
    shore: '#c3c0b2', water: '#1c414c', deepWater: '#122b34', river: '#8fb0bd', road: '#d3cdbd',
    snow: '#f2f3f0', snowFrom: 0.52,
    clear: '#0c232b', sky: '#e6ecf2',
    grainStrength: 0.13, rockStrength: 0.20,
    hazeDeep: '#252f3a', hazeEdge: '#6a7a8a',
  },
]

export function seasonLook(season: number): SeasonLook {
  return SEASONS[((season % SEASONS.length) + SEASONS.length) % SEASONS.length]
}

// ---- the surface --------------------------------------------------------------------------------

export const SURFACE = {
  /** Quads per tile edge. More than the four the brief started with, because relief needs somewhere
   *  to live and the mesh is generated rather than downloaded. */
  subdivisions: 6,
  /** Fraction of a subdivision cell each interior vertex is nudged by. */
  jitter: 0.2,
  /** Tiles, for blending vertex colour across a terrain boundary. */
  blendRadius: 0.9,
  shoreBand: 0.42,
  /** How far a vertex near the waterline wanders sideways. Art brief section 3 asks the coast to be
   *  irregular rather than a staircase of tile edges; this is that pull. */
  coastWobble: 0.55,

  /** Real elevation, in tiles, so slopes catch the light and valleys sit in shade. The camera looks
   *  straight down, so none of this moves anything on screen; all of it arrives as shading. */
  height: {
    water: -0.4, marsh: 0.05, grassland: 0.16, plains: 0.2, dry: 0.2,
    downs: 0.62, highland: 1.35, mountain: 2.6,
  } as Record<TerrainId, number>,
  /** Broken ground: how much per-vertex noise each terrain carries. Small, because a subdivision is
   *  a sixth of a tile and anything larger reads as crumpled foil rather than as country. The relief
   *  comes from the tile heights and the landform below, not from this. */
  roughness: {
    water: 0.004, marsh: 0.006, grassland: 0.007, plains: 0.007, dry: 0.012,
    downs: 0.022, highland: 0.07, mountain: 0.2,
  } as Record<TerrainId, number>,
  /** Rolling landform under everything, so flat country is not a plane. Amplitude in tiles, scale in
   *  cycles per tile, so a smaller scale is broader country. */
  landform: { amplitude: 0.78, scale: 0.014, detail: 0.2, detailScale: 0.05 },
  /** The lowest the landform may take land, in tiles above the sea, how soft that floor is, and how
   *  much of a vertex must be land, nought to one, before the floor begins to apply. Without it a
   *  low stretch of grassland where the landform dips was drawn under the water. */
  landFloor: { height: 0.05, soft: 0.05, from: 0.6 },
  /** Ploughed ground and roads flatten what they cross. */
  improvedFlatten: 0.4,
  /** How much deeper open water sits than the shallows. Applied through the blended water weight
   *  rather than per tile, so the coast is a beach and not a cliff. */
  waterDeepen: 0.45,

  /** How far the detail textures tile, in repeats per tile. */
  grainRepeat: 4.5,
  rockRepeat: 1.4,
  rippleRepeat: 0.26,
  /** How much the tooth bends the surface normal, so it catches the raking light rather than only
   *  darkening the colour. This is most of what the textures are for. */
  grainBump: 0.65,
  rockBump: 1.35,
  /** Fine noise in the fragment shader, under the textures. In cycles per pixel, so that it is the
   *  same grain at every zoom rather than a pattern the camera can outrun. */
  filmStrength: 0.055,
  filmScale: 0.5,

  /** Country is not one colour. Two fields of noise wander the ground's value and its warmth: a
   *  broad one about ten tiles across, which is a change of soil or a drier reach, and a finer one
   *  about two tiles across, which is where the grass is thinner. Baked into the vertex colour with
   *  the season, so it costs nothing to draw and it changes when the year does. */
  patchScale: 0.085,
  patchValue: 0.26,
  patchWarmth: 0.12,
  moteScale: 0.52,
  moteValue: 0.14,
}

// ---- the baked shadow map -------------------------------------------------------------------------

export const SHADOW = {
  /** Texels per tile on the map that is sampled. Sixteen, because a tree's shadow is about a fifth
   *  of a tile wide and twelve left it three texels across, which the blur then took most of. */
  texelsPerTile: 16,
  /** The ray march runs on a grid this many times coarser, because a ridge's shadow is broad and the
   *  march is the expensive half. The result is lifted back onto the fine grid before the props are
   *  stamped onto it. */
  marchDivisor: 4,
  /** Samples along one ray, and how fast the step between them grows. */
  marchSteps: 26,
  marchGrowth: 1.14,
  /** How far a ray looks toward the sun, in tiles, and how far the longest cast shadow runs. Beyond
   *  this a shadow simply stops. A low sun wants a long reach: at ten degrees a tree a fifth of a
   *  tile high lays a shadow more than a tile long, and cutting it short is what made the shadows
   *  read as smudges under things rather than as shadows lying beside them. */
  reachTiles: 14,
  /** The ground's relief is exaggerated so that a top-down view has something to shade. Taking the
   *  shadow march at full height then throws shadows two tiles long off an ordinary hillside, which
   *  reads as a slab of black rather than as shade. The march uses this fraction of the height. */
  terrainScale: 0.32,
  /** Height difference, in tiles, over which a shadow edge softens. */
  softness: 0.7,
  /** Passes of a three by three blur over the marched ground shadow. Props are stamped after the
   *  blur, not before: a tree's shadow is a few texels across and blurring it away was most of the
   *  reason nothing could be seen on a phone. */
  blurPasses: 2,
  /** Ambient occlusion baked into the vertex colour: how far it looks and how hard it bites. */
  aoRadius: 3,
  aoStrength: 1.8,
  aoFloor: 0.58,
  aoCeiling: 1.08,
  /** A prop's own cast shadow: how wide, relative to the prop, how dark at its foot, and how much
   *  of that is left at the far end of it. One shadow is composed as a whole before it is taken out
   *  of the light, so this is the darkness a lone tree's shadow actually reaches at its foot; before
   *  that the discs of one trail added up and a half here came to black. Different things still
   *  add, so a wood is darker than a tree. */
  contactWidth: 1.45,
  contactDepth: 0.86,
  contactFade: 0.4,
  /** How much a shadow narrows along its length. Zero would be a stripe, one a wedge. */
  contactTaper: 0.3,
}

// ---- props ----------------------------------------------------------------------------------------

export const PROPS = {
  /** Trees per forested tile, before edge thinning. An order of magnitude more than the handful the
   *  first build placed; instancing makes the difference nearly free. */
  trees: { lightWoodland: 26, deepTimber: 44, highlandForest: 30, coastalScrub: 22 } as Record<ForestId, number>,
  /** Canopy radius, low and high, in tiles. */
  canopy: {
    lightWoodland: [0.07, 0.21], deepTimber: [0.08, 0.27],
    highlandForest: [0.06, 0.19], coastalScrub: [0.05, 0.15],
  } as Record<ForestId, [number, number]>,
  /** One tree in this many stands well clear of the rest, which is what stops a wood reading as a
   *  single carpet of one size. */
  emergentEvery: 9,
  emergentScale: 1.45,
  /** Undergrowth under a canopy, and scrub on open ground. Detail zoom only. */
  undergrowth: 14,
  /** Boulders and scattered rock, per tile of each terrain. Open country carries some now: a downs
   *  with nothing on it is a green rectangle, and stone is what says the ground is thin there. */
  rocks: { mountain: 22, highland: 14, downs: 7, dry: 9, marsh: 0, grassland: 1, plains: 2, water: 0 } as Record<TerrainId, number>,
  /** Scrub on open ground, per tile: gorse, thorn, a low bush. The coarse tier, so it is there at
   *  working zoom, which is the default view and the one that was empty. Weighted so that downs is
   *  scrubbier than plains, dry country is sparser and greyer, and a marsh has clumps rather than
   *  bushes. */
  scrub: { grassland: 4, plains: 3, downs: 7, dry: 5, marsh: 4, highland: 3, mountain: 0, water: 0 } as Record<TerrainId, number>,
  scrubSize: {
    grassland: [0.05, 0.12], plains: [0.045, 0.10], downs: [0.05, 0.13],
    dry: [0.04, 0.095], marsh: [0.05, 0.115], highland: [0.04, 0.09],
  } as Record<string, [number, number]>,
  /** Tufts and pebbles on open ground. Detail zoom only, because at working zoom they are noise. */
  tufts: { grassland: 26, plains: 21, downs: 22, dry: 12, marsh: 16, highland: 9, mountain: 3, water: 0 } as Record<TerrainId, number>,
  /** Loose stone and shingle scattered over open ground, in the fine tier. */
  pebbles: { grassland: 3, plains: 5, downs: 9, dry: 14, marsh: 2, highland: 12, mountain: 16, water: 0 } as Record<TerrainId, number>,
  /** Reeds in a marsh. */
  reeds: 24,
  /** Debris along the waterline. */
  shoreDebris: 14,
  /** The most of a tile's ground its own props can be said to cover, for the sake of the colour the
   *  terrain falls back to when a tier is culled. Never all of it: a wood floor is still visible. */
  coverMax: 0.8,
  /** And how high above the ground the props that are not being drawn would have stood, in tiles.
   *  The ground samples the light up there instead, or a wood at overview zoom reads as the dark
   *  floor under the trees while the same wood at detail zoom reads as the lit tops of them. */
  coverLift: 0.24,
  /** What survives on the ring of tiles around a settlement. Its own tile is cleared outright. */
  settlementThinning: 0.3,
  /** How much a prop's colour wanders from its base, in hue and in value. */
  hueJitter: 0.09,
  valueJitter: 0.20,
  /** Sizes for the small scatter, low and high, in tiles. */
  rockSize: { mountain: [0.05, 0.16], highland: [0.04, 0.11], downs: [0.03, 0.07], dry: [0.03, 0.07] } as Record<string, [number, number]>,
  tuftSize: [0.022, 0.055] as [number, number],
  reedSize: [0.03, 0.075] as [number, number],
  debrisSize: [0.02, 0.055] as [number, number],
  /** Zoom, in pixels a tile, at which each tier appears and disappears, hysteretically. The coarse
   *  tier has to be on at working zoom, which is forty-four and the default view, so it turns off
   *  well below that. C.feel.lodCull and lodRestore straddled forty-four, which meant the default
   *  view of the game had no props in it at all. */
  coarseCull: 26,
  coarseRestore: 34,
  fineCull: 52,
  fineRestore: 60,
}

// ---- settlements: whose they are ----------------------------------------------------------------------

export const BUILD = {
  /** The owner's banner, the one place an owner colour stands on a settlement: a pole and a flag
   *  lying in the picture plane in front of the buildings, drawn over them so no roof hides whose the
   *  place is. Where it stands from the middle of the tile, the pole's height and width, the flag's
   *  length and depth, all in tiles; the pole's colour, and how far the flag's dark edge stands out
   *  round it, so a near black charter still reads on dark ground and a bone one on pale. */
  banner: { at: [0.02, 0.62] as [number, number], pole: 0.5, poleWidth: 0.028, flag: [0.26, 0.15] as [number, number], poleColour: '#2e2418', edge: 0.018, edgeColour: '#1c1610' },
  /** The owner's ring: a mark on the ground round the place in owner colour, as a unit has under its
   *  feet, drawn under every building. Its inner and outer radius in tiles, how strong the colour is
   *  and how much of it is there. The Crew's settlements carry it in their own colour and no banner. */
  ring: { inner: 0.52, outer: 0.58, strength: 0.66, opacity: 0.7, lift: 0.04, segments: 56 },
  /** What a settlement is at overview zoom: one mark in owner colour, its footprint and height in
   *  tiles, and the smaller one a settlement of the Crew is. */
  mark: { size: 0.34, height: 0.13, crewSize: 0.26 },
  predecessorRing: '#7d6a48',
}

// ---- the old places ------------------------------------------------------------------------------------

export const FIND = {
  /** How large a find stands against the size its painting was cut to, which is a cabin's. */
  scale: 1.5,
  /** How far toward grey one goes once it has been dealt with. */
  doneGrey: 0.55,
}

// ---- the buildings, painted -------------------------------------------------------------------------

export const SPRITE = {
  /** The one scale, and where it bends. Every painting is cut so its door is a person's height
   *  (scripts/pack-buildings.py), which is what makes a cabin smaller than a hall and a mill larger
   *  than both. On the map a building then stands at this share of that: a cabin at a colonist's
   *  true scale is three and a half tiles across, and a settlement is one tile of gameplay and a
   *  little more than two of place. So the figures on the map stand about three doors tall, as
   *  they do in every game that puts people and towns on one map, and the buildings keep their
   *  scale against one another. DECISIONS.md 264. */
  mapShare: 0.34,
  /** How many buildings stand: this many to begin with, one more at each of these populations, and
   *  never more than the most. Four large buildings are a place; seven small ones were a texture.
   *  The wharf stands apart from these, on the shore. */
  fromCount: 2,
  growAt: [3, 6],
  maxCount: 4,
  /** A place this large lives in a bunkhouse rather than a cabin, while it is still timber. */
  bunkhouseAt: 6,
  /** Another charter's settlement is abstract inside, so its era is read from its people: the middle
   *  era from this many, the late era from this many. */
  rivalEraAt: [8, 15] as [number, number],
  /** Where the buildings stand around the middle of the tile, in tiles: two behind and two in front.
   *  Each kind of building has its place, so nothing moves when something else is built: the
   *  dwelling in front on one side, the palisade in front on the other, and the buildings that say
   *  what the place is for behind, then in whatever place is left. */
  slots: [[-0.52, -0.26], [0.56, -0.16], [-0.56, 0.44], [0.48, 0.52]] as [number, number][],
  dwellingSlot: 3,
  palisadeSlot: 2,
  /** A building whose place is water is given ground instead: the rings round the middle of the
   *  tile it is looked for on, in tiles, how many places on each, and how far clear of the others
   *  it is worth standing. */
  shoreRings: [0.45, 0.75, 1.05, 1.35],
  /** Ground this high over the water, in tiles of height, is dry enough to build on. */
  dryAbove: 0.04,
  shoreSteps: 12,
  shoreClear: 1.0,
  /** How far the wharf stands from the middle of the tile toward the water, in tiles: on the shore,
   *  with its jetty over the water. */
  wharfReach: 0.78,
  /** And how far the other buildings keep from it, in tiles. */
  wharfClear: 0.62,
  /** The Crew's settlements: the hall at the middle, and the places round it their houses, frames
   *  and wall take, in tiles: houses behind it to either side, so the hall is never hidden, the
   *  frames and the wall in front and to the side. A house at each of these populations after the
   *  first, and the third only where no wall stands in its place; frames where a settlement is
   *  this wealthy, whatever it grows. */
  crew: {
    hall: [0.04, 0.18] as [number, number],
    houses: [[-0.6, -0.4], [0.64, -0.3], [-0.72, 0.34]] as [number, number][],
    frames: [0.86, 0.44] as [number, number],
    wall: [-0.8, 0.56] as [number, number],
    houseAt: [8, 11],
    framesAtWealth: 150,
  },
  /** How far a building wanders off its place, in tiles. */
  jitter: 0.08,
  /** A hair off the ground, so a sprite is not fighting the terrain for the same depth. */
  lift: 0.03,
  /** Timber weathers. How far a building's colour wanders in hue and in value. Small: the paintings
   *  carry their own colour, and this only keeps two cabins from being one picture twice. */
  hueJitter: 0.02,
  valueJitter: 0.06,
  /** What a building casts, as the engine's occluder: a share of its drawn height, because the
   *  drawn height has the roof's depth and the ground in front in it, and a share of its drawn
   *  width across. A settlement's buildings stamp as one group, so where their shadows overlap the
   *  ground is no darker than under one of them; see shadow.ts. */
  occluderHeightShare: 0.34,
  occluderWidthShare: 0.24,
  /** How tall a building is for the purpose of finding its own light, in tiles. */
  probeHeight: 0.34,
  /** The paintings are already lit, from the upper left, so the map's light is applied to them as a
   *  colour and a depth rather than as a second lighting pass. This is what full sun does to one: a
   *  little over what was painted, because the paintings are mid brown and at working zoom, against
   *  summer ground, they sat darker than everything round them. */
  exposure: 1.08,
  /** How much of a cast shadow a painting takes. It has its own shade painted in, and at the whole
   *  of a wood's shadow a building was a dark blot beside its neighbour in the sun. */
  shadowShare: 0.5,
}

// ---- the people, drawn ------------------------------------------------------------------------------

/** No unit is ever fully hidden. Where a building's picture covers a unit standing behind it, the
 *  unit's silhouette is drawn faintly through the building in its owner's colour, over the one
 *  sorted layer and without changing its sort: a second pass of the covered unit's own alpha, only
 *  where the building in front is solid too. `shade` darkens the owner's colour so the player's bone
 *  reads on a cream wall; `alpha` is how much of it shows; a drawing counts as solid above `solid`,
 *  so soft edges do not draw. Feel brief section 3. */
export const SILHOUETTE = {
  shade: 0.62,
  alpha: 0.5,
  solid: 0.45,
}

export const UNIT_SPRITE = {
  /** Which drawing a kind of unit is, where the sheet does not already have a piece of that name. A
   *  piece named for the kind wins without any entry here, so a new figure arriving on the sheet is
   *  a manifest change and nothing else; this is for the kinds that borrow another's. Aliases, never
   *  fakes: a borrowed drawing is drawn as it is, at its own size, and the difference is a ring, a
   *  badge or the damage below. See the art debt in DECISIONS.md for what is still owed. */
  pieces: {
    regulars: 'company-regular',
    horse: 'company-regular',
    siegeTrain: 'battery',
    damagedSiegeTrain: 'battery',
    damagedBattery: 'battery',
    raider: 'trader',
    cutter: 'trader',
    companyShip: 'trader',
    // the mounted warden's drawing is named for its file, art/diplomacy/warden-mounted.png
    mountedWarden: 'warden-mounted',
  } as Partial<Record<UnitKind, string>>,
  /** How tall a standing person is on the ground, in tiles. A little over half a tile: forty-odd
   *  device pixels at working zoom, which is where a person has to read as a person and not as a
   *  smudge. Every other piece stands against this by its own height in people, which the sheet's
   *  manifest carries (personPx, how many pixels a person is in that piece), so a piece stored at
   *  a lower resolution still stands at its own size. The table itself, in people, is in
   *  scripts/extract-sprites.py where the pixels are made: person 1, outrider 1.35, hauler 1 and
   *  about 2.4 long, battery 0.6, trader 3 to the masthead, lander 1.8, lighter 1.8 to the masthead. */
  tileHeight: 0.52,
  /** For a sheet cut before manifests carried a person: how many pixels tall a person was. */
  referenceHeight: 144,
  /** What a kind that borrows another's drawing is drawn at, as a share of the drawing's own size.
   *  The smaller hulls borrow the trader's; the Company's horse borrows the regular's at full size
   *  and is told from it by its ring alone. */
  scale: { raider: 0.85, cutter: 0.95 } as Partial<Record<UnitKind, number>>,
  /** What damage does to a drawing: darker, drained toward grey, and knocked a few degrees askew on
   *  the ground. Degrees, turned clockwise seen from above. */
  damaged: { darken: 0.72, desaturate: 0.55, tiltDeg: 7 },
  /** What a drawn unit casts, as the engine's occluder: most of its drawn height, so its shadow lies
   *  about as far as a thing of that height does, and a fifth of its drawn width across, which is
   *  what a wagon or a horse comes to seen from above against a tree. A person at a true shoulder's
   *  width is two texels of the shadow map and invisible beside a boulder that puts the same
   *  darkness into a quarter of the distance, so there is a floor on the width. A hull on the water
   *  casts no tall shadow: it lies in the water, so its height is this instead. */
  shadow: { heightShare: 0.85, widthShare: 0.2, minRadius: 0.14, hullHeight: 0.14 },
  /** A hair off the ground, so a figure is not fighting the terrain for the same depth. */
  lift: 0.03,
  /** What full sun does to the drawing. It is drawn flat and pale, so it can take the light a
   *  little harder than the buildings, which arrived already lit. */
  exposure: 0.94,
  /** How much brighter the figure's sunward side is than its far side. A standing form catches
   *  the low sun on one flank; this is that, on a drawing that has no flanks of its own. */
  sunSide: 0.3,
  /** The owner's mark: a ring on the ground under the feet, in charter colour. The drawing is cream
   *  and tan and a tint would ruin it, and at this size a ring reads better than a coloured coat. */
  /** The owner's mark under the feet. Dark rather than pale, and only mostly opaque: in bone at full
   *  strength it was brighter than the figure it belongs to and read as a selection highlight rather
   *  than as a mark on the ground. Enough segments that it is a circle and not a polygon. */
  ring: { inner: 0.088, outer: 0.125, lift: 0.12, opacity: 0.85, strength: 0.66, segments: 40 },
  /** Below overview zoom a figure is a mark, the same disc the unit was before it was drawn,
   *  a little larger so it still reads at sixteen pixels a tile. */
  markerScale: 1.35,
  /** Quality, as chevrons beside the ring: none raw, one hardened, two sworn. The arm is the half
   *  width of the chevron and how far down its arms reach, in tiles; it stands this far right of the
   *  ring and this far below the ring's centre, and a second stands this far above the first. */
  chevron: { arm: 0.045, thickness: 0.016, gap: 0.03, drop: 0.02, stack: 0.07 },
}

// ---- units ------------------------------------------------------------------------------------------

export const UNITS = {
  lift: 0.05,
  /** How far apart units on one tile stand, in tiles. Wider than it was, because a drawn figure is
   *  a fifth of a tile across and has a ring under it a third across, and at the old spacing three
   *  people on a tile stood in each other's rings. */
  stackSpacing: 0.32,
  /** How far units on a settlement's own tile shift, so they are not standing among its buildings. */
  settlementNudge: [0.14, 0.2] as [number, number],
  /** And how far from the middle of its tile a unit may end up, whatever the fan and the nudge come
   *  to. A unit's drawn position is also the position a tap is measured against, so a unit that
   *  wanders out of its own tile is a unit you cannot tap where it lives and can tap where it does
   *  not. Under a half, so it stays inside. */
  stackReach: 0.4,
  shadowColour: '#161208',
  shadowOpacity: 0.5,
  shadowOffset: 0.07,
}

// ---- the water scene: the arrival, and the Company's landers -----------------------------------------

export const ARRIVAL = {
  /** The beaching: how long the lander takes to run onto the shore and fade as the settlement's
   *  first buildings and the boat appear, in milliseconds; where in that it stops moving; where the
   *  lander begins and ends its fade; and where the settlement and the boat begin and end theirs. */
  beach: { ms: 1600, moveUntil: 0.55, fadeFrom: 0.4, fadeTo: 0.85, appearFrom: 0.35, appearTo: 0.9 },
  /** How far a hull drifts on the water as it rides, in tiles. Small: a thing you notice has moved
   *  when you look again, not a thing that moves while you look. */
  bob: 0.012,
  /** The wake: how long and wide behind the boat, in tiles, and its colour. */
  wake: { length: 0.9, width: 0.16, colour: '#d9e6e3', opacity: 0.55 },
  /** The steam: how many puffs, how long one lives in seconds, how far it rises and drifts in tiles
   *  (up the screen and to the right, off the wind), how large it starts and ends, and its colour. */
  plume: { count: 7, life: 3.2, rise: 0.75, drift: 0.55, sizeFrom: 0.1, sizeTo: 0.36, colour: '#f2ece0', opacity: 0.72, stacks: [0.34, 0.9] as [number, number] },
  /** How long the steam rises on a turn it is shown, in seconds from the turn's first picture of it,
   *  and how long it then takes to thin to nothing. The frame loop runs only while it does: steam
   *  that never stopped would keep the loop going under a unit sitting chosen. */
  steamSeconds: 14,
  steamFadeSeconds: 2.5,
  /** Where a wave's lander splashes down: offshore of the middle of the coast it might still land
   *  on, this far out, so that it tells you no more than the heading does. Waves after the first
   *  stand a little apart so they are not drawn on top of one another. */
  waveOffshore: 4,
  waveSpacing: 1.4,
  /** A splashdown steams for this many turns after it comes down. */
  waveSteamTurns: 1,
}

// ---- unexplored ground --------------------------------------------------------------------------------

/** The fog, art direction brief section 10a: one mask from a per tile visibility texture, no cloud
 *  layers, and a haze that is the sea's own colour rather than black. */
export const FOG = {
  /** How far into the unknown the haze goes from its edge colour to its deep one, in tiles. */
  depthTiles: 4,
  /** The mask is sampled four times this far apart, in tiles, which softens it across tile edges
   *  about as far as the terrain blends its own colours (SURFACE.blendRadius). */
  tapOffset: 0.5,
  /** How soft the frontier is, as a band either side of the blended mask's half way point. */
  edgeSoft: 0.28,
  /** The frontier wanders off the tile edge by this much, in tiles, at this scale in cycles per
   *  tile, so land fades into the haze rather than stopping at a grid line. */
  edgeWander: 0.5,
  edgeScale: 0.9,
  /** The haze's weather: a slow drift of value across it. How strong, how large in cycles per tile,
   *  and how fast against the cloud clock, which only runs while frames are drawn. */
  driftStrength: 0.18,
  driftScale: 0.3,
  driftSpeed: 1.5,
  /** Remembered ground out of sight: how far toward grey, and how much of its value it keeps. */
  rememberedGrey: 0.38,
  rememberedDim: 0.8,
  /** Beyond the map's edge nothing is known; the known fades out over this many tiles. */
  edgeFade: 1.5,
}

/** The selected unit, feel brief section 3: a ring in its owner's colour on the ground under it,
 *  on a dark halo, and an outline round its picture, bright inside and dark outside, so it reads on
 *  grass, sand, water and fog alike. Static: nothing here moves, so a unit sitting selected costs no
 *  frames. The ring's radius is this share of the picture's width, held between these, and this
 *  wide, with the halo this much wider either side, in tiles. The outline's bands are in pixels on
 *  the screen, so they read the same at every zoom. */
export const SELECTION = {
  ringShare: 0.42,
  ringMin: 0.26,
  ringMax: 0.75,
  ringWidth: 0.055,
  haloWidth: 0.03,
  halo: '#141518',
  haloAlpha: 0.75,
  outlinePx: 2.5,
  outlineHaloPx: 4.5,
  outlineHaloAlpha: 0.8,
  /** The ring's radius is never less than this on the screen, in pixels, so a unit drawn as a mark at
   *  a far zoom is still plainly the chosen one. */
  ringMinPx: 13,
}

/** A tap on the pictures, feel brief section 3: below this much cover, nought to one, a point of a
 *  picture is clear and the tap goes through it to what is behind; and a unit with no picture, or
 *  one drawn as a mark, answers across this box about where it stands, in tiles. */
export const TAP = {
  solid: 0.25,
  markBox: [-0.25, -0.25, 0.25, 0.25] as [number, number, number, number],
}

/** A move drawn on the map: a unit's picture travels the tiles it went through while the fog lifts
 *  ahead of it, and the camera follows. How long a tile takes, in milliseconds, at the move's even
 *  pace (it eases in over the first tile and out over the last); how hard the camera pulls toward
 *  the unit each sixtieth of a second, nought to one; and how far ahead of the unit it looks, in tiles, so the
 *  ground being revealed is on the screen rather than behind the unit. */
export const MOVE = {
  tileMs: 150,
  easeTiles: 0.8,
  follow: 0.16,
  lookAhead: 1.6,
}

/** The coast a wave at sea might still come ashore on, painted while it is at sea, military brief
 *  section 10: in the loss colour, faint while the whole coast is possible and stronger as the
 *  approach narrows it to a stretch. */
export const WAVE_COAST = {
  colour: '#d8553e',
  alphaFrom: 0.14,
  alphaTo: 0.42,
}

/** The settlement screen's ring, settlement screen brief section 2, version 3: the nine tiles drawn by
 *  this renderer rather than painted as swatches. `margin` is how far past the nine tiles the picture
 *  runs, in tiles; across it the picture fades from nothing at its outer edge to whole at the nine
 *  tiles' boundary, so the place does not look cut out with scissors and every working tile is drawn
 *  whole. `dprCap` is the most device pixels a CSS pixel is drawn at, whatever the screen: the
 *  picture is drawn rarely and looked at for a long time, but a phone at three would be nine times
 *  the pixels of one. `samples` smooths the edges of the pictures standing on it, the way the
 *  canvas's own antialiasing smooths the map's. */
export const RING_PICTURE = {
  margin: 0.25,
  dprCap: 2,
  samples: 4,
}

/** The map's grid colour: the light lines round a chosen tile, and the hairlines over the ring. */
export const GRID = {
  colour: '#fff7d9',
}

/** The founding preview on the map: the nine tiles a settlement would work, in bone where it may be
 *  founded and in the loss colour where it may not, the centre stronger than the ring. */
export const FOUND_PREVIEW = {
  legal: '#f5eed1',
  illegal: '#d8553e',
  /** Legal, but with no forest seen round it: a settlement there could build nothing (decision 205). */
  poor: '#f0a531',
  centre: 0.62,
  ring: 0.3,
}

/** The ground marked for a colonist sent out to found, while they are chosen: the best place's nine
 *  tiles in the interface's accent, which is what it uses for the thing to do next, its centre
 *  strongest, and the next places' centres a little fainter. Bone read as fog on unseen ground
 *  (DECISIONS.md 195). */
export const SITE_MARKS = {
  colour: '#ff9a3c',
  best: 0.6,
  bestRing: 0.26,
  other: 0.42,
}

// ---- cloud shadow ------------------------------------------------------------------------------------

export const CLOUD = {
  scale: 0.055,
  speed: 0.012,
  strength: 0.11,
  /** How much cooler the ground goes under a cloud, on top of simply going darker. */
  coolness: 0.35,
}

// ---- how the light is applied ---------------------------------------------------------------------

export const LIGHT = {
  /** The sky fill is stronger on an upward face than on a vertical one. */
  skyUpBias: 0.45,
  /** Bounce from the ground back up onto whatever stands on it, very slightly warm. */
  bounceColour: '#6b5a3c',
  bounceStrength: 0.12,
  /** The exponent on the diffuse term. Below one it opens the shadow side. */
  diffuseGamma: 0.85,
  /** How much key still reaches a face turned away from the sun. Without a little of this, every
   *  facet not pointing at the sun falls to the fill alone and the map goes to mud. */
  wrap: 0.26,
  /** Rim falls off with this power across the sun-facing edge. */
  rimPower: 2.6,
  /** Specular streak on water, toward the sun. */
  waterSpecStrength: 0.2,
  waterSpecPower: 40,
  /** How hard the ripple bends the water's normal. */
  waterRipple: 1.0,
  /** How much of the sky the water carries. */
  waterSkyMix: 0.26,
  /** Water holds a cast shadow much less than ground does: at full strength a headland lays a slab
   *  of black across the sea beside it. */
  waterShadow: 0.45,
  /** A prop samples the shadow map toward the sun, so it does not stand in the shadow it is itself
   *  casting. The offset a point at height y needs is y over the tangent of the sun's elevation,
   *  which at ten degrees is nearly six tiles, so it is capped: past this the prop starts reading
   *  the light of somewhere else entirely. */
  propShadowLift: 0.9,
  propShadowLiftMax: 3.2,
  /** And the offset is taken from how tall the prop is, not from how high the ground it stands on
   *  is. The shader only has the world height, so it is capped at about the tallest prop: without
   *  this a boulder on a mountain reads the light of somewhere three tiles away and a tuft on a
   *  marsh reads its own. */
  propShadowHeightMax: 0.55,
}

/** The sun as a unit vector, for a season. */
export function sunVector(look: SeasonLook): RGB {
  const e = (look.elevationDeg * Math.PI) / 180
  const a = (look.azimuthDeg * Math.PI) / 180
  return [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]
}
