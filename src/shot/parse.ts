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
  /** Where its first effect stands and how far its lines are apart, to find its picture. */
  at: { x: number; y: number; step: number } | null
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
      const score = likeness(key, name.key, LEAST)
      if (!score || score < LEAST) continue
      if (!best || score > best.score) {
        if (best && best.name !== name) second = Math.max(second, best.score)
        best = { name, tier, score, sure: false }
      } else if (name !== best.name) second = Math.max(second, score)
    }
  }
  if (!best) return null
  const known = best.name.tiers.has(best.tier)
  // A number that got lost would silently make a weaker relic, so anything after the name that is not clearly a tier is doubted.
  const tail = best.tier || best.name.tiers.size === 1 || /[a-z\]")]\W*$/i.test(text.trim())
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
    const below = rows.find((x) => !used.has(x) && x.y > l.y + l.h * 0.5 && x.y - l.y < l.h * 2.4 && Math.abs(x.x - l.x) < l.h * 4 && !slotLine(x.text))
    const two = below && recognize(`${l.text} ${below.text}`)
    if (below && two && two.score > (one?.score ?? 0) + 0.04) {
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
/** Tells the relics of a column apart by the regular distances between their effects. */
function blocks(rows: Found[]): Found[][] {
  const y = rows.map((r) => r.line.y)
  if (rows.length < 2) return [rows]
  // Two pages stacked in one picture: the empty space between them is the widest.
  if (rows.length > 9) {
    const cut = y.slice(1).reduce((at, v, i) => (v - y[i]! > y[at]! - y[at - 1]! ? i + 1 : at), 1)
    return [...blocks(rows.slice(0, cut)), ...blocks(rows.slice(cut))]
  }
  const gaps = y.slice(1).map((v, i) => v - y[i]!)
  let best = { cost: Infinity, block: [] as number[] }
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
          if (cost < best.cost) best = { cost, block }
        }
  const out = new Map<number, Found[]>()
  rows.forEach((r, i) => out.set(best.block[i] ?? 0, [...(out.get(best.block[i] ?? 0) ?? []), r]))
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1])
}

const uniqueNamed = (names: string[]) => UNIQUE_RELICS.find((u) => names.length === u.effects.filter(Boolean).length && u.effects.every((id) => !id || names.includes(EFFECTS.get(id)?.name ?? '')))

/** Every relic in one picture. `slot` is a guess from the labels and the order. */
export function relicsIn(lines: Line[]): ShotRelic[] {
  const labels = lines.flatMap((l) => (slotLine(l.text) ? [{ n: slotLine(l.text), l }] : []))
  const deepPage = lines.some((l) => /dep\w*\s+relics/i.test(l.text))
  const groups: { rows: Found[]; slot: number | null }[] = []
  for (const col of columns(named(lines))) {
    const mine = labels.filter(({ l }) => Math.abs(l.x - col[0]!.line.x) < l.h * 9).sort((a, b) => a.l.y - b.l.y)
    if (mine.length > 1)
      for (const [i, { n, l }] of mine.entries()) {
        const end = mine[i + 1]?.l.y ?? Infinity
        const rows = col.filter((f) => f.line.y > l.y && f.line.y < end)
        if (rows.length) groups.push({ rows, slot: n - 1 })
      }
    else {
      const main = col.filter((f) => !f.name.curse)
      const start = mine[0] ? mine[0].n - 1 : null
      // One relic alone, as when only the chosen one is described, keeps the slot it is labeled with.
      const parts = blocks(main)
      parts.forEach((rows, i) => {
        const to = parts[i + 1]?.[0]!.line.y ?? Infinity
        const all = col.filter((f) => f.line.y >= rows[0]!.line.y && f.line.y < to)
        groups.push({ rows: all, slot: start === null ? null : parts.length > 1 ? (start > 2 ? 3 : 0) + i : start })
      })
    }
  }
  let next = deepPage ? 3 : 0
  return groups.slice(0, 6).map(({ rows, slot }) => {
    const main = rows.filter((f) => !f.name.curse).slice(0, 3)
    const place = slot ?? next
    next = place + 1
    const deep = place > 2 || rows.some((f) => f.name.curse) || (main.length > 0 && main.some((f) => [...f.name.tiers.values()].flat().every((e) => e.pools && !(e.pools & bits(false)))))
    const effects = [nothing(), nothing(), nothing()] as ShotRelic['effects']
    const curses = [nothing(), nothing(), nothing()] as ShotRelic['curses']
    main.forEach((f, i) => (effects[i] = { id: idFor(f, deep), sure: f.sure, text: f.text, line: f.line }))
    for (const f of rows) {
      if (!f.name.curse) continue
      const i = main.findLastIndex((m) => m.line.y < f.line.y)
      if (i >= 0) curses[i] = { id: idFor(f, true), sure: f.sure, text: f.text, line: f.line }
    }
    const unique = uniqueNamed(effects.filter((e) => e.id).map((e) => EFFECTS.get(e.id)!.name))
    if (unique) unique.effects.forEach((id, i) => id && (effects[i] = { ...(effects.find((e) => EFFECTS.get(e.id)?.name === EFFECTS.get(id)?.name) ?? effects[i]!), id }))
    const steps = main.slice(1).map((f, i) => f.line.y - main[i]!.line.y)
    return { slot: place, deep: unique?.deep ?? deep, color: unique?.color ?? null, effects, curses, unique: unique?.itemId ?? 0, at: main[0] ? { x: main[0].line.x, y: main[0].line.y, step: steps.length ? Math.min(...steps) : main[0].line.h * 3 } : null }
  })
}

/** Puts the relics of several pictures into one loadout. Two pictures of three are the upper and the lower row. */
export function combine(pictures: ShotRelic[][]): ShotRelic[] {
  const out: ShotRelic[] = []
  const text = (r: ShotRelic) => triple(r.effects).join()
  for (const all of pictures) {
    // The same page twice, as in two frames of one video, counts once.
    const relics = all.filter((r) => !out.some((o) => o.slot % 3 === r.slot % 3 && text(o) === text(r)))
    const taken = (s: number) => out.some((r) => r.slot === s)
    const clash = relics.some((r) => taken(r.slot))
    const shift = clash && relics.every((r) => r.slot < 3 && !taken(r.slot + 3)) ? 3 : 0
    for (const r of relics) {
      let slot = r.slot + shift
      if (slot > 5 || taken(slot)) slot = [0, 1, 2, 3, 4, 5].find((s) => !taken(s) && s > 2 === r.deep) ?? -1
      if (slot >= 0) out.push({ ...r, slot, deep: slot > 2 })
    }
  }
  return out.sort((a, b) => a.slot - b.slot)
}

export const triple = (x: [Read, Read, Read]) => x.map((r) => r.id) as Triple
