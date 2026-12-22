/* Generated data comes from the MIT licensed Nightreign Relic Editor, Copyright (c) 2024 Ahmed. */
import raw from './gamedata.json'
import type { Color, Effect, HeroIndex, Triple, UniqueRelic, Vessel } from './types'

export const HEROES = ['Wylder', 'Guardian', 'Ironeye', 'Duchess', 'Raider', 'Revenant', 'Recluse', 'Executor', 'Scholar', 'Undertaker'] as const
/** By SlotColor. */
export const COLORS = ['Red', 'Blue', 'Yellow', 'Green', 'Any color'] as const

/** Pools 0 and 1 belong to normal relics, 2 to 4 to deep ones, 5 holds the curses. From 6 on they belong to relics with fixed effects. */
export const DEEP_A = 2
export const DEEP_ANY = 0b11100
export const NORMAL_ANY = 0b00011
const CURSE_POOL = 5
const FIRST_FIXED_POOL = 6

const effects = new Map<number, Effect>(
  (raw.effects as [number, string, number, number, number, number, number][]).map(([id, name, group, sort, needsCurse, users, pools]) => [
    id,
    { id, name, group, sort, needsCurse: !!needsCurse, curse: !!((pools >> CURSE_POOL) & 1), users, pools, known: true },
  ]),
)
/** Every effect in the game's tables, most of which never roll. Offer players PICKABLE_EFFECTS instead. */
export const EFFECTS: ReadonlyMap<number, Effect> = effects
/** Effects and curses that a rolled relic can have. */
export const PICKABLE_EFFECTS: readonly Effect[] = [...effects.values()].filter((e) => e.pools !== 0)

/**
 * Real saves can hold effects that the original's tables do not list, for example from the Daybreak mod.
 * They get an entry in EFFECTS when a save with them is read, so that the relic can be shown and kept.
 * The game's texts do have names for some of these numbers, but a mod gives them another meaning.
 */
export function noteUnknownEffect(id: number, curse: boolean): void {
  if (!id || effects.has(id)) return
  effects.set(id, { id, name: `Unknown effect ${id}`, group: -1, sort: Infinity, needsCurse: false, curse, users: 1023, pools: 0, known: false })
}

const vesselRows = raw.vessels as unknown as [number, string, number, Vessel['slots'], number][]
export const VESSELS: ReadonlyMap<number, Vessel> = new Map(
  vesselRows.map(([id, name, hero, slots]) => [id, { id, name, hero: hero === 11 ? null : ((hero - 1) as HeroIndex), slots }]),
)
/** The inventory item that stands for owning a vessel. */
export const VESSEL_GOODS: ReadonlyMap<number, number> = new Map(vesselRows.map(([id, , , , goods]) => [id, goods]))

/** Every pattern of pools a rolled relic can have, with its relic IDs by color. -1 is a closed slot. */
export const SIGNATURES = (raw.signatures as unknown as [number, number[], number[]][]).map(([deep, pools, ids]) => ({
  deep: !!deep,
  pools,
  ids: ids as [number, number, number, number],
}))

const between = (id: number, first: number, last: number) => id >= first && id <= last
/** Relics that are rolled at random. The ranges are the original's "safe" groups. */
const isRolled = (id: number) => between(id, 100, 299) || between(id, 1_000_000, 1_009_999) || between(id, 2_000_000, 2_019_999)
/** Relics with fixed effects that the game gives out once. */
const isUnique = (id: number) => between(id, 1000, 2100) || between(id, 10_000, 19_999)

export interface RelicType {
  id: number
  name: string
  color: Color
  deep: boolean
  icon: number
  pools: number[]
  kind: 'rolled' | 'unique' | 'other'
}
export const RELIC_TYPES: ReadonlyMap<number, RelicType> = new Map(
  (raw.relics as unknown as [number, Color, number, string, number[]][]).map(([id, color, icon, name, pools]) => [
    id,
    { id, name, color, icon, pools, deep: between(id, 2_000_000, 2_019_999), kind: isRolled(id) ? 'rolled' : isUnique(id) ? 'unique' : 'other' },
  ]),
)

const fixed = (pool: number) => (pool < FIRST_FIXED_POOL ? 0 : ((raw.fixedPools as number[][])[pool - FIRST_FIXED_POOL]![0] ?? 0))
export const UNIQUE_RELICS: UniqueRelic[] = [...RELIC_TYPES.values()]
  .filter((r) => r.kind === 'unique')
  .map(({ id, name, color, deep, pools }) => {
    const order = [0, 1, 2]
      .map((i) => ({ effect: fixed(pools[i]!), curse: fixed(pools[i + 3]!) }))
      .sort((a, b) => sortKey(a.effect) - sortKey(b.effect) || a.effect - b.effect || 0)
    return { itemId: id, name, color, deep, effects: order.map((x) => x.effect) as Triple, curses: order.map((x) => x.curse) as Triple }
  })

/** Empty and unknown effects come last. A large number rather than Infinity, so that keys can be subtracted. */
export function sortKey(id: number): number {
  const sort = id ? (effects.get(id)?.sort ?? Infinity) : Infinity
  return Number.isFinite(sort) ? sort : id ? 1e12 : 2e12
}
