/* Generated data comes from the MIT licensed Nightreign Relic Editor, Copyright (c) 2024 Ahmed. */
import raw from './gamedata.json'
import type { Color, Effect, HeroIndex, SlotColor, Vessel } from './types'

export const HEROES = ['Wylder', 'Guardian', 'Ironeye', 'Duchess', 'Raider', 'Revenant', 'Recluse', 'Executor', 'Scholar', 'Undertaker'] as const
/** By SlotColor. */
export const COLORS = ['Red', 'Blue', 'Yellow', 'Green', 'Any color'] as const

const CURSE_POOL = 5
export const EFFECTS: ReadonlyMap<number, Effect> = new Map(
  (raw.effects as [number, string, number, number, number, number, number][]).map(([id, name, group, sort, needsCurse, users, pools]) => [
    id,
    { id, name, group, sort, needsCurse: !!needsCurse, curse: !!((pools >> CURSE_POOL) & 1), users, pools },
  ]),
)
export const VESSELS: ReadonlyMap<number, Vessel> = new Map(
  (raw.vessels as [number, string, number, SlotColor[]][]).map(([id, name, hero, slots]) => [
    id,
    { id, name, hero: hero === 11 ? null : ((hero - 1) as HeroIndex), slots: slots as Vessel['slots'] },
  ]),
)
/** Every pattern of pools a rolled relic can have, with its relic IDs by color. -1 is a closed slot. */
export const SIGNATURES = (raw.signatures as unknown as [number, number[], number[]][]).map(([deep, pools, ids]) => ({
  deep: !!deep,
  pools,
  ids: ids as [number, number, number, number],
}))
export const colorOf = (n: number) => n as Color
