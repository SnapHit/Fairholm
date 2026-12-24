// The sounds, measured and laid out for a person to hear. Build brief "the first forty turns",
// section 8: nobody building this can hear, so every sound is rendered through the graph the game
// plays it through (an OfflineAudioContext in the same Chromium the rigs use), measured, drawn, and
// put in one film for the owner's phone.
//
// It writes, in shots/sounds/:
//
//   Fairholm sounds.mp4   every sound twice with its name up while it plays, then a passage of the
//                         music with a likely run of play over it at the levels the game uses
//   sounds.png            every sound's waveform and spectrogram on one sheet
//   measurements.txt      the tables printed below
//
// Then it opens the game itself and taps it: nothing before the first tap, nothing under automation,
// the draw loop left at rest. It exits with an error when anything there fails or a sound breaks a rule: too long, too loud, not starting or ending
// at nothing, too much of it where a phone turns harsh, not heard over the music from a phone's
// speaker, or too like another.
//
// Run with:  CHROMIUM=/opt/pw-browsers/chromium node scripts/sounds.mjs
//            QUICK=1 ...   the measurements and the sheet only, no film

import { chromium } from 'playwright'
import { createServer } from 'vite'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 5470
const RATE = 48000
const OUT = 'shots/sounds'
const TMP = join(tmpdir(), 'fairholm-sounds')
const QUICK = !!process.env.QUICK
mkdirSync(OUT, { recursive: true })
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

// What a sound is held to. These are the measuring stick, not the game's numbers, which are in
// C.feel.sound.
const RULES = {
  longestS: 2.2,            // to 60 dB under its loudest moment, room and all
  peakDb: -9,               // the loudest moment of any one sound at the default level
  endsDb: -66,              // the first and last sample, against full scale
  harshShare: 0.5,          // at most this much of what a phone gives may lie between 2 and 4 kHz
  phoneShare: 0.7,          // at least this much of what a phone gives must lie between 400 Hz and 5 kHz
  phoneLossDb: 6,           // a phone's speaker may take at most this much of a sound away
  overMusicDb: 8,           // its two best bands stand this far over the music's usual level in them
  underMusicLu: 10,         // and its loudest moment is at least this far under the music's loudness
  apartDb: 7,               // two sounds differ by this much, in colour and rhythm together
  notLostDb: 6,             // the second of two in a phrase stands this far over what is left of the first
}

// ---- render everything in the browser ---------------------------------------------------------
const server = await createServer({ server: { port: PORT, strictPort: true }, logLevel: 'silent' })
await server.listen()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
const page = await browser.newPage({ viewport: { width: 720, height: 1280 } })
await page.route('**/__sounds', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' }))
await page.goto(`http://localhost:${PORT}/__sounds`)

/** Play a list of { name, at (seconds), seed, db } through the game's graph, offline, at a level
 *  (1 is the default), and give back both channels. */
async function render(events, seconds, level = 1) {
  const b64 = await page.evaluate(async ({ events, seconds, level, RATE }) => {
    const E = await import('/src/ui/sound-engine.ts')
    const V = await import('/src/ui/sound-voices.ts')
    const { C } = await import('/src/sim/constants.ts')
    const S = C.feel.sound
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE)
    const g = E.buildGraph(ctx)
    g.level.gain.value = level
    for (const e of events) {
      const r = V.seeded(e.seed)
      const take = E.bufferOf(ctx, V.voice(e.name, r))
      // strayed in speed and level as the game strays it, from the same seeded stream
      E.start(ctx, g.bus, e.name, take, e.at, e.plain ? 1 : 1 + (r() * 2 - 1) * S.strayRate, (e.db ?? 0) + (e.plain ? 0 : (r() * 2 - 1) * S.strayDb))
    }
    const out = await ctx.startRendering()
    const l = out.getChannelData(0), rr = out.getChannelData(1)
    const both = new Float32Array(l.length * 2)
    both.set(l); both.set(rr, l.length)
    const bytes = new Uint8Array(both.buffer)
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }, { events, seconds, level, RATE })
  const f = new Float32Array(new Uint8Array(Buffer.from(b64, 'base64')).buffer)
  return [f.subarray(0, f.length / 2), f.subarray(f.length / 2)]
}

const game = await page.evaluate(async () => {
  const V = await import('/src/ui/sound-voices.ts')
  const M = await import('/src/ui/sound-moments.ts')
  const { C } = await import('/src/sim/constants.ts')
  const phrase = (names, by, since) => M.turnPhrase(new Set(names), by, since)
  return {
    names: [...V.SOUNDS], order: M.ORDER, notes: V.SOUND_NOTES, S: C.feel.sound, musicVolume: C.feel.audio.defaultVolume, tracks: C.feel.audio.tracks,
    phrases: {
      quiet: phrase([], 'player', 1e9),
      built: phrase(['finished', 'arrive'], 'runner', 0),
      paid: phrase(['coins', 'fall'], 'player', 1e9),
      word: phrase(['word'], 'runner', 0),
      runQuiet: phrase([], 'runner', 0),
      runWave: phrase([], 'runner', 1e9),
      crowded: phrase(['shot', 'word', 'find', 'arrive', 'finished', 'fall', 'coins', 'walk'], 'player', 1e9),
    },
  }
})
const { names, notes, S } = game

// ---- the arithmetic ------------------------------------------------------------------------------
const db = (x) => 20 * Math.log10(Math.max(x, 1e-12))
const mono = ([l, r]) => { const m = new Float32Array(l.length); for (let i = 0; i < m.length; i++) m[i] = (l[i] + r[i]) / 2; return m }
const peakOf = (chs) => { let p = 0; for (const c of chs) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > p) p = a } return p }

const N = 2048
const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N))
const cosT = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / N))
const sinT = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / N))
/** The power in each of the first N/2 bins of one windowed frame. */
function power(x, at) {
  const re = new Float64Array(N), im = new Float64Array(N)
  for (let i = 0; i < N; i++) re[i] = (x[at + i] ?? 0) * hann[i]
  for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t } }
  for (let len = 2; len <= N; len <<= 1) {
    const step = N / len
    for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) {
      const c = cosT[k * step], s = sinT[k * step], a = i + k, b = a + len / 2
      const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
    }
  }
  const p = new Float64Array(N / 2)
  for (let k = 0; k < N / 2; k++) p[k] = (re[k] * re[k] + im[k] * im[k]) / (N * N / 4) / 0.375 * 0.5
  return p
}
/** A rough phone's speaker, as power gain at a frequency: nothing much under 380 Hz (a fourth-order
 *  fall), a lift of 3 dB an octave wide about 3 kHz where small speakers ring, and a fall above 10 kHz. */
const phone = (f) => (1 / (1 + (380 / Math.max(f, 1)) ** 8)) * 10 ** (0.3 * Math.exp(-(Math.log2(Math.max(f, 1) / 3000) ** 2) / 0.5)) * (1 / (1 + (f / 10000) ** 4))
const PHONE = Float64Array.from({ length: N / 2 }, (_, k) => phone(k * RATE / N))
const hz = (k) => k * RATE / N
/** Third-octave bands from 400 Hz to 5 kHz, where a phone is heard. */
const THIRDS = [400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000]
const WIDE = [315, ...THIRDS, 6300, 8000]
function bands(p, centres, weight) {
  return centres.map(c => { let e = 0; for (let k = Math.ceil(c / 2 ** (1 / 6) * N / RATE); hz(k) < c * 2 ** (1 / 6) && k < N / 2; k++) e += p[k] * (weight ? weight[k] : 1); return e })
}
const frames = (x, hop) => { const out = []; for (let at = 0; at + N / 2 < x.length; at += hop) out.push(power(x, at)); return out }

// ---- each sound alone, twice ---------------------------------------------------------------------
const LEAD = 0.05
const alone = {}
for (const name of names) {
  const takes = []
  for (const seed of [11, 23]) {
    const voiced = await page.evaluate(async ({ name, seed }) => { const V = await import('/src/ui/sound-voices.ts'); return V.voice(name, V.seeded(seed)).length / (await import('/src/sim/constants.ts')).C.feel.sound.rate }, { name, seed })
    takes.push(await render([{ name, at: LEAD, seed }], LEAD + voiced * 1.04 + S.room.seconds + 0.25))
  }
  alone[name] = takes
}

// ---- the music -----------------------------------------------------------------------------------
console.log('measuring the music')
const music = { tracks: [], frames: [] }
for (const t of game.tracks) {
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', `public/audio/${t}`, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stderr
  const I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(log.slice(log.lastIndexOf('Summary')))[1])
  const M = [...log.matchAll(/ M:\s*(-?[\d.]+) S:/g)].map(m => Number(m[1])).filter(v => v > -60).sort((a, b) => a - b)
  music.tracks.push({ name: t, I, quiet: M[Math.floor(M.length * 0.1)], usual: M[Math.floor(M.length * 0.5)], loud: M[Math.floor(M.length * 0.9)] })
  // every tenth second of it, for its usual level band by band
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', `public/audio/${t}`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
  const x = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4))
  for (let at = RATE * 4; at + N < x.length - RATE * 4; at += Math.round(RATE * 0.37)) {
    const p = power(x, at)
    for (let k = 0; k < p.length; k++) p[k] *= game.musicVolume ** 2
    music.frames.push(bands(p, THIRDS, PHONE))
  }
}
const volDb = db(game.musicVolume)
const musicI = music.tracks.reduce((a, t) => a + t.I, 0) / music.tracks.length + volDb
const musicQuiet = Math.min(...music.tracks.map(t => t.quiet)) + volDb
const pct = (q) => THIRDS.map((_, b) => { const v = music.frames.map(f => f[b]).sort((a, c) => a - c); return 10 * Math.log10(v[Math.floor(v.length * q)] + 1e-20) })
const musicUsual = pct(0.5), musicLoud = pct(0.9)

// ---- loudness, by ffmpeg's ebur128, of every sound in one file ------------------------------------
function wav(path, chs, rate = RATE) {
  const n = chs[0].length, c = chs.length
  const b = Buffer.alloc(44 + n * c * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * c * 2, 40)
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(chs[k][i] * 32767))), 44 + (i * c + k) * 2)
  writeFileSync(path, b)
}
const SLOT = 4
{
  const l = new Float32Array(RATE * SLOT * names.length), r = new Float32Array(l.length)
  names.forEach((name, i) => { l.set(alone[name][0][0], RATE * (SLOT * i + 1)); r.set(alone[name][0][1], RATE * (SLOT * i + 1)) })
  wav(join(TMP, 'each.wav'), [l, r])
}
const eachLog = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', join(TMP, 'each.wav'), '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stderr
const moments = [...eachLog.matchAll(/t:\s*([\d.]+)\s+TARGET.*? M:\s*(-?[\d.]+) S:/g)].map(m => [Number(m[1]), Number(m[2])])

/** What a sound is, two ways, both in dB under its own loudest and floored at 36. Its colour: pitch
 *  against time, 24 steps through its length by 15 bands as a phone gives them. And its rhythm: how
 *  loud it is every hundredth of a second for its first 1.2 seconds, which is what tells three slow
 *  blows from four quick steps. Two sounds are as far apart as both together say. */
function shapeOf(chs) {
  const m = mono(chs), peak = peakOf([m])
  let first = 0, last = 0
  for (let k = 0; k < m.length; k++) if (Math.abs(m[k]) > peak * 0.001) { last = k; if (!first) first = k }
  const span = frames(m, 512).slice(Math.floor(first / 512), Math.ceil(last / 512) + 1).map(p => bands(p, WIDE, PHONE))
  const cells = []
  for (let s = 0; s < 24; s++) {
    const a = Math.floor(s * span.length / 24), b = Math.max(a + 1, Math.floor((s + 1) * span.length / 24))
    for (let w = 0; w < WIDE.length; w++) { let e = 0; for (let f = a; f < b && f < span.length; f++) e += span[f][w]; cells.push(10 * Math.log10(e / (b - a) + 1e-20)) }
  }
  const beat = []
  const step = RATE / 100
  for (let s = 0; s < 120; s++) { let e = 0; for (let k = 0; k < step; k++) e += (m[first + s * step + k] ?? 0) ** 2; beat.push(10 * Math.log10(e / step + 1e-20)) }
  const floor = (v) => { const top = Math.max(...v); return v.map(c => Math.max(-36, c - top)) }
  return [floor(cells), floor(beat), Math.min(120, Math.ceil((last - first) / step))]
}

// ---- measure --------------------------------------------------------------------------------------
const rows = {}
const failures = []
const fail = (name, what) => failures.push(`${name}: ${what}`)
for (const [i, name] of names.entries()) {
  const chs = alone[name][0]
  const m = mono(chs)
  const peak = peakOf(chs)
  let first = 0, last = 0
  for (let k = 0; k < m.length; k++) if (Math.abs(m[k]) > peak * 0.001) { last = k; if (!first) first = k }
  const length = (last - first) / RATE
  const fs = frames(m, 512)
  const total = new Float64Array(N / 2)
  for (const p of fs) for (let k = 0; k < p.length; k++) total[k] += p[k]
  const sum = (lo, hi, w) => { let e = 0; for (let k = 0; k < N / 2; k++) if (hz(k) >= lo && hz(k) < hi) e += total[k] * (w ? w[k] : 1); return e }
  const all = sum(0, 24000), heard = sum(0, 24000, PHONE)
  const phoneLoss = 10 * Math.log10(all / heard)
  const share = (lo, hi) => sum(lo, hi, PHONE) / heard
  // its loudest moment band by band, through a phone, against the music's usual level there
  const best = THIRDS.map((_, b) => 10 * Math.log10(Math.max(...fs.map(p => bands(p, THIRDS, PHONE)[b])) + 1e-20))
  const over = best.map((v, b) => v - musicUsual[b]).sort((a, c) => c - a)
  const overLoud = best.map((v, b) => v - musicLoud[b]).sort((a, c) => c - a)
  const M = Math.max(...moments.filter(([t]) => t >= SLOT * i + 0.9 && t < SLOT * i + 3.4).map(([, v]) => v))
  const shape = shapeOf(chs)
  rows[name] = { name, length, peak: db(peak), first: db(Math.abs(m[0])), end: db(Math.abs(m[m.length - 1])), phoneLoss, mid: share(400, 5000), harsh: share(2000, 4000), over: over[1], overLoud: overLoud[1], M, shape, fs, m }
  const R = rows[name]
  if (length > RULES.longestS) fail(name, `${length.toFixed(2)} s long`)
  if (R.peak > RULES.peakDb) fail(name, `peaks at ${R.peak.toFixed(1)} dB`)
  if (R.first > RULES.endsDb || R.end > RULES.endsDb) fail(name, 'does not start and end at nothing')
  if (R.harsh > RULES.harshShare) fail(name, `${Math.round(R.harsh * 100)} per cent of it between 2 and 4 kHz`)
  if (R.mid < RULES.phoneShare) fail(name, `only ${Math.round(R.mid * 100)} per cent of it between 400 Hz and 5 kHz`)
  if (phoneLoss > RULES.phoneLossDb) fail(name, `a phone takes ${phoneLoss.toFixed(1)} dB of it away`)
  if (R.over < RULES.overMusicDb) fail(name, `only ${R.over.toFixed(1)} dB over the music`)
  if (musicI - M < RULES.underMusicLu) fail(name, `only ${(musicI - M).toFixed(1)} LU under the music`)
}
// no click at either end: the largest step between two samples in the first and last 2 ms
for (const name of names) {
  const m = rows[name].m
  let step = 0
  for (let k = 1; k < RATE * 0.002; k++) step = Math.max(step, Math.abs(m[k] - m[k - 1]), Math.abs(m[m.length - k] - m[m.length - k - 1]))
  rows[name].edge = db(step)
  if (rows[name].edge > RULES.endsDb) fail(name, 'clicks at an end')
}
// how far apart any two are, and how far apart two takes of one are, the yardstick
const apart = (a, b) => {
  const colour = a[0].reduce((s, v, k) => s + Math.abs(v - b[0][k]), 0) / a[0].length
  // rhythm over as long as the longer of the two lasts, so two short sounds are not alike for
  // both being over
  const n = Math.max(a[2], b[2])
  let rhythm = 0
  for (let k = 0; k < n; k++) rhythm += Math.abs(a[1][k] - b[1][k])
  return Math.hypot(colour, rhythm / n)
}
for (const name of names) {
  const R = rows[name]
  R.twin = apart(R.shape, shapeOf(alone[name][1]))
  R.nearest = names.filter(n => n !== name).map(n => [n, apart(R.shape, rows[n].shape)]).sort((a, b) => a[1] - b[1])[0]
  if (R.nearest[1] < RULES.apartDb) fail(name, `too like ${R.nearest[0]} (${R.nearest[1].toFixed(1)} dB apart)`)
  if (R.nearest[1] < R.twin) fail(name, `nearer to ${R.nearest[0]} than to another take of itself`)
}
// none lost under another: the second of any two in a phrase, begun when the first has said what it
// is, against what is left of the first
const bandsAt = (m, at) => bands(power(m, Math.max(0, Math.round(at * RATE) - N / 2)), THIRDS, PHONE)
const loudAt = (m) => { let best = -1, w = 0; for (let k = 0; k + N < m.length; k += 480) { let e = 0; for (let i = 0; i < N; i += 4) e += m[k + i] ** 2; if (e > best) { best = e; w = (k + N / 2) / RATE } } return w }
let worst = [Infinity, '', '']
for (const a of names) for (const b of names) {
  // only the pairs a phrase can make: the game plays them in one order
  if (game.order.indexOf(a) < 0 || game.order.indexOf(b) <= game.order.indexOf(a)) continue
  const gap = (S.saysMs[a] + S.phrase.gapMs) / 1000
  // the second at its loudest, band by band as a phone gives it, against what is left of the first
  // at that same instant: its second best band, as against the music
  const w = loudAt(rows[b].m)
  const B = bandsAt(rows[b].m, w), A = bandsAt(rows[a].m, w + gap)
  const margin = B.map((v, i) => 10 * Math.log10((v + 1e-20) / (A[i] + 1e-20))).sort((x, y) => y - x)[1]
  if (margin < worst[0]) worst = [margin, a, b]
}
if (worst[0] < RULES.notLostDb) fail(worst[2], `lost under ${worst[1]} in a phrase (${worst[0].toFixed(1)} dB over it)`)

// the worst pile: the four loudest at one instant with the level right up, against the ceiling
const loudest = [...names].sort((a, b) => S.trim[b] - S.trim[a]).slice(0, S.mostAtOnce)
const pile = await render(loudest.map((name, i) => ({ name, at: 0.05, seed: 40 + i, plain: true })), 2, 1 / S.defaultVolume)
const pilePeak = db(peakOf(pile))
if (pilePeak > S.ceilingDb + 0.1) failures.push(`the four loudest together pass the ceiling: ${pilePeak.toFixed(1)} dB`)
const upDb = db(1 / S.defaultVolume)

// ---- say it ---------------------------------------------------------------------------------------
const f1 = (v, w = 6) => v.toFixed(1).padStart(w)
const lines = []
lines.push('The music, by ffmpeg ebur128, as supplied; the game plays it at ' + game.musicVolume + ` (${volDb.toFixed(1)} dB)`)
for (const t of music.tracks) lines.push(`  ${t.name.padEnd(34)} I ${f1(t.I)} LUFS   momentary: quiet tenth ${f1(t.quiet)}  usual ${f1(t.usual)}  loud tenth ${f1(t.loud)}`)
lines.push(`  as played: ${musicI.toFixed(1)} LUFS, its quietest tenth ${musicQuiet.toFixed(1)} LUFS`)
lines.push('')
lines.push('Each sound through the game\'s graph at the default level, room and all')
lines.push('  sound      length   peak  loudest   under  through a phone:               over the music   edges  nearest other        its own')
lines.push('                  s   dBFS  M LUFS  music LU  lost dB  400-5k  2-4k   usual dB  loud dB      dB  (dB apart)           twin dB')
for (const name of names) {
  const R = rows[name]
  lines.push(`  ${name.padEnd(9)} ${R.length.toFixed(2).padStart(6)} ${f1(R.peak)} ${f1(R.M, 7)} ${f1(musicI - R.M, 8)} ${f1(R.phoneLoss, 9)} ${(Math.round(R.mid * 100) + '%').padStart(7)} ${(Math.round(R.harsh * 100) + '%').padStart(5)} ${f1(R.over, 9)} ${f1(R.overLoud, 8)} ${f1(Math.max(R.edge, R.first, R.end), 7)}  ${(R.nearest[0] + ' ' + R.nearest[1].toFixed(1)).padEnd(18)} ${f1(R.twin, 7)}`)
}
lines.push('')
lines.push(`With the level right up every sound is ${upDb.toFixed(1)} dB louder. The four loudest begun together then: ${pilePeak.toFixed(1)} dBFS, under a ceiling of ${S.ceilingDb}.`)
lines.push(`The second of two in a phrase stands at least ${worst[0].toFixed(1)} dB over what is left of the first (${worst[2]} after ${worst[1]}).`)
lines.push('')
lines.push('A turn\'s phrases, in milliseconds from the turn ending')
for (const [k, p] of Object.entries(game.phrases)) lines.push(`  ${k.padEnd(9)} ${p.length ? p.map(n => `${n.name} at ${n.atMs}${n.db ? ` (${n.db} dB)` : ''}`).join(', ') : 'silence'}`)
lines.push('')
lines.push(failures.length ? 'BROKEN RULES\n' + failures.map(f => '  ' + f).join('\n') : 'Every rule holds.')
console.log(lines.join('\n'))
writeFileSync(join(OUT, 'measurements.txt'), lines.join('\n') + '\n')

// ---- draw -----------------------------------------------------------------------------------------
/** A sound as numbers small enough to hand to the page: its envelope, column by column, and its
 *  spectrogram from 200 Hz to 12 kHz on a scale of octaves, both through nothing but the room. */
function picture(chs, cols, seconds) {
  const m = mono(chs)
  const env = []
  const per = seconds * RATE / cols
  for (let c = 0; c < cols; c++) { let lo = 0, hi = 0; for (let k = Math.floor(c * per); k < (c + 1) * per && k < m.length; k++) { if (m[k] < lo) lo = m[k]; if (m[k] > hi) hi = m[k] } env.push([lo, hi]) }
  const ROWS = 56
  const spec = []
  for (let c = 0; c < cols; c++) {
    const at = Math.floor(c * per) - N / 2
    const p = at + N > 0 && at < m.length ? power(m, Math.max(0, at)) : null
    const col = []
    for (let r = 0; r < ROWS; r++) {
      const lo = 200 * (60 ** (r / ROWS)), hi = 200 * (60 ** ((r + 1) / ROWS))
      let e = 0, n = 0
      if (p) for (let k = Math.max(1, Math.floor(lo * N / RATE)); k <= Math.ceil(hi * N / RATE) && k < N / 2; k++) { e += p[k]; n++ }
      col.push(Math.round(10 * Math.log10(e / Math.max(1, n) + 1e-20)))
    }
    spec.push(col)
  }
  return { env, spec, peak: peakOf([m]) }
}
const DRAW = `
  function draw(cv, pic, seconds, opts = {}) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height
    const cols = pic.env.length, cw = W / cols, wh = Math.round(H * 0.3), sh = H - wh - 6
    g.fillStyle = '#0f181b'; g.fillRect(0, 0, W, H)
    g.fillStyle = '#e8b45a'
    const k = (wh / 2 - 2) / Math.max(pic.peak, 1e-6)
    for (let c = 0; c < cols; c++) { const [lo, hi] = pic.env[c]; g.fillRect(c * cw, wh / 2 - hi * k, Math.max(1, cw), Math.max(1, (hi - lo) * k)) }
    const rows = pic.spec[0].length, rh = sh / rows
    let top = -200
    for (const col of pic.spec) for (const v of col) if (v > top) top = v
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const v = Math.max(0, Math.min(1, (pic.spec[c][r] - top + 60) / 60))
      if (v <= 0.02) continue
      g.fillStyle = 'hsl(' + (215 - 175 * v) + ' ' + (45 + 40 * v) + '% ' + (8 + 62 * v) + '%)'
      g.fillRect(c * cw, wh + 6 + sh - (r + 1) * rh, Math.ceil(cw), Math.ceil(rh))
    }
    // where a phone is heard: 400 Hz and 5 kHz
    g.strokeStyle = 'rgba(241,233,214,0.45)'; g.setLineDash([6, 6]); g.lineWidth = 1
    for (const f of [400, 5000]) { const y = wh + 6 + sh - Math.log(f / 200) / Math.log(60) * sh; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke() }
    g.setLineDash([])
    if (opts.labels) { g.fillStyle = 'rgba(241,233,214,0.7)'; g.font = opts.labels + 'px sans-serif'; for (const [f, t] of [[400, '400 Hz'], [5000, '5 kHz']]) g.fillText(t, 6, wh + 6 + sh - Math.log(f / 200) / Math.log(60) * sh - 5) }
  }
`
// the sheet: every sound on one picture, on one scale of time
const SHEET_S = 2.4
const sheetData = names.map(name => ({ name, title: notes[name][0], made: notes[name][1], pic: picture(alone[name][0], 300, SHEET_S), R: { length: rows[name].length, peak: rows[name].peak, under: musicI - rows[name].M, harsh: rows[name].harsh, over: rows[name].over } }))
await page.setViewportSize({ width: 1920, height: 600 })
await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; background: #172226; color: #f1e9d6; font: 15px sans-serif; padding: 28px 28px 20px; }
  h1 { font: 700 30px serif; margin: 0 0 4px; } p { margin: 0 0 18px; color: #a79f8c; max-width: 150ch; }
  .grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 16px 14px; }
  .cell b { font: 700 17px serif; display: block; } .cell i { font-style: normal; color: #a79f8c; display: block; height: 2.5em; font-size: 13px; }
  canvas { width: 100%; height: 190px; display: block; border-radius: 6px; } .cell u { text-decoration: none; color: #a79f8c; font-size: 12.5px; display: block; margin-top: 5px; }
</style></head><body><h1>Fairholm's sounds</h1>
<p>Each sound through the game's own graph at the default level, on one scale of ${SHEET_S} seconds. Above, the wave, each drawn to its own height; below, pitch against time from 200 Hz to 12 kHz, brighter is louder. The dashed lines are 400 Hz and 5 kHz, between which a phone's speaker is heard. The music as the game plays it is ${musicI.toFixed(1)} LUFS.</p>
<div class="grid" id="grid"></div><script>${DRAW}
  const data = ${JSON.stringify(sheetData)}
  for (const d of data) {
    const cell = document.createElement('div'); cell.className = 'cell'
    cell.innerHTML = '<b></b><i></i><canvas width="600" height="380"></canvas><u></u>'
    cell.querySelector('b').textContent = d.title; cell.querySelector('i').textContent = d.made
    cell.querySelector('u').textContent = d.R.length.toFixed(2) + ' s, peak ' + d.R.peak.toFixed(0) + ' dBFS, ' + d.R.under.toFixed(0) + ' LU under the music, ' + Math.round(d.R.harsh * 100) + '% at 2 to 4 kHz'
    document.getElementById('grid').append(cell); draw(cell.querySelector('canvas'), d.pic, ${SHEET_S}, { labels: 15 })
  }
</script></body></html>`)
await page.screenshot({ path: join(OUT, 'sounds.png'), fullPage: true })
console.log(`\nwrote ${OUT}/sounds.png and ${OUT}/measurements.txt`)

// ---- the film -------------------------------------------------------------------------------------
if (!QUICK) {
  await page.setViewportSize({ width: 720, height: 1280 })
  const cards = []   // { png, seconds }
  const audioL = [], audioR = []
  let shot = 0
  const card = async (html, seconds) => {
    page.once('pageerror', (e) => { failures.push('a card could not be drawn: ' + e.message) })
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      html, body { margin: 0; width: 720px; height: 1280px; background: #172226; color: #f1e9d6; font: 30px sans-serif; overflow: hidden; }
      .in { position: absolute; inset: 0; padding: 150px 56px 0; box-sizing: border-box; }
      .n { color: #e8b45a; font-size: 30px; letter-spacing: 0.04em; } h1 { font: 700 68px/1.08 serif; margin: 18px 0 20px; } .made { color: #c9c0aa; font-size: 34px; line-height: 1.3; min-height: 2.7em; }
      canvas { width: 608px; height: 500px; border-radius: 10px; margin-top: 44px; display: block; } .foot { color: #a79f8c; font-size: 26px; margin-top: 26px; line-height: 1.35; }
      .list { margin-top: 40px; font-size: 32px; line-height: 1.5; color: #7d8a8c; } .list .now { color: #f1e9d6; font-weight: 700; } .list .done { color: #a79f8c; }
      .time { position: absolute; left: 56px; right: 56px; bottom: 70px; color: #7d8a8c; font-size: 24px; }
    </style></head><body><div class="in">${html}</div><script>${DRAW}; if (window.pic) draw(document.querySelector('canvas'), window.pic, 0, { labels: 20 })</script></body></html>`)
    const png = join(TMP, `card-${String(shot++).padStart(3, '0')}.png`)
    await page.screenshot({ path: png })
    cards.push({ png, seconds })
  }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const push = (chs, seconds) => {
    const n = Math.round(seconds * RATE)
    const l = new Float32Array(n), r = new Float32Array(n)
    if (chs) { l.set(chs[0].subarray(0, n)); r.set(chs[1].subarray(0, n)) }
    audioL.push(l); audioR.push(r)
  }
  await card(`<div class="n">FAIRHOLM</div><h1>The sounds of things happening</h1><div class="made">Seventeen of them, each played twice. Then a little of the music with a likely run of play over it, as loud as the game will have them.</div><div class="foot">Made in the browser, from wood, iron, canvas, rope and water. They are meant to be quiet.</div>`, 3)
  push(null, 3)
  for (const [i, name] of names.entries()) {
    // the two takes one after the other, on one card, with the name up throughout
    const a = alone[name][0], b = alone[name][1]
    const lenA = rows[name].length + 0.3, gap = 0.35
    const total = 0.25 + lenA + gap + lenA + 0.3
    const l = new Float32Array(Math.round(total * RATE)), r = new Float32Array(l.length)
    const put = (chs, at) => { const o = Math.round(at * RATE); for (let k = 0; k < chs[0].length && o + k < l.length; k++) { l[o + k] += chs[0][k]; r[o + k] += chs[1][k] } }
    put(a, 0.25 - LEAD); put(b, 0.25 + lenA + gap - LEAD)
    await page.evaluate((pic) => { window.pic = pic }, null)
    await card(`<script>window.pic = ${JSON.stringify(picture([l, r], 304, total))}</script><div class="n">${i + 1} OF ${names.length}</div><h1>${esc(notes[name][0])}</h1><div class="made">${esc(notes[name][1][0].toUpperCase() + notes[name][1].slice(1))}.</div><canvas width="608" height="500"></canvas><div class="foot">Twice, as it would be heard twice: never quite the same.</div>`, total)
    push([l, r], total)
  }
  // a likely run of play over the music: what the player does, and what the turns bring
  const P = game.phrases
  const play = []   // { at, name, db, say }
  const say = []    // { at, text }
  const tap = (at, name, text) => { play.push({ at, name }); say.push({ at, text }) }
  const turn = (at, phrase, text) => { for (const n of phrase) play.push({ at: at + n.atMs / 1000, name: n.name, db: n.db }); say.push({ at, text }) }
  tap(1.0, 'choose', 'The lander is chosen')
  tap(1.9, 'hold', 'A hold takes, and a course shows')
  tap(2.6, 'lander', 'Let go: the lander sails')
  tap(4.6, 'choose', 'A shore is looked at')
  tap(5.5, 'found', 'Found here')
  tap(7.5, 'choose', 'A settler is chosen')
  tap(8.1, 'work', 'and set to work')
  tap(9.0, 'build', 'A building is ordered')
  turn(10.3, P.quiet, 'End turn: a quiet one')
  turn(11.1, P.runQuiet, 'Turns run on, and say nothing')
  turn(11.9, P.runQuiet, 'Turns run on, and say nothing')
  turn(12.7, P.built, 'A turn brings a building and a settler')
  tap(15.4, 'choose', 'The settlement is opened')
  tap(16.1, 'cargo', 'Timber is consigned')
  turn(17.3, P.paid, 'End turn: paid, and the price falls')
  turn(19.9, P.word, 'A turn brings somebody wanting a word')
  const RUN = 22.5
  const over = await render(play.map((e, i) => ({ name: e.name, at: e.at, seed: 100 + i * 7, db: e.db })), RUN)
  const FROM = 62
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(FROM), '-t', String(RUN), '-i', `public/audio/${game.tracks[0]}`, '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 })
  const mus = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4))
  const n = Math.round(RUN * RATE)
  const l = new Float32Array(n), r = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    // the music arrives and leaves over a second, at the level the game plays it
    const fade = Math.min(1, k / RATE, (n - k) / RATE) * game.musicVolume
    l[k] = (mus[k * 2] ?? 0) * fade + over[0][k]
    r[k] = (mus[k * 2 + 1] ?? 0) * fade + over[1][k]
  }
  const mixPeak = db(peakOf([l, r]))
  console.log(`the run of play over the music peaks at ${mixPeak.toFixed(1)} dBFS`)
  say.push({ at: RUN, text: '' })
  await page.evaluate(() => { window.pic = null })
  const lead = async (seconds) => card(`<div class="n">WITH THE MUSIC</div><h1>A likely run of play</h1><div class="made">The music at the level the game plays it, and the sounds at theirs.</div>`, seconds)
  await lead(say[0].at)
  for (let i = 0; i < say.length - 1; i++) {
    const from = Math.max(0, i - 3)
    const list = say.slice(from, i + 1).map((s, k) => `<div class="${from + k === i ? 'now' : 'done'}">${esc(s.text)}</div>`).join('')
    await card(`<div class="n">WITH THE MUSIC</div><h1>A likely run of play</h1><div class="made">The music at the level the game plays it, and the sounds at theirs.</div><div class="list">${list}</div>`, say[i + 1].at - say[i].at)
  }
  push([l, r], RUN)
  // put it together
  const totalN = audioL.reduce((a, x) => a + x.length, 0)
  const L = new Float32Array(totalN), R2 = new Float32Array(totalN)
  let o = 0
  audioL.forEach((x, i) => { L.set(x, o); R2.set(audioR[i], o); o += x.length })
  wav(join(TMP, 'film.wav'), [L, R2])
  const seconds = totalN / RATE
  writeFileSync(join(TMP, 'cards.txt'), cards.map(c => `file '${c.png}'\nduration ${c.seconds.toFixed(4)}`).join('\n') + `\nfile '${cards[cards.length - 1].png}'\n`)
  const film = join(OUT, 'Fairholm sounds.mp4')
  const made = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(TMP, 'cards.txt'), '-i', join(TMP, 'film.wav'),
    '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-t', seconds.toFixed(3), '-movflags', '+faststart', film], { encoding: 'utf8' })
  if (made.status !== 0) { console.error(made.stderr); failures.push('the film could not be made') }
  else console.log(`wrote ${film}: ${seconds.toFixed(1)} seconds`)
  if (seconds > 90) failures.push(`the film is ${seconds.toFixed(1)} seconds, over 90`)
  if (mixPeak > -0.3) failures.push(`the run of play over the music clips: ${mixPeak.toFixed(1)} dBFS`)
}

// ---- the game itself --------------------------------------------------------------------------------
// The real page, with a finger: nothing before the first tap, nothing under automation, the voices
// sent for on the first tap a rig is allowed to hear, a turn's wave, a context put to sleep woken by
// the next tap, silence while the page is hidden, and the draw loop left at rest throughout.
{
  console.log('\nthe game itself')
  const ctx = await browser.newContext({ viewport: { width: 393, height: 742 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const game = await ctx.newPage()
  const asked = []
  const errors = []
  game.on('request', (r) => { if (/sound-(engine|voices|moments)/.test(r.url())) asked.push(r.url()) })
  game.on('pageerror', (e) => errors.push(e.message))
  game.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const check = (ok, what) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push('in the game: ' + what) }
  await game.goto(`http://localhost:${PORT}/`)
  await game.waitForFunction(() => !!window.fairholm && !!window.fairholm.state, null, { timeout: 60000 })
  await game.waitForTimeout(1500)
  const state = () => game.evaluate(() => { const s = window.fairholm.sound; return { ctx: s.ctx ? s.ctx.state : null, engine: !!s.engine, played: s.played.map(p => p.name) } })
  check(asked.length === 0 && (await state()).ctx === null, 'before the first tap: no context, and the voices not sent for')
  await game.touchscreen.tap(196, 300)
  await game.waitForTimeout(800)
  check(asked.length === 0 && (await state()).ctx === null, 'under automation a tap makes no context and sends for nothing')
  await game.evaluate(() => { window.fairholm.sound.allowInRigs = true })
  await game.touchscreen.tap(196, 320)
  // the dev server works the voices' files out when they are first asked for, which takes a while
  await game.waitForFunction(() => !!window.fairholm.sound.engine, null, { timeout: 20000 }).catch(() => {})
  await game.waitForTimeout(1200)
  let st = await state()
  check(st.ctx === 'running' && st.engine && asked.length > 0, `a tap a rig may hear makes the context (${st.ctx}) and sends for the voices`)
  await game.touchscreen.tap(196, 340)
  await game.waitForTimeout(300)
  st = await state()
  check(st.played.includes('choose'), `a tap that chooses is heard (${st.played.join(', ') || 'nothing'})`)
  // a turn ended as the button ends it
  await game.evaluate(() => { window.fairholm.closeSheet(); window.fairholm.endTurn('player') })
  await game.waitForTimeout(400)
  st = await state()
  check(st.played.includes('turn'), `a turn ending is heard (${st.played.join(', ')})`)
  // the draw loop: frames asked for while sounds play with nothing else happening
  await game.waitForTimeout(3500)
  const frames = await game.evaluate(async () => {
    const raf = window.requestAnimationFrame.bind(window)
    let n = 0, bySound = 0
    const who = new Set()
    window.requestAnimationFrame = (cb) => { n++; const at = new Error().stack || ''; if (/sound/.test(at)) bySound++; who.add((at.split('\n')[2] || '').trim().replace(/\?.*$/, '').replace(/^.*\//, '')); return raf(cb) }
    const wait = (ms) => new Promise(r => setTimeout(r, ms))
    for (const name of ['finished', 'arrive', 'coins']) { window.fairholm.sound.play(name); await wait(400) }
    window.requestAnimationFrame = raf
    return { n, bySound, who: [...who].join(', ') }
  })
  check(frames.bySound === 0, `sounds ask for no frame (${frames.n} asked for in 1.2 s of sounds, none by them${frames.n ? '; by ' + frames.who : ''})`)
  // put to sleep, as a call or the browser would, and woken by the next tap
  await game.evaluate(() => window.fairholm.sound.ctx.suspend())
  check((await state()).ctx === 'suspended', 'a context put to sleep')
  await game.touchscreen.tap(196, 360)
  await game.waitForTimeout(500)
  check((await state()).ctx === 'running', 'is woken by the next tap')
  // hidden: silent, and the context put to rest
  const hidden = await game.evaluate(async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
    const before = window.fairholm.sound.played.length
    window.fairholm.sound.play('finished')
    await new Promise(r => setTimeout(r, 300))
    const out = { played: window.fairholm.sound.played.length - before, ctx: window.fairholm.sound.ctx.state }
    delete document.hidden
    return out
  })
  check(hidden.played === 0 && hidden.ctx === 'suspended', `hidden: nothing played and the context at rest (${hidden.ctx})`)
  // switched off: nothing; switched on again: heard at once
  const sw = await game.evaluate(async () => {
    const a = window.fairholm, n = () => a.sound.played.length
    a.dispatch({ t: 'setSound', sound: { on: false } })
    const off = n(); a.sound.play('finished'); const stillOff = n() === off
    a.dispatch({ t: 'setSound', sound: { on: true } })
    await new Promise(r => setTimeout(r, 400))
    return { stillOff, on: n() > off, saved: a.state.settings.sound }
  })
  check(sw.stillOff && sw.on && sw.saved.on === true, 'the switch: off is silent, on is heard at once')
  check(errors.length === 0, `no errors on the page${errors.length ? ': ' + errors.join(' | ').slice(0, 300) : ''}`)
  await ctx.close()
}

await browser.close()
await server.close()
for (const f of readdirSync(TMP)) if (f.endsWith('.wav')) rmSync(join(TMP, f))
if (failures.length) { console.error('\n' + failures.join('\n')); process.exit(1) }
