import { canCarryCurse, duplicateUniques, EFFECTS, HEROES, issues, PICKABLE_EFFECTS } from '../core'
import type { Character, Issue, Relic, Triple } from '../core'

/* ---------- facts about a relic, remembered per relic object (relics are never changed in place) ---------- */
const known = new WeakMap<Relic, Issue[]>()
export function issuesOf(r: Relic): Issue[] {
  let x = known.get(r)
  if (!x) known.set(r, (x = issues(r)))
  return x
}
export const sizeOf = (r: Relic) => r.effects.filter(Boolean).length

const copies = new WeakMap<Relic[], ReadonlySet<number>>()
/** Everything wrong with a relic, also what only shows beside the others in the collection. */
export function faults(c: Character, r: Relic): Issue[] {
  let extra = copies.get(c.relics)
  if (!extra) copies.set(c.relics, (extra = duplicateUniques(c.relics)))
  if (!extra.has(r.handle)) return issuesOf(r)
  return [...issuesOf(r), { kind: 'unique', slots: [], text: 'This is a second copy of a unique relic. The game gives out only one.' }]
}
/** Certainly not a relic the game could have made. One with an effect we do not know is given the benefit of the doubt. */
export const isBad = (c: Character, r: Relic) => r.effects.some(Boolean) && faults(c, r).some((x) => x.kind !== 'unknown')
/** An effect missing from our data: the relic can be neither confirmed nor called illegal. */
export const isUnsure = (c: Character, r: Relic) => !isBad(c, r) && faults(c, r).some((x) => x.kind === 'unknown')
export const nameOf = (id: number) => EFFECTS.get(id)?.name ?? `Unknown effect ${id}`
export const isCurse = (id: number) => !!EFFECTS.get(id)?.curse
export const worksFor = (id: number, hero: number) => {
  const f = EFFECTS.get(id)
  return !f || !!((f.users >> hero) & 1)
}

/* ---------- the effect library: one row per effect, with its +1, +2 as tiers ---------- */
export const CATEGORIES: [string, (name: string) => boolean][] = [
  ['Nightfarer', (n) => n[0] === '['],
  ['Starting items', (n) => /at start of expedition|^Starting armament/.test(n)],
  ['Weapons', (n) => /3\+|upon .* Attacks$|Helps Discover|^Improved (?!Affinity|Critical|Initial|Character).* Attack Power$/.test(n)],
  ['Attributes', (n) => /^(Vigor|Mind|Endurance|Strength|Dexterity|Intelligence|Faith|Arcane|Poise|Increased Maximum)/.test(n)],
  ['Spells', (n) => /sorcer|incantation|FP/i.test(n)],
  ['Defense', (n) => /negation|resistance|HP|guard/i.test(n)],
  ['Attack', (n) => /attack|critical|stance|damage|art gauge|ultimate art|character skill/i.test(n)],
  ['Exploration', () => true],
]
export interface Family {
  base: string
  low: string
  cat: string
  curse: boolean
  tiers: { n: number; id: number }[]
}
const split = (name: string) => {
  const m = /^(.*?)(?: \+(\d))?$/.exec(name)!
  return { base: m[1]!, tier: +(m[2] ?? 0) }
}
const categoryOf = (base: string, curse: boolean) => (curse ? 'Curses' : CATEGORIES.find((c) => c[1](base))![0])
export const kindOf = (id: number) => (EFFECTS.has(id) ? categoryOf(split(nameOf(id)).base, isCurse(id)) : '')

/** A name in parts, without the Nightfarer's own name on their own screen. */
export const wordsOf = (id: number, hero: number) => {
  const own = `[${HEROES[hero]}] `
  const name = nameOf(id)
  const [, text, tier] = /^(.*?)(?: (\+\d))?$/.exec(name.startsWith(own) ? name.slice(own.length) : name)!
  return { text: text!, tier }
}

const FAMILIES: Family[] = (() => {
  const seen = new Map<string, Family>()
  for (const f of PICKABLE_EFFECTS) {
    const { base, tier } = split(f.name)
    const key = base + (f.curse ? '~' : '')
    let fam = seen.get(key)
    if (!fam) seen.set(key, (fam = { base, low: base.toLowerCase(), cat: categoryOf(base, f.curse), curse: f.curse, tiers: [] }))
    if (!fam.tiers.some((t) => t.n === tier)) fam.tiers.push({ n: tier, id: f.id })
  }
  const all = [...seen.values()]
  all.forEach((f) => f.tiers.sort((a, b) => a.n - b.n))
  return all.sort((a, b) => a.base.localeCompare(b.base))
})()

/* ---------- putting effects on relics ---------- */
/** The relic as it would be with this effect in this slot. A curse goes when the new effect cannot carry one. */
export function withEffect(r: Relic, slot: number, id: number): Relic {
  const effects = [...r.effects] as Triple
  const curses = [...r.curses] as Triple
  if (slot > 2) curses[slot - 3] = id
  else {
    effects[slot] = id
    if (!id || (curses[slot] && !canCarryCurse(id))) curses[slot] = 0
  }
  return { ...r, effects, curses }
}
export function nextGap(r: Relic): number | null {
  const c = !r.deep ? -1 : r.effects.findIndex((x, i) => x && EFFECTS.get(x)?.needsCurse && !r.curses[i])
  if (c >= 0) return c + 3
  const e = r.effects.indexOf(0)
  return e < 0 ? null : e
}
const ALL_CURSES = PICKABLE_EFFECTS.filter((f) => f.curse).map((f) => f.id)
/** What would be wrong with it, leaving out a curse that is still to be chosen. */
export function objection(r: Relic, slot: number, id: number): Issue | null {
  const x = withEffect(r, slot, id)
  const spare = ALL_CURSES.filter((c) => !x.curses.includes(c))
  x.effects.forEach((e, i) => {
    if (e && EFFECTS.get(e)?.needsCurse && !x.curses[i]) x.curses[i] = spare.pop() ?? 0
  })
  return issues(x).find((p) => p.slots.includes(slot)) ?? null
}

/* ---------- searching ---------- */
interface Mark {
  n: number
  id: number
  why: Issue | null
}
interface Judged {
  f: Family
  marks: Mark[]
  target: number
  useful: boolean
}
export interface Row extends Judged {
  /** The tier a click places. */
  pick: Mark
}
/** Checks every effect against this slot once, so that typing only has to filter. */
export function judge(r: Relic, slot: number, hero: number): Judged[] {
  return FAMILIES.map((f) => {
    const target = f.curse && slot < 3 ? slot + 3 : slot
    return { f, target, useful: worksFor(f.tiers[0]!.id, hero), marks: f.tiers.map((t) => ({ ...t, why: objection(r, target, t.id) })) }
  })
}
export function find(all: Judged[], slot: number, query: string, cat: string): { good: Row[]; bad: Row[] } {
  const curse = slot > 2
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const tier = words.find((w) => /^\+?\d$/.test(w))
  const rest = words.filter((w) => w !== tier)
  const starts = rest.map((w) => new RegExp('(^|[^a-z])' + w.replace(/\W/g, '\\$&')))
  const good: (Row & { rank: number })[] = []
  const bad: (Row & { rank: number })[] = []
  for (const j of all) {
    const { f } = j
    if (curse !== f.curse || (!curse && cat !== 'All' && f.cat !== cat)) continue
    if (!rest.every((w) => f.low.includes(w))) continue
    const marks = tier ? j.marks.filter((t) => t.n === +tier.replace('+', '')) : j.marks
    if (!marks.length) continue
    const fine = marks.filter((t) => !t.why)
    const near = marks.filter((t) => t.why?.kind !== 'pool')
    const pick = (fine.length ? fine : near.length ? near : marks).at(-1)!
    const rank = (rest.length && f.low.startsWith(rest[0]!) ? 0 : 1) + (rest.length && starts.every((s) => s.test(f.low)) ? 0 : 2) + (j.useful ? 0 : 8)
    ;(fine.length ? good : bad).push({ ...j, marks, pick, rank })
  }
  const by = (a: { rank: number }, b: { rank: number }) => a.rank - b.rank
  return { good: good.sort(by), bad: bad.sort(by) }
}
