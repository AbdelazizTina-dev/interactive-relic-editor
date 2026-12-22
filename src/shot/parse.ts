/** Turns lines of text read from a picture of the game into relics. Knows nothing about pictures or the page. */
import { EFFECTS, UNIQUE_RELICS } from '../core'
import type { Color, Effect, Triple } from '../core'

export interface Line {
  text: string
  x: number
  y: number
  h: number
}
export interface Read {
  /** 0 if nothing fitting was found. */
  id: number
  /** False if a person should look at it. */
  sure: boolean
  text: string
  line: Line | null
}
export interface ShotRelic {
  /** 0 to 5: the loadout slot it belongs in. */
  slot: number
  deep: boolean
  color: Color | null
  effects: [Read, Read, Read]
  curses: [Read, Read, Read]
  /** The one of a kind relic these effects belong to, or 0. */
  unique: number
  /** Where its first effect stands, how far its lines are apart (measured if `even`, else a guess) and how high they are. */
  at: { x: number; y: number; step: number; h: number; even: boolean } | null
}
export const nothing = (): Read => ({ id: 0, sure: true, text: '', line: null })

/* ---------- which effect a line names ---------- */
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const tierOf = (s: string): [string, number] => {
  const m = /^(.*?)\s*\+\s?(\d)\D*$/.exec(s)
  return m ? [m[1]!, +m[2]!] : [s, 0]
}
interface Name {
  key: string
  curse: boolean
  /** Effects with this name, by tier. */
  tiers: Map<number, Effect[]>
}
const NAMES: Name[] = (() => {
  const all = new Map<string, Name>()
  for (const f of EFFECTS.values()) {
    if (!f.known) continue
    const [base, n] = tierOf(f.name)
    const key = plain(base)
    const id = key + (f.curse ? '~' : '')
    if (!all.has(id)) all.set(id, { key, curse: f.curse, tiers: new Map() })
    const tiers = all.get(id)!.tiers
    tiers.set(n, [...(tiers.get(n) ?? []), f])
  }
  return [...all.values()].filter((n) => n.key.length > 2)
})()

/** How alike two texts are, 1 for equal. Gives up early once it cannot reach `least`. */
export function likeness(a: string, b: string, least = 0): number {
  const long = Math.max(a.length, b.length)
  if (!long) return 1
  const most = Math.floor(long * (1 - least))
  if (Math.abs(a.length - b.length) > most) return 0
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    let low = i
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      next.push(v)
      if (v < low) low = v
    }
    if (low > most) return 0
    row = next
  }
  return 1 - row[b.length]! / long
}

interface Hit {
  name: Name
  tier: number
  score: number
  sure: boolean
}
const LEAST = 0.72
/** The effect a text names. The icon in front of it is often read as a few stray letters, so the start may be dropped. */
export function recognize(text: string): Hit | null {
  const words = text.trim().split(/\s+/)
  let best: Hit | null = null
  let second = 0
  for (let skip = 0; skip <= Math.min(3, words.length - 1); skip++) {
    // Only short bits can be what is left of an icon.
    if (skip && plain(words[skip - 1]!).length > 3) break
    const [base, tier] = tierOf(words.slice(skip).join(' '))
    const key = plain(base)
    if (key.length < 3) continue
    for (const name of NAMES) {
      // Stray marks easily look like a short name.
      const least = name.key.length < 8 ? 0.85 : LEAST
      const score = likeness(key, name.key, least)
      if (score < least) continue
      if (!best || score > best.score) {
        if (best && best.name !== name) second = Math.max(second, best.score)
        best = { name, tier, score, sure: false }
      } else if (name !== best.name) second = Math.max(second, score)
    }
  }
  if (!best) return null
  const known = best.name.tiers.has(best.tier)
  // A number that got lost would silently make a weaker relic, so anything after the name that is not clearly a tier is doubted.
  const tail = best.tier || best.name.tiers.size === 1 || /[a-z\]")][\s.]*$/i.test(text.trim())
  best.sure = known && !!tail && best.score > 0.9 && best.score - second > 0.02
  return best
}

const bits = (deep: boolean) => (deep ? 0b11100 : 0b00011)
function idFor(hit: Hit, deep: boolean): number {
  const list = hit.name.tiers.get(hit.tier) ?? [...hit.name.tiers.values()][0]!
  return (list.find((f) => f.pools & bits(deep)) ?? list.find((f) => f.pools) ?? list[0]!).id
}

/* ---------- which relic it belongs to ---------- */
interface Found extends Hit {
  line: Line
  text: string
}
const slotLine = (s: string) => {
  const m = /^\W*s[li1|]o[tc]\s*([1-6])\W*$/i.exec(s.trim())
  return m ? +m[1]! : 0
}

/** Lines that name an effect. Long names take two lines on screen, so neighbors are tried together. */
function named(lines: Line[]): Found[] {
  const rows = [...lines].sort((a, b) => a.y - b.y)
  const out: Found[] = []
  const used = new Set<Line>()
  for (const l of rows) {
    if (used.has(l) || slotLine(l.text)) continue
    const one = recognize(l.text)
    const below = rows.find((x) => !used.has(x) && x.y > l.y + l.h * 0.5 && x.y - l.y < Math.min(l.h, x.h) * 2.4 && Math.abs(x.x - l.x) < Math.min(l.h, x.h) * 3 && !slotLine(x.text))
    const two = below && recognize(`${l.text} ${below.text}`)
    if (below && two && two.score > Math.max(one?.score ?? 0, recognize(below.text)?.score ?? 0) + 0.04) {
      used.add(below)
      out.push({ ...two, line: { ...l, h: below.y + below.h - l.y }, text: `${l.text} ${below.text}` })
    } else if (one) out.push({ ...one, line: l, text: l.text })
  }
  return out
}

/** Pictures are often put side by side, so text is split into columns first. */
function columns(found: Found[]): Found[][] {
  const out: Found[][] = []
  for (const f of [...found].sort((a, b) => a.line.x - b.line.x)) {
    const last = out.at(-1)
    if (last && f.line.x - last.at(-1)!.line.x < f.line.h * 9) last.push(f)
    else out.push([f])
  }
  return out.map((c) => c.sort((a, b) => a.line.y - b.line.y))
}

/** Distance between two relics, in steps of one effect, on the game's screens: ritual, status and preset. */
const PITCHES = [3.26, 3.57, 3.69, 4.04]
interface Block {
  rows: Found[]
  /** Where its first effect stands and how far effects are apart. A step of 0 is not known. */
  top: number
  step: number
}
/** Tells the relics of a column apart by the regular distances between their effects. */
function blocks(rows: Found[]): Block[] {
  if (!rows.length) return []
  const y = rows.map((r) => r.line.y)
  if (rows.length < 2) return [{ rows, top: y[0]!, step: 0 }]
  // Two pages stacked in one picture: the empty space between them is the widest.
  if (rows.length > 9) {
    const cut = y.slice(1).reduce((at, v, i) => (v - y[i]! > y[at]! - y[at - 1]! ? i + 1 : at), 1)
    return [...blocks(rows.slice(0, cut)), ...blocks(rows.slice(cut))]
  }
  const gaps = y.slice(1).map((v, i) => v - y[i]!)
  let best = { cost: Infinity, block: [] as number[], step: 0, pitch: 0, first: 0 }
  for (const gap of gaps)
    for (const part of [1, 2])
      for (const pitch of PITCHES)
        for (const first of [0, 1, 2]) {
          const step = gap / part
          if (step < rows[0]!.line.h * 1.2) continue
          let cost = first * 0.08 + (part - 1) * 0.05
          const block: number[] = []
          const seen = new Set<string>()
          for (const v of y) {
            const t = (v - y[0]!) / step + first
            let near = { off: Infinity, b: 0, row: 0 }
            for (let b = 0; b < 3; b++)
              for (let row = 0; row < 3; row++) {
                const off = Math.abs(t - b * pitch - row)
                if (off < near.off) near = { off, b, row }
              }
            cost += Math.min(1, near.off * 3)
            if (seen.has(`${near.b}${near.row}`)) cost += 2
            seen.add(`${near.b}${near.row}`)
            block.push(near.b)
          }
          if (cost < best.cost) best = { cost, block, step, pitch, first }
        }
  if (!best.step) return [{ rows, top: y[0]!, step: 0 }]
  const out: Block[] = []
  for (const b of [...new Set(best.block)].sort()) out.push({ rows: rows.filter((_, i) => best.block[i] === b), top: y[0]! + (b * best.pitch - best.first) * best.step, step: best.step })
  return out
}

/** Relics by their "Slot 4" labels. One label that was not read is worked out from the others. */
function labeled(col: Found[], labels: { n: number; l: Line }[]): (Block & { slot: number })[] {
  const [a, z] = [labels[0]!, labels.at(-1)!]
  const pitch = (z.l.y - a.l.y) / (z.n - a.n)
  if (!(pitch > a.l.h * 3)) return []
  const page = a.n > 3 ? 3 : 0
  return [0, 1, 2].flatMap((i) => {
    const from = a.l.y + (page + i + 1 - a.n) * pitch
    const rows = col.filter((f) => f.line.y > from && f.line.y < from + pitch)
    const step = pitch / 3.57
    return rows.length ? [{ rows, slot: page + i, top: from + 0.63 * step, step }] : []
  })
}

const uniqueNamed = (names: string[]) => UNIQUE_RELICS.find((u) => names.length === u.effects.filter(Boolean).length && u.effects.every((id) => !id || names.includes(EFFECTS.get(id)?.name ?? '')))

const toRead = (f: Found, deep: boolean): Read => ({ id: idFor(f, deep), sure: f.sure, text: f.text, line: f.line })
/** Reads one line again, for example from a larger cut of the picture. */
export function readLine(text: string, deep: boolean, curse: boolean, line: Line): Read | null {
  const hit = recognize(text)
  return hit && hit.name.curse === curse ? toRead({ ...hit, text, line }, deep) : null
}
/** Whether the effect comes in several strengths, so that a misread number would go unnoticed. */
export const tiered = (id: number) => TIERED.has(EFFECTS.get(id)?.name.replace(/ \+\d$/, '') ?? '')
const TIERED = new Set([...EFFECTS.values()].filter((f) => / \+\d$/.test(f.name)).map((f) => f.name.replace(/ \+\d$/, '')))
export const letters = (s: string) => s.replace(/[^a-z]/gi, '').length

/** The value that this part of the list stays below. */
const part = (list: number[], share: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * share)] ?? 0

/** Every relic in one picture. `slot` is a guess from the labels and the order. */
export function relicsIn(lines: Line[]): ShotRelic[] {
  const labels = lines.flatMap((l) => (slotLine(l.text) ? [{ n: slotLine(l.text), l }] : []))
  const deepPage = lines.some((l) => /dep\w*\s+relics/i.test(l.text))
  const groups: (Block & { slot: number | null; x: number; h: number })[] = []
  for (const col of columns(named(lines))) {
    const mine = labels.filter(({ l }) => Math.abs(l.x - col[0]!.line.x) < l.h * 9).sort((a, b) => a.l.y - b.l.y)
    // Pages stacked in one picture each have their own three labels.
    const pages = [mine.filter((x) => x.n < 4), mine.filter((x) => x.n > 3)].filter((p) => p.length > 1)
    const byLabel = pages.flatMap((p) => labeled(col, p))
    const rest = col.filter((f) => !byLabel.some((b) => b.rows.includes(f)))
    // Lines far from a labeled page only matter if they make up another page.
    const main = rest.filter((f) => !f.name.curse)
    // The icon in front is sometimes read as part of the text, which moves the start to the left, never to the right.
    const x = part(col.map((f) => f.line.x), 0.65)
    const h = part(col.map((f) => f.line.h), 0.5)
    groups.push(...byLabel.map((b) => ({ ...b, x, h })))
    if (!main.length) continue
    const parts = blocks(main)
    const single = mine.filter((x) => !pages.flat().includes(x))
    const start = single[0] ? single[0].n - 1 : null
    parts.forEach((one, i) => {
      const from = one.rows[0]!.line.y
      const to = parts[i + 1]?.rows[0]!.line.y ?? Infinity
      const rows = rest.filter((f) => f.line.y >= from && f.line.y < to)
      // One relic alone, as when only the chosen one is described, keeps the slot it is labeled with.
      const slot = start === null ? null : parts.length > 1 ? (start > 2 ? 3 : 0) + i : start
      groups.push({ ...one, rows, slot, x, h })
    })
  }
  let next = deepPage ? 3 : 0
  return groups.slice(0, 6).map(({ rows, slot, top, step, x, h }) => {
    const main = rows.filter((f) => !f.name.curse).slice(0, 3)
    const place = slot ?? next
    next = place + 1
    const deep = place > 2 || rows.some((f) => f.name.curse) || (main.length > 0 && main.some((f) => [...f.name.tiers.values()].flat().every((e) => e.pools && !(e.pools & bits(false)))))
    const effects = [nothing(), nothing(), nothing()] as ShotRelic['effects']
    const curses = [nothing(), nothing(), nothing()] as ShotRelic['curses']
    let last = -1
    for (const [i, f] of main.entries()) {
      const at = step ? Math.round((f.line.y - top) / step) : i
      last = Math.min(3 - main.length + i, Math.max(last + 1, at))
      effects[last] = toRead(f, deep)
    }
    // Places without an effect: empty in the game, or text that could not be read. The gap before a later effect cannot be empty.
    if (step)
      effects.forEach((e, i) => {
        if (e.id) return
        const y = top + i * step
        const there = lines.find((l) => Math.abs(l.y - y) < step * 0.3 && Math.abs(l.x - x) < h * 4 && letters(l.text) > 4)
        effects[i] = { id: 0, sure: i > last && !there, text: there?.text ?? '', line: { text: '', x, y, h } }
      })
    for (const f of rows) {
      if (!f.name.curse) continue
      const i = effects.findLastIndex((m) => m.id && m.line!.y < f.line.y)
      if (i >= 0) curses[i] = toRead(f, true)
    }
    if (deep)
      effects.forEach((e, i) => {
        if (!curses[i]!.id && EFFECTS.get(e.id)?.needsCurse) curses[i] = { id: 0, sure: false, text: '', line: step ? { text: '', x, y: e.line!.y + step * 0.48, h } : null }
      })
    const unique = uniqueNamed(effects.filter((e) => e.id).map((e) => EFFECTS.get(e.id)!.name))
    if (unique) unique.effects.forEach((id, i) => id && (effects[i] = { ...(effects.find((e) => EFFECTS.get(e.id)?.name === EFFECTS.get(id)?.name) ?? effects[i]!), id }))
    return { slot: place, deep: unique?.deep ?? deep, color: unique?.color ?? null, effects, curses, unique: unique?.itemId ?? 0, at: { x, y: step ? top : (main[0] ?? rows[0]!).line.y, step: step || h * 4, h, even: !!step } }
  })
}

/** Puts the relics of several pictures into one loadout. Two pictures of three are the upper and the lower row. */
export function combine(pictures: ShotRelic[][]): ShotRelic[] {
  const out: ShotRelic[] = []
  const text = (r: ShotRelic) => triple(r.effects).join()
  for (const all of pictures) {
    // The same page twice, as in two frames of one video, counts once.
    const relics = all.filter((r) => r.effects.some((e) => e.id) && !out.some((o) => o.slot % 3 === r.slot % 3 && text(o) === text(r)))
    const taken = (s: number) => out.some((r) => r.slot === s)
    const clash = relics.some((r) => taken(r.slot))
    const shift = clash && relics.every((r) => r.slot < 3 && !taken(r.slot + 3)) ? 3 : 0
    for (const r of relics) {
      let slot = r.slot + shift
      if (slot > 5 || taken(slot)) slot = [0, 1, 2, 3, 4, 5].find((s) => !taken(s) && s > 2 === r.deep) ?? -1
      if (slot >= 0) out.push({ ...r, slot, deep: slot > 2 })
    }
  }
  // The game shows three slots at a time, so a slot nothing was read for is shown as well.
  for (let s = 0; s < 6; s++)
    if (!out.some((r) => r.slot === s) && out.some((r) => r.slot > 2 === s > 2))
      out.push({ slot: s, deep: s > 2, color: null, effects: [nothing(), nothing(), nothing()], curses: [nothing(), nothing(), nothing()], unique: 0, at: null })
  return out.sort((a, b) => a.slot - b.slot)
}

export const triple = (x: [Read, Read, Read]) => x.map((r) => r.id) as Triple
