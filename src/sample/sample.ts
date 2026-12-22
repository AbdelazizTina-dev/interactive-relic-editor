import { settle, VESSELS } from '../core'
import type { Character, Color, Relic, Slots } from '../core'
import raw from './sample.json'

/** A made-up character. Every relic is built from real effects; one of Duchess' is illegal on purpose. */
export function sampleCharacter(): Character {
  const relics = (raw.relics as number[][]).map(([color, deep, a, b, c, x, y, z], i): Relic =>
    settle({ handle: i + 1, itemId: 0, color: color as Color, deep: !!deep, effects: [a!, b!, c!], curses: [x!, y!, z!], favorite: false }),
  )
  const heroes = (raw.heroes as unknown as { vessel: number; load: Record<string, number[]> }[]).map((h, i) => ({
    unlocked: true,
    vessel: h.vessel,
    loadouts: Object.fromEntries([...VESSELS.values()].filter((v) => v.hero === i || v.hero === null).map((v) => [v.id, (h.load[v.id] ?? [0, 0, 0, 0, 0, 0]) as Slots])),
    presets: i ? [] : [{ key: 1, name: 'First light', vessel: h.vessel, slots: h.load[h.vessel] as Slots }],
  }))
  return { slot: 0, name: raw.name, murks: raw.murks, sigs: raw.sigs, relics, heroes, vessels: [...VESSELS.keys()] }
}
