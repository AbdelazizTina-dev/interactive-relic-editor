/* Relic and vessel rules, ported from the MIT licensed Nightreign Relic Editor
   (relic_checker.py, source_data_handler.py, vessel_handler.py. Copyright (c) 2024 Ahmed). */
import { COLORS, EFFECTS, SIGNATURES } from './data'
import type { Effect, Issue, Relic, RelicShape, SlotColor, Triple } from './types'

const DEEP_A = 2
const DEEP_C = 4
const DEEP_ANY = 0b11100
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] // prettier-ignore
const SIZE = ['Empty', 'Delicate', 'Polished', 'Grand']
const SCENE = ['Burning', 'Drizzly', 'Luminous', 'Tranquil']

const fx = (id: number): Effect => {
  const f = EFFECTS.get(id)
  if (!f) throw new Error(`Unknown effect ${id}`)
  return f
}
const inPool = (id: number, p: number) => !!((fx(id).pools >> p) & 1)
const rollable = (id: number, p: number) => (p >= DEEP_A && p <= DEEP_C ? !!(fx(id).pools & DEEP_ANY) : inPool(id, p))

function fits(pools: number[], e: Triple, c: Triple) {
  const loose = PERMS.some((o) =>
    o.every((from, i) => {
      const ef = e[from]!, cu = c[from]!, ep = pools[i]!, cp = pools[i + 3]! // prettier-ignore
      if (ep === -1 ? ef : !ef || !rollable(ef, ep)) return false
      return cp === -1 ? !cu : !!cu && rollable(cu, cp)
    }),
  )
  if (!loose) return false
  if (pools[0]! < DEEP_A) return true
  return PERMS.some((o) => o.every((from, i) => !e[from] || inPool(e[from]!, pools[i]!)))
}

function clashes(r: RelicShape) {
  const all = [...r.effects, ...r.curses]
  const out: [number, number][] = []
  for (let i = 0; i < 6; i++)
    for (let j = i + 1; j < 6; j++) {
      if (!all[i] || !all[j]) continue
      const g = fx(all[i]!).group
      if (g !== -1 && g === fx(all[j]!).group) out.push([i, j])
    }
  return out
}

function match(r: RelicShape) {
  if (clashes(r).length) return null
  if (r.effects.filter((x) => x && fx(x).needsCurse).length > r.curses.filter(Boolean).length) return null
  return SIGNATURES.find((s) => s.deep === r.deep && fits(s.pools, r.effects, r.curses)) ?? null
}

/** Whether the game lets this effect carry a curse at all. */
export const canCarryCurse = (id: number) => !!id && inPool(id, DEEP_A)

/** Every reason the game could not have made this relic. Empty when it could. */
export function issues(r: RelicShape): Issue[] {
  if (match(r)) return []
  if (!r.effects.some(Boolean)) return [{ kind: 'empty', slots: [], text: 'A relic needs at least one effect.' }]
  const out: Issue[] = []
  const q = (id: number) => `“${fx(id).name}”`
  const all = [...r.effects, ...r.curses]
  for (const [i, j] of clashes(r))
    out.push({
      kind: 'clash',
      slots: [i, j],
      text:
        all[i] === all[j]
          ? `${q(all[i]!)} is on this relic twice.`
          : `${q(all[i]!)} and ${q(all[j]!)} are the same kind of effect. A relic can only roll one of them.`,
    })
  r.effects.forEach((id, i) => {
    const cu = r.curses[i]
    if (!id) {
      if (cu) out.push({ kind: 'stray', slots: [i + 3], text: `${q(cu)} has no effect to be attached to.` })
      return
    }
    const f = fx(id)
    if (!(f.pools & (r.deep ? DEEP_ANY : 3))) out.push({ kind: 'pool', slots: [i], text: `${q(id)} only rolls on ${r.deep ? 'normal' : 'deep'} relics.` })
    else if (f.needsCurse && !cu) out.push({ kind: 'curse', slots: [i, i + 3], text: `${q(id)} always comes with a curse. Pick one to go with it.` })
    else if (cu && (!r.deep || !canCarryCurse(id))) out.push({ kind: 'nocurse', slots: [i + 3], text: `${q(id)} never comes with a curse.` })
  })
  if (!out.length)
    out.push({
      kind: 'mix',
      slots: r.effects.flatMap((x, i) => (x ? [i] : [])),
      text: 'Each effect is real, but no single relic can roll all of them together.',
    })
  return out
}

/**
 * Gives a relic the item ID that suits its color, depth and effects: the one it has if that still
 * works, else a legal one, else the nearest by size. Call it after every edit.
 */
export function settle<T extends RelicShape>(r: T): T {
  const s = match(r) ?? SIGNATURES.find((x) => x.deep === r.deep && x.pools.slice(0, 3).filter((p) => p >= 0).length === Math.max(1, size(r)))!
  return { ...r, itemId: s.ids[r.color]! }
}

/** The order the game stores effects in, with each curse staying beside its effect. */
export function sorted<T extends RelicShape>(r: T): T {
  const k = (id: number) => (id ? fx(id).sort : Infinity)
  const o = [0, 1, 2].sort((a, b) => k(r.effects[a]!) - k(r.effects[b]!) || (r.effects[a] || Infinity) - (r.effects[b] || Infinity) || 0)
  return { ...r, effects: o.map((i) => r.effects[i]!) as Triple, curses: o.map((i) => r.curses[i]!) as Triple }
}

const size = (r: Pick<Relic, 'effects'>) => r.effects.filter(Boolean).length
export const relicName = (r: RelicShape) => `${r.deep ? 'Deep ' : ''}${SIZE[size(r)]} ${SCENE[r.color]} Scene`

/** The game's icon number for a relic ID, which the website uses to choose its own picture. */
export const iconOf = (_itemId: number): number => 0

/** Why a relic cannot go in a vessel slot, or an empty string if it can. The website never allows a refused one. */
export function slotRefusal(slotColor: SlotColor, index: number, r: Pick<Relic, 'deep' | 'color'>): string {
  if (index < 3 && r.deep) return 'Deep relics only go in the lower row.'
  if (index >= 3 && !r.deep) return 'The lower row only takes deep relics.'
  if (slotColor !== 4 && slotColor !== r.color) return `This slot takes ${COLORS[slotColor].toLowerCase()} relics.`
  return ''
}
