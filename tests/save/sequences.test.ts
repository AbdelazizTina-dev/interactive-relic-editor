/** Many edits at once, in the order the engine works in, against the same edits one by one in the original. */
import { describe, expect, it } from 'vitest'
import { EFFECTS, PICKABLE_EFFECTS, VESSELS, openSave, settle, sorted } from '../../src/core'
import type { Character, Color, Preset, Relic, Slots, Triple } from '../../src/core'
import { parse } from '../../src/core/layout'
import { openContainer } from '../../src/core/container'
import { ownBytes } from './own'
import { random, runOriginal, scratchFile, testSaves, toFile, type Op } from './saves'

type Rng = ReturnType<typeof random>
const NORMAL = PICKABLE_EFFECTS.filter((e) => !e.curse)
const CURSES = PICKABLE_EFFECTS.filter((e) => e.curse)

function roll(r: Relic, rng: Rng): Relic {
  const effects = [0, 1, 2].map((i) => (i === 0 || rng.next() < 0.7 ? rng.pick(NORMAL).id : 0)) as Triple
  const curses = effects.map((e) => (e && r.deep && rng.next() < 0.5 ? rng.pick(CURSES).id : 0)) as Triple
  return settle(sorted({ ...r, effects, curses }))
}

/** A random filling that the vessel accepts. */
function fill(vessel: number, relics: Relic[], rng: Rng): Slots {
  const used = new Set<number>()
  return VESSELS.get(vessel)!.slots.map((color, i) => {
    const fits = relics.filter((r) => r.deep === i >= 3 && (color === 4 || r.color === color) && !used.has(r.handle))
    if (!fits.length || rng.next() < 0.3) return 0
    const { handle } = rng.pick(fits)
    used.add(handle)
    return handle
  }) as Slots
}

function randomEdit(c: Character, rng: Rng): Character {
  const inUse = new Set(c.heroes.flatMap((h) => [...Object.values(h.loadouts), ...h.presets.map((p) => p.slots)]).flat())
  const kept = c.relics.filter((r) => inUse.has(r.handle) || rng.next() > 0.03).map((r) => (EFFECTS.get(r.effects[0])!.known && rng.next() < 0.03 ? { ...roll(r, rng), color: r.color } : rng.next() < 0.03 ? { ...r, favorite: !r.favorite } : r))
  const made = Array.from({ length: rng.int(8) }, (_, i) => roll({ handle: -1 - i, itemId: 0, color: rng.int(4) as Color, deep: rng.next() < 0.5, effects: [0, 0, 0], curses: [0, 0, 0], favorite: rng.next() < 0.5 }, rng))
  const relics = [...made, ...kept]
  let key = 0
  const heroes = c.heroes.map((h) => {
    const loadouts = { ...h.loadouts }
    const id = Number(rng.pick(Object.keys(loadouts)))
    if (rng.next() < 0.4) loadouts[id] = fill(id, relics, rng)
    const presets: Preset[] = h.presets.filter(() => rng.next() > 0.3).map((p) => (rng.next() < 0.3 ? { ...p, name: `Renamed ${rng.int(99)}` } : rng.next() < 0.3 ? { ...p, slots: fill(p.vessel, relics, rng) } : p))
    for (let n = rng.int(3); n > 0; n--) {
      const vessel = Number(rng.pick(Object.keys(loadouts)))
      const slots = fill(vessel, relics, rng)
      if (slots.some(Boolean)) presets.push({ key: --key, name: `Made ${key}`, vessel, slots })
    }
    return { ...h, loadouts, presets }
  })
  return { ...c, relics, heroes, murks: rng.int(1e6), sigs: rng.int(1e4) }
}

/** The same edit as single steps for the original. New relics are looked up in our result, so the original has to number them alike. */
function steps(base: Character, next: Character, result: Character): Op[] {
  const ops: Op[] = []
  const made = next.relics.filter((r) => r.handle < 0)
  const real = new Map(made.map((r, i) => [r.handle, result.relics[i]!.handle]))
  const handle = (h: number) => real.get(h) ?? h
  const modify = (r: Relic) => ops.push({ op: 'modify', handle: handle(r.handle), id: r.itemId, effects: toFile([...r.effects, ...r.curses]) })
  const kept = new Map(next.relics.map((r) => [r.handle, r]))
  for (const r of base.relics) if (!kept.has(r.handle)) ops.push({ op: 'remove', handle: r.handle })
  for (const r of base.relics) {
    const now = kept.get(r.handle)
    if (!now) continue
    if (String([r.itemId, r.effects, r.curses]) !== String([now.itemId, now.effects, now.curses])) modify(now)
    if (r.favorite !== now.favorite) ops.push({ op: 'favorite', handle: r.handle })
  }
  for (const r of [...made].reverse()) {
    ops.push({ op: 'add', deep: r.deep })
    modify(r)
    if (!r.favorite) ops.push({ op: 'favorite', handle: handle(r.handle) })
  }
  ops.push({ op: 'murks', value: next.murks }, { op: 'sigs', value: next.sigs })
  next.heroes.forEach((h, i) => {
    for (const [id, slots] of Object.entries(h.loadouts)) {
      const old = base.heroes[i]!.loadouts[Number(id)]!
      // Emptying first avoids a relic being in two slots halfway through.
      const changed = slots.flatMap((x, slot) => (x === old[slot] ? [] : [slot]))
      for (const slot of changed) if (old[slot]) ops.push({ op: 'equip', hero: i + 1, vessel: Number(id), slot, handle: 0 })
      for (const slot of changed) if (slots[slot]) ops.push({ op: 'equip', hero: i + 1, vessel: Number(id), slot, handle: handle(slots[slot]!) })
    }
  })

  // The original finds presets by position, which changes as they come and go.
  let list = base.heroes.flatMap((h, i) => h.presets.map((p) => ({ key: p.key, place: p.key, hero: i }))).sort((a, b) => a.place - b.place)
  const now = new Map(next.heroes.flatMap((h) => h.presets.map((p) => [p.key, p] as const)))
  // Which preset is the newest is not visible from outside, so deleting goes through names.
  for (const p of [...list]) if (!now.has(p.key)) ops.push({ op: 'removePresetNamed', name: nameOf(base, p.key), hero: p.hero + 1 })
  list = list.filter((p) => now.has(p.key))
  next.heroes.forEach((h, i) => {
    for (const p of h.presets) {
      const old = base.heroes[i]!.presets.find((x) => x.key === p.key)
      if (!old) continue
      const changed = p.slots.flatMap((x, slot) => (x === old.slots[slot] ? [] : [slot]))
      for (const slot of changed) if (old.slots[slot]) ops.push({ op: 'presetRelicNamed', hero: i + 1, name: old.name, slot, handle: 0 })
      for (const slot of changed) if (p.slots[slot]) ops.push({ op: 'presetRelicNamed', hero: i + 1, name: old.name, slot, handle: handle(p.slots[slot]!) })
      if (p.name !== old.name) ops.push({ op: 'renamePresetNamed', from: old.name, name: p.name })
    }
  })
  next.heroes.forEach((h, i) => {
    for (const p of h.presets) if (p.key < 0) ops.push({ op: 'addPreset', hero: i + 1, vessel: p.vessel, relics: p.slots.map(handle), name: p.name })
  })
  return ops
}
const nameOf = (c: Character, key: number) => c.heroes.flatMap((h) => h.presets).find((p) => p.key === key)!.name

describe.each(testSaves())('$label', (save) => {
  it.concurrent.each([1, 2, 3, 4, 5, 6])('mixed edits give the same bytes, seed %i', async (seed) => {
    // The steps find presets by name, and players may use one name twice.
    const raw = await openSave(save.bytes)
    const { slot } = raw.characters[0]!
    const first = raw.read(slot)
    let n = 0
    const named = await raw.write([{ ...first, heroes: first.heroes.map((h) => ({ ...h, presets: h.presets.map((p) => ({ ...p, name: `Named ${++n}` })) })) }])
    const path = scratchFile(named)
    const file = await openSave(named)
    const base = file.read(slot)
    const next = randomEdit(base, random(seed))
    const out = await file.write([next])
    const result = (await openSave(out)).read(slot)
    const ops = steps(base, next, result)
    const reference = runOriginal(path, slot, ops)
    const failed = reference.ops.flatMap((o, i) => (o.ok ? [] : [`${ops[i]!.op}: ${save.real ? 'hidden' : o.error}`]))
    expect(failed).toEqual([])

    const mine = openContainer(out)
    const theirs = openContainer(reference.bytes)
    const data = mine.character(slot)
    const expected = theirs.character(slot)
    const layout = parse(data)
    /* Not compared here: which preset counts as current, where the original leaves stale numbers behind, and the time of new presets. */
    const skip = new Set(layout.heroes.map((h) => h.presetAt))
    for (const p of layout.presets) for (let k = 0; k < 8; k++) skip.add(p.at + 72 + k)
    for (const at of ownBytes(data)) skip.add(at)
    const wrong: number[] = []
    for (let i = 0; i < data.length - 28; i++) if (data[i] !== expected[i] && !skip.has(i)) wrong.push(i)
    expect(wrong.length, `first at ${wrong[0]}, presets from ${layout.presetsAt}, relic area to ${layout.statesEnd}, entries from ${layout.entriesAt}`).toBe(0)
    for (let i = 0; i < 10; i++) if (i !== slot) expect(Buffer.compare(mine.character(i), theirs.character(i)), `character ${i}`).toBe(0)
  }, 60_000)
})
