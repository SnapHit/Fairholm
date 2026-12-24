// Pictures of the old places (docs/builds/first-forty-turns.md section 7): each of the seven on the
// map as it is seen before it is reached, and on its sheet, at the widths the build brief asks for.
//
//   node scripts/shots-finds.mjs OUT_DIR [seed]
//
// It plays nothing: on a world already ashore it lifts the fog round each find, stands somebody
// beside it and opens its sheet, which is what walking there comes to. One browser, port 5527.

import { mkdirSync } from 'node:fs'
import { boot } from './first-forty-rig.mjs'

const out = process.argv[2] ?? 'shots/finds'
const seed = process.argv[3] ?? 'new-3'
mkdirSync(out, { recursive: true })

const SIZES = [[393, 742, 'p393'], [320, 640, 'p320'], [360, 740, 'p360'], [430, 932, 'p430'], [844, 390, 'side']]
const only = process.env.SIZES ? process.env.SIZES.split(',') : null

for (const [width, height, name] of SIZES) {
  if (only && !only.includes(name)) continue
  const rig = await boot({ width, height, seed, port: 5527 })
  const { page } = rig
  // ashore by the game's own opening, and every find laid
  const kinds = await page.evaluate(async () => {
    const { applyAction } = await import('/src/sim/actions.ts')
    const { openingAction } = await import('/src/sim/autopilot.ts')
    const a = window.fairholm
    a.opening?.dismiss?.()
    for (let t = 0; t < 40 && !a.state.settlements.some(x => x.owner === 0); t++) {
      for (let k = 0; k < 6; k++) { const act = openingAction(a.state); if (!act) break; applyAction(a.state, act); if (act.t === 'found') break }
      if (!a.state.settlements.some(x => x.owner === 0)) applyAction(a.state, { t: 'endTurn' })
    }
    a.scene.rebuild(a.state, 'full')
    a.refresh()
    return a.state.finds.places.filter((f, i, all) => all.findIndex(g => g.kind === f.kind) === i).map(f => ({ id: f.id, kind: f.kind, tile: f.tile }))
  })
  await rig.settle(1200)
  for (const f of kinds) {
    // seen, and nobody there yet: the map, then the sheet from afar
    await page.evaluate(async (f) => {
      const a = window.fairholm, s = a.state, w = s.world.width
      const x0 = f.tile % w, z0 = Math.floor(f.tile / w)
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const t = s.world.tiles[(z0 + dz) * w + x0 + dx]; if (t && x0 + dx >= 0 && x0 + dx < w) t.explored = true }
      a.closeSheet()
      a.dispatch({ t: 'setIntent', text: s.intent })
      a.scene.rebuild(s, 'full')
      a.scene.cam.centreOn(f.tile, (await import('/src/sim/constants.ts')).C.feel.zoom.working)
      a.scene.requestDraw()
    }, f)
    await rig.settle(900)
    await rig.shot(`${out}/${name}-${f.kind}-1-map.jpg`)
    if (name === 'p393') {
      await page.evaluate((f) => { const a = window.fairholm; a.open({ kind: 'find', id: f.id }); a.showAboveSheet(f.tile) }, f)
      await rig.settle(700)
      await rig.shot(`${out}/${name}-${f.kind}-2-far.jpg`)
    }
    // somebody walks up: it opens by itself
    await page.evaluate(async (f) => {
      const { makeUnit } = await import('/src/sim/units.ts')
      const { makeColonist } = await import('/src/sim/labour.ts')
      const { neighbours8, isLand } = await import('/src/sim/worldgen.ts')
      const a = window.fairholm, s = a.state
      a.closeSheet()
      for (const g of s.finds.places) if (g.opened !== undefined && !g.done) g.left = s.turn
      const beside = neighbours8(s.world.width, s.world.height, f.tile).find(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.finds.places.some(g => g.tile === n)) ?? f.tile
      s.units.push(makeUnit(s, 0, 'colonist', beside, makeColonist(s, 'debtor')))
      // a first meeting comes before a find, so any that opens is answered and the find has the next turn
      const { applyAction } = await import('/src/sim/actions.ts')
      for (let k = 0; k < 4 && f && s.finds.places.find(g => g.id === f.id).opened === undefined; k++) {
        while (s.diplomacy?.meeting) applyAction(s, { t: 'answerMeeting', choice: 0 })
        a.dispatch({ t: 'endTurn' })
      }
      while (s.diplomacy?.meeting) applyAction(s, { t: 'answerMeeting', choice: 0 })
      a.scene.rebuild(s, 'dynamic')
      a.closeSheet()
      a.open({ kind: 'find', id: f.id }); a.showAboveSheet(f.tile)
    }, f)
    await rig.settle(900)
    await rig.shot(`${out}/${name}-${f.kind}-3-sheet.jpg`)
    // the foot of the sheet, where it is longer than the screen
    const more = await page.evaluate(() => { const b = document.querySelector('#sheet .body'); const d = b.scrollHeight - b.clientHeight; b.scrollTop = b.scrollHeight; return d })
    if (more > 8) { await page.waitForTimeout(200); await rig.shot(`${out}/${name}-${f.kind}-4-foot.jpg`) }
    await page.evaluate(() => window.fairholm.closeSheet())
  }
  if (rig.errs.length) console.log(name, 'errors:', rig.errs.slice(0, 5))
  await rig.close()
}
