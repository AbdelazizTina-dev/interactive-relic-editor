/** Reads a character out of its data, and works an edited character back in. */
import { same, setText, setU32, setU64, text, u32 } from './bytes'
import { EFFECTS, HEROES, RELIC_TYPES, VESSELS, VESSEL_GOODS, noteUnknownEffect } from './data'
import { EMPTY_EFFECT, ENTRY, NAME_CHARS, PRESET, PRESET_COUNT, PRESET_SIZE, RELIC, addRelic, checkLoadouts, countEntries, fileTime, fitBag, goods, parse, readSlots, relicsInUse, removeRelic, unseenRelics, wearer, writeSlots, writeWorn } from './layout'
import type { Layout } from './layout'
import { verify } from './verify'
import { presetRefusal, slotRefusal, sorted } from './rules'
import { SaveError } from './types'
import type { Character, Hero, Relic, SlotColor, Slots, Triple } from './types'

/** The game will not start an expedition with more relics than this. Reported by players, not found in the files. */
export const MAX_RELICS = 1950
export const MAX_MURKS = 999_999_999
export const MAX_SIGS = 999_999_999

/** Every hero's first vessel, which the game does not list among the items. */
const DEFAULT_GOODS = [9600, 9603, 9606, 9609, 9612, 9615, 9618, 9621, 9900, 9910]
const NO_PRESET = 0xff

const triple = (b: Uint8Array, at: number): Triple =>
  [0, 4, 8].map((i) => {
    const id = u32(b, at + i)
    return id === EMPTY_EFFECT ? 0 : id
  }) as Triple

const NO_ITEM = 0xffffff

/** Color and depth of a relic that is not in the tables, as far as the slots it is in tell. */
function likeness(b: Uint8Array, l: Layout, handle: number): Pick<Relic, 'color' | 'deep'> {
  const places = [...l.vessels.map((v) => ({ id: v.id, at: v.slotsAt })), ...l.presets.map((p) => ({ id: u32(b, p.at + PRESET.vessel), at: p.at + PRESET.slots }))]
  let deep = false
  let color: SlotColor = 4
  for (const { id, at } of places) {
    const i = readSlots(b, at).indexOf(handle)
    if (i < 0) continue
    deep = i > 2
    const taken = VESSELS.get(id)?.slots[i] ?? 4
    if (taken !== 4) color = taken
  }
  return { deep, color: color === 4 ? 0 : color }
}

export function readCharacter(b: Uint8Array, slot: number): Character {
  const l = parse(b)
  checkLoadouts(b, l)
  const owned = goods(l)
  for (const id of DEFAULT_GOODS) owned.add(id)
  const relics = [...l.relics].map(([handle, { state, entry }]) => {
    const itemId = u32(b, state.at + RELIC.id) & 0xffffff
    const type = RELIC_TYPES.get(itemId)
    if (!itemId || itemId === NO_ITEM) throw new SaveError('damaged', "This character's data does not add up: a relic has no number.")
    const effects = triple(b, state.at + RELIC.effects)
    const curses = triple(b, state.at + RELIC.curses)
    for (const id of effects) noteUnknownEffect(id, false)
    for (const id of curses) noteUnknownEffect(id, true)
    const facts = type ? { color: type.color, deep: type.deep } : { ...likeness(b, l, handle), foreign: true as const }
    const relic: Relic = { handle, itemId, ...facts, effects, curses, favorite: b[entry.at + ENTRY.favorite] !== 0 }
    return { relic, acquired: u32(b, entry.at + ENTRY.acquired) }
  })
  relics.sort((x, y) => y.acquired - x.acquired)

  const heroes: Hero[] = l.heroes.map((h, i) => {
    const vessel = u32(b, h.vesselAt)
    const mine = l.vessels.filter((v) => v.hero === i).sort((x, y) => x.id - y.id)
    if (!mine.some((v) => v.id === vessel)) throw new SaveError('damaged', `This character's data does not add up: ${HEROES[i]} uses a vessel of someone else.`)
    return {
      unlocked: true, // The original does not know where the game keeps this either.
      vessel,
      loadouts: Object.fromEntries(mine.map((v) => [v.id, readSlots(b, v.slotsAt)])),
      presets: l.presets
        .filter((p) => p.hero === i)
        .map((p) => ({ key: p.place + 1, name: text(b, p.at + PRESET.name, NAME_CHARS), vessel: u32(b, p.at + PRESET.vessel), slots: readSlots(b, p.at + PRESET.slots) })),
    }
  })
  return {
    slot,
    name: text(b, l.nameAt, 16),
    murks: u32(b, l.murksAt),
    sigs: u32(b, l.sigsAt),
    relics: relics.map((r) => r.relic),
    heroes,
    vessels: [...VESSELS.keys()].filter((id) => owned.has(VESSEL_GOODS.get(id)!)),
  }
}

/** How many of a character's relics the game does not find. Earlier versions of this editor could leave them behind, and writing the character mends it. */
export const unseen = (b: Uint8Array): number => unseenRelics(b, parse(b))

/** An edit the website should not have let through. Nothing is written. */
const refuse = (why: string) => new SaveError('verify', `${why} Nothing was saved.`)

const equal = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i])
const sameRelic = (a: Relic, b: Relic) => a.itemId === b.itemId && equal(a.effects, b.effects) && equal(a.curses, b.curses)
const whole = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max

/** What the save will hold: effects in the game's order for every relic that was changed or made. */
function settleOrder(before: Map<number, Relic>, relics: Relic[]): Relic[] {
  return relics.map((r) => {
    const old = before.get(r.handle)
    return old && sameRelic(old, r) ? r : sorted(r)
  })
}

function check(base: Character, edited: Character, relics: Relic[]) {
  const before = new Map(base.relics.map((r) => [r.handle, r]))
  const after = new Map(relics.map((r) => [r.handle, r]))
  if (after.size !== relics.length) throw refuse('Two relics share one number.')
  for (const r of relics) {
    const old = before.get(r.handle)
    if (!old && r.handle >= 0) throw refuse('A relic was not part of this save.')
    if (old && sameRelic(old, r) && old.color === r.color && old.deep === r.deep) continue
    const type = RELIC_TYPES.get(r.itemId)
    if (!type || type.color !== r.color || type.deep !== r.deep) throw refuse('A relic has a number that does not suit its color.')
    if (old && old.deep !== r.deep) throw refuse('A normal relic cannot become a deep one, or the other way round.')
    for (const id of [...r.effects, ...r.curses]) if (id && !EFFECTS.has(id)) throw refuse(`There is no effect with the number ${id}.`)
    if (!r.deep && r.curses.some(Boolean)) throw refuse('Only deep relics have room for curses.')
  }
  const made = relics.filter((r) => r.handle < 0).length
  if (made && relics.length > MAX_RELICS) throw new SaveError('full', `The game allows ${MAX_RELICS} relics, and this would make ${relics.length}. Delete some first.`)
  if (edited.murks !== base.murks && !whole(edited.murks, MAX_MURKS)) throw refuse('That is not a possible amount of murks.')
  if (edited.sigs !== base.sigs && !whole(edited.sigs, MAX_SIGS)) throw refuse('That is not a possible amount of sigs.')
  if (edited.heroes.length !== base.heroes.length) throw refuse('There have to be ten Nightfarers.')

  const presets = edited.heroes.reduce((n, h) => n + h.presets.length, 0)
  if (presets > PRESET_COUNT) throw new SaveError('full', `The game stores ${PRESET_COUNT} presets, and this would make ${presets}.`)

  const places = (c: Character) => c.heroes.flatMap((h) => [...Object.entries(h.loadouts).map(([id, slots]) => ({ vessel: +id, slots })), ...h.presets])
  /** Moving a loadout into a preset, or back, leaves every relic in a slot that is known to take it. */
  const alreadyThere = (vessel: number, i: number, handle: number) => places(base).some((p) => p.vessel === vessel && p.slots[i] === handle)
  const checkSlots = (vessel: number, slots: Slots, old: Slots | null) => {
    const colors = VESSELS.get(vessel)!.slots
    if (slots.length !== 6) throw refuse('A vessel has six slots.')
    slots.forEach((handle, i) => {
      if (!handle) return
      const r = after.get(handle)
      if (!r) throw refuse('A deleted relic is still in a loadout or a preset.')
      const was = before.get(handle)
      if (old?.[i] === handle && was?.color === r.color) return
      const why = r.foreign && alreadyThere(vessel, i, handle) ? '' : slotRefusal(colors[i]!, i, r)
      if (why) throw refuse(why)
      if (slots.indexOf(handle) !== i) throw refuse('One relic cannot be in two slots of a vessel.')
    })
  }
  edited.heroes.forEach((hero, h) => {
    const old = base.heroes[h]!
    if (!equal(Object.keys(hero.loadouts).map(Number), Object.keys(old.loadouts).map(Number))) throw refuse('The list of vessels cannot change.')
    if (!(hero.vessel in old.loadouts)) throw refuse(`${HEROES[h]} cannot use that vessel.`)
    if (hero.vessel !== old.vessel && !base.vessels.includes(hero.vessel)) throw refuse('That vessel is not unlocked.')
    for (const [id, slots] of Object.entries(hero.loadouts)) checkSlots(+id, slots, old.loadouts[+id]!)
    const seen = new Set<number>()
    hero.presets.forEach((p, i) => {
      const was = old.presets.find((x) => x.key === p.key)
      if (seen.has(p.key) || (!was && p.key >= 0)) throw refuse('A preset was not part of this save.')
      seen.add(p.key)
      if (!(p.vessel in old.loadouts)) throw refuse(`${HEROES[h]} cannot use the vessel of the preset “${p.name}”.`)
      if (p.name !== was?.name && (p.name.length > NAME_CHARS || /[\0-\x1f]/.test(p.name))) throw refuse(`A preset's name can have ${NAME_CHARS} characters.`)
      checkSlots(p.vessel, p.slots, was && was.vessel === p.vessel ? was.slots : null)
      if (!was) {
        const why = presetRefusal(p, hero.presets.slice(0, i))
        if (why) throw refuse(why)
      }
    })
  })
}

/**
 * The character's data with the edits in it. The same bytes come back when nothing changed, unless the game
 * does not find some of the relics: that is mended.
 * Works in a fixed order: deleted relics, changed ones, new ones, loadouts, presets.
 */
export function writeCharacter(original: Uint8Array, edited: Character, now = Date.now()): Uint8Array {
  const base = readCharacter(original, edited.slot)
  const before = new Map(base.relics.map((r) => [r.handle, r]))
  const relics = settleOrder(before, edited.relics)
  check(base, edited, relics)

  let b: Uint8Array = original.slice()
  let l = parse(b)
  const worn = wearer(b, l)

  const kept = new Set(relics.map((r) => r.handle))
  for (const { handle } of base.relics)
    if (!kept.has(handle)) {
      b = removeRelic(b, l, handle)
      l = parse(b)
    }

  /** The website's handle to the save's. */
  const real = new Map<number, number>([[0, 0]])
  const put = (handle: number, r: Relic) => {
    const { state, entry } = l.relics.get(handle)!
    const id = (r.itemId | 0x80000000) >>> 0
    setU32(b, state.at + RELIC.id, id)
    setU32(b, state.at + RELIC.idAgain, id)
    r.effects.forEach((x, i) => setU32(b, state.at + RELIC.effects + i * 4, x || EMPTY_EFFECT))
    r.curses.forEach((x, i) => setU32(b, state.at + RELIC.curses + i * 4, x || EMPTY_EFFECT))
    b[entry.at + ENTRY.favorite] = +r.favorite
  }
  for (const r of relics) {
    const old = before.get(r.handle)
    if (!old) continue
    real.set(r.handle, r.handle)
    if (!sameRelic(old, r)) put(r.handle, r)
    if (old.favorite !== r.favorite) {
      const { entry } = l.relics.get(r.handle)!
      b[entry.at + ENTRY.favorite] = +r.favorite
      if (r.favorite) b[entry.at + ENTRY.isNew] = 0
    }
  }
  // New relics are listed newest first, so the last one is made first.
  for (const r of relics.filter((r) => r.handle < 0).reverse()) {
    const made = addRelic(b, l, r.itemId)
    b = made.data
    l = parse(b)
    real.set(r.handle, made.handle)
    put(made.handle, r)
  }
  const mapped = (slots: Slots) => slots.map((h) => real.get(h)!) as Slots

  setU32(b, l.murksAt, edited.murks)
  setU32(b, l.sigsAt, edited.sigs)

  const adjust = new Set<number>()
  for (const v of l.vessels) {
    const old = base.heroes[v.hero]!
    const slots = mapped(edited.heroes[v.hero]!.loadouts[v.id]!)
    if (equal(slots, old.loadouts[v.id]!)) continue
    writeSlots(b, v.slotsAt, slots)
    if (v.id === edited.heroes[v.hero]!.vessel) adjust.add(v.hero)
  }
  edited.heroes.forEach((hero, h) => {
    if (hero.vessel === base.heroes[h]!.vessel) return
    setU32(b, l.heroes[h]!.vesselAt, hero.vessel)
    adjust.add(h)
  })

  for (const h of writePresets(b, l, base, edited, mapped, now)) adjust.add(h)
  l = parse(b)
  for (const h of adjust) b[l.heroes[h]!.presetAt] = matchingPreset(b, l, h)

  if (worn >= 0 && !same(b, original)) writeWorn(b, l, worn)
  if (!same(b, original) || unseenRelics(b, l)) {
    const added = relics.some((r) => r.handle < 0)
    const removed = base.relics.some((r) => !kept.has(r.handle))
    fitBag(b, l, added, removed)
  }

  if (!same(b, original)) {
    // The original does these two on opening a save. Here they happen only to a character that was edited.
    setU32(b, l.countAt, countEntries(l))
    const inUse = new Set([...relicsInUse(original, parse(original)), ...relicsInUse(b, l)])
    for (const [handle, { entry }] of l.relics) if (inUse.has(handle)) b[entry.at + ENTRY.isNew] = 0
  }
  verify(original, b, { ...edited, relics }, real)
  return b
}


/** Which preset the hero's current vessel matches, as the game stores it. */
function matchingPreset(b: Uint8Array, l: Layout, hero: number): number {
  const vessel = u32(b, l.heroes[hero]!.vesselAt)
  const slots = readSlots(b, l.vessels.find((v) => v.hero === hero && v.id === vessel)!.slotsAt)
  const index = l.presets.findIndex((p) => p.hero === hero && u32(b, p.at + PRESET.vessel) === vessel && equal(readSlots(b, p.at + PRESET.slots), slots))
  return index < 0 ? NO_PRESET : index
}

/**
 * Presets count how many newer ones there are: the newest is 0 and has to come last in the block.
 * Returns the heroes whose current preset has to be worked out again.
 */
function writePresets(b: Uint8Array, l: Layout, base: Character, edited: Character, mapped: (s: Slots) => Slots, now: number): Set<number> {
  const adjust = new Set<number>()
  const recordAt = (place: number) => l.presetsAt + place * PRESET_SIZE
  let list = l.presets.map((p) => ({ key: p.place + 1, place: p.place, counter: p.counter, bytes: b.slice(p.at, p.at + PRESET_SIZE) }))
  const everyone = () => edited.heroes.forEach((_, h) => adjust.add(h))
  const newestLast = () => {
    list.sort((x, y) => x.place - y.place)
    const newest = list.findLast((p) => p.counter === 0)
    const last = list.at(-1)
    if (!last) return
    if (!newest) throw new SaveError('damaged', 'The presets of this character are not numbered as expected, so they cannot be changed.')
    ;[newest.place, last.place] = [last.place, newest.place]
    list.sort((x, y) => x.place - y.place)
  }

  const kept = new Set(edited.heroes.flatMap((h) => h.presets.map((p) => p.key)))
  for (const gone of list.filter((p) => !kept.has(p.key))) {
    list = list.filter((p) => p !== gone)
    if (gone.counter === 0) {
      const shift = Math.min(...list.map((p) => p.counter))
      for (const p of list) p.counter -= shift
    }
    // The rest of an unused record stays, as the game and the original leave it.
    b.fill(0, recordAt(gone.place), recordAt(gone.place) + PRESET.counter)
    newestLast()
    everyone()
  }

  edited.heroes.forEach((hero, h) => {
    for (const p of hero.presets) {
      const old = base.heroes[h]!.presets.find((x) => x.key === p.key)
      if (!old) continue
      const { bytes } = list.find((x) => x.key === p.key)!
      if (p.name !== old.name) setText(bytes, PRESET.name, NAME_CHARS, p.name)
      const slots = mapped(p.slots)
      if (p.vessel === old.vessel && equal(slots, old.slots)) continue
      setU32(bytes, PRESET.vessel, p.vessel)
      writeSlots(bytes, PRESET.slots, slots)
      adjust.add(h)
    }
  })

  edited.heroes.forEach((hero, h) => {
    for (const p of hero.presets) {
      if (p.key >= 0) continue
      const bytes = new Uint8Array(PRESET_SIZE)
      bytes[PRESET.used] = 1
      bytes[PRESET.hero] = h + 1
      setText(bytes, PRESET.name, NAME_CHARS, p.name)
      setU32(bytes, PRESET.vessel, p.vessel)
      writeSlots(bytes, PRESET.slots, mapped(p.slots))
      setU64(bytes, PRESET.time, fileTime(now))
      for (const x of list) x.counter++
      if (list.some((x) => x.counter > 0xff)) throw new SaveError('full', 'There is no room left for another preset.')
      const taken = new Set(list.map((x) => x.place))
      let place = 0
      while (taken.has(place)) place++
      list.push({ key: p.key, place, counter: 0, bytes })
      newestLast()
      everyone()
    }
  })

  for (const p of list) {
    b.set(p.bytes, recordAt(p.place))
    b[recordAt(p.place) + PRESET.counter] = p.counter
  }
  return adjust
}
