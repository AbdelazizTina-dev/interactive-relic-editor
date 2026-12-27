/** Our engine against the original Python editor, on the same saves and the same edits. */
import { describe, expect, it } from 'vitest'
import { EFFECTS, HEROES, VESSELS, issues, openSave, settle, sorted } from '../../src/core'
import type { Character, Relic, Slots, Triple } from '../../src/core'
import { openContainer } from '../../src/core/container'
import { checksumOK, decrypt, isPC } from './container'
import { ownBytes } from './own'
import { fromFile, makeSave, random, runOriginal, testSaves, toFile, type Op, type OracleState, type TestSave } from './saves'

const saves = testSaves()
const six = (r: Pick<Relic, 'effects' | 'curses'>) => [...r.effects, ...r.curses]

/** Everything a player would notice, in one comparable shape. */
function ours(c: Character) {
  return {
    name: c.name, murks: c.murks, sigs: c.sigs,
    relics: Object.fromEntries(c.relics.map((r) => [r.handle, { id: r.itemId, slots: six(r), favorite: r.favorite }])),
    heroes: c.heroes.map((h) => ({ vessel: h.vessel, loadouts: h.loadouts })),
    presets: c.heroes.map((h) => h.presets.map((p) => ({ name: p.name, vessel: p.vessel, slots: p.slots }))),
  }
}
function theirs(s: OracleState): ReturnType<typeof ours> {
  return {
    name: s.name, murks: s.murks, sigs: s.sigs,
    relics: Object.fromEntries(s.relics.map((r) => [r.handle, { id: r.id, slots: fromFile(r.effects), favorite: r.favorite }])),
    heroes: HEROES.map((_, i) => {
      const h = s.heroes.find((x) => x.hero === i + 1)!
      return { vessel: h.currentVessel, loadouts: Object.fromEntries(h.vessels.map((v) => [v.id, v.relics as Slots])) }
    }),
    presets: HEROES.map((_, i) => s.presets.filter((p) => p.hero === i + 1).map((p) => ({ name: p.name, vessel: p.vessel, slots: p.relics as Slots }))),
  }
}

/** Failure messages must not print a real save, so real ones are compared as a yes or no. */
function same(save: TestSave, a: unknown, b: unknown, what: string) {
  if (save.real) expect(JSON.stringify(a) === JSON.stringify(b), `${what} differs (contents hidden)`).toBe(true)
  else expect(a, what).toEqual(b)
}
const byName = (x: ReturnType<typeof ours>) => ({ ...x, presets: x.presets.map((ps) => [...ps].sort((a, b) => a.name.localeCompare(b.name))) })

/** Where two saves differ once decrypted. */
function differences(a: Uint8Array, b: Uint8Array, character = -1) {
  const [x, y] = [decrypt(a), decrypt(b)]
  if (character >= 0) {
    // PS4 saves lack the 4 size bytes in front.
    const missing = isPC(a) ? 0 : 4
    for (const at of ownBytes(openContainer(a).character(character))) y[character]![at - missing] = x[character]![at - missing]!
  }
  return x.flatMap((s, i) => {
    let from = -1, to = -1
    for (let k = 0; k < s.length - (isPC(a) ? 28 : 0); k++) if (s[k] !== y[i]![k]) { if (from < 0) from = k; to = k } // prettier-ignore
    return from < 0 ? [] : [{ section: i, from, to }]
  })
}

const freeRelic = (c: Character) => {
  const used = new Set(c.heroes.flatMap((h) => [...Object.values(h.loadouts), ...h.presets.map((p) => p.slots)]).flat())
  return c.relics.filter((r) => !used.has(r.handle))
}
const effectIds = [...EFFECTS.values()]

function edited(r: Relic, rng: ReturnType<typeof random>): Relic {
  const pool = effectIds.filter((e) => !e.curse)
  const curses = effectIds.filter((e) => e.curse)
  const effects = [0, 1, 2].map((i) => (i === 0 || rng.next() < 0.8 ? rng.pick(pool).id : 0)) as Triple
  return settle(sorted({ ...r, effects, curses: effects.map((e) => (e && r.deep && rng.next() < 0.5 ? rng.pick(curses).id : 0)) as Triple }))
}
const modify = (r: Relic): Op => ({ op: 'modify', handle: r.handle, id: r.itemId, effects: toFile(six(r)) })

describe.each(saves)('$label', (save) => {
  it('reads what the original reads', async () => {
    const file = await openSave(save.bytes)
    for (const { slot } of file.characters) {
      const { before } = runOriginal(save.path, slot, [])
      same(save, byName(ours(file.read(slot))), byName(theirs(before)), `character ${slot + 1}`)
    }
  }, 60_000)

  it('comes back byte for byte when nothing was edited', async () => {
    const file = await openSave(save.bytes)
    for (const list of [[], file.characters.map((c) => file.read(c.slot))]) expect(Buffer.compare(await file.write(list), save.bytes)).toBe(0)
  }, 60_000)

  it('agrees on which relics are legal', async () => {
    const file = await openSave(save.bytes)
    const { before } = runOriginal(save.path, file.characters[0]!.slot, [])
    const seen = new Map(before.relics.map((r) => [r.handle, r]))
    const wrong = file.read(file.characters[0]!.slot).relics.filter((r) => {
      const o = seen.get(r.handle)!
      return !issues(r).length === (o.illegal || o.strictInvalid)
    })
    // Counts and IDs only. Relic contents of a real save stay out of the output.
    expect(wrong.length, save.real ? '' : JSON.stringify(wrong.map((r) => [r.itemId, six(r), issues(r).map((i) => i.kind)]))).toBe(0)
  }, 60_000)

  const cases: [string, (c: Character, rng: ReturnType<typeof random>) => { next: Character; ops: Op[] }][] = [
    ['editing 25 relics', (c, rng) => {
      const chosen = new Map(Array.from({ length: 25 }, () => rng.pick(c.relics)).map((r) => [r.handle, edited(r, rng)]))
      return { next: { ...c, relics: c.relics.map((r) => chosen.get(r.handle) ?? r) }, ops: [...chosen.values()].map(modify) }
    }],
    ['deleting a relic', (c, rng) => {
      const gone = rng.pick(freeRelic(c))
      return { next: { ...c, relics: c.relics.filter((r) => r !== gone) }, ops: [{ op: 'remove', handle: gone.handle }] }
    }],
    ['favorite marks', (c, rng) => {
      const r = rng.pick(c.relics.filter((x) => !x.favorite))
      return { next: { ...c, relics: c.relics.map((x) => (x === r ? { ...x, favorite: true } : x)) }, ops: [{ op: 'favorite', handle: r.handle }] }
    }],
    ['murks and sigs', (c) => ({ next: { ...c, murks: 7654321, sigs: 4321 }, ops: [{ op: 'murks', value: 7654321 }, { op: 'sigs', value: 4321 }] })],
    ['changing a loadout', (c, rng) => {
      const ops: Op[] = []
      const heroes = c.heroes.map((h, i) => {
        const id = Number(rng.pick(Object.keys(h.loadouts)))
        const now = [...h.loadouts[id]!] as Slots
        const colors = VESSELS.get(id)!.slots
        const slot = rng.int(6)
        const fits = c.relics.filter((r) => r.deep === slot >= 3 && (colors[slot] === 4 || colors[slot] === r.color) && !now.includes(r.handle))
        now[slot] = fits.length ? rng.pick(fits).handle : 0
        ops.push({ op: 'equip', hero: i + 1, vessel: id, slot, handle: now[slot] })
        return { ...h, loadouts: { ...h.loadouts, [id]: now } }
      })
      return { next: { ...c, heroes }, ops }
    }],
    ['renaming a preset', (c) => {
      const all = c.heroes.flatMap((h) => h.presets)
      const target = all[0]!
      return {
        next: { ...c, heroes: c.heroes.map((h) => ({ ...h, presets: h.presets.map((p) => (p === target ? { ...p, name: 'Näme ✓' } : p)) })) },
        ops: [{ op: 'renamePresetNamed', from: target.name, name: 'Näme ✓' }],
      }
    }],
  ]
  it.each(cases)('writes the same bytes as the original after %s', async (_, make) => {
    const file = await openSave(save.bytes)
    const { slot } = file.characters[0]!
    const { next, ops } = make(file.read(slot), random(5))
    const out = await file.write([next])
    const reference = runOriginal(save.path, slot, ops)
    expect(reference.ops.map((o) => o.error ?? 'ok')).toEqual(ops.map(() => 'ok'))
    expect(differences(out, reference.bytes, slot)).toEqual([])
    if (isPC(out)) expect(decrypt(out).every(checksumOK)).toBe(true)
  }, 60_000)

  it('leaves every other section alone', async () => {
    const file = await openSave(save.bytes)
    const c = file.read(file.characters[0]!.slot)
    const out = await file.write([{ ...c, murks: c.murks + 1 }])
    expect(out.length).toBe(save.bytes.length)
    expect(differences(out, save.bytes).map((d) => d.section)).toEqual([c.slot])
  }, 60_000)

  it('makes files the original reads as intended, after a big mixed edit', async () => {
    const file = await openSave(save.bytes)
    const { slot } = file.characters[0]!
    for (const seed of [1, 2, 3]) {
      const rng = random(seed)
      let c = file.read(slot)
      const gone = new Set(freeRelic(c).filter(() => rng.next() < 0.05))
      c = { ...c, relics: c.relics.filter((r) => !gone.has(r)).map((r) => (rng.next() < 0.1 ? edited(r, rng) : r)) }
      const template = c.relics.find((r) => !r.deep)!
      const added = Array.from({ length: 12 }, (_, i) => edited({ ...template, handle: -1 - i, color: rng.int(4) as Relic['color'], deep: rng.next() < 0.5, favorite: rng.next() < 0.5 }, rng))
      c = { ...c, relics: [...added, ...c.relics] }
      const hero = rng.int(10)
      const vessel = Number(rng.pick(Object.keys(c.heroes[hero]!.loadouts).filter((id) => c.vessels.includes(Number(id)))))
      const colors = VESSELS.get(vessel)!.slots
      const slots = colors.map((color, i) => added.find((r) => r.deep === i >= 3 && (color === 4 || r.color === color))?.handle ?? 0) as Slots
      for (const i of [1, 2, 4, 5]) if (slots.indexOf(slots[i]!) < i) slots[i] = 0
      const heroes = c.heroes.map((h, i) => (i === hero ? { ...h, vessel, loadouts: { ...h.loadouts, [vessel]: slots } } : h))
      if (slots.some(Boolean)) heroes[hero] = { ...heroes[hero]!, presets: [...heroes[hero]!.presets, { key: -1, name: 'New one', vessel, slots }] }
      c = { ...c, heroes, murks: 1000 + seed }
      const out = await file.write([c])

      const { writeFileSync } = await import('node:fs')
      const path = `${makeSave('made-up PC save').path}.${seed}.edited`
      writeFileSync(path, out)
      const { before: seen } = runOriginal(path, slot, [])
      const again = theirs(seen)
      const intended = ours(c)
      // Our own reader agrees with the original on the new file.
      same(save, byName(ours((await openSave(out)).read(slot))), byName(again), 'reading the edited file back')
      // New relics got real handles. Follow them through their contents.
      const real = new Map<number, number>()
      const old = new Set(file.read(slot).relics.map((r) => r.handle))
      const fresh = Object.entries(again.relics).filter(([h]) => !old.has(Number(h)))
      expect(fresh.length).toBe(added.length)
      for (const r of added) {
        const i = fresh.findIndex(([, x]) => x.id === r.itemId && String(x.slots) === String(six(r)))
        expect(i, `new relic ${r.itemId} is missing`).toBeGreaterThanOrEqual(0)
        real.set(r.handle, Number(fresh.splice(i, 1)[0]![0]))
      }
      const map = (s: Slots) => s.map((h) => real.get(h) ?? h) as Slots
      const expected = {
        ...intended,
        relics: Object.fromEntries(Object.entries(intended.relics).map(([h, r]) => [real.get(Number(h)) ?? h, r])),
        heroes: intended.heroes.map((h) => ({ ...h, loadouts: Object.fromEntries(Object.entries(h.loadouts).map(([v, s]) => [v, map(s)])) })),
        presets: intended.presets.map((ps) => ps.map((p) => ({ ...p, slots: map(p.slots) }))),
      }
      same(save, byName(again), byName(expected), `mixed edit ${seed}`)
    }
  }, 180_000)
})

describe.skipIf(!saves.length)('at the limits', () => {
  it('fills up to 100 presets and refuses the next', async () => {
    const save = makeSave('nearly full presets', '--presets', '99', '--seed', '4')
    const file = await openSave(save.bytes)
    const c = file.read(0)
    const r = c.relics.find((x) => !x.deep)!
    const vessel = [...VESSELS.values()].find((v) => v.hero === null && v.slots[0] === r.color)!.id
    const add = (n: number) => ({ ...c, heroes: c.heroes.map((h, i) => (i ? h : { ...h, presets: [...h.presets, ...Array.from({ length: n }, (_, k) => ({ key: -1 - k, name: `Extra ${k}`, vessel, slots: [r.handle, 0, 0, 0, 0, 0] as Slots }))] })) })
    const out = await file.write([add(1)])
    expect((await openSave(out)).read(0).heroes.flatMap((h) => h.presets).length).toBe(100)
    await expect(file.write([add(2)])).rejects.toMatchObject({ code: 'full' })
  }, 60_000)

  it('refuses more relics than the game can hold, and changes nothing', async () => {
    const save = makeSave('made-up PC save')
    const file = await openSave(save.bytes)
    const c = file.read(0)
    const more = Array.from({ length: 3100 }, (_, i) => ({ ...c.relics[0]!, handle: -1 - i }))
    await expect(file.write([{ ...c, relics: [...more, ...c.relics] }])).rejects.toMatchObject({ code: 'full' })
    expect(Buffer.compare(await file.write([c]), save.bytes)).toBe(0)
  }, 60_000)
})
