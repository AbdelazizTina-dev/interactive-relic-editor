/* Relic and vessel rules, ported from the MIT licensed Nightreign Relic Editor
   (relic_checker.py, source_data_handler.py, vessel_handler.py. Copyright (c) 2024 Ahmed). */
import { COLORS, DEEP_A, DEEP_ANY, EFFECTS, NORMAL_ANY, RELIC_TYPES, SIGNATURES, UNIQUE_RELICS, sortKey } from './data'
import type { Effect, Issue, Preset, Relic, RelicShape, SlotColor, Triple } from './types'

const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] // prettier-ignore
const UNIQUES = new Map(UNIQUE_RELICS.map((r) => [r.itemId, r]))

const fx = (id: number): Effect => {
  const f = EFFECTS.get(id)
  if (!f) throw new Error(`Unknown effect ${id}`)
  return f
}
const inPool = (id: number, p: number) => !!((fx(id).pools >> p) & 1)

/**
 * Whether one roll of these pools can give these effects, each with its curse.
 *
 * The original is looser in two ways. It treats the three deep pools as one and then looks for a
 * separate order that fits them exactly, and in that second step it skips empty slots. So it passes
 * some relics that no roll can give. Here a single order has to satisfy everything.
 */
function fits(pools: number[], e: Triple, c: Triple): boolean {
  return PERMS.some((order) =>
    order.every((from, i) => {
      const effect = e[from]!, curse = c[from]!, effectPool = pools[i]!, cursePool = pools[i + 3]! // prettier-ignore
      if (effectPool === -1) return !effect && !curse
      if (!effect || !inPool(effect, effectPool)) return false
      return cursePool === -1 ? !curse && !fx(effect).needsCurse : !!curse && inPool(curse, cursePool)
    }),
  )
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
  return SIGNATURES.find((s) => s.deep === r.deep && fits(s.pools, r.effects, r.curses)) ?? null
}

const sameSet = (a: { effects: Triple; curses: Triple }, b: { effects: Triple; curses: Triple }) =>
  PERMS.some((order) => order.every((from, i) => a.effects[from] === b.effects[i] && a.curses[from] === b.curses[i]))

/** Whether the relic's own ID allows its effects. */
function ownIdFits(r: RelicShape): boolean {
  const type = RELIC_TYPES.get(r.itemId)
  if (!type || type.color !== r.color || type.deep !== r.deep) return false
  if (type.kind === 'unique') return sameSet(r, UNIQUES.get(r.itemId)!)
  return type.kind === 'rolled' && !clashes(r).length && fits(type.pools, r.effects, r.curses)
}

/** Whether the game lets this effect carry a curse at all. */
export const canCarryCurse = (id: number) => !!id && inPool(id, DEEP_A)

/** Every reason the game could not have made this relic. Empty when it could. */
export function issues(r: RelicShape): Issue[] {
  if (r.foreign) return [{ kind: 'unknown', slots: [], text: 'This relic is not in this editor’s data. It may come from a mod, so it stays exactly as it is.' }]
  if (ownIdFits(r)) return []
  if (RELIC_TYPES.get(r.itemId)?.kind === 'unique') {
    const real = UNIQUES.get(r.itemId)!
    const slots = r.effects.flatMap((id, i) => (real.effects.includes(id) ? [] : [i])).concat(r.curses.flatMap((id, i) => (real.curses.includes(id) ? [] : [i + 3])))
    return [{ kind: 'unique', slots, text: 'This is a one of a kind relic. The game only has it with its original effects.' }]
  }
  if (!r.effects.some(Boolean)) return [{ kind: 'empty', slots: [], text: 'A relic needs at least one effect.' }]
  if (match(r)) return [{ kind: 'id', slots: [], text: 'These effects can roll together, but not on this exact relic. Any edit to the relic corrects that.' }]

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
  all.forEach((id, i) => {
    if (id && !fx(id).known)
      out.push({ kind: 'unknown', slots: [i], text: `${q(id)} is not in this editor's data, so this relic cannot be checked. It may come from a mod or from another version of the game.` })
  })
  r.effects.forEach((id, i) => {
    const cu = r.curses[i]
    if (!id) {
      if (cu) out.push({ kind: 'stray', slots: [i + 3], text: `${q(cu)} has no effect to be attached to.` })
      return
    }
    const f = fx(id)
    if (!f.known) return
    if (!(f.pools & (r.deep ? DEEP_ANY : NORMAL_ANY)))
      out.push({
        kind: 'pool',
        slots: [i],
        text: f.pools & (r.deep ? NORMAL_ANY : DEEP_ANY) ? `${q(id)} only rolls on ${r.deep ? 'normal' : 'deep'} relics.` : `${q(id)} does not roll on relics in the version of the game this editor knows.`,
      })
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

const count = (t: Triple) => t.filter(Boolean).length

/**
 * Gives a relic the item ID that suits its color, depth and effects: the one it has if that still
 * works, else a legal one, else the nearest by size. A unique relic stays what it is, unless its
 * color or depth was changed. Call it after every edit.
 */
export function settle<T extends RelicShape>(r: T): T {
  if (r.foreign || ownIdFits(r)) return r
  const type = RELIC_TYPES.get(r.itemId)
  const kin = type && type.color === r.color && type.deep === r.deep ? type : null
  if (kin?.kind === 'unique') return r
  const legal = match(r)
  if (legal) return { ...r, itemId: legal.ids[r.color]! }
  const open = (pools: number[], from: number) => pools.slice(from, from + 3).filter((p) => p >= 0).length
  const size = Math.max(1, count(r.effects))
  const near = (pools: number[]) => open(pools, 0) === size && open(pools, 3) === (r.deep ? count(r.curses) : 0)
  if (kin?.kind === 'rolled' && near(kin.pools)) return r
  const sized = SIGNATURES.filter((s) => s.deep === r.deep && open(s.pools, 0) === size)
  return { ...r, itemId: (sized.find((s) => near(s.pools)) ?? sized[0]!).ids[r.color]! }
}

/** The order the game stores effects in, with each curse staying beside its effect. */
export function sorted<T extends RelicShape>(r: T): T {
  const e = r.effects
  const o = [0, 1, 2].sort((a, b) => sortKey(e[a]!) - sortKey(e[b]!) || e[a]! - e[b]!)
  return { ...r, effects: o.map((i) => e[i]!) as Triple, curses: o.map((i) => r.curses[i]!) as Triple }
}

export const relicName = (r: Pick<Relic, 'itemId'>) => RELIC_TYPES.get(r.itemId)?.name ?? `Unknown relic ${r.itemId}`

/** The game's icon number for a relic ID, which the website uses to choose its own picture. */
export const iconOf = (itemId: number): number => RELIC_TYPES.get(itemId)?.icon ?? 0

export const isUniqueRelic = (r: Pick<Relic, 'itemId'>): boolean => RELIC_TYPES.get(r.itemId)?.kind === 'unique'

/** Handles of unique relics beyond the first of their kind. The game only gives out one of each. */
export function duplicateUniques(relics: readonly Relic[]): Set<number> {
  const seen = new Set<number>()
  const out = new Set<number>()
  // Oldest first, so that the original one is not the one marked.
  for (const r of [...relics].reverse()) {
    if (!isUniqueRelic(r) || !ownIdFits(r)) continue
    if (seen.has(r.itemId)) out.add(r.handle)
    seen.add(r.itemId)
  }
  return out
}

/** Why a relic cannot go in a vessel slot, or an empty string if it can. The website never allows a refused one. */
export function slotRefusal(slotColor: SlotColor, index: number, r: Pick<Relic, 'deep' | 'color' | 'foreign'>): string {
  if (r.foreign) return 'This relic is not in this editor’s data, so it is not known which slots take it.'
  if (index < 3 && r.deep) return 'Deep relics only go in the lower row.'
  if (index >= 3 && !r.deep) return 'The lower row only takes deep relics.'
  if (slotColor !== 4 && slotColor !== r.color) return `This slot takes ${COLORS[slotColor].toLowerCase()} relics.`
  return ''
}

/** Why a new preset cannot be stored next to the hero's others, or an empty string if it can. */
export function presetRefusal(preset: Pick<Preset, 'vessel' | 'slots'>, others: readonly Preset[]): string {
  if (!preset.slots.some(Boolean)) return 'A preset needs at least one relic.'
  const twin = others.find((p) => p.vessel === preset.vessel && p.slots.every((h, i) => h === preset.slots[i]))
  return twin ? `The preset “${twin.name}” already holds exactly these relics.` : ''
}
