// Pictures standing on the map: one instanced layer for everything that is drawn rather than built.
//
// Every settlement is painted (sprites.ts) and so are the people (units.ts). They share
// this layer rather than each having one, for a reason that is not only tidiness: they overlap each
// other. A person walks in front of a barn and behind a longhouse, and a picture has no depth to sort
// against, so the only sort that works is the painter's, back to front down the screen, and that
// sort has to run across every picture on the map at once. One instanced mesh, every billboard in
// it, ordered by world z, drawn in index order.
//
// The camera looks straight down and never turns, so a screen aligned billboard is a quad lying in
// the ground plane. No orientation per frame, no rotation to follow.
//
// Two sheets can be drawn from in the same call: a per instance attribute says which, and both are
// sampled so that the mip level is taken outside any branch. A third sheet is a third sampler and a
// wider attribute, and nothing else.
//
// What the light does to a picture is per instance too. A sheet drawn with its own light in it (the
// buildings) wants the map's light applied as a colour and a depth only, so it keeps its own values
// in the open. A sheet drawn flat (the people) can also take a side: brighter toward the sun,
// darker away from it, as a rough standing form would. Both sample the shadow map toward the sun by
// their own height, so they do not stand in the shadow they are themselves casting.
//
// Every number and colour comes from src/render/look.ts.

import * as THREE from 'three'
import { LIGHT_GLSL, type LightUniforms } from './shading'
import { LIGHT, CLOUD, SILHOUETTE } from './look'

// ---- sheets and their manifests -----------------------------------------------------------------

/** Where one drawing sits in its sheet, in pixels from the top left, and where it meets the ground. */
export interface AtlasPiece {
  x: number
  y: number
  w: number
  h: number
  anchorX: number
  anchorY: number
  /** Which way a profile is drawn looking; absent for a drawing seen from the front. */
  facing?: 'left' | 'right' | 'front'
  /** The row a hull sits in the water on, from the top of the piece, where the piece is a hull. */
  waterline?: number
  /** How many pixels a standing person is in this piece, so that a piece stored at a lower
   *  resolution still stands at its own height on the ground. Absent on a sheet cut before this. */
  personPx?: number
}

/** A sheet as the artist ships it: the image, its size, and the pieces on it by name. Adding a
 *  piece is a change to this and to nothing else. */
export interface AtlasManifest {
  texture: string
  size: [number, number]
  pieces: Record<string, AtlasPiece>
}

/** A manifest as the artist ships it, checked rather than trusted: the sheets are a drop point, and
 *  a malformed one should say so at load rather than draw nothing and say nothing. */
export function manifestFrom(json: unknown, name: string): AtlasManifest {
  const o = json as { texture?: unknown; size?: unknown; pieces?: unknown } | null
  if (!o || typeof o.texture !== 'string' || !Array.isArray(o.size) || o.size.length !== 2 || !o.pieces || typeof o.pieces !== 'object') {
    throw new Error(`${name} is not a sprite sheet manifest`)
  }
  const pieces: Record<string, AtlasPiece> = {}
  for (const [key, raw] of Object.entries(o.pieces as Record<string, unknown>)) {
    const p = raw as Record<string, unknown>
    for (const f of ['x', 'y', 'w', 'h', 'anchorX', 'anchorY']) {
      if (typeof p[f] !== 'number') throw new Error(`${name}: piece ${key} has no ${f}`)
    }
    const piece: AtlasPiece = { x: p.x as number, y: p.y as number, w: p.w as number, h: p.h as number, anchorX: p.anchorX as number, anchorY: p.anchorY as number }
    if (p.facing === 'left' || p.facing === 'right' || p.facing === 'front') piece.facing = p.facing
    if (typeof p.waterline === 'number') piece.waterline = p.waterline
    if (typeof p.personPx === 'number' && p.personPx > 0) piece.personPx = p.personPx
    pieces[key] = piece
  }
  return { texture: o.texture, size: [o.size[0] as number, o.size[1] as number], pieces }
}

const sheets = new Map<string, THREE.IUniform>()

/** A sheet, as a shared uniform holding a clear stand-in until it arrives. Nothing waits on it: the
 *  layout is known from the manifest, so the geometry is right from the first frame and the picture
 *  appears when it lands. Loaded once per page for the life of the page, and after the first frame,
 *  like the audio and the save, per main.ts: a sheet fetched and decoded during the boot is
 *  competition for the frame that has to arrive in about a second. */
export function spriteSheet(manifest: AtlasManifest, onArrive?: () => void): THREE.IUniform {
  const url = `textures/${manifest.texture}`
  const had = sheets.get(url)
  if (had) return had
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  blank.needsUpdate = true
  const uniform: THREE.IUniform = { value: blank }
  sheets.set(url, uniform)
  const start = () => new THREE.TextureLoader().load(
    url,
    (tex) => {
      // no colour space conversion: every other shader on the map writes its colours straight out
      // in display space, and a sheet decoded to linear here comes out of the far end nearly black
      tex.colorSpace = THREE.NoColorSpace
      tex.wrapS = THREE.ClampToEdgeWrapping
      tex.wrapT = THREE.ClampToEdgeWrapping
      tex.magFilter = THREE.LinearFilter
      tex.minFilter = THREE.LinearMipmapLinearFilter
      tex.generateMipmaps = true
      tex.anisotropy = 4
      tex.needsUpdate = true
      uniform.value = tex
      if (onArrive) onArrive()
    },
    undefined,
    () => { /* a sheet that will not load costs its pictures and nothing else */ },
  )
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(start))
  else start()
  return uniform
}

// ---- a picture standing somewhere ---------------------------------------------------------------

export interface Billboard {
  /** Which sheet, as an index into the list handed to buildBillboards, and which drawing on it. */
  sheet: number
  piece: AtlasPiece
  /** Where it meets the ground, in tiles, and the ground's height there. */
  x: number
  z: number
  y: number
  /** How large it stands on the ground, in tiles. */
  width: number
  height: number
  /** A hair off the ground, so it is not fighting the terrain for the same depth. */
  lift: number
  /** A tint of one is the drawing as it was drawn. */
  tint: THREE.Color
  /** What full sun does to it, as a multiplier on the drawing. */
  exposure: number
  /** How much brighter its sunward side is than its far side. Zero for a sheet already lit. */
  sunSide: number
  /** How tall it is for the purpose of finding its own light, in tiles. */
  probeHeight: number
  /** Drawn the other way round: a profile drawn facing left that is going right. The flip is in the
   *  picture only; the light still comes from the side of the map it comes from. */
  flip: boolean
  /** How far toward grey the drawing goes, nought to one. A damaged piece loses its colour. */
  desaturate: number
  /** Turned on the ground about its anchor by this many radians: a damaged piece is knocked askew. */
  tilt: number
  /** Where the water is, as a share of the quad from its bottom, nought for none: below this the
   *  drawing fades out, so a hull sits in the water rather than on it. */
  cut: number
  /** How far the picture drifts on the water as the clock runs, in tiles. Nought for a thing on land. */
  bob: number
  /** How much of it is there, nought to one. One unless something is appearing or going: the
   *  settlement the lander founds comes up out of nothing while the lander itself fades on the shore. */
  fade?: number
  /** How much of a cast shadow it takes, nought to one; one where it is not given. A painting comes
   *  with its own shade in it, and one stood wholly in a wood's shadow went to a dark blot beside a
   *  neighbour in the sun, so the buildings take a share of it (SPRITE.shadowShare). */
  shade?: number
  /** Drawn through the fog rather than in it: the recall fleet's landers, whose approach is always
   *  visible, military brief section 9. Everything else is in the fog with the ground under it. */
  clear?: boolean
  /** What on the map this picture belongs to, so the scene can find its instances again after the
   *  sort and fade them without rebuilding. */
  tag?: BillboardTag
  /** Whose it is, for a unit: the colour its silhouette shows through a building in. */
  owner?: THREE.Color
}

export interface BillboardTag { kind: 'settlement' | 'unit'; id: number }

/** A unit quad lying in the ground plane, with v running up the screen so the top of a drawing is
 *  the far side of it. */
export function quadGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0], 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 1, 1], 2))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

const BILLBOARD_VS = /* glsl */ `
attribute vec4 aRect;
attribute vec3 aFoot;
attribute vec4 aStyle;
attribute vec4 aExtra;
attribute vec2 aFade;
attribute float aShade;
uniform float uTime;
varying float vShade;
varying vec2 vUv;
varying vec2 vLocal;
varying vec3 vFoot;
varying vec3 vTint;
varying vec4 vStyle;
varying vec4 vExtra;
varying vec2 vFade;
void main() {
  vFade = aFade;
  vShade = aShade;
  // a flipped picture reads its sheet from right to left; the quad itself is not turned, so the
  // side the light falls on stays the side the light comes from
  float u = mix(uv.x, 1.0 - uv.x, aExtra.x);
  vUv = vec2(aRect.x + u * aRect.z, aRect.y + uv.y * aRect.w);
  vLocal = uv;
  vFoot = aFoot;
  vStyle = aStyle;
  vExtra = aExtra;
  vTint = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #endif
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  // a thing on the water rides it: a slow drift about where it sits, its own phase from where it is
  float ph = aFoot.x * 3.1 + aFoot.z * 1.7;
  world.xz += vec2(cos(uTime * 0.9 + ph), sin(uTime * 1.3 + ph)) * aExtra.w;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const BILLBOARD_FS = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
uniform sampler2D uSheet0;
uniform sampler2D uSheet1;
varying vec2 vUv;
varying vec2 vLocal;
varying vec3 vFoot;
varying vec3 vTint;
varying vec4 vStyle;
varying vec4 vExtra;
varying vec2 vFade;
varying float vShade;

void main() {
  // both sheets are sampled, so the mip level is chosen outside any branch
  vec4 t0 = texture2D(uSheet0, vUv);
  vec4 t1 = texture2D(uSheet1, vUv);
  vec4 texel = mix(t0, t1, step(0.5, vStyle.w));
  // below the waterline the hull is in the water, and goes: a short fade rather than a cut, so the
  // bow and the stern go under the way a hull does
  texel.a *= smoothstep(vExtra.z - 0.07, vExtra.z, vLocal.y);
  // a picture appearing or going is simply less there. Past one it is a building going up
  // (decision 342): whole, as far up from the ground as the part past one says, and nothing above that
  float up = vFade.x - 1.0;
  float top = mix(-0.06, 1.06, clamp(up, 0.0, 1.0));
  texel.a *= min(vFade.x, 1.0) * mix(1.0, 1.0 - smoothstep(top - 0.05, top + 0.05, vLocal.y), step(0.0005, up));
  if (texel.a < 0.03) discard;
  // the light at the foot, not per fragment: a picture is not a surface, and one shadow across the
  // whole of it is what a thing in shade looks like. The sample is taken toward the sun by the
  // picture's own height over the tangent of the sun, or it stands in the shadow it is itself casting
  vec3 probe = vFoot + uSunHoriz * (vStyle.z * uSunLift);
  float sh = 1.0 - (1.0 - sunReach(probe)) * uShadowStrength * vShade;
  sh *= 1.0 - cloudShadow(vFoot) * ${CLOUD.strength.toFixed(3)};
  float diff = pow(max(0.0, uSunDir.y * (1.0 - ${LIGHT.wrap.toFixed(3)}) + ${LIGHT.wrap.toFixed(3)}), ${LIGHT.diffuseGamma.toFixed(2)});
  vec3 key = uKeyColour * uKeyStrength * diff;
  // a standing form is brighter on the side the sun is on. uSunHoriz points toward the sun, and the
  // camera puts world x to the right of the screen, so a fragment on the same side of the drawing's
  // middle as the sun's x is the lit one and the other is the shaded one.
  //
  // The side moves the key and leaves the fill, which is what shade() does with a normal. Scaling
  // the finished colour instead would be a grey multiply: the shaded half of the figure would keep
  // exactly the hue of its lit half while every other surface on the map turns cool going into
  // shadow, and side by side with a timber wall that is what gives a drawing away
  float side = (vLocal.x - 0.5) * 2.0 * uSunHoriz.x * vStyle.y;
  vec3 lit = key * sh * (1.0 + side) + mix(uShadowColour, uAmbientColour, sh) * uAmbientStrength;
  // normalised on what full sun comes to, so the drawing keeps its own values in the open and only
  // loses them where the map says the light has gone
  vec3 full = key + uAmbientColour * uAmbientStrength;
  float norm = max(0.001, dot(full, vec3(0.2126, 0.7152, 0.0722)));
  // a damaged piece drains toward grey before the light is applied, so it still takes the light
  vec3 drawn = mix(texel.rgb, vec3(dot(texel.rgb, vec3(0.2126, 0.7152, 0.0722))), vExtra.y);
  vec3 c = drawn * vTint * (lit / norm) * vStyle.x;
  // a picture in fog is in the fog with the ground it stands on, read at its foot, unless it is one
  // of the few things drawn through the fog
  vec3 col = finish(c, vFoot);
  gl_FragColor = vec4(mix(fogged(col, vFoot), col, vFade.y), texel.a);
}
`

/** Where a picture lies on the ground, as offsets in tiles from its foot: its left, top, right and
 *  bottom edges, the top being the far side, up the screen. The same arithmetic that places its
 *  quad, so a tap and the drawing agree. A hull below its waterline is faded into the water and does
 *  not count. */
export function pictureBox(b: Billboard): [number, number, number, number] {
  const pc = b.piece
  const anchorX = b.flip ? pc.w - pc.anchorX : pc.anchorX
  const ax = (anchorX / pc.w) * b.width
  const az = (pc.anchorY / pc.h) * b.height
  const below = b.cut > 0 ? 0 : b.height - az
  return [-ax, -az, b.width - ax, below]
}

/** Each sheet's alpha, read once from its image the first time a tap needs it. Null for a sheet
 *  that has not arrived yet or cannot be read. */
const alphaMasks = new WeakMap<object, { w: number; h: number; data: Uint8Array } | null>()
function alphaMask(tex: THREE.Texture | null | undefined): { w: number; h: number; data: Uint8Array } | null {
  const img = tex?.image as unknown
  const drawable = (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) || (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap)
  if (!tex || !drawable || typeof document === 'undefined') return null
  if (alphaMasks.has(tex)) return alphaMasks.get(tex)!
  let mask: { w: number; h: number; data: Uint8Array } | null = null
  try {
    const im = img as HTMLImageElement | ImageBitmap
    const w = im.width, h = im.height
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(im, 0, 0)
    const rgba = g.getImageData(0, 0, w, h).data
    const data = new Uint8Array(w * h)
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3]
    mask = { w, h, data }
  } catch { mask = null }
  alphaMasks.set(tex, mask)
  return mask
}

/** How much of a picture is drawn at a point on the ground, nought where it is clear to one where it
 *  is solid, with its foot at (fx, fz): what a tap on that point lands on. Null while the sheet
 *  cannot be read, when only the picture's rectangle can be told. A hull below its waterline is
 *  water. */
export function pictureCover(b: Billboard, sheet: THREE.IUniform, sheetSize: [number, number], fx: number, fz: number, wx: number, wz: number): number | null {
  const mask = alphaMask(sheet.value as THREE.Texture)
  if (!mask) return null
  const pc = b.piece
  const box = pictureBox(b)
  const u = (wx - (fx + box[0])) / b.width
  const v = (wz - (fz + box[1])) / b.height
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0
  if (b.cut > 0 && wz > fz) return 0
  // the sheet's image may be stored smaller or larger than the size its pieces are measured in
  const sx = mask.w / sheetSize[0], sy = mask.h / sheetSize[1]
  const ix = Math.floor((pc.x + (b.flip ? 1 - u : u) * pc.w) * sx)
  const iy = Math.floor((pc.y + v * pc.h) * sy)
  if (ix < 0 || iy < 0 || ix >= mask.w || iy >= mask.h) return 0
  return mask.data[iy * mask.w + ix] / 255
}

/** Where a picture's quad lies: its anchor at the foot, scaled to its size on the ground, and turned
 *  about the anchor when the piece is knocked askew. Written into `m` and returned. */
const PLACE = { p: new THREE.Vector3(), q: new THREE.Quaternion(), sc: new THREE.Vector3(), turn: new THREE.Matrix4(), back: new THREE.Matrix4(), up: new THREE.Vector3(0, 1, 0) }
function placement(b: Billboard, m: THREE.Matrix4): THREE.Matrix4 {
  const pc = b.piece
  const { p, q, sc, turn, back, up } = PLACE
  // a flipped picture's anchor is as far from its right edge as it was from its left
  const anchorX = b.flip ? pc.w - pc.anchorX : pc.anchorX
  const ax = (anchorX / pc.w) * b.width
  const az = (pc.anchorY / pc.h) * b.height
  if (b.tilt) {
    // turned on the ground about the anchor: the quad's corner is moved so the anchor is at the
    // origin, the turn is made there, and the whole thing is set down at the foot
    p.set(b.x, b.y + b.lift, b.z)
    q.setFromAxisAngle(up, b.tilt)
    sc.set(1, 1, 1)
    m.compose(p, q, sc)
    back.makeTranslation(-ax, 0, -az)
    turn.makeScale(b.width, 1, b.height)
    m.multiply(back).multiply(turn)
  } else {
    p.set(b.x - ax, b.y + b.lift, b.z - az)
    q.identity()
    sc.set(b.width, 1, b.height)
    m.compose(p, q, sc)
  }
  return m
}

/** Everything drawn rather than built, in one mesh, back to front. Two sheets at most, by index. */
export function buildBillboards(list: Billboard[], light: LightUniforms, sheets: THREE.IUniform[], sizes: [number, number][]): THREE.InstancedMesh | null {
  if (!list.length) return null
  // the sort that makes overlap work: down the screen is world z, and instances draw in index order
  const sorted = list.slice().sort((a, b) => a.z - b.z)
  const geo = quadGeometry()
  const rect = new Float32Array(sorted.length * 4)
  const foot = new Float32Array(sorted.length * 3)
  const style = new Float32Array(sorted.length * 4)
  const extra = new Float32Array(sorted.length * 4)
  const fade = new Float32Array(sorted.length * 2)
  const shade = new Float32Array(sorted.length)
  const blank = sheets[0]
  const material = new THREE.ShaderMaterial({
    vertexShader: BILLBOARD_VS,
    fragmentShader: BILLBOARD_FS,
    uniforms: { ...light, uSheet0: sheets[0] ?? blank, uSheet1: sheets[1] ?? sheets[0] ?? blank },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.InstancedMesh(geo, material, sorted.length)
  mesh.frustumCulled = false
  // over the ground and everything standing on it, and under the selection rings, which are pushed
  // after it. A billboard cannot be depth sorted against a form: it has no depth
  mesh.renderOrder = -1
  const m = new THREE.Matrix4()
  sorted.forEach((b, i) => {
    const pc = b.piece
    const size = sizes[b.sheet] ?? sizes[0]
    mesh.setMatrixAt(i, placement(b, m))
    mesh.setColorAt(i, b.tint)
    // the sheet's origin is its top left and a texture's is its bottom left
    rect[i * 4] = pc.x / size[0]
    rect[i * 4 + 1] = 1 - (pc.y + pc.h) / size[1]
    rect[i * 4 + 2] = pc.w / size[0]
    rect[i * 4 + 3] = pc.h / size[1]
    foot[i * 3] = b.x
    foot[i * 3 + 1] = b.y
    foot[i * 3 + 2] = b.z
    style[i * 4] = b.exposure
    style[i * 4 + 1] = b.sunSide
    style[i * 4 + 2] = b.probeHeight
    style[i * 4 + 3] = b.sheet
    extra[i * 4] = b.flip ? 1 : 0
    extra[i * 4 + 1] = b.desaturate
    extra[i * 4 + 2] = b.cut
    extra[i * 4 + 3] = b.bob
    fade[i * 2] = b.fade ?? 1
    fade[i * 2 + 1] = b.clear ? 1 : 0
    shade[i] = b.shade ?? 1
  })
  geo.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 1))
  geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4))
  geo.setAttribute('aFoot', new THREE.InstancedBufferAttribute(foot, 3))
  geo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(style, 4))
  geo.setAttribute('aExtra', new THREE.InstancedBufferAttribute(extra, 4))
  geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(fade, 2))
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  // what each instance belongs to, in the sorted order, so a fade can find it again
  mesh.userData.tags = sorted.map(b => b.tag ?? null)
  // and the pictures themselves, in that order, so one can be found by where it stands (decision 342)
  mesh.userData.bills = sorted
  return mesh
}

const SILHOUETTE_VS = /* glsl */ `
attribute vec4 aRect;
attribute vec3 aFoot;
attribute vec4 aExtra;
attribute vec2 aFade;
attribute vec4 aCover;
attribute vec4 aCoverRect;
attribute vec2 aCoverStyle;
uniform float uTime;
varying vec2 vUv;
varying vec2 vLocal;
varying vec2 vWorld;
varying vec4 vExtra;
varying vec2 vFade;
varying vec4 vCover;
varying vec4 vCoverRect;
varying vec2 vCoverStyle;
varying vec3 vTint;
void main() {
  vFade = aFade;
  float u = mix(uv.x, 1.0 - uv.x, aExtra.x);
  vUv = vec2(aRect.x + u * aRect.z, aRect.y + uv.y * aRect.w);
  vLocal = uv;
  vExtra = aExtra;
  vCover = aCover;
  vCoverRect = aCoverRect;
  vCoverStyle = aCoverStyle;
  vTint = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #endif
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  // the same drift the picture itself has on the water
  float ph = aFoot.x * 3.1 + aFoot.z * 1.7;
  world.xz += vec2(cos(uTime * 0.9 + ph), sin(uTime * 1.3 + ph)) * aExtra.w;
  vWorld = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const SILHOUETTE_FS = /* glsl */ `
precision highp float;
uniform sampler2D uSheet0;
uniform sampler2D uSheet1;
varying vec2 vUv;
varying vec2 vLocal;
varying vec2 vWorld;
varying vec4 vExtra;
varying vec2 vFade;
varying vec4 vCover;
varying vec4 vCoverRect;
varying vec2 vCoverStyle;
varying vec3 vTint;
void main() {
  // the unit's own drawing, where it is solid
  vec4 t0 = texture2D(uSheet0, vUv);
  vec4 t1 = texture2D(uSheet1, vUv);
  float a = mix(t0.a, t1.a, step(0.5, vCoverStyle.y));
  a *= smoothstep(vExtra.z - 0.07, vExtra.z, vLocal.y) * vFade.x;
  if (a < ${SILHOUETTE.solid.toFixed(3)}) discard;
  // the building in front, where its drawing is solid at this point on the ground
  vec2 c = (vWorld - vCover.xy) / vCover.zw;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0) discard;
  float cu = mix(c.x, 1.0 - c.x, vCoverStyle.x);
  vec2 cuv = vec2(vCoverRect.x + cu * vCoverRect.z, vCoverRect.y + (1.0 - c.y) * vCoverRect.w);
  // the buildings are all on the first sheet
  float ba = texture2D(uSheet0, cuv).a;
  if (ba < ${SILHOUETTE.solid.toFixed(3)}) discard;
  gl_FragColor = vec4(vTint * ${SILHOUETTE.shade.toFixed(3)}, ${SILHOUETTE.alpha.toFixed(3)});
}
`

/** The silhouettes: for every unit with an owner whose picture a building's picture in front of it
 *  covers, one quad placed exactly as the unit's own, drawn in the owner's colour only where both
 *  drawings are solid. The buildings come from their own sheet, index 0; the units from theirs.
 *  Drawn just after the sorted layer, so the sort itself is untouched. Null when nothing is covered. */
export function buildSilhouettes(units: Billboard[], buildings: Billboard[], light: LightUniforms, sheets: THREE.IUniform[], sizes: [number, number][]): THREE.InstancedMesh | null {
  const pairs: { u: Billboard; b: Billboard }[] = []
  const boxes = buildings.map(b => { const [l, t, r, d] = pictureBox(b); return { b, l: b.x + l, t: b.z + t, r: b.x + r, d: b.z + d } })
  for (const u of units) {
    if (!u.owner) continue
    const [l, t, r, d] = pictureBox(u)
    const ul = u.x + l, ut = u.z + t, ur = u.x + r, ud = u.z + d
    for (const bx of boxes) {
      // in front is drawn later: a larger foot z. Overlap of the two boxes on the ground is the test
      if (bx.b.z <= u.z) continue
      if (bx.r <= ul || bx.l >= ur || bx.d <= ut || bx.t >= ud) continue
      pairs.push({ u, b: bx.b })
    }
  }
  if (!pairs.length) return null
  const geo = quadGeometry()
  const n = pairs.length
  const rect = new Float32Array(n * 4), foot = new Float32Array(n * 3), extra = new Float32Array(n * 4), fade = new Float32Array(n * 2)
  const cover = new Float32Array(n * 4), coverRect = new Float32Array(n * 4), coverStyle = new Float32Array(n * 2)
  const blank = sheets[0]
  const material = new THREE.ShaderMaterial({
    vertexShader: SILHOUETTE_VS,
    fragmentShader: SILHOUETTE_FS,
    uniforms: { uTime: light.uTime, uSheet0: sheets[0] ?? blank, uSheet1: sheets[1] ?? sheets[0] ?? blank },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.InstancedMesh(geo, material, n)
  mesh.frustumCulled = false
  // over the sorted layer, under the selection outline and the steam
  mesh.renderOrder = -0.9
  const m = new THREE.Matrix4()
  pairs.forEach(({ u, b }, i) => {
    const pc = u.piece, size = sizes[u.sheet] ?? sizes[0]
    mesh.setMatrixAt(i, placement(u, m))
    mesh.setColorAt(i, u.owner!)
    rect[i * 4] = pc.x / size[0]
    rect[i * 4 + 1] = 1 - (pc.y + pc.h) / size[1]
    rect[i * 4 + 2] = pc.w / size[0]
    rect[i * 4 + 3] = pc.h / size[1]
    foot[i * 3] = u.x; foot[i * 3 + 1] = u.y; foot[i * 3 + 2] = u.z
    extra[i * 4] = u.flip ? 1 : 0; extra[i * 4 + 1] = u.desaturate; extra[i * 4 + 2] = u.cut; extra[i * 4 + 3] = u.bob
    fade[i * 2] = u.fade ?? 1; fade[i * 2 + 1] = u.clear ? 1 : 0
    // the building's box on the ground and its place on its sheet
    const [l, t, r, d] = pictureBox(b)
    cover[i * 4] = b.x + l; cover[i * 4 + 1] = b.z + t; cover[i * 4 + 2] = r - l; cover[i * 4 + 3] = d - t
    const bp = b.piece, bsize = sizes[b.sheet] ?? sizes[0]
    coverRect[i * 4] = bp.x / bsize[0]
    coverRect[i * 4 + 1] = 1 - (bp.y + bp.h) / bsize[1]
    coverRect[i * 4 + 2] = bp.w / bsize[0]
    coverRect[i * 4 + 3] = bp.h / bsize[1]
    coverStyle[i * 2] = b.flip ? 1 : 0
    coverStyle[i * 2 + 1] = u.sheet
  })
  geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4))
  geo.setAttribute('aFoot', new THREE.InstancedBufferAttribute(foot, 3))
  geo.setAttribute('aExtra', new THREE.InstancedBufferAttribute(extra, 4))
  geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(fade, 2))
  geo.setAttribute('aCover', new THREE.InstancedBufferAttribute(cover, 4))
  geo.setAttribute('aCoverRect', new THREE.InstancedBufferAttribute(coverRect, 4))
  geo.setAttribute('aCoverStyle', new THREE.InstancedBufferAttribute(coverStyle, 2))
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.userData.tags = pairs.map(({ u }) => u.tag ?? null)
  return mesh
}

/** Stand one picture's foot somewhere else, without rebuilding the layer: its quad moves by the
 *  difference, and its foot, where it reads its light and the fog, moves with it. For a picture
 *  travelling a path. */
export function placeBillboard(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number) {
  const foot = mesh.geometry.getAttribute('aFoot') as THREE.InstancedBufferAttribute | undefined
  if (!foot) return
  const f = foot.array as Float32Array
  const dx = x - f[i * 3], dy = y - f[i * 3 + 1], dz = z - f[i * 3 + 2]
  if (!dx && !dy && !dz) return
  const m = new THREE.Matrix4()
  mesh.getMatrixAt(i, m)
  m.elements[12] += dx; m.elements[13] += dy; m.elements[14] += dz
  mesh.setMatrixAt(i, m)
  f[i * 3] = x; f[i * 3 + 1] = y; f[i * 3 + 2] = z
  mesh.instanceMatrix.needsUpdate = true
  foot.needsUpdate = true
}

/** Set how much of some pictures is there, without rebuilding the layer: for every instance whose
 *  tag the picker answers for, its fade becomes the answer. Nought to one. */
export function setBillboardFade(mesh: THREE.InstancedMesh, pick: (tag: BillboardTag | null) => number | null) {
  const attr = mesh.geometry.getAttribute('aFade') as THREE.InstancedBufferAttribute | undefined
  const tags = mesh.userData.tags as (BillboardTag | null)[] | undefined
  if (!attr || !tags) return
  const arr = attr.array as Float32Array
  let changed = false
  for (let i = 0; i < tags.length; i++) {
    const f = pick(tags[i])
    if (f !== null && arr[i * 2] !== f) { arr[i * 2] = f; changed = true }
  }
  if (changed) attr.needsUpdate = true
}
