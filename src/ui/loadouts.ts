import { COLORS, HEROES, slotRefusal, VESSELS } from '../core'
import type { Character, Hero, Relic, Slots, Vessel } from '../core'

export const NO_RELICS: Slots = [0, 0, 0, 0, 0, 0]

const byHandle = new WeakMap<Relic[], Map<number, Relic>>()
/** Finds a relic by its handle. The table is kept for as long as the list itself. */
export function relicOf(c: Character, handle: number): Relic | undefined {
  let m = byHandle.get(c.relics)
  if (!m) byHandle.set(c.relics, (m = new Map(c.relics.map((r) => [r.handle, r]))))
  return m.get(handle)
}
export const slotsOf = (h: Hero, vessel = h.vessel): Slots => h.loadouts[vessel] ?? NO_RELICS

/** The vessel in use. A save can name one we do not know, and then the hero's first one stands in. */
export const vesselOf = (h: Hero): Vessel => VESSELS.get(h.vessel) ?? VESSELS.get(+Object.keys(h.loadouts)[0]!) ?? VESSELS.values().next().value!

export interface Use {
  heroes: number[]
  presets: string[]
}
const uses = new WeakMap<Hero[], Map<number, Use>>()
/** Where every relic is in use: which heroes have it in any vessel, and which presets hold it. */
export function usesOf(c: Character): Map<number, Use> {
  let m = uses.get(c.heroes)
  if (m) return m
  uses.set(c.heroes, (m = new Map()))
  const at = (id: number) => m!.get(id) ?? (m!.set(id, { heroes: [], presets: [] }), m!.get(id)!)
  c.heroes.forEach((h, i) => {
    for (const l of Object.values(h.loadouts)) for (const id of l) if (id && !at(id).heroes.includes(i)) at(id).heroes.push(i)
    for (const p of h.presets) for (const id of p.slots) if (id && !at(id).presets.includes(p.name)) at(id).presets.push(p.name)
  })
  return m
}

export const refusal = (vessel: number, slot: number, r: Pick<Relic, 'deep' | 'color'>) => slotRefusal(VESSELS.get(vessel)?.slots[slot] ?? 4, slot, r)

/** The places that would no longer accept a relic if it had this color. */
export function colorBlocks(c: Character, r: Relic, color: Relic['color']): string[] {
  const out: string[] = []
  const x = { ...r, color }
  c.heroes.forEach((h, i) => {
    for (const [v, l] of Object.entries(h.loadouts)) l.forEach((id, s) => id === r.handle && refusal(+v, s, x) && out.push(`${HEROES[i]}, ${VESSELS.get(+v)?.name ?? 'an unknown vessel'}`))
    for (const p of h.presets) p.slots.forEach((id, s) => id === r.handle && refusal(p.vessel, s, x) && out.push(`preset “${p.name}”`))
  })
  return [...new Set(out)]
}

/** Takes relics out of the inventory, every loadout and every preset. A preset left with nothing in it goes too. */
export function withoutRelics(c: Character, gone: ReadonlySet<number>): Character {
  const clean = (l: Slots) => (l.some((id) => gone.has(id)) ? (l.map((id) => (gone.has(id) ? 0 : id)) as Slots) : l)
  return {
    ...c,
    relics: c.relics.filter((r) => !gone.has(r.handle)),
    heroes: c.heroes.map((h) => ({
      ...h,
      loadouts: Object.fromEntries(Object.entries(h.loadouts).map(([v, l]) => [v, clean(l)])),
      presets: h.presets.map((p) => ({ ...p, slots: clean(p.slots) })).filter((p) => p.slots.some(Boolean)),
    })),
  }
}

/* ---------- comparing with the save as it was opened ---------- */
const relicKey = (r: Relic) => JSON.stringify([r.itemId, r.color, r.deep, r.effects, r.curses, r.favorite])
export const sameRelic = (a: Relic, b: Relic) => a === b || relicKey(a) === relicKey(b)
const heroKey = (h: Hero) =>
  JSON.stringify([h.vessel, Object.entries(h.loadouts).filter(([, l]) => l.some(Boolean)), h.presets.map((p) => [p.key, p.name, p.vessel, p.slots])])

export interface Changes {
  changed: { was: Relic; now: Relic }[]
  added: Relic[]
  removed: Relic[]
  heroes: number[]
  money: boolean
  count: number
}
export function compare(was: Character, now: Character): Changes {
  const changed: Changes['changed'] = []
  const added: Relic[] = []
  if (was.relics !== now.relics)
    for (const r of now.relics) {
      const o = relicOf(was, r.handle)
      if (!o) added.push(r)
      else if (!sameRelic(o, r)) changed.push({ was: o, now: r })
    }
  const removed = was.relics === now.relics ? [] : was.relics.filter((r) => !relicOf(now, r.handle))
  const heroes = was.heroes === now.heroes ? [] : now.heroes.flatMap((h, i) => (h !== was.heroes[i] && heroKey(h) !== heroKey(was.heroes[i]!) ? [i] : []))
  const money = was.murks !== now.murks || was.sigs !== now.sigs
  return { changed, added, removed, heroes, money, count: changed.length + added.length + removed.length + heroes.length + (money ? 1 : 0) }
}

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
export const colorWord = (c: number) => COLORS[c]!.toLowerCase()
