/**
 * Measures how well builds are read from pictures: npm run measure:shots
 * SEED=<number> draws other pictures. PER_KIND=<number> draws more of each kind.
 * With SHOTS=<folder> it also reads real pictures, described in <folder>/answers.json. Those stay out of the repository.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { build, dice, screen, STYLE } from './draw.mjs'

const PER_KIND = +(process.env.PER_KIND ?? 6)
const WORKERS = +(process.env.WORKERS ?? 3)
const OUT = process.env.OUT ?? 'test-results/shots'
mkdirSync(OUT, { recursive: true })

const vite = await createServer({ appType: 'spa', logLevel: 'error', server: { hmr: false } })
await vite.listen()
const core = await vite.ssrLoadModule('/src/core/index.ts')
const browser = await chromium.launch()
const url = vite.resolvedUrls.local[0]

/* ---------- the pictures ---------- */
/** How a picture reaches the player: width in pixels, JPEG quality or 0 for PNG. */
const FORMS = { '4K': [3840, 90], '1080p': [1920, 0], '1080p video': [1920, 45], '720p video': [1280, 40], '480p video': [854, 40], 'small chat picture': [1000, 60] }
const plans = []
let seed = +(process.env.SEED ?? 1)
for (const kind of ['status', 'ritual', 'preset'])
  for (const form of Object.keys(FORMS)) for (let i = 0; i < PER_KIND; i++) plans.push({ kind, form, way: 'two pages', seed: seed++ })
for (const way of ['side by side', 'stacked', 'lines only', 'ultrawide', 'camera over the first line', 'curses beside', 'second page first', 'one page only'])
  for (let i = 0; i < PER_KIND; i++) plans.push({ kind: way === 'ritual' ? 'ritual' : ['status', 'ritual', 'preset'][i % 3], form: '1080p video', way, seed: seed++ })

async function draw(page, p) {
  const d = dice(p.seed)
  const relics = build(d, core)
  const kind = p.way === 'curses beside' ? 'status' : p.kind
  if (p.way === 'curses beside') for (const r of relics) r.beside = r.curses.map(Boolean)
  const scene = p.seed % 3
  const order = p.way === 'second page first' ? [1, 0] : p.way === 'one page only' ? [p.seed % 2] : [0, 1]
  const pages = order.map((n) => screen(kind, relics, n, { d, scene, base: '/art/' }))
  const together = ['side by side', 'stacked', 'lines only'].includes(p.way)
  const [width, quality] = FORMS[p.form]
  let css = STYLE
  if (p.way === 'side by side') css += 'main{display:flex}'
  if (p.way === 'lines only') {
    const left = kind === 'status' ? 700 : kind === 'preset' ? 820 : 100
    const top = kind === 'status' ? 300 : kind === 'preset' ? 170 : 430
    css += `main{display:flex}main>div{width:800px;height:${kind === 'preset' ? 740 : 660}px;overflow:hidden}main section{margin:-${top}px 0 0 -${left}px}`
  }
  if (p.way === 'ultrawide') css += 'main>div{width:2640px;background:#0b0e20}main section{margin:auto}'
  const shots = []
  for (const part of together ? [pages.map((x) => `<div>${x}</div>`).join('')] : pages.map((x) => `<div>${x}</div>`)) {
    const cover = p.way === 'camera over the first line' ? `<b style="position:absolute;left:${kind === 'preset' ? 990 : kind === 'status' ? 900 : 140}px;top:${kind === 'preset' ? 60 : kind === 'status' ? 215 : 320}px;width:420px;height:162px;background:#7a3fa0"></b>` : ''
    await page.evaluate(([css, html]) => {
      document.body.innerHTML = `<style>${css}main{width:max-content;position:relative}</style><main>${html}</main>`
      return Promise.all([document.fonts.load("21px 'EB Garamond'"), ...[...document.images].map((i) => i.decode().catch(() => 0))])
    }, [css, part + cover])
    const box = await page.locator('main').boundingBox()
    // Drawn at double size and scaled down, as video and chat apps do.
    const png = await page.locator('main').screenshot()
    shots.push(await page.evaluate(async ([b64, w, q]) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
      const c = new OffscreenCanvas(w, Math.round((img.height * w) / img.width))
      const g = c.getContext('2d')
      g.imageSmoothingQuality = 'high'
      g.drawImage(img, 0, 0, c.width, c.height)
      const blob = await c.convertToBlob(q ? { type: 'image/jpeg', quality: q / 100 } : { type: 'image/png' })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return btoa(s)
    }, [png.toString('base64'), Math.round((width * box.width) / (together && p.way !== 'stacked' ? 2000 * 1.3 : 2000)), quality]))
  }
  const hidden = p.way === 'camera over the first line'
  return { name: `${p.way === 'two pages' ? `${p.kind}, ${p.form}` : p.way} #${p.seed}`, group: p.way === 'two pages' ? `${p.kind}, ${p.form}` : p.way, pictures: shots, hidden, relics: relics.filter((r) => order.includes(r.slot > 2 ? 1 : 0)).map(({ slot, color, effects, curses }) => ({ slot, color, effects, curses })) }
}

/* ---------- reading and comparing ---------- */
const nameOf = (id) => core.EFFECTS.get(id)?.name ?? ''
const needsCurse = (name) => [...core.EFFECTS.values()].some((f) => f.name === name && f.needsCurse)
/**
 * Compares what was read with the right answer. A mistake is "marked" if the page asks the player to look at it,
 * and "silent" if nothing tells them. Silent ones are what this is about: they end up in the save.
 */
function judge(c, read, emptyPictures) {
  const o = { lines: 0, right: 0, marked: 0, silent: [], relics: c.relics.length, whole: 0, colorRight: 0, colorWrong: 0, needless: 0 }
  for (const want of c.relics) {
    const got = read.find((r) => r.slot === want.slot)
    // The page says so when it found nothing for a slot, or in a whole picture.
    const told = got ? !got.at : emptyPictures > 0
    // The order inside a relic has no meaning, so an effect may stand in any place, with its own curse.
    const places = got ? got.effects.map((e, i) => ({ e, name: nameOf(e.id), c: got.curses[i], used: false })) : []
    let good = true
    const bad = (marked, what) => {
      good = false
      if (marked) o.marked++
      else o.silent.push(`slot ${want.slot + 1}: ${what}`)
    }
    const lost = []
    want.effects.forEach((name, i) => {
      const curse = want.curses[i] ?? ''
      o.lines += curse ? 2 : 1
      const p = places.find((x) => !x.used && x.name === name && nameOf(x.c.id) === curse) ?? places.find((x) => !x.used && x.name === name)
      if (!p) return lost.push({ name, curse })
      p.used = true
      o.right++
      if (!p.e.sure) o.needless++
      const seen = nameOf(p.c.id)
      if (seen === curse) o.right += curse ? 1 : 0
      else bad(!p.c.sure || (!seen && needsCurse(name)), `curse "${curse}" read as "${seen}"`)
    })
    for (const { name, curse } of lost) {
      const p = places.find((x) => !x.used && x.name) ?? places.find((x) => !x.used && !x.e.sure)
      if (p) p.used = true
      const marked = told || (p && !p.e.sure)
      bad(marked, `"${name}" ${p?.name ? `read as "${p.name}" from "${p.e.text}"` : 'is missing'}`)
      if (curse) bad(marked && (told || needsCurse(name)), `curse "${curse}" lost with its effect`)
    }
    for (const p of places) if (!p.used && p.name) bad(!p.e.sure, `"${p.name}" is not there`)
    if (good) o.whole++
    if (got?.color === want.color) o.colorRight++
    else if (got && got.color !== null) o.colorWrong++
  }
  for (const r of read) if (r.at && !c.relics.some((w) => w.slot === r.slot)) o.silent.push(`slot ${r.slot + 1}: a relic that is not there, ${r.effects.map((e) => nameOf(e.id)).join(' / ')}`)
  return o
}

const real = process.env.SHOTS ? JSON.parse(readFileSync(join(process.env.SHOTS, 'answers.json'), 'utf8')) : []
// REPLAY=<cases.json of an earlier run> only sorts its lines into relics again. That takes seconds, not minutes.
if (process.env.REPLAY) {
  const { relicsIn, combine } = await vite.ssrLoadModule('/src/shot/parse.ts')
  let silent = 0
  let whole = 0
  const old = JSON.parse(readFileSync(process.env.REPLAY, 'utf8'))
  for (const c of old) {
    const pages = c.lines.map(relicsIn)
    const o = judge(c, combine(pages), pages.filter((p) => !p.length).length)
    silent += o.silent.length
    whole += +(o.whole === o.relics)
    if (o.whole < o.relics && !/480p/.test(c.group)) console.log(`${c.name}: ${o.whole} of ${o.relics} relics, ${o.marked} marked\n${o.silent.map((x) => `  ${x}`).join('\n')}`)
  }
  console.log(`${whole} of ${old.length} builds right, ${silent} mistakes not marked`)
  await browser.close()
  await vite.close()
  process.exit()
}
const jobs = [...real.map((r) => async () => ({ ...r, group: `real: ${r.name}`, pictures: r.files.map((f) => readFileSync(join(process.env.SHOTS, f)).toString('base64')) })), ...plans.map((p) => (page) => draw(page, p))]
const only = process.env.ONLY && new RegExp(process.env.ONLY)
const results = []
const cases = []
await Promise.all(Array.from({ length: WORKERS }, async () => {
  const page = await browser.newPage({ viewport: { width: 2000, height: 1125 }, deviceScaleFactor: 1.92 })
  page.on('pageerror', (e) => console.error(e))
  page.on('console', (m) => m.type() === 'error' && !/resolution|diacritics/.test(m.text()) && console.error(m.text()))
  page.on('requestfailed', (r) => console.error('failed', r.url()))
  page.setDefaultTimeout(60_000)
  await page.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto(url + 'blank')
  await page.evaluate(() => import('/src/shot/read.ts'))
  const font = await page.evaluate(async () => {
    const f = new FontFace('EB Garamond', "url('/node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2')")
    document.fonts.add(await f.load())
    return f.status
  })
  if (font !== 'loaded') throw new Error('The font did not load')
  for (let job; (job = jobs.shift()); ) {
    const t = Date.now()
    const c = await job(page)
    if (process.env.DEBUG) console.error('drawn', c.name, Date.now() - t)
    if (only && !only.test(c.group)) continue
    const read = await page.evaluate(async (pictures) => {
      const [{ readPicture }, { combine }] = await Promise.all([import('/src/shot/read.ts'), import('/src/shot/parse.ts')])
      const all = []
      const lines = []
      for (const b of pictures) {
        const got = await readPicture(await (await fetch(`data:image/png;base64,${b}`)).blob())
        all.push(got.relics)
        lines.push(got.lines)
      }
      return { read: combine(all), lines, empty: all.filter((x) => !x.length).length }
    }, c.pictures)
    if (process.env.DEBUG) console.error('read', c.name, Date.now() - t)
    cases.push({ name: c.name, group: c.group, relics: c.relics, lines: read.lines })
    const o = judge(c, read.read, read.empty)
    results.push({ name: c.name, group: c.group, ...o })
    if (o.silent.length || process.env.KEEP) c.pictures.forEach((b, i) => writeFileSync(join(OUT, `${c.name.replace(/\W+/g, '-')}-${i + 1}.jpg`), Buffer.from(b, 'base64')))
  }
}))
await browser.close()
await vite.close()

/* ---------- the report ---------- */
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0)
const share = (a, b) => `${b ? Math.round((1000 * a) / b) / 10 : 0}%`
const groups = [...new Set(results.map((r) => r.group))]
const rows = groups.map((g) => {
  const l = results.filter((r) => r.group === g)
  return [g, l.length, share(sum(l, (r) => (r.whole === r.relics ? 1 : 0)), l.length), share(sum(l, (r) => r.whole), sum(l, (r) => r.relics)), share(sum(l, (r) => r.right), sum(l, (r) => r.lines)), sum(l, (r) => r.marked), sum(l, (r) => r.needless), sum(l, (r) => r.silent.length), `${sum(l, (r) => r.colorRight)} / ${sum(l, (r) => r.colorWrong)} of ${sum(l, (r) => r.relics)}`]
})
const table = [['pictures', 'builds', 'whole build right', 'relics right', 'lines right', 'wrong and marked', 'right but marked', 'WRONG, NOT MARKED', 'color right / wrong'], ...rows.sort((a, b) => a[0].localeCompare(b[0]))]
console.log(table.map((r) => r.join(' | ')).join('\n'))
for (const r of results) for (const s of r.silent) console.log(`${r.name}: ${s}`)
writeFileSync(join(OUT, 'cases.json'), JSON.stringify(cases))
writeFileSync(join(OUT, 'report.json'), JSON.stringify(results, null, 1))
