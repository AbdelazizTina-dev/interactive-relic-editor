/** Reads a picture of the game in the browser. Nothing is sent anywhere: the text reader is part of the site. */
import { createWorker, OEM, PSM } from 'tesseract.js'
import type { Worker } from 'tesseract.js'
import type { Color } from '../core'
import { letters, readLine, relicsIn, delicate, plainOne } from './parse'
import type { Line, Read, ShotRelic } from './parse'

/** A reason the player can act on. */
export class PictureError extends Error {
  override name = 'PictureError'
}

/** Some viewers, such as a preview inside another app, forbid what the text reader is made of. It would then wait forever. */
function allowed() {
  try {
    new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0))
  } catch {
    throw new PictureError('The place this page is open in does not let it read text from pictures. Open it in a browser such as Chrome, Edge or Firefox.')
  }
}

let reader: Promise<Worker> | null = null
/** The reader is large, so it is loaded the first time it is needed. The page may not fetch, hence scripts for all of it. */
function start(): Promise<Worker> {
  reader ??= (async () => {
    const [worker, core, english] = await Promise.all([
      import('tesseract.js/dist/worker.min.js?url'),
      import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
      import('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?inline'),
    ])
    const whole = (url: string) => new URL(url, document.baseURI).href
    const packed = atob(english.default.slice(english.default.indexOf(',') + 1))
    const data = Uint8Array.from(packed, (c) => c.charCodeAt(0))
    // tesseract.js 7 sends this twice: first for the data, then for the name, which it wrongly takes from `data` too.
    const lang: { code: string; data: Uint8Array | string } = { code: 'eng', data }
    const w = await createWorker([lang] as never, OEM.LSTM_ONLY, {
      workerPath: whole(worker.default),
      corePath: whole(core.default),
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: (m) => {
        if (m.status === 'loading language traineddata') lang.data = 'eng'
      },
    })
    return w
  })()
  reader.catch(() => (reader = null))
  return reader
}

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}
const pen = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!

/** Dark text on white: what is brighter than its surroundings, so that the scene behind the menu drops out. */
function clean(img: ImageBitmap, k: number): HTMLCanvasElement {
  const c = canvas(img.width * k, img.height * k)
  const g = pen(c)
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, c.width, c.height)
  const px = g.getImageData(0, 0, c.width, c.height)
  const d = px.data
  const cell = 8
  const w = Math.ceil(c.width / cell)
  const h = Math.ceil(c.height / cell)
  const sum = new Float32Array(w * h)
  const n = new Float32Array(w * h)
  for (let y = 0, i = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++, i += 4) {
      const at = ((y / cell) | 0) * w + ((x / cell) | 0)
      sum[at]! += Math.max(d[i]!, d[i + 1]!, d[i + 2]!)
      n[at]!++
    }
  const mean = sum.map((v, i) => v / n[i]!)
  const back = new Float32Array(w * h)
  const near: number[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      near.length = 0
      for (let v = Math.max(0, y - 4); v <= Math.min(h - 1, y + 4); v++) for (let u = Math.max(0, x - 4); u <= Math.min(w - 1, x + 4); u++) near.push(mean[v * w + u]!)
      near.sort((a, b) => a - b)
      back[y * w + x] = near[near.length >> 1]!
    }
  for (let y = 0, i = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++, i += 4) {
      const fx = Math.max(0, Math.min(w - 1.001, x / cell - 0.5))
      const fy = Math.max(0, Math.min(h - 1.001, y / cell - 0.5))
      const u = fx | 0
      const v = fy | 0
      const at = v * w + u
      const right = Math.min(u + 1, w - 1) - u
      const down = (Math.min(v + 1, h - 1) - v) * w
      const top = back[at]! + (back[at + right]! - back[at]!) * (fx - u)
      const low = back[at + down]! + (back[at + down + right]! - back[at + down]!) * (fx - u)
      const lit = Math.max(d[i]!, d[i + 1]!, d[i + 2]!) - (top + (low - top) * (fy - v))
      d[i] = d[i + 1] = d[i + 2] = 255 - Math.max(0, Math.min(255, lit * 2.2))
    }
  g.putImageData(px, 0, 0)
  return c
}

/** The color of the light in the middle of a relic's picture, left of its effects. */
function colorAt(img: ImageBitmap, r: ShotRelic): Color | null {
  if (!r.at) return null
  const { x, y, step } = r.at
  const { x: mx, y: my, size } = r.at.art ?? { x: x - step * 1.95, y: y + step * 0.85, size: step * 0.8 }
  const left = mx - size / 2
  const top = my - size / 2
  if (left < 0 || top < 0) return null
  const c = canvas(24, 24)
  const g = pen(c)
  g.drawImage(img, left, top, size, size, 0, 0, 24, 24)
  const d = g.getImageData(0, 0, 24, 24).data
  const votes = [0, 0, 0, 0]
  for (let i = 0; i < d.length; i += 4) {
    const [R, G, B] = [d[i]!, d[i + 1]!, d[i + 2]!]
    const hi = Math.max(R, G, B)
    const span = hi - Math.min(R, G, B)
    if (hi < 90 || span < 45) continue
    const hue = (((hi === R ? (G - B) / span : hi === G ? 2 + (B - R) / span : 4 + (R - G) / span) * 60) + 360) % 360
    const k = hue < 20 || hue > 330 ? 0 : hue < 70 ? 2 : hue < 175 ? 3 : hue < 260 ? 1 : -1
    // The wire around deep relics is blue whatever their color, so blue counts for less.
    if (k >= 0) votes[k]! += span * hi * (k === 1 ? 0.45 : 1)
  }
  const best = votes.indexOf(Math.max(...votes))
  return votes[best]! > 0 ? (best as Color) : null
}

export interface Picture {
  relics: ShotRelic[]
  /** Every line that was read, for tests of parse.ts without pictures. */
  lines: Line[]
  /** The text is so small that whole lines may be missing. */
  small: boolean
  /** Cut from the picture, to compare with what was read. By line. */
  cut: Map<Line, string>
}

/** Whether something stands behind a name, such as a number that could not be read. */
function inked(strip: HTMLCanvasElement, x: number, y: number, h: number, k: number): boolean {
  const w = Math.min(strip.width - x, h * k * 2)
  if (w < h * k * 0.5) return false
  const d = pen(strip).getImageData(x, y * k, w, h * k).data
  let dark = 0
  for (let i = 0; i < d.length; i += 4) if (d[i]! < 130) dark++
  return dark / (d.length / 4) > 0.03
}

/** Looks closer at every line that is unsure, seems empty or would become another effect by a small mistake. */
async function again(img: ImageBitmap, worker: Worker, relics: ShotRelic[]) {
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE })
  const look = async (r: ShotRelic, was: Read, curse: boolean): Promise<Read> => {
    if (!was.line || (was.id && was.sure && !delicate(was.id))) return was
    const { x, y, h } = was.line
    const left = Math.max(0, x - h * 0.6)
    const top = Math.max(0, y - h * 0.8)
    const c = canvas(Math.min(img.width - left, h * 46), Math.min(img.height - top, h * 2.6))
    pen(c).drawImage(img, -left, -top)
    const part = await createImageBitmap(c)
    // The reader was trained on letters about 30 pixels high.
    const k = Math.max(1, Math.min(4, 34 / h))
    const strip = clean(part, k)
    const { data } = await worker.recognize(strip, {}, { blocks: true, text: true })
    part.close()
    const now = readLine(data.text.trim(), r.deep, curse, was.line)
    // Both looks have to agree on the number behind the name.
    const end = data.blocks?.at(-1)?.paragraphs.at(-1)?.lines.at(-1)?.words.at(-1)?.bbox
    if (was.id && now?.id === was.id && plainOne(was.id) && end && inked(strip, end.x1 + h * k * 0.25, y - top, h, k)) return { ...was, sure: false }
    if (was.sure && was.id) return now?.id === was.id && now.sure ? was : { ...was, sure: false }
    if (now && (now.sure || !was.id)) return was.loose ? { ...now, sure: false, loose: true } : now
    return !was.id && data.confidence > 45 && letters((data.text.match(/[a-z]{4,}/gi) ?? []).join('')) > 7 ? { ...was, sure: false, text: data.text.trim() } : was
  }
  for (const r of relics) {
    for (const i of [0, 1, 2]) {
      r.effects[i] = await look(r, r.effects[i]!, false)
      r.curses[i] = await look(r, r.curses[i]!, true)
    }
  }
}

/** Lines as they stand in the picture, all measured alike: an icon read as part of the text must not make it taller. */
function tidy(found: { text: string; bbox: Bbox; baseline: { y0: number; y1: number }; words: { text: string; bbox: Bbox }[] }[], k: number): Line[] {
  const all = found.map((l) => {
    const words = l.words.filter((w) => /[a-z]{2}/i.test(w.text))
    // Stray marks make a line look taller than its text.
    const tall = words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b)
    return { text: l.text.trim(), x: (words[0]?.bbox ?? l.bbox).x0, end: l.bbox.x1, y: l.bbox.y0, base: (l.baseline.y0 + l.baseline.y1) / 2, h: tall[tall.length >> 1] ?? l.bbox.y1 - l.bbox.y0 }
  })
  const usual = all.filter((l) => letters(l.text) > 11).map((l) => l.h).sort((a, b) => a - b)
  const h = usual[Math.floor(usual.length * 0.3)] ?? 0
  const out: typeof all = []
  for (const l of all.sort((a, b) => a.x - b.x)) {
    if (letters(l.text) > 11 || (l.h > h * 0.6 && l.h < h * 1.9)) [l.y, l.h] = [l.base - h, h]
    // One line read as two pieces.
    const left = out.find((o) => Math.abs(o.y - l.y) < h * 0.4 && l.x > o.end - h && l.x - o.end < h * 1.5 && letters(o.text) > 2 && letters(l.text) > 2)
    if (left) [left.text, left.end] = [`${left.text} ${l.text}`, l.end]
    else out.push(l)
  }
  return out.map((l) => ({ text: l.text, x: l.x / k, y: l.y / k, h: l.h / k }))
}
interface Bbox { x0: number; y0: number; x1: number; y1: number }

export async function readPicture(file: Blob): Promise<Picture> {
  allowed()
  const img = await createImageBitmap(file).catch(() => {
    throw new PictureError('This kind of picture cannot be opened here. Save it as PNG or JPEG and try again.')
  })
  const worker = await start().catch((e: unknown) => {
    console.error(e)
    throw new PictureError('The text reader did not start. Reload the page, or open it in a browser such as Chrome, Edge or Firefox.')
  })
  const first = Math.max(0.6, Math.min(3.3, 2800 / img.width))
  let relics: ShotRelic[] = []
  let lines: Line[] = []
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
  for (const k of [first, first * 1.5]) {
    if (img.width * img.height * k * k > 24e6) break
    const { data } = await worker.recognize(clean(img, k), {}, { blocks: true, text: false })
    lines = tidy((data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)), k)
    relics = relicsIn(lines)
    if (relics.length) break
  }
  await again(img, worker, relics)
  // Text this small is often misread, or not seen at all.
  const small = relics.some((r) => r.at && r.at.h < 8.5)
  const tiny = relics.some((r) => r.at && r.at.h < 7.3)
  if (small) for (const r of relics) for (const x of [...r.effects, ...r.curses.filter((c) => c.id)]) if (tiny || !x.id) x.sure = false
  const cut = new Map<Line, string>()
  for (const r of relics) {
    r.color ??= colorAt(img, r)
    if (!r.at) continue
    const { x, y, step, h, even } = r.at
    const show = (line: Line | null, at: number) => {
      if (!line) return
      const c = canvas(h * 37, h * 1.9)
      pen(c).drawImage(img, -(x - h * 0.4), -(even ? at : line.y) + h * 0.45)
      cut.set(line, c.toDataURL('image/webp', 0.8))
    }
    r.effects.forEach((e, i) => show(e.line, y + i * step))
    r.curses.forEach((e, i) => show(e.line, y + (i + 0.48) * step))
  }
  img.close()
  return { relics, lines, small, cut }
}
