/**
 * Where things are inside one character's data, and the few edits that move bytes around.
 * Ported from inventory_handler.py and vessel_handler.py of the MIT licensed Nightreign Relic
 * Editor, Copyright (c) 2024 Ahmed.
 *
 *   0x00     size, then the version of the save data
 *   0x14     5120 item states of varying size: 8 bytes empty, 16 armor, 80 relic, 88 weapon
 *   + 0x94   the character's name, with sigs 64 bytes before it and murks 52 after
 *   + 0x5B8  item count, then 3065 inventory entries of 14 bytes, with what is equipped right before it
 *   + 0x66   the last inventory entry the game looks at, then the number the next item gets
 *   marker   10 heroes with 4 shared vessels each, 70 own vessels, 100 presets
 *
 * Item states vary in size, so everything after them moves when a relic is added or removed. The
 * total stays the same: the difference is taken from, or given to, unused space at the very end.
 */
import { find, setU32, text, u32 } from './bytes'
import { VESSELS } from './data'
import { SaveError } from './types'
import type { Slots } from './types'

/** The newest save data version this layout was checked against. */
export const KNOWN_VERSION = 0x134

const STATES_AT = 0x14
const STATE_COUNT = 5120
/** The game never uses the first 84 states for relics. */
const FIRST_FREE_STATE = 84
const ENTRY_COUNT = 3065
export const ENTRY_SIZE = 14
const EMPTY_STATE = 8
const RELIC_STATE = 80
const SIZES: Record<number, number> = { 0x8: 88, 0x9: 16, 0xc: RELIC_STATE }
const RELIC_KIND = 0xc
const GOODS_KIND = 0xb
/** Bytes at the end that stay in place: checksum and padding on PC. */
const TAIL = 28

const MARKER = Uint8Array.of(0xc2, 0, 3, 0, 0, 0x2c, 0, 0, 3, 0, 0x0a, 0, 4, 0, 0x46, 0, 0x64, 0, 0, 0)
const HERO_COUNT = 10
const SHARED_VESSELS = 4
const OWN_VESSELS = 70
const VESSEL_SIZE = 28
const HERO_SIZE = 8 + SHARED_VESSELS * VESSEL_SIZE
export const PRESET_COUNT = 100
export const PRESET_SIZE = 80
export const NAME_CHARS = 18

export const EMPTY_EFFECT = 0xffffffff
/** Offsets inside a relic's item state. */
export const RELIC = { id: 4, idAgain: 8, effects: 16, curses: 56 } as const
/** Offsets inside an inventory entry. */
export const ENTRY = { amount: 4, acquired: 8, favorite: 12, isNew: 13 } as const
/** Offsets inside a preset. */
export const PRESET = { used: 0, hero: 1, counter: 3, name: 4, vessel: 44, slots: 48, time: 72 } as const

/** Bytes from the end of the entries. The game never looks at an entry behind the last one named here. */
const BAG = { last: 102, next: 106 } as const
/** Where the game speaks of an entry by its position, it counts this many places in front of the first. */
const ENTRY_BASE = 384
/** The hero being played, in bytes from the name. */
const CURRENT_HERO = 38
/** That hero's six relics, in bytes before the item count: the position of each entry, the relic ID, the handle. */
const WORN = { entry: 308, id: 152, handle: 24 } as const
const NOTHING = 0xffffffff

const kindOf = (handle: number) => handle >>> 28

export interface State {
  handle: number
  at: number
  size: number
}
export interface Entry {
  handle: number
  at: number
}
export interface VesselAt {
  /** 0 to 9 */
  hero: number
  id: number
  slotsAt: number
}
export interface PresetAt {
  /** Position in the block, 0 to 99. */
  place: number
  at: number
  hero: number
  counter: number
}

export interface Layout {
  states: State[]
  statesEnd: number
  nameAt: number
  murksAt: number
  sigsAt: number
  countAt: number
  entriesAt: number
  entries: Entry[]
  entriesEnd: number
  /** Relic handle to its state and inventory entry. */
  relics: Map<number, { state: State; entry: Entry }>
  /** By hero, 0 to 9. */
  heroes: { presetAt: number; vesselAt: number }[]
  heroesAt: number
  vessels: VesselAt[]
  presetsAt: number
  presets: PresetAt[]
  /** Unused places among the presets, first one first. */
  freePresets: number[]
  presetsEnd: number
}

const damaged = (what: string) => new SaveError('damaged', `This character's data does not add up: ${what}.`)
const unknown = (what: string) => new SaveError('unknown-version', `This character is not stored the way this editor expects: ${what}. The save may come from a different version of the game.`)

export function readSlots(b: Uint8Array, at: number): Slots {
  return [0, 1, 2, 3, 4, 5].map((i) => u32(b, at + i * 4)) as Slots
}
export function writeSlots(b: Uint8Array, at: number, slots: Slots): void {
  slots.forEach((handle, i) => setU32(b, at + i * 4, handle))
}

/** Finds everything, or throws a SaveError. It never guesses: anything unexpected is an error. */
export function parse(b: Uint8Array): Layout {
  try {
    return parseOrThrow(b)
  } catch (e) {
    if (e instanceof RangeError) throw damaged('it ends too early')
    throw e
  }
}

/** While an edit is under way a loadout may point at a relic that was just deleted. A save never does. */
export function checkLoadouts(b: Uint8Array, l: Layout): void {
  for (const handle of relicsInUse(b, l)) if (!l.relics.has(handle)) throw damaged('a loadout holds a relic that is not in the inventory')
}

/** The name alone, for listing characters. */
export function readName(b: Uint8Array): string {
  return text(b, parse(b).nameAt, 16)
}

function parseStates(b: Uint8Array) {
  const version = u32(b, 4)
  if (version > KNOWN_VERSION) throw new SaveError('unknown-version', 'This save was made by a newer version of the game than this editor knows. Editing it could damage it, so please wait for an update.')
  const states: State[] = []
  let at = STATES_AT
  for (let i = 0; i < STATE_COUNT; i++) {
    const handle = u32(b, at)
    const size = handle ? SIZES[kindOf(handle)] : EMPTY_STATE
    if (!size) throw unknown('it holds a kind of item that is not known')
    states.push({ handle, at, size })
    at += size
  }
  return { states, statesEnd: at }
}

function parseOrThrow(b: Uint8Array): Layout {
  const { states, statesEnd } = parseStates(b)
  const nameAt = statesEnd + 0x94
  const countAt = nameAt + 0x5b8
  const entriesAt = countAt + 4
  const entriesEnd = entriesAt + ENTRY_COUNT * ENTRY_SIZE

  const stateOf = new Map<number, State>()
  for (const s of states)
    if (kindOf(s.handle) === RELIC_KIND) {
      if (stateOf.has(s.handle)) throw damaged('two relics share one number')
      stateOf.set(s.handle, s)
    }
  const entries: Entry[] = []
  const relics: Layout['relics'] = new Map()
  for (let i = 0; i < ENTRY_COUNT; i++) {
    const at = entriesAt + i * ENTRY_SIZE
    const entry = { handle: u32(b, at), at }
    entries.push(entry)
    if (kindOf(entry.handle) !== RELIC_KIND) continue
    const state = stateOf.get(entry.handle)
    if (!state) throw damaged('a relic in the inventory has no data')
    if (relics.has(entry.handle)) throw damaged('a relic is in the inventory twice')
    relics.set(entry.handle, { state, entry })
  }

  const marker = find(b, MARKER, entriesEnd)
  if (marker < 0) throw unknown('the loadouts were not found')
  const heroesAt = marker + MARKER.length
  const heroes: Layout['heroes'] = new Array(HERO_COUNT)
  const vessels: VesselAt[] = []
  const vessel = (at: number, expected: number | null) => {
    const id = u32(b, at)
    if (!id && expected === null) return
    const known = VESSELS.get(id)
    if (!known || (expected === null ? known.hero === null : known.hero !== null)) throw unknown('it lists a vessel that is not known')
    const hero = expected ?? known.hero!
    if (vessels.some((v) => v.id === id && v.hero === hero)) throw damaged('a vessel is listed twice')
    vessels.push({ hero, id, slotsAt: at + 4 })
  }
  for (let i = 0; i < HERO_COUNT; i++) {
    const at = heroesAt + i * HERO_SIZE
    const hero = b[at]! - 1
    if (hero < 0 || hero >= HERO_COUNT || heroes[hero]) throw unknown('the list of Nightfarers is not the known one')
    heroes[hero] = { presetAt: at + 1, vesselAt: at + 4 }
    for (let k = 0; k < SHARED_VESSELS; k++) vessel(at + 8 + k * VESSEL_SIZE, hero)
  }
  const ownAt = heroesAt + HERO_COUNT * HERO_SIZE
  for (let i = 0; i < OWN_VESSELS; i++) vessel(ownAt + i * VESSEL_SIZE, null)
  const presetsAt = ownAt + OWN_VESSELS * VESSEL_SIZE + 4
  if (u32(b, presetsAt - 4)) throw unknown('the list of vessels is longer than the known one')

  const presets: PresetAt[] = []
  const freePresets: number[] = []
  let zeros = 0
  for (let place = 0; place < PRESET_COUNT; place++) {
    const at = presetsAt + place * PRESET_SIZE
    const hero = b[at + PRESET.hero]! - 1
    const counter = b[at + PRESET.counter]!
    if (hero >= HERO_COUNT) throw unknown('a preset belongs to an unknown Nightfarer')
    if (hero < 0) freePresets.push(place)
    else presets.push({ place, at, hero, counter })
    // The newest preset counts 0 and comes last. The original has seen saves with more after it, so it looks on until a second 0.
    if (counter === 0 && ++zeros === 2) break
  }
  const presetsEnd = presetsAt + PRESET_COUNT * PRESET_SIZE
  if (presetsEnd > b.length - TAIL) throw damaged('it ends too early')

  return {
    states, statesEnd, nameAt, murksAt: nameAt + 52, sigsAt: nameAt - 64, countAt, entriesAt, entries, entriesEnd, relics,
    heroes, heroesAt, vessels, presetsAt, presets, freePresets, presetsEnd,
  } // prettier-ignore
}

/** Every relic that sits in a vessel or a preset. */
export const relicsInUse = (b: Uint8Array, l: Layout) => new Set([...l.vessels.map((v) => v.slotsAt), ...l.presets.map((p) => p.at + PRESET.slots)].flatMap((at) => readSlots(b, at)).filter(Boolean))

export const countEntries = (l: Layout) => l.entries.filter((e) => e.handle).length

const lastEntry = (l: Layout) => l.entries.findLastIndex((e) => e.handle)

/** The last entry the game looks at, or -1 if that is not stored where it is expected. */
function lastSeen(b: Uint8Array, l: Layout): number {
  const last = u32(b, l.entriesEnd + BAG.last) - ENTRY_BASE
  return last >= 0 && last < ENTRY_COUNT + 7 ? last : -1
}

/** Relics that the game does not find, because they lie behind the last entry it looks at. A vessel shows them, but they do nothing. */
export function unseenRelics(b: Uint8Array, l: Layout): number {
  const seen = lastSeen(b, l)
  return seen < 0 ? 0 : l.entries.filter((e, i) => i > seen && kindOf(e.handle) === RELIC_KIND).length
}

/** Makes the game look as far as the inventory goes, and number new items after all others. */
export function fitBag(b: Uint8Array, l: Layout, added: boolean, removed: boolean): void {
  const seen = lastSeen(b, l)
  if (seen < 0) {
    if (added) throw unknown('the end of the inventory was not found, so new relics would not work in the game')
    return
  }
  const last = lastEntry(l)
  if (seen < last || (removed && last >= 0)) setU32(b, l.entriesEnd + BAG.last, last + ENTRY_BASE)
  const next = l.entries.reduce((max, e) => Math.max(max, u32(b, e.at + ENTRY.acquired)), 0) + 1
  if (u32(b, l.entriesEnd + BAG.next) < next) setU32(b, l.entriesEnd + BAG.next, next)
}

/**
 * The hero whose relics the save also lists as worn right now, or -1 if that list is not what their vessel holds.
 * The game keeps both the same, so an edit to one has to reach the other.
 */
export function wearer(b: Uint8Array, l: Layout): number {
  const hero = u32(b, l.nameAt + CURRENT_HERO)
  const at = l.heroes[hero]
  if (!at) return -1
  const vessel = l.vessels.find((v) => v.hero === hero && v.id === u32(b, at.vesselAt))
  if (!vessel) return -1
  const fits = readSlots(b, vessel.slotsAt).every((handle, i) => {
    const entry = handle ? l.entries.findIndex((e) => e.handle === handle) + ENTRY_BASE : NOTHING
    return u32(b, l.countAt - WORN.handle + i * 4) === handle && u32(b, l.countAt - WORN.entry + i * 4) === entry
  })
  return fits ? hero : -1
}
export function writeWorn(b: Uint8Array, l: Layout, hero: number): void {
  const vessel = l.vessels.find((v) => v.hero === hero && v.id === u32(b, l.heroes[hero]!.vesselAt))!
  readSlots(b, vessel.slotsAt).forEach((handle, i) => {
    setU32(b, l.countAt - WORN.handle + i * 4, handle)
    setU32(b, l.countAt - WORN.entry + i * 4, handle ? l.entries.findIndex((e) => e.handle === handle) + ENTRY_BASE : NOTHING)
    setU32(b, l.countAt - WORN.id + i * 4, handle ? u32(b, l.relics.get(handle)!.state.at + RELIC.id) & 0xffffff : NOTHING)
  })
}

/** Offset and size of what an edit of relics and loadouts may change apart from them. */
export const followUps = (l: Layout): { worn: [number, number][]; bag: [number, number][] } => ({
  worn: [WORN.entry, WORN.id, WORN.handle].map((x) => [l.countAt - x, 24]),
  bag: [[l.entriesEnd + BAG.last, 8]],
})

/** Goods in the inventory, by the game's item ID. */
export const goods = (l: Layout) => new Set(l.entries.filter((e) => kindOf(e.handle) === GOODS_KIND).map((e) => e.handle & 0xffffff))

/** Replaces `size` bytes at `at`, moving everything behind them up to the fixed tail. */
function splice(b: Uint8Array, at: number, size: number, put: Uint8Array): Uint8Array {
  const out = new Uint8Array(b.length)
  const end = b.length - TAIL
  out.set(b.subarray(0, at))
  out.set(put, at)
  const rest = b.subarray(at + size, Math.min(end, end - put.length + size))
  out.set(rest, at + put.length)
  out.set(b.subarray(end), end)
  return out
}

export function removeRelic(b: Uint8Array, l: Layout, handle: number): Uint8Array {
  const { state, entry } = l.relics.get(handle)!
  const out = b.slice()
  out.fill(0, entry.at, entry.at + ENTRY_SIZE)
  setU32(out, l.countAt, countEntries(l) - 1)
  return splice(out, state.at, state.size, Uint8Array.of(0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff))
}

/** The state the original would pick: a gap between relics, else the nearest one before them, else after. */
function freeState(l: Layout): number {
  const free: number[] = []
  let first = -1
  let last = -1
  l.states.forEach((s, i) => {
    if (!s.handle && i >= FIRST_FREE_STATE) free.push(i)
    if (kindOf(s.handle) === RELIC_KIND) {
      if (first < 0) first = i
      last = i
    }
  })
  if (first < 0) return free[0] ?? -1
  return free.find((i) => i > first && i < last) ?? free.findLast((i) => i < first) ?? free.find((i) => i > last) ?? -1
}

/** Adds an empty relic that carries the given item ID, and returns its new handle. */
export function addRelic(b: Uint8Array, l: Layout, itemId: number): { data: Uint8Array; handle: number } {
  const at = freeState(l)
  const entry = l.entries.find((e) => !e.handle)
  if (at < 0 || !entry) throw new SaveError('full', 'There is no room left for another relic.')
  const instance = l.states.reduce((max, s) => Math.max(max, s.handle & 0xffffff), 0x800054) + 1
  const acquired = l.entries.reduce((max, e) => Math.max(max, u32(b, e.at + ENTRY.acquired)), 0) + 1
  if (instance > 0xffffff || acquired > 0xffffffff) throw new SaveError('full', 'There is no room left for another relic.')
  const handle = ((RELIC_KIND << 28) | instance) >>> 0

  const relic = new Uint8Array(RELIC_STATE)
  relic.fill(0xff, 12, 36)
  relic.set([0, 0, 0, 0xff], 36)
  relic.fill(0xff, 48, 72)
  setU32(relic, 0, handle)
  setU32(relic, RELIC.id, (itemId | 0x80000000) >>> 0)
  setU32(relic, RELIC.idAgain, (itemId | 0x80000000) >>> 0)

  const out = b.slice()
  out.fill(0, entry.at, entry.at + ENTRY_SIZE)
  setU32(out, entry.at, handle)
  setU32(out, entry.at + ENTRY.amount, 1)
  setU32(out, entry.at + ENTRY.acquired, acquired)
  setU32(out, l.countAt, countEntries(l) + 1)
  return { data: splice(out, l.states[at]!.at, l.states[at]!.size, relic), handle }
}

/** Seconds since 1601 in steps of 100 nanoseconds, as Windows counts. */
export const fileTime = (ms: number): bigint => (BigInt(Math.floor(ms)) + 11644473600000n) * 10000n
