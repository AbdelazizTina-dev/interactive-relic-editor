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
  /** The text may be right, but it could belong to another relic. */
  loose?: boolean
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
  at: { x: number; y: number; step: number; h: number; even: boolean; art?: { x: number; y: number; size: number } } | null
  /** The picture does not tell whether it shows slots 1 to 3 or 4 to 6. */
  guessed: boolean
}
export const nothing = (): Read => ({ id: 0, sure: true, text: '', line: null })

/* ---------- which effect a line names ---------- */
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const tierOf = (s: string): [string, number] => {
  const m = /^(.*?)\s*\+\s?(\d)\W{0,6}$/.exec(s)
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
  /** Letters that differ from the best name, and from the next best one. */
  let off = Infinity
  let nextOff = Infinity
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
      const d = Math.round((1 - score) * Math.max(key.length, name.key.length))
      if (!best || d < off || (d === off && score > best.score)) {
        if (best && best.name !== name) nextOff = Math.min(nextOff, off)
        best = { name, tier, score, sure: false }
        off = d
      } else if (name !== best.name) nextOff = Math.min(nextOff, d)
    }
  }
  if (!best) return null
  const known = best.name.tiers.has(best.tier)
  // A number that got lost would silently make a weaker relic, so anything after the name that is not clearly a tier is doubted.
  const tail = best.tier || best.name.tiers.size === 1 || /[a-z\]")][\s.]*$/i.test(text.trim())
  // "HP" and "FP" names differ by one letter, so a name with a mistake in it has to be far from every other.
  best.sure = known && !!tail && best.score > 0.9 && (!off || nextOff - off > 1)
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
    // A curse stands beside its effect where there is room.
    const [, front, back] = /^(.{6,}?)\s+[|[\]lI!]+\s+(.{6,})$/.exec(l.text) ?? []
    const effect = front && recognize(front)
    if (effect && back) {
      const under = rows.find((x) => !used.has(x) && x.y > l.y + l.h * 0.5 && x.y - l.y < l.h * 2.4 && Math.abs(x.x - l.x) < l.h * 3)
      const whole = under && recognize(`${back} ${under.text}`)
      const part = recognize(back)
      const curse = whole && whole.score > (part?.score ?? 0) + 0.04 ? whole : part
      if (curse?.name.curse) {
        if (under && curse === whole) used.add(under)
        out.push({ ...effect, line: l, text: front }, { ...curse, line: { ...l, y: l.y + l.h * 0.3 }, text: back })
        continue
      }
    }
    const one = recognize(l.text)
    const below = rows.find((x) => !used.has(x) && x.y > l.y + l.h * 0.5 && x.y - l.y < Math.min(l.h, x.h) * 2.4 && Math.abs(x.x - l.x) < Math.min(l.h, x.h) * 3 && !slotLine(x.text))
    const two = below && recognize(`${l.text} ${below.text}`)
    if (below && two && two.score > Math.max(one?.score ?? 0, recognize(below.text)?.score ?? 0) + 0.04) {
      used.add(below)
      out.push({ ...two, line: l, text: `${l.text} ${below.text}` })
    } else if (one) out.push({ ...one, line: l, text: l.text })
  }
  return out
}

/** A few drawbacks are both an effect of old relics and a curse. Close under another effect, it is the curse. */
function drawbacks(found: Found[]): Found[] {
  return found.map((f) => {
    const twin = !f.name.curse && NAMES.find((n) => n.curse && n.key === f.name.key)
    const above = twin && found.some((o) => o !== f && o.line.y < f.line.y && f.line.y - o.line.y < f.line.h * 2.8 && Math.abs(o.line.x - f.line.x) < f.line.h * 6)
    return twin && above ? { ...f, name: twin } : f
  })
}

/** Pictures are often put side by side, so text is split into columns first. */
function columns(found: Found[]): Found[][] {
  const out: Found[][] = []
  for (const f of [...found].sort((a, b) => a.line.x - b.line.x)) {
    const last = out.at(-1)
    if (last && f.line.x - last.at(-1)!.line.x < f.line.h * 16) last.push(f)
    else out.push([f])
  }
  // A line read together with the picture beside it seems to start there. It belongs to the column on its right.
  for (const c of [...out]) {
    const [f] = c
    if (c.length > 1 || f!.sure) continue
    const home = out.filter((o) => o.length > 2 && o[0]!.line.x > f!.line.x && o[0]!.line.x - f!.line.x < o[0]!.line.h * 35)[0]
    if (!home) continue
    out.splice(out.indexOf(c), 1)
    const { x, h } = home[home.length >> 1]!.line
    if (home.every((o) => Math.abs(o.line.y - f!.line.y) > h * 1.5)) home.push({ ...f!, line: { ...f!.line, x, h } })
  }
  // What stands right under an effect is the rest of its name, not another effect.
  return out.map((c) => {
    const rows = c.sort((a, b) => a.line.y - b.line.y)
    return rows.filter((f, i) => {
      const above = rows.slice(0, i).findLast((o) => !o.name.curse)
      if (f.name.curse || !above || f.line.y - above.line.y > Math.min(f.line.h, above.line.h) * 2.4 || (f.sure && f.name.key.length > 9)) return true
      above.sure = false
      return false
    })
  })
}

/** Distance between two relics, in steps of one effect, on the game's screens. */
const RITUAL = 3.26
const PRESET = 4.04
const PITCHES = [RITUAL, 3.57, 3.69, PRESET]
/** Something with a fixed place on a screen, and how many steps below it the first effect stands. */
interface Anchor {
  y: number
  below: number
  pitch: number
}
const ritualLabel = (l: Line): Anchor => ({ y: l.y, below: 2.93, pitch: RITUAL })
/** On the status screen every relic has its own label. */
const statusLabel = (l: Line, n: number): Anchor => ({ y: l.y, below: 0.61 - ((n - 1) % 3) * 3.63, pitch: 3.63 })
const presetTitle = (l: Line): Anchor => ({ y: l.y, below: 1.04, pitch: PRESET })
/** Where the relics of a page stand. */
interface Grid {
  top: number
  step: number
  pitch: number
}
interface Block {
  rows: Found[]
  /** Which of the three relics of a page this is. */
  nth: number
  /** Where its first effect stands and how far effects are apart. A step of 0 is not known. */
  top: number
  step: number
}
interface Fit {
  blocks: Block[]
  /** Lines that could as well belong to another relic. */
  loose: Set<Found>
  /** The first effect stands where the anchor says. */
  anchored: boolean
  grid: Grid | null
}
/** Tells the relics of one page apart by the regular distances between their effects. */
function fit(rows: Found[], h: number, pitches: number[], anchor: Anchor | null, other: Grid | null): Fit {
  const y = rows.map((r) => r.line.y)
  const alone: Fit = { blocks: [{ rows, nth: 0, top: y[0]!, step: 0 }], loose: new Set(), anchored: false, grid: null }
  interface Try { cost: number; at: number[]; top: number; step: number; pitch: number; anchored: boolean }
  const tries = new Map<string, Try>()
  const test = (top: number, step: number, pitch: number) => {
    if (step < h * 2.9 || step > h * 5.4) return
    const anchored = !!anchor && Math.abs(pitch - anchor.pitch) < 0.1 && Math.abs((top - anchor.y) / step - anchor.below) < 0.3
    // Another page beside this one has the same places.
    const alike = !!other && pitch === other.pitch && Math.abs(top - other.top) < step * 0.35 && Math.abs(step / other.step - 1) < 0.06
    let cost = (anchored ? -1 : 0) - (alike ? 1.5 : 0)
    const at: number[] = []
    for (const v of y) {
      const t = (v - top) / step
      let near = { off: Infinity, place: 0 }
      for (let place = 0; place < 9; place++) {
        const off = Math.abs(t - ((place / 3) | 0) * pitch - (place % 3))
        if (off < near.off) near = { off, place }
      }
      cost += Math.min(1.5, near.off * near.off * 25) + (at.includes(near.place) ? 2 : 0)
      at.push(near.place)
    }
    // The game fills a relic from the top, and most slots have a relic.
    for (const b of [0, 1, 2]) {
      const mine = at.filter((p) => ((p / 3) | 0) === b).map((p) => p % 3)
      cost += mine.length ? (Math.max(...mine) + 1 - new Set(mine).size) * 0.5 : 0.25
    }
    const key = at.join()
    if (cost < (tries.get(key)?.cost ?? Infinity)) tries.set(key, { cost, at, top, step, pitch, anchored })
  }
  for (const pitch of pitches) {
    const place = (p: number) => ((p / 3) | 0) * pitch + (p % 3)
    for (let i = 0; i < y.length; i++) {
      for (let j = i + 1; j < y.length; j++)
        for (let a = 0; a < 9; a++)
          for (let b = a + 1; b < 9; b++) {
            const step = (y[j]! - y[i]!) / (place(b) - place(a))
            test(y[i]! - place(a) * step, step, pitch)
          }
if (anchor && Math.abs(pitch - anchor.pitch) < 0.1) for (let a = 0; a < 9; a++) {
        const step = (y[i]! - anchor.y) / (anchor.below + place(a))
        test(y[i]! - place(a) * step, step, pitch)
      }
    }
  }
  if (other) test(other.top, other.step, other.pitch)
  const best = [...tries.values()].sort((a, b) => a.cost - b.cost)[0]
  if (!best || best.cost > rows.length * 0.6 + 0.5) return { ...alone, loose: new Set(rows.length > 1 ? rows : []) }
  const relic = (t: Try) => t.at.map((p) => (p / 3) | 0)
  const mine = relic(best)
  const loose = new Set<Found>()
  for (const t of tries.values()) if (t.cost < best.cost + 0.4 && new Set([...relic(t), ...mine]).size > 1 && new Set(mine).size + new Set(relic(t)).size > 2) relic(t).forEach((b, i) => b !== mine[i] && loose.add(rows[i]!))
  return {
    blocks: [0, 1, 2].flatMap((b) => (mine.includes(b) ? [{ rows: rows.filter((_, i) => mine[i] === b), nth: b, top: best.top + b * best.pitch * best.step, step: best.step }] : [])),
    // The screen is known, but the lines do not stand where they should.
    loose: anchor && !best.anchored ? new Set(rows) : loose,
    anchored: best.anchored,
    grid: best,
  }
}
/** Two pages stacked in one picture have the widest empty space between them. */
function pagesOf(rows: Found[], h: number): Found[][] {
  if (rows.length < 2 || (rows.length <= 9 && rows.at(-1)!.line.y - rows[0]!.line.y < h * 5.4 * 10.3)) return rows.length ? [rows] : []
  const cut = rows.slice(1).reduce((at, r, i) => (r.line.y - rows[i]!.line.y > rows[at]!.line.y - rows[at - 1]!.line.y ? i + 1 : at), 1)
  return [...pagesOf(rows.slice(0, cut), h), ...pagesOf(rows.slice(cut), h)]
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
    return rows.length ? [{ rows, slot: page + i, nth: i, top: from + 0.63 * step, step }] : []
  })
}

const uniqueNamed = (names: string[]) => UNIQUE_RELICS.find((u) => [...names].sort().join() === u.effects.filter(Boolean).map((id) => EFFECTS.get(id)?.name).sort().join())

const toRead = (f: Found, deep: boolean): Read => ({ id: idFor(f, deep), sure: f.sure, text: f.text, line: f.line })
/** Reads one line again, for example from a larger cut of the picture. */
export function readLine(text: string, deep: boolean, curse: boolean, line: Line): Read | null {
  const hit = recognize(text)
  return hit && hit.name.curse === curse ? toRead({ ...hit, text, line }, deep) : null
}
/** Whether a small misreading would turn this effect into another one: it comes in several strengths, or a name is nearly the same. */
export function delicate(id: number): boolean {
  const f = EFFECTS.get(id)
  if (!f) return false
  const [base] = tierOf(f.name)
  const key = plain(base)
  if (!DELICATE.has(key)) DELICATE.set(key, NAMES.some((n) => (n.key === key ? [...n.tiers.keys()].some((t) => t > 0) : Math.abs(n.key.length - key.length) < 3 && likeness(n.key, key, 1 - 2.5 / key.length) >= 1 - 2.5 / Math.max(n.key.length, key.length))))
  return DELICATE.get(key)!
}
/** An effect without a number that also exists with one. */
export const plainOne = (id: number) => {
  const [base, tier] = tierOf(EFFECTS.get(id)?.name ?? '')
  return !tier && [...(NAMES.find((n) => n.key === plain(base) && !n.curse)?.tiers.keys() ?? [])].some((t) => t > 0)
}
const DELICATE = new Map<string, boolean>()
export const letters = (s: string) => s.replace(/[^a-z]/gi, '').length

/** The value that this part of the list stays below. */
const part = (list: number[], share: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * share)] ?? 0

const TITLES = ['burning', 'drizzly', 'luminous', 'tranquil']
/** Every relic in one picture. `slot` is a guess from the labels, the order and what the relics hold. */
export function relicsIn(lines: Line[]): ShotRelic[] {
  const labels = lines.flatMap((l) => (slotLine(l.text) ? [{ n: slotLine(l.text), l }] : []))
  const says = (what: RegExp) => lines.some((l) => what.test(l.text))
  const rites = says(/relic\s+rites|all\s+relics/i)
  const pitches = says(/all\s+presets/i) ? [PRESET] : rites ? [RITUAL] : PITCHES
  type Group = Block & { slot: number | null; page: number; x: number; h: number; loose: Set<Found>; art?: { x: number; y: number; size: number } }
  let groups: Group[] = []
  let page = 0
  const grids: Grid[] = []
  // The fullest column first: it sets the places for the others. Single short words are no column.
  const cols = columns(drawbacks(named(lines))).filter((c) => c.some((f) => f.sure || f.name.key.length > 9))
  for (const col of cols.sort((a, b) => b.length - a.length)) {
    const mine = labels.filter(({ l }) => Math.abs(l.x - col[0]!.line.x) < l.h * 9).sort((a, b) => a.l.y - b.l.y)
    // Pages stacked in one picture each have their own three labels.
    const byLabels = [mine.filter((x) => x.n < 4), mine.filter((x) => x.n > 3)].filter((p) => p.length > 1)
    const byLabel = byLabels.flatMap((p) => labeled(col, p))
    // The icon in front is sometimes read as part of the text, which moves the start to the left, never to the right.
    const x = part(col.map((f) => f.line.x), 0.65)
    const h = part(col.map((f) => f.line.h), 0.5)
    const none = new Set<Found>()
    groups.push(...byLabel.map((b) => ({ ...b, x, h, page: page + (b.slot > 2 ? 1 : 0), loose: none })))
    page += 2
    const rest = col.filter((f) => !byLabel.some((b) => b.rows.includes(f)))
    const singles = mine.filter((l) => !byLabels.flat().includes(l))
    for (const main of pagesOf(rest.filter((f) => !f.name.curse), h)) {
      const title = lines.filter((l) => /all\s+presets/i.test(l.text) && l.x < x && l.y < main[0]!.line.y).sort((a, b) => Math.abs(b.x - a.x) > h * 9 ? b.x - a.x : b.y - a.y)[0]
      const label = singles.filter(({ l }) => l.y < main.at(-1)!.line.y).at(-1) ?? null
      const beneath = !!label && main.some((f) => f.line.y > label.l.y && f.line.y - label.l.y < h * 4)
      const { blocks, loose, anchored, grid } = fit(main, h, pitches, label ? (beneath ? statusLabel(label.l, label.n) : ritualLabel(label.l)) : title ? presetTitle(title) : null, grids.find((g) => Math.abs(g.top - main[0]!.line.y) < g.step * 9.5) ?? null)
      if (grid) grids.push(grid)
      const from = label && label.n > 3 ? 3 : 0
      for (const [i, one] of blocks.entries()) {
        const start = one.rows[0]!.line.y
        const end = blocks[i + 1]?.rows[0]!.line.y ?? Infinity
        const curses = rest.filter((f) => f.name.curse && f.line.y >= start && f.line.y < Math.min(end, one.rows.at(-1)!.line.y + h * 5))
        // One relic alone, as when only the chosen one is described, has the slot of the label.
        const slot = !label ? null : anchored || blocks.length > 1 ? from + one.nth : label.n - 1
        // The ritual screen shows the relics in a row under the label.
        const art = anchored && label && !beneath ? { x: label!.l.x + (0.77 + 1.704 * (from + one.nth)) * one.step, y: label!.l.y + label!.l.h / 2 + 1.18 * one.step, size: 0.6 * one.step } : undefined
        groups.push({ ...one, rows: [...one.rows, ...curses].sort((a, b) => a.line.y - b.line.y), slot, page, x, h, loose, ...(art && { art }) })
      }
      page++
    }
  }
  // Apps that read relics list their own, shortened copy under the picture.
  groups = groups.filter((g) => !(g.rows.some((f) => /\.\.|…/.test(f.text)) && groups.some((o) => o !== g && o.rows.filter((f) => g.rows.some((x) => x.name === f.name)).length >= g.rows.length - 1)))
  // While choosing a relic, the left one is worn and the right one is only pointed at in the list.
  const alone = groups.filter((g) => groups.filter((o) => o.page === g.page).length === 1)
  if (rites && groups.length > 1 && alone.length === groups.length) {
    const left = groups.reduce((a, b) => (b.x < a.x ? b : a))
    groups = [{ ...left, slot: left.slot ?? (labels.length === 1 ? labels[0]!.n - 1 : null) }]
  } else if (groups.length === 1 && groups[0]!.slot === null && labels.length === 1) groups[0]!.slot = labels[0]!.n - 1

  // A relic's name tells its color and depth.
  const title = (g: Group) => {
    const l = lines.find((l) => /scene/i.test(l.text) && Math.abs(l.x - g.x) < g.h * 9 && l.y < g.rows[0]!.line.y && l.y > g.rows[0]!.line.y - g.h * 5)
    const color = l ? TITLES.findIndex((t) => l.text.toLowerCase().split(/\s+/).some((w) => likeness(w, t) > 0.7)) : -1
    return color < 0 ? null : { color: color as Color, deep: /\bdeep\b/i.test(l!.text) }
  }
  const all = (f: Found) => [...f.name.tiers.values()].flat().filter((e) => e.pools)
  const pageDeep = new Map<number, boolean | null>()
  for (const p of new Set(groups.map((g) => g.page))) {
    const those = groups.filter((g) => g.page === p)
    const rows = those.flatMap((g) => g.rows)
    const only = (deep: boolean) => rows.some((f) => !f.name.curse && all(f).length && all(f).every((e) => !(e.pools & bits(!deep))))
    const named = those.map(title).find(Boolean)
    pageDeep.set(p, says(/dep\w*\s+relics/i) || rows.some((f) => f.name.curse) || only(true) || named?.deep ? true : only(false) || named ? false : null)
  }
  // Two pages in one picture: what one is, the other is not.
  const at = (p: number) => groups.find((g) => g.page === p)!
  const open = [...pageDeep]
    .filter(([p]) => groups.some((g) => g.page === p && g.slot === null))
    .sort(([a], [b]) => (Math.abs(at(a).x - at(b).x) > at(a).h * 16 ? at(a).x - at(b).x : at(a).top - at(b).top))
  const guessed = new Set(open.length === 1 || (open.length === 2 && open.every(([, d]) => d === null)) ? open.filter(([, d]) => d === null).map(([p]) => p) : [])
  if (open.length === 2) {
    const [one, two] = [open[0]!, open[1]!]
    if (one[1] === two[1]) [one[1], two[1]] = [false, true]
    else if (one[1] === null) one[1] = !two[1]
    else if (two[1] === null) two[1] = !one[1]
    pageDeep.set(...one).set(...two)
  }
  return groups.slice(0, 6).map((g) => {
    const { rows, slot, top, step, x, h, art } = g
    const main = rows.filter((f) => !f.name.curse).slice(0, 3)
    const place = slot ?? (pageDeep.get(g.page) ? 3 : 0) + g.nth
    const deep = place > 2
    const effects = [nothing(), nothing(), nothing()] as ShotRelic['effects']
    const curses = [nothing(), nothing(), nothing()] as ShotRelic['curses']
    let last = -1
    for (const [i, f] of main.entries()) {
      const at = step ? Math.round((f.line.y - top) / step) : i
      last = Math.min(3 - main.length + i, Math.max(last + 1, at))
      effects[last] = { ...toRead(f, deep), ...(g.loose.has(f) && { sure: false, loose: true }) }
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
      // Under an effect that could not be read, it must not pass for the curse of the one above.
      const i = step ? Math.max(0, Math.min(2, Math.round((f.line.y - top) / step - 0.43))) : effects.findLastIndex((m) => m.id && m.line!.y < f.line.y)
      if (i >= 0) curses[i] = toRead(f, true)
    }
    if (deep)
      effects.forEach((e, i) => {
        if (!curses[i]!.id && EFFECTS.get(e.id)?.needsCurse) curses[i] = { id: 0, sure: false, text: '', line: step ? { text: '', x, y: e.line!.y + step * 0.48, h } : null }
      })
    if (deep && step)
      effects.forEach((e, i) => {
        if (!e.id || curses[i]!.id || !curses[i]!.sure) return
        const y = e.line!.y
        const under = lines.find((l) => l.y - y > step * 0.25 && l.y - y < step * 0.65 && Math.abs(l.x - x) < h * 4 && letters(l.text) > 5 && !e.text.endsWith(l.text))
        if (under) curses[i] = { id: 0, sure: false, text: under.text, line: { ...under, h } }
      })
    const unique = effects.every((e) => e.id || e.sure) && uniqueNamed(effects.filter((e) => e.id).map((e) => EFFECTS.get(e.id)!.name))
    if (unique) unique.effects.forEach((id, i) => id && (effects[i] = { ...(effects.find((e) => EFFECTS.get(e.id)?.name === EFFECTS.get(id)?.name) ?? effects[i]!), id }))
    return { slot: place, deep, color: unique ? unique.color : (title(g)?.color ?? null), effects, curses, unique: unique ? unique.itemId : 0, guessed: guessed.has(g.page), at: { x, y: step ? top : (main[0] ?? rows[0]!).line.y, step: step || h * 4, h, even: !!step, ...(art && { art }) } }
  })
}

/** Moves a relic to another slot. Normal and deep relics have effects of their own under the same names. */
function placed(r: ShotRelic, slot: number): ShotRelic {
  const deep = slot > 2
  if (deep === r.deep) return { ...r, slot }
  const effects = r.effects.map((e) => {
    const name = EFFECTS.get(e.id)?.name
    const twin = name && [...EFFECTS.values()].find((f) => f.name === name && !f.curse && f.pools & bits(deep))
    return twin ? { ...e, id: twin.id } : e
  }) as ShotRelic['effects']
  return { ...r, slot, deep, effects }
}
/** Swaps slots 1 to 3 with slots 4 to 6, for pictures that do not say which ones they show. */
export const swapPages = (relics: ShotRelic[]) => relics.map((r) => placed(r, (r.slot + 3) % 6)).sort((a, b) => a.slot - b.slot)

/** Puts the relics of several pictures into one loadout. Two pictures of three are the upper and the lower row. */
export function combine(pictures: ShotRelic[][]): ShotRelic[] {
  const out: ShotRelic[] = []
  const text = (r: ShotRelic) => triple(r.effects).join()
  // Pages that say which slots they show go first. The others take what is left.
  const known = (p: ShotRelic[]) => p.some((r) => !r.guessed)
  for (const all of [...pictures.filter(known), ...pictures.filter((p) => !known(p))]) {
    // The same page twice, as in two frames of one video, counts once.
    const relics = all.filter((r) => r.effects.some((e) => e.id) && !out.some((o) => o.slot % 3 === r.slot % 3 && text(o) === text(r)))
    const taken = (s: number) => out.some((r) => r.slot === s)
    const clash = relics.some((r) => taken(r.slot))
    const shift = clash && relics.every((r) => r.slot < 3 && !taken(r.slot + 3)) ? 3 : 0
    for (const r of relics) {
      let slot = r.slot + shift
      if (slot > 5 || taken(slot)) slot = [0, 1, 2, 3, 4, 5].find((s) => !taken(s) && s > 2 === r.deep) ?? -1
      if (slot >= 0) out.push(placed(r, slot))
    }
  }
  for (const r of out) if (r.guessed && out.some((o) => o.slot > 2 !== r.slot > 2 && !o.guessed)) r.guessed = false
  // The game shows three slots at a time, so a slot nothing was read for is shown as well.
  for (let s = 0; s < 6; s++)
    if (!out.some((r) => r.slot === s) && out.some((r) => r.slot > 2 === s > 2))
      out.push({ slot: s, deep: s > 2, color: null, effects: [nothing(), nothing(), nothing()], curses: [nothing(), nothing(), nothing()], unique: 0, at: null, guessed: false })
  return out.sort((a, b) => a.slot - b.slot)
}

export const triple = (x: [Read, Read, Read]) => x.map((r) => r.id) as Triple
