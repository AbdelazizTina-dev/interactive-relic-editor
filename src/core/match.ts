/**
 * Turns a build read from a picture into a loadout, in one of two ways: the closest one the player can
 * put together from relics they own, or exactly the one in the picture, making only what is missing.
 *
 * A reading can be unsure or have holes, so nothing here guesses silently. Whatever differs from the
 * picture is in the result.
 */
import { EFFECTS, HEROES, UNIQUE_RELICS, VESSELS } from './data'
import { issues, settle, slotRefusal, sorted } from './rules'
import type { Character, Color, HeroIndex, Relic, Slots, Triple, UniqueRelic, Vessel } from './types'

/* ---------- what was read ---------- */

/** One way to read a piece of text, with how sure the reader is, from 0 to 1. */
export interface Reading {
  id: number
  confidence: number
}
/** One effect as read, with the curse under it. No options at all means there was a line nobody could read. */
export interface WantedLine {
  options: Reading[]
  /** Empty if there was no curse. */
  curses: Reading[]
}
export interface WantedRelic {
  /** Null if it cannot be told from the picture. */
  color: Color | null
  deep: boolean | null
  lines: WantedLine[]
}
export interface WantedBuild {
  /** Null if the picture does not show it. */
  vessel: number | null
  /** By slot, as in the picture. Null for a slot that is empty or not shown. */
  relics: (WantedRelic | null)[]
}

/** A wanted relic with every choice made. */
export interface Target {
  color: Color | null
  deep: boolean
  effects: Triple
  curses: Triple
  /** Lines that could not be read. */
  unread: number
}

/* ---------- what comes out ---------- */

/** Where a wanted effect or curse sits in the build that was asked for. */
export interface WantedPlace {
  /** Index into WantedBuild.relics. */
  relic: number
  /** The place on that relic, 0 to 2. */
  line: number
  id: number
}
/** What became of one wanted effect. */
export interface Outcome extends WantedPlace {
  /** The slot whose relic brings it, or null if nothing does. */
  slot: number | null
  /** The effect found there. Differs from `id` when it is another tier of the same effect. */
  got: number | null
  /** A higher tier than wanted counts as full. */
  result: 'full' | 'weaker' | 'missing'
}
export interface ClosestBuild {
  vessel: number
  /**
   * Handles of owned relics. A row that the picture does not show stays as it is in that vessel. In the
   * others, 0 means that nothing owned would add anything.
   */
  slots: Slots
  outcomes: Outcome[]
  /** Curses that come along but are not in the wanted build. */
  extraCurses: { slot: number; id: number }[]
  /** How much of the wanted build this gives, from 0 to 1. */
  score: number
  /** Indexes of wanted relics that were ignored, because a build has no more than three of a kind. */
  leftOut: number[]
}

export interface ExactSlot {
  slot: number
  /** Index into WantedBuild.relics. */
  relic: number
  handle: number
  /** Whether the player owned it already. */
  owned: boolean
  /** It has another color than the picture seems to show, because of the slot or because that one is owned. */
  recolored: boolean
  /** Lines of the picture that could not be read. On an owned relic they are filled by what it has. */
  unread: number
  /** Effects that always come with a curse, for which the picture gave none. */
  needsCurse: number[]
}
export interface ExactBuild {
  vessel: number
  /** Slots without a wanted relic stay as they are in that vessel. */
  slots: Slots
  /** The relics to add to the character. Their handles are negative and not in use yet. */
  made: Relic[]
  places: ExactSlot[]
  outcomes: Outcome[]
  /** Indexes of wanted unique relics that no slot takes. Their color is fixed. */
  unplaced: number[]
  /** The vessel in the picture, if the hero cannot use it or the player does not own it. */
  otherVessel: number | null
  leftOut: number[]
}

/* ---------- names and tiers ---------- */

/**
 * The same effect can have several numbers: one for rolled relics and others for unique ones. Players
 * see the name, and so does anything that reads a picture, so names are what is compared.
 */
interface Kind {
  name: string
  base: string
  tier: number
}
const kinds = new Map<number, Kind>()
function kindOf(id: number): Kind {
  let k = kinds.get(id)
  if (k) return k
  const e = EFFECTS.get(id)
  // An effect without a name we know is only ever the same as itself.
  const name = e?.known ? e.name : `#${id}`
  const m = / \+(\d)$/.exec(name)
  k = { name, base: m ? name.slice(0, m.index) : name, tier: m ? +m[1]! : 0 }
  if (e) kinds.set(id, k)
  return k
}
const sameName = (a: number, b: number) => a === b || (!!a && !!b && kindOf(a).name === kindOf(b).name)

/** What having one tier is worth when another was wanted. */
const worth = (wanted: number, have: number) => (have === wanted ? 1 : have > wanted ? 0.9 : have === wanted - 1 ? 0.7 : 0.5)

/* ---------- settling what was read ---------- */

/** An impossible relic is far more often a misreading than a real one, but a sure reading still wins. */
const IMPOSSIBLE = 0.2
const MAX_OPTIONS = 5

/**
 * Picks the most likely reading of a relic as a whole. Where a line is unsure, the rules of the game
 * help: two effects that never share a relic are probably not both right.
 */
export function resolveRelic(w: WantedRelic, deepIfUnknown = false): Target {
  const lines = w.lines.filter((l) => l.options.length).slice(0, 3)
  const unread = Math.min(3, w.lines.length) - lines.length
  const best = (list: Reading[]) => [...list].sort((a, b) => b.confidence - a.confidence).slice(0, MAX_OPTIONS)
  const pairs = lines.map((l) => {
    const curses = l.curses.length ? best(l.curses) : [{ id: 0, confidence: 1 }]
    return best(l.options)
      .flatMap((e) => curses.map((c) => ({ effect: e.id, curse: c.id, p: e.confidence * c.confidence })))
      .sort((a, b) => b.p - a.p)
      .slice(0, 10)
  })
  let all: { effects: number[]; curses: number[]; p: number }[] = [{ effects: [], curses: [], p: 1 }]
  for (const options of pairs) all = all.flatMap((a) => options.map((o) => ({ effects: [...a.effects, o.effect], curses: [...a.curses, o.curse], p: a.p * o.p })))
  all.sort((a, b) => b.p - a.p)

  const target = (x: (typeof all)[number], deep: boolean): Target => ({
    color: w.color,
    deep,
    effects: [0, 1, 2].map((i) => x.effects[i] ?? 0) as Triple,
    curses: [0, 1, 2].map((i) => x.curses[i] ?? 0) as Triple,
    unread,
  })
  let winner: Target | null = null
  let top = -1
  for (const x of all) {
    // They are in order, so nothing further down can win any more.
    if (x.p <= top) break
    const depths = w.deep !== null ? [w.deep] : x.curses.some(Boolean) ? [true] : [deepIfUnknown, !deepIfUnknown]
    for (const deep of depths) {
      const t = target(x, deep)
      const p = possible(t) ? x.p : x.p * IMPOSSIBLE
      if (p > top) [winner, top] = [t, p]
    }
  }
  return winner!
}

/** Whether such a relic can exist, not counting a curse that is still to be chosen. */
function possible(t: Target): boolean {
  if (!t.effects.some(Boolean)) return true
  if (uniqueLike(t)) return true
  return issues(settle({ itemId: 0, color: t.color ?? 0, deep: t.deep, effects: t.effects, curses: t.curses })).every((i) => i.kind === 'curse')
}

interface Placed {
  index: number
  target: Target
}
/** Sorts the wanted relics into the two rows. What is too much for a row is left out. */
function rowsOf(build: WantedBuild): { rows: [Placed[], Placed[]]; leftOut: number[] } {
  const rows: [Placed[], Placed[]] = [[], []]
  const leftOut: number[] = []
  build.relics.forEach((w, index) => {
    if (!w || !w.lines.length) return
    const target = resolveRelic(w, index >= 3)
    const row = rows[target.deep ? 1 : 0]
    if (row.length < 3) row.push({ index, target })
    else leftOut.push(index)
  })
  return { rows, leftOut }
}

/** The hero whose own effects are in the build, or null if there are none. */
export function heroOf(build: WantedBuild): HeroIndex | null {
  const votes = HEROES.map(() => 0)
  for (const w of build.relics)
    for (const id of w ? resolveRelic(w).effects : []) {
      const hero = HEROES.findIndex((h) => kindOf(id).name.startsWith(`[${h}]`))
      if (id && hero >= 0) votes[hero]!++
    }
  const most = Math.max(...votes)
  return most ? votes.indexOf(most) : null
}

/** The vessels this hero can use and the player owns or has on, starting with the one in the picture and then the one in use. */
function vesselsFor(c: Character, hero: HeroIndex, wanted: number | null): Vessel[] {
  const h = c.heroes[hero]!
  const rank = (v: Vessel) => (v.id === wanted ? 0 : v.id === h.vessel ? 1 : 2)
  return [...VESSELS.values()].filter((v) => (v.hero === null || v.hero === hero) && (c.vessels.includes(v.id) || v.id === h.vessel) && v.id in h.loadouts).sort((a, b) => rank(a) - rank(b))
}

const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] // prettier-ignore

/* ---------- from what the player owns ---------- */

/** What an unwanted curse costs. Less than the smallest gain from an effect, so it only settles what is close. */
const CURSE_COST = 0.1
/** Effects that do nothing for this hero hardly matter. */
const USELESS = 0.25
/**
 * Ends the exact search for one vessel when it would take too long, which only happens with well over
 * a thousand relics. The best found by then stands.
 */
const MAX_STEPS = 400
/** Differences smaller than this are rounding. */
const TINY = 1e-9

/** All wanted effects of one kind, whatever the tier. */
interface Need {
  weight: number
  tiers: number[]
  /** Worth of having a set of tiers, by code. */
  known: Map<number, number>
}
/** A set of tiers as one number: how often each is there. A build has at most 18 effects. */
const codeOf = (tier: number) => 19 ** tier

/** Hands out the effects a build has to the ones that were wanted, best fits first. */
function handOut(wanted: readonly number[], have: readonly number[]): { wanted: number; have: number; worth: number }[] {
  const pairs = wanted.flatMap((w, i) => have.map((h, j) => ({ wanted: i, have: j, worth: worth(w, h) }))).sort((a, b) => b.worth - a.worth)
  const usedWanted = new Set<number>()
  const usedHave = new Set<number>()
  return pairs.filter((p) => {
    if (usedWanted.has(p.wanted) || usedHave.has(p.have)) return false
    usedWanted.add(p.wanted)
    usedHave.add(p.have)
    return true
  })
}

function worthOf(need: Need, code: number): number {
  let v = need.known.get(code)
  if (v === undefined) {
    const have: number[] = []
    for (let tier = 0, rest = code; rest; tier++, rest = Math.floor(rest / 19)) for (let n = rest % 19; n; n--) have.push(tier)
    v = need.weight * handOut(need.tiers, have).reduce((sum, p) => sum + p.worth, 0)
    need.known.set(code, v)
  }
  return v
}

interface Candidate {
  relic: Relic
  /** What it adds: which need, and the code of the tier. */
  adds: [number, number][]
  cost: number
}

/**
 * The best build from relics the player owns, over every vessel this hero has.
 *
 * An effect works the same whichever relic it is on, so the aim is to get the effects of the whole
 * build, not to find a twin for each relic. Null if the hero has no vessel or nothing that helps.
 */
export function closestBuild(c: Character, build: WantedBuild, hero: HeroIndex): ClosestBuild | null {
  const { rows, leftOut } = rowsOf(build)
  const needs: Need[] = []
  const needAt = new Map<string, number>()
  const wantedCurses = new Set<string>()
  const places: (WantedPlace & { need: number; tier: number })[] = []
  for (const { index, target } of rows.flat()) {
    target.curses.forEach((id) => id && wantedCurses.add(kindOf(id).name))
    target.effects.forEach((id, line) => {
      if (!id) return
      const { base, tier } = kindOf(id)
      let need = needAt.get(base)
      if (need === undefined) {
        needAt.set(base, (need = needs.length))
        needs.push({ weight: ((EFFECTS.get(id)?.users ?? -1) >> hero) & 1 ? 1 : USELESS, tiers: [], known: new Map() })
      }
      needs[need]!.tiers.push(tier)
      places.push({ relic: index, line, id, need, tier })
    })
  }

  const isExtra = (id: number) => !!id && !wantedCurses.has(kindOf(id).name)
  const useful: Candidate[] = []
  const alike = new Map<string, number>()
  for (const relic of c.relics) {
    const sums = new Map<number, number>()
    for (const id of relic.effects) {
      const need = id ? needAt.get(kindOf(id).base) : undefined
      if (need !== undefined) sums.set(need, (sums.get(need) ?? 0) + codeOf(kindOf(id).tier))
    }
    if (!sums.size) continue
    const adds = [...sums].sort((a, b) => a[0] - b[0])
    const cost = relic.curses.filter(isExtra).length * CURSE_COST
    // Of relics that are equally good here, no more than one row can ever be used.
    const key = [relic.color, relic.deep, cost, adds.join()].join('|')
    const n = alike.get(key) ?? 0
    alike.set(key, n + 1)
    if (n < 3) useful.push({ relic, adds, cost })
  }
  // The same goes for a relic when three others of its kind bring all it does and more.
  const covers = (a: Candidate, b: Candidate) => a.cost <= b.cost && (a.cost < b.cost || a.adds.length > b.adds.length) && b.adds.every(([need, code]) => a.adds.some((x) => x[0] === need && x[1] === code))
  const candidates = useful.filter((x) => {
    let better = 0
    return !useful.some((o) => o.relic.color === x.relic.color && o.relic.deep === x.relic.deep && covers(o, x) && ++better === 3)
  })

  const have = needs.map(() => 0)
  const gain = (x: Candidate) => {
    let g = -x.cost
    for (const [need, code] of x.adds) g += worthOf(needs[need]!, have[need]! + code) - worthOf(needs[need]!, have[need]!)
    return g
  }
  const put = (x: Candidate, sign: 1 | -1) => {
    for (const [need, code] of x.adds) have[need]! += sign * code
  }

  let best = TINY
  let found: { vessel: Vessel; picks: (Candidate | null)[] } | null = null
  const keep = (vessel: Vessel, picks: (Candidate | null)[], score: number) => {
    if (score <= best + TINY) return
    best = score
    found = { vessel, picks: [...picks] }
  }
  // Deep relics only work in the Deep of Night, so they are no help for a build without any.
  const shownSlots = [0, 1, 2, 3, 4, 5].filter((slot) => rows[slot < 3 ? 0 : 1].length)
  const total = needs.reduce((sum, n) => sum + n.weight * n.tiers.length, 0)
  const options = vesselsFor(c, hero, build.vessel).map((vessel) => ({
    vessel,
    lists: vessel.slots.map((color, slot) => (shownSlots.includes(slot) ? candidates.filter((x) => !slotRefusal(color, slot, x.relic)) : [])),
  }))

  // First a quick good answer for each vessel: fill the slots one by one, then swap while that helps.
  for (const { vessel, lists } of options)
    for (const order of [shownSlots, [...shownSlots].reverse()]) {
      const picks: (Candidate | null)[] = vessel.slots.map(() => null)
      let score = 0
      for (let better = true; better; ) {
        better = false
        for (const slot of order) {
          const was = picks[slot]!
          let without = 0
          if (was) {
            put(was, -1)
            without = gain(was)
          }
          // Others may have made it useless by now, or worse than nothing because of its curse.
          let [top, most] = without > TINY ? [was, without] : [null, 0]
          for (const x of lists[slot]!) {
            const g = gain(x)
            if (g > most + TINY && !picks.includes(x)) [top, most] = [x, g]
          }
          if (top) put(top, 1)
          if (top !== was) better = true
          picks[slot] = top
          score += most - without
        }
      }
      keep(vessel, picks, score)
      for (const x of picks) if (x) put(x, -1)
    }

  // Then make sure that there is nothing better, leaving out whatever cannot beat it.
  for (const { vessel, lists } of options) {
    const picks: (Candidate | null)[] = vessel.slots.map(() => null)
    let steps = 0
    const search = (open: number[], score: number, reached: number) => {
      keep(vessel, picks, score)
      if (!open.length || reached >= total - TINY || steps++ >= MAX_STEPS) return
      // What each open slot could still add on its own. Together they cannot add more than the sum.
      const choices = open.map((slot) => {
        const list = lists[slot]!.filter((x) => !picks.includes(x))
          .map((x) => ({ x, g: gain(x) }))
          .filter((o) => o.g > TINY)
        return { slot, list, most: list.reduce((m, o) => Math.max(m, o.g), 0) }
      })
      const limit = Math.min(choices.reduce((sum, o) => sum + o.most, 0), total - reached)
      if (score + limit <= best + TINY) return
      // The slot with the fewest options first.
      const next = choices.filter((o) => o.list.length).sort((a, b) => a.list.length - b.list.length)[0]
      if (!next) return
      const others = open.filter((s) => s !== next.slot)
      const rest = choices.reduce((sum, o) => sum + (o === next ? 0 : o.most), 0)
      for (const { x, g } of next.list.sort((a, b) => b.g - a.g)) {
        if (score + g + rest <= best + TINY) return
        picks[next.slot] = x
        put(x, 1)
        search(others, score + g, reached + g + x.cost)
        put(x, -1)
        picks[next.slot] = null
      }
      if (score + rest > best + TINY) search(others, score, reached)
    }
    search(shownSlots, 0, 0)
  }
  if (!found) return null
  const { vessel, picks } = found as { vessel: Vessel; picks: (Candidate | null)[] }

  const now = c.heroes[hero]!.loadouts[vessel.id]!
  const relics = inPictureOrder(vessel, picks.map((x) => x?.relic ?? null), rows)
  const outcomes: Outcome[] = places.map(({ relic, line, id }) => ({ relic, line, id, slot: null, got: null, result: 'missing' }))
  needs.forEach((need, n) => {
    const wanted = places.flatMap((p, i) => (p.need === n ? [i] : []))
    const owned = relics.flatMap((r, slot) => (r?.effects ?? []).flatMap((id) => (id && needAt.get(kindOf(id).base) === n ? [{ slot, id }] : [])))
    for (const p of handOut(need.tiers, owned.map((o) => kindOf(o.id).tier))) {
      const { slot, id } = owned[p.have]!
      const at = wanted[p.wanted]!
      outcomes[at] = { ...outcomes[at]!, slot, got: id, result: kindOf(id).tier >= places[at]!.tier ? 'full' : 'weaker' }
    }
  })
  const reached = outcomes.reduce((sum, o, i) => sum + (o.got ? needs[places[i]!.need]!.weight * worth(places[i]!.tier, kindOf(o.got).tier) : 0), 0)
  return {
    vessel: vessel.id,
    slots: relics.map((r, slot) => r?.handle ?? (shownSlots.includes(slot) ? 0 : now[slot]!)) as Slots,
    outcomes,
    extraCurses: relics.flatMap((r, slot) => (r?.curses ?? []).filter(isExtra).map((id) => ({ slot, id }))),
    score: total ? reached / total : 0,
    leftOut,
  }
}

/** Moves relics within their row, where the slots allow it, to sit where the picture has the most similar one. */
function inPictureOrder(vessel: Vessel, relics: (Relic | null)[], rows: [Placed[], Placed[]]): (Relic | null)[] {
  return rows.flatMap((row, deep) => {
    const own = relics.slice(deep * 3, deep * 3 + 3)
    let best = own
    let most = -1
    for (const order of PERMS) {
      const moved = order.map((i) => own[i]!)
      if (moved.some((r, i) => r && slotRefusal(vessel.slots[deep * 3 + i]!, deep * 3 + i, r))) continue
      const shared = moved.reduce((sum, r, i) => {
        const shown = row.find((p) => p.index % 3 === i)?.target.effects.filter(Boolean).map((id) => kindOf(id).base)
        return sum + (r && shown ? r.effects.filter((id) => id && shown.includes(kindOf(id).base)).length : 0)
      }, 0)
      if (shared > most) [best, most] = [moved, shared]
    }
    return best
  })
}

/* ---------- exactly the build in the picture ---------- */

/** Whether each wanted effect is on the relic with its curse, and nothing else that the picture would have shown. */
function isTwin(r: Pick<Relic, 'deep' | 'effects' | 'curses'>, t: Target): boolean {
  if (r.deep !== t.deep || r.effects.filter(Boolean).length !== t.effects.filter(Boolean).length + t.unread) return false
  const free = [0, 1, 2]
  return t.effects.every((id, i) => {
    if (!id) return true
    const at = free.findIndex((j) => sameName(r.effects[j]!, id) && (t.curses[i] ? sameName(r.curses[j]!, t.curses[i]!) : !r.curses[j] || !!EFFECTS.get(id)?.needsCurse))
    if (at >= 0) free.splice(at, 1)
    return at >= 0
  })
}
/** The one of a kind relic with these effects, if there is one. The color only decides between two of them. */
function uniqueLike(t: Target) {
  if (t.unread || !t.effects.some(Boolean)) return undefined
  const all = UNIQUE_RELICS.filter((u) => isTwin(u, t))
  return all.find((u) => u.color === t.color) ?? all[0]
}

const rolledRelic = (t: Target, color: Color, handle: number): Relic => settle(sorted({ handle, itemId: 0, color, deep: t.deep, effects: t.effects, curses: t.curses, favorite: false }))

/** A relic with exactly these effects: a rolled one if there can be one, else the one of a kind that has them. */
export function relicLike(r: Pick<Relic, 'color' | 'deep' | 'effects' | 'curses'>, handle: number): Relic {
  const t: Target = { ...r, unread: 0 }
  const rolled = rolledRelic(t, r.color, handle)
  const unique = issues(rolled).length ? uniqueLike(t) : undefined
  return unique ? { handle, itemId: unique.itemId, color: unique.color, deep: unique.deep, effects: unique.effects, curses: unique.curses, favorite: false } : rolled
}

/**
 * The build in the picture. Uses relics the player owns where they are the same, and makes the others
 * in the colors the vessel takes. Null if the hero has no vessel or the build is empty.
 */
export function exactBuild(c: Character, build: WantedBuild, hero: HeroIndex): ExactBuild | null {
  const { rows, leftOut } = rowsOf(build)
  const all = vesselsFor(c, hero, build.vessel)
  if (!rows.flat().length || !all.length) return null
  const shown = all.find((v) => v.id === build.vessel)

  interface Wanted extends Placed {
    twins: Relic[]
    /** Set if only a one of a kind relic has these effects, so that its color cannot be chosen. */
    unique: UniqueRelic | undefined
  }
  const wanted = rows.map((row) =>
    row.map((p): Wanted => {
      const rollable = !issues(rolledRelic(p.target, 0, 0)).length
      return { ...p, twins: c.relics.filter((r) => isTwin(r, p.target)), unique: rollable ? undefined : uniqueLike(p.target) }
    }),
  )

  interface Spot extends Wanted {
    slot: number
    twin: Relic | undefined
    fits: boolean
  }
  let best: { vessel: Vessel; spots: Spot[] } | null = null
  let least = Infinity
  for (const vessel of shown ? [shown] : all) {
    const spots: Spot[] = []
    let cost = 0
    wanted.forEach((row, deep) => {
      let rowBest: Spot[] = []
      let rowLeast = Infinity
      for (const order of PERMS) {
        const used = new Set<number>()
        let price = 0
        const tried = row.map((w, i): Spot => {
          const slot = deep * 3 + order[i]!
          const slotColor = vessel.slots[slot]!
          const color = w.target.color
          const free = w.twins.filter((r) => !used.has(r.handle) && !slotRefusal(slotColor, slot, r))
          const twin = free.find((r) => r.color === color) ?? free[0]
          if (twin) used.add(twin.handle)
          const fits = !!twin || !w.unique || !slotRefusal(slotColor, slot, w.unique)
          const colorNow = twin?.color ?? w.unique?.color ?? (slotColor === 4 ? color : slotColor)
          // Leaving a relic out is the worst, then having to make one, then another color, then another place.
          price += (fits ? 0 : 1000) + (twin ? 0 : 10) + (color === null || colorNow === color ? 0 : 3) + (order[i] === w.index % 3 ? 0 : 0.1)
          return { ...w, slot, twin, fits }
        })
        if (price < rowLeast) [rowBest, rowLeast] = [tried, price]
      }
      spots.push(...rowBest)
      cost += rowLeast
    })
    if (cost < least) [best, least] = [{ vessel, spots }, cost]
  }
  const { vessel, spots } = best!

  const made: Relic[] = []
  const places: ExactSlot[] = []
  const outcomes: Outcome[] = []
  const now = c.heroes[hero]!.loadouts[vessel.id]!
  const reused = new Set(spots.flatMap((s) => s.twin?.handle ?? []))
  // A relic cannot be in one vessel twice, so one that is needed elsewhere leaves its old slot.
  const slots = now.map((handle) => (reused.has(handle) ? 0 : handle)) as Slots
  let next = c.relics.reduce((low, r) => Math.min(low, r.handle), 0) - 1
  for (const { slot, index, target, twin, unique, fits } of spots.sort((a, b) => a.slot - b.slot)) {
    let relic = twin
    if (!relic && fits) {
      const slotColor = vessel.slots[slot]!
      relic = unique
        ? { handle: next--, itemId: unique.itemId, color: unique.color, deep: unique.deep, effects: unique.effects, curses: unique.curses, favorite: false }
        : rolledRelic(target, slotColor === 4 ? (target.color ?? 0) : slotColor, next--)
      made.push(relic)
    }
    target.effects.forEach((id, line) => id && outcomes.push({ relic: index, line, id, slot: relic ? slot : null, got: relic ? id : null, result: relic ? 'full' : 'missing' }))
    if (!relic) continue
    slots[slot] = relic.handle
    places.push({
      slot,
      relic: index,
      handle: relic.handle,
      owned: !!twin,
      recolored: target.color !== null && relic.color !== target.color,
      unread: target.unread,
      needsCurse: twin ? [] : target.effects.filter((id, i) => id && EFFECTS.get(id)?.needsCurse && !target.curses[i]),
    })
  }
  const unplaced = spots.filter((s) => !s.fits).map((s) => s.index)
  return { vessel: vessel.id, slots, made, places, outcomes, unplaced, otherVessel: build.vessel !== null && !shown ? build.vessel : null, leftOut }
}
