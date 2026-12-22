/** Works out how to get a build that was read from a picture: from relics already owned, or exactly, with new ones. */
import { EFFECTS, isUniqueRelic, settle, sorted, UNIQUE_RELICS, VESSELS } from '../core'
import type { Character, Color, Relic, Slots } from '../core'
import { refusal } from '../ui/loadouts'
import { triple } from './parse'
import type { ShotRelic } from './parse'

export interface Plan {
  vessel: number
  slots: Slots
  /** New relics, with handles no relic has yet. `slots` refers to them. */
  made: Relic[]
  /** For every wanted effect: 1 if the plan has it, 0.6 for a weaker tier, 0 if it is missing. */
  have: { id: number; score: number }[]
  /** Curses that come along and were not in the picture. */
  extra: number[]
  /** Slots whose relic does not fit this vessel. */
  refused: number[]
}

const base = (id: number) => EFFECTS.get(id)?.name.replace(/ \+\d$/, '') ?? String(id)
const tier = (id: number) => +(/ \+(\d)$/.exec(EFFECTS.get(id)?.name ?? '')?.[1] ?? 0)
const same = (a: number, b: number) => (base(a) !== base(b) ? 0 : tier(a) >= tier(b) ? 1 : 0.6)

const wantedBy = (shot: ShotRelic[]) => shot.flatMap((r) => triple(r.effects).filter(Boolean))
/** Gives every wanted effect the best one that is still free among those the relics have. */
function cover(want: number[], relics: Relic[]): { id: number; score: number }[] {
  const free = relics.flatMap((r) => r.effects.filter(Boolean))
  return want.map((id) => {
    let at = -1
    let score = 0
    free.forEach((x, i) => {
      const s = same(x, id)
      if (s > score) [at, score] = [i, s]
    })
    if (at >= 0) free.splice(at, 1)
    return { id, score }
  })
}
const owned = (c: Character, hero: number) => Object.keys(c.heroes[hero]!.loadouts).map(Number).filter((v) => VESSELS.has(v) && (c.vessels.includes(v) || v === c.heroes[hero]!.vessel))

/** The closest this character gets without changing or adding a relic, in any vessel they own. */
export function fromOwned(c: Character, hero: number, shot: ShotRelic[]): Plan {
  const want = wantedBy(shot)
  const curses = new Set(shot.flatMap((r) => triple(r.curses)).filter(Boolean).map(base))
  const names = new Set(want.map(base))
  const useful = c.relics.filter((r) => r.effects.some((id) => id && names.has(base(id))))
  const strange = (r: Relic) => r.curses.filter((id) => id && !curses.has(base(id)))
  const value = (list: Relic[]) => cover(want, list).reduce((n, x) => n + x.score, 0) - list.reduce((n, r) => n + strange(r).length * 0.15, 0)
  let best = { value: -Infinity, vessel: c.heroes[hero]!.vessel, picks: [] as (Relic | null)[] }
  for (const vessel of owned(c, hero)) {
    const fits = [0, 1, 2, 3, 4, 5].map((s) => useful.filter((r) => !refusal(vessel, s, r)))
    // Filling slot by slot can end in a corner, so it is tried in several orders.
    for (const turn of [[0, 1, 2, 3, 4, 5], [5, 4, 3, 2, 1, 0], [3, 0, 4, 1, 5, 2]]) {
      const picks: (Relic | null)[] = [null, null, null, null, null, null]
      let now = 0
      for (let round = 0; round < 4; round++) {
        const was = now
        for (const s of turn) {
          const rest = picks.filter((r, i): r is Relic => i !== s && !!r)
          let top = { value: value(rest), r: null as Relic | null }
          for (const r of fits[s]!) {
            if (rest.includes(r)) continue
            const v = value([...rest, r])
            if (v > top.value + 1e-9) top = { value: v, r }
          }
          picks[s] = top.r
          now = top.value
        }
        if (now <= was + 1e-9) break
      }
      const v = now + (vessel === c.heroes[hero]!.vessel ? 0.01 : 0)
      if (v > best.value) best = { value: v, vessel, picks }
    }
  }
  const list = best.picks.filter((r) => !!r)
  return { vessel: best.vessel, slots: best.picks.map((r) => r?.handle ?? 0) as Slots, made: [], have: cover(want, list), extra: list.flatMap(strange), refused: [] }
}

const key = (r: Pick<Relic, 'effects' | 'curses'>) => r.effects.flatMap((id, i) => (id ? [`${EFFECTS.get(id)?.name}/${EFFECTS.get(r.curses[i]!)?.name ?? ''}`] : [])).sort().join('|')

function exactly(c: Character, hero: number, vessel: number, shot: ShotRelic[]): Plan & { close: number } {
  const slots = [...c.heroes[hero]!.loadouts[vessel]!] as Slots
  const made: Relic[] = []
  const list: Relic[] = []
  const refused: number[] = []
  let close = 0
  const lowest = Math.min(0, ...c.relics.map((r) => r.handle))
  for (const s of shot) slots[s.slot] = 0
  for (const s of shot) {
    const effects = triple(s.effects)
    if (!effects.some(Boolean)) continue
    const accepts = VESSELS.get(vessel)!.slots[s.slot]!
    const special = UNIQUE_RELICS.find((u) => u.itemId === s.unique)
    const color = special?.color ?? (accepts === 4 ? (s.color ?? 0) : (accepts as Color))
    if (s.color !== null && s.color === color) close++
    const wanted = { effects, curses: triple(s.curses) }
    const mine = c.relics.find((r) => !slots.includes(r.handle) && r.deep === s.deep && !refusal(vessel, s.slot, r) && key(r) === key(wanted))
    const plainRelic = { handle: lowest - made.length - 1, itemId: 0, color, deep: s.deep, ...wanted, favorite: false }
    const r: Relic = mine ?? (special ? { ...plainRelic, itemId: special.itemId, effects: special.effects, curses: special.curses } : settle(sorted(plainRelic)))
    if (refusal(vessel, s.slot, r)) {
      refused.push(s.slot)
      continue
    }
    if (!mine) made.push(r)
    slots[s.slot] = r.handle
    list.push(r)
  }
  return { vessel, slots, made, have: cover(wantedBy(shot), list), extra: [], refused, close }
}
/** The build as in the picture. Relics already owned are used as they are, the others are new. */
export function inFull(c: Character, hero: number, shot: ShotRelic[]): Plan {
  const now = c.heroes[hero]!.vessel
  // The vessel whose slots take the most of it, then the one that looks most like the picture.
  const rank = (p: Plan & { close: number }) => -p.refused.length * 100 + p.close * 10 - p.made.length + (p.vessel === now ? 0.5 : 0)
  return owned(c, hero).map((v) => exactly(c, hero, v, shot)).sort((a, b) => rank(b) - rank(a))[0]!
}
export const newUniques = (p: Plan) => p.made.filter(isUniqueRelic)
