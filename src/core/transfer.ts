/** Loadouts and relics as files to share. The loadout format is the original editor's, so files work in both. */
import { COLORS, EFFECTS, HEROES, RELIC_TYPES, VESSELS } from './data'
import { EMPTY_EFFECT } from './layout'
import { isUniqueRelic, relicName, slotRefusal } from './rules'
import type { Character, HeroIndex, LoadoutFile, Preset, Relic, Slots, Triple } from './types'

const FIELDS = ['effect_1', 'effect_2', 'effect_3', 'curse_1', 'curse_2', 'curse_3'] as const
type RelicRow = Record<'relic_id' | (typeof FIELDS)[number], number>

const signature = (r: Relic) => [r.itemId, ...r.effects, ...r.curses].join()

/** A hero's vessels and presets as text to share, in the original editor's JSON format. */
export function exportLoadouts(character: Character, hero: HeroIndex): string {
  const h = character.heroes[hero]!
  const byHandle = new Map(character.relics.map((r) => [r.handle, r]))
  const needed = new Map<number, RelicRow>()
  const row = (handle: number): RelicRow => {
    const r = byHandle.get(handle)
    const ids = r ? [...r.effects, ...r.curses] : [0, 0, 0, 0, 0, 0]
    const out = { relic_id: r?.itemId ?? 0 } as RelicRow
    FIELDS.forEach((f, i) => (out[f] = ids[i] || EMPTY_EFFECT))
    if (r) needed.set(handle, out)
    return out
  }
  const vessels = Object.entries(h.loadouts).map(([id, slots]) => ({ vessel_id: +id, relics: slots.map(row) }))
  const presets = h.presets.map((p) => ({ name: p.name, vessel_id: p.vessel, relics: p.slots.map(row) }))
  return JSON.stringify({ hero_type: hero + 1, cur_vessel_id: h.vessel, vessels, presets, all_needed_relics: [...needed.values()] }, null, 2)
}

const NOT_A_LOADOUT = 'This is not a loadout file from this editor or the original one.'

/** Rejects anything that is not a loadout file with a plain Error whose message is for the player. */
export function parseLoadouts(content: string): LoadoutFile {
  const bad = (why = ''): never => {
    throw new Error(why ? `${NOT_A_LOADOUT} ${why}` : NOT_A_LOADOUT)
  }
  let data: Record<string, unknown>
  try {
    data = JSON.parse(content.replace(/^\uFEFF/, ''))
  } catch {
    return bad()
  }
  const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) && x.every((y) => y && typeof y === 'object') ? x : bad())
  if (!data || typeof data !== 'object') bad()
  const hero = Number(data.hero_type) - 1
  if (!Number.isInteger(hero) || hero < 0 || hero >= HEROES.length) bad()

  const relics: Relic[] = []
  /** Rows only hold contents. Equal ones are one relic, except in the same vessel, where they have to be two. */
  const handleOf = (row: Record<string, unknown>, taken: ReadonlySet<number>): number => {
    const relic = makeRelic(Number(row.relic_id), FIELDS.map((f) => Number(row[f])), -(relics.length + 1), bad)
    const known = relics.find((r) => signature(r) === signature(relic) && !taken.has(r.handle))
    if (known) return known.handle
    relics.push(relic)
    return relic.handle
  }
  const slots = (x: unknown, vessel: number): Slots => {
    const rows = list(x)
    if (rows.length !== 6) return bad()
    const taken = new Set<number>()
    return rows.map((row, i) => {
      if (row.relic_id === 0) return 0
      const handle = handleOf(row, taken)
      taken.add(handle)
      const why = slotRefusal(VESSELS.get(vessel)!.slots[i]!, i, relics.find((r) => r.handle === handle)!)
      return why ? bad(`Slot ${i + 1} of ${VESSELS.get(vessel)!.name} holds the wrong relic. ${why}`) : handle
    }) as Slots
  }
  const vesselOf = (x: unknown): number => {
    const v = VESSELS.get(Number(x))
    return v && (v.hero === null || v.hero === hero) ? v.id : bad(`It uses a vessel that ${HEROES[hero]} does not have.`)
  }
  const loadouts: Record<number, Slots> = {}
  for (const v of list(data.vessels)) {
    const vessel = vesselOf(v.vessel_id)
    loadouts[vessel] = slots(v.relics, vessel)
  }
  const presets: Preset[] = list(data.presets).map((p, i) => {
    const vessel = vesselOf(p.vessel_id)
    const name = typeof p.name === 'string' ? p.name.replace(/[\0-\x1f]/g, '').slice(0, 18) : bad()
    return { key: -(i + 1), name, vessel, slots: slots(p.relics, vessel) }
  })
  return { hero, vessel: vesselOf(data.cur_vessel_id), relics, loadouts, presets }
}

function makeRelic(itemId: number, ids: number[], handle: number, bad: (why: string) => never): Relic {
  const type = RELIC_TYPES.get(itemId)
  if (!type) return bad(`There is no relic with the number ${itemId}.`)
  const clean = ids.map((id) => {
    if (id === EMPTY_EFFECT || id === 0 || id === -1) return 0
    return EFFECTS.has(id) ? id : bad(`There is no effect with the number ${id}.`)
  })
  return { handle, itemId, color: type.color, deep: type.deep, effects: clean.slice(0, 3) as Triple, curses: clean.slice(3) as Triple, favorite: false }
}

/* ---------- relic tables ---------- */

const HEADERS = ['Item ID', 'Relic Name', 'Relic Color', ...['Effect', 'Curse'].flatMap((k) => [1, 2, 3].flatMap((n) => [`${k} ${n} (ID)`, `${k} ${n} (Name)`]))]
const cell = (x: string | number) => (/[",;\t\r\n]/.test(String(x)) ? `"${String(x).replaceAll('"', '""')}"` : String(x))

/** Relics as a CSV table that opens in Excel: IDs and names, one relic a row, in the original's columns. */
export function exportRelics(relics: Relic[]): string {
  const rows = relics.map((r) => [r.itemId, relicName(r), COLORS[r.color], ...[...r.effects, ...r.curses].flatMap((id) => [id, id ? (EFFECTS.get(id)?.name ?? '') : 'None'])])
  return '\uFEFF' + [HEADERS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

function parseCsv(content: string): string[][] {
  const clean = content.replace(/^\uFEFF/, '')
  const firstLine = clean.slice(0, clean.search(/\r?\n|$/))
  // Excel writes semicolons in many countries.
  const separator = [',', ';', '\t'].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best))
  const rows: string[][] = [[]]
  let value = ''
  let quoted = false
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]!
    if (quoted) {
      if (c !== '"') value += c
      else if (clean[i + 1] === '"') (value += '"'), i++
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === separator || c === '\n') {
      rows.at(-1)!.push(value)
      value = ''
      if (c === '\n') rows.push([])
    } else if (c !== '\r') value += c
  }
  rows.at(-1)!.push(value)
  return rows.filter((r) => r.some((x) => x.trim()))
}

/** Reads that table back. Handles are negative, as for any new relic. Skips unique relics, as the original does. */
export function parseRelics(content: string): Relic[] {
  const [head, ...rows] = parseCsv(content)
  const at = ['Item ID', ...HEADERS.filter((h) => /\d \(ID\)$/.test(h))].map((h) => head?.findIndex((x) => x.trim() === h) ?? -1)
  if (at.includes(-1)) throw new Error('This is not a relic table from this editor. The first row has to hold the column names.')
  const relics = rows.map((row, i) => {
    const bad = (why: string): never => {
      throw new Error(`Row ${i + 2}: ${why}`)
    }
    const ids = at.map((column) => {
      const raw = row[column]?.trim() ?? ''
      return /^-?\d*$/.test(raw) ? Number(raw) : bad(`“${raw}” is not a number.`)
    })
    return makeRelic(ids[0]!, ids.slice(1), -(i + 1), bad)
  })
  if (!relics.length) throw new Error('There are no relics in this file.')
  const wanted = relics.filter((r) => !isUniqueRelic(r))
  if (!wanted.length) throw new Error('This file only holds unique relics, which cannot be added.')
  return wanted
}

/** The relics from a file that are not owned yet. Of several equal ones, as many as are missing. */
export function missingRelics(owned: readonly Relic[], wanted: readonly Relic[]): Relic[] {
  const have = new Map<string, number>()
  for (const r of owned) have.set(signature(r), (have.get(signature(r)) ?? 0) + 1)
  return wanted.filter((r) => {
    const left = have.get(signature(r)) ?? 0
    if (left) have.set(signature(r), left - 1)
    return !left
  })
}
