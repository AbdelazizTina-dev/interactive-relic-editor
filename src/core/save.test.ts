import { describe, expect, it } from 'vitest'
import { EFFECTS, MAX_RELICS, VESSELS, issues, openSave, settle } from '.'
import type { Character, Relic, Slots } from '.'
import { setU32, u32 } from './bytes'
import { openContainer } from './container'
import { parse } from './layout'
import { FAKE_STEAM_ID, SOME_RELICS, fakeSave, handleOf } from './test/fakeSave'
import type { FakeOptions } from './test/fakeSave'

const NONE: Slots = [0, 0, 0, 0, 0, 0]
/** A vessel whose first slot takes red relics, like the first two in SOME_RELICS. */
const redVessel = [...VESSELS.values()].find((v) => v.hero === 0 && v.slots[0] === 0)!.id
const first = (relic: number): Slots => [relic, 0, 0, 0, 0, 0]

async function edit(options: FakeOptions, change: (c: Character) => Character) {
  const bytes = fakeSave(options)
  const file = await openSave(bytes)
  const out = await file.write([change(file.read(0))])
  expect(out.length).toBe(bytes.length)
  return (await openSave(out)).read(0)
}
const withHero = (c: Character, change: Partial<Character['heroes'][number]>): Character => ({ ...c, heroes: c.heroes.map((h, i) => (i ? h : { ...h, ...change })) })
const relic = (r: Partial<Relic>): Relic => settle({ handle: -1, itemId: 0, color: 0, deep: false, effects: [7000000, 0, 0], curses: [0, 0, 0], favorite: false, ...r })

describe('reading', () => {
  it('finds the character', async () => {
    const file = await openSave(fakeSave())
    expect(file).toMatchObject({ platform: 'PC', steamId: FAKE_STEAM_ID, characters: [{ slot: 0, name: 'Tester' }] })
    const c = file.read(0)
    expect(c).toMatchObject({ murks: 3456, sigs: 12 })
    expect(c.relics.map((r) => r.itemId)).toEqual([1000, 109, 100, 102]) // newest first
    expect(c.heroes).toHaveLength(10)
    expect(Object.keys(c.heroes[3]!.loadouts)).toHaveLength(11)
  })

  it('keeps a relic it does not know where it is, and refuses to change or move it', async () => {
    // Slot 1 of this vessel takes red relics, so that is what the relic must be.
    const options: FakeOptions = { relics: [...SOME_RELICS, { id: 99, effects: [7000000] }], presets: [{ hero: 0, vessel: redVessel, slots: [4, -1, -1, -1, -1, -1], name: 'Modded' }] }
    const handle = handleOf(4)
    const c = await edit(options, (c) => withHero({ ...c, murks: 1 }, { loadouts: { ...c.heroes[0]!.loadouts, [redVessel]: first(handle) } }))
    const r = c.relics.find((r) => r.handle === handle)!
    expect(r).toMatchObject({ itemId: 99, color: 0, deep: false, foreign: true })
    expect(issues(r).map((i) => i.kind)).toEqual(['unknown'])
    expect(c.heroes[0]!.loadouts[redVessel]).toEqual(first(handle))
    const changed = edit(options, (c) => ({ ...c, relics: c.relics.map((r) => (r.foreign ? { ...r, effects: [7000001, 0, 0] } : r)) }))
    await expect(changed).rejects.toMatchObject({ code: 'verify' })
    const moved = edit(options, (c) => withHero(c, { loadouts: { ...c.heroes[0]!.loadouts, [redVessel]: [0, handle, 0, 0, 0, 0] } }))
    await expect(moved).rejects.toMatchObject({ code: 'verify' })
    expect((await edit({ ...options, presets: [] }, (c) => ({ ...c, relics: c.relics.filter((r) => !r.foreign) }))).relics).toHaveLength(SOME_RELICS.length)
  })

  it('shows and keeps an effect it does not know', async () => {
    // 7031400 has a name among the game's texts, but in the Daybreak mod it is another effect.
    const relics = [{ id: 102, effects: [7000000, 7031400, 7040200] }]
    const c = await edit({ relics }, (c) => ({ ...c, murks: 1 }))
    expect(c.relics[0]!.effects).toEqual([7000000, 7031400, 7040200])
    expect(EFFECTS.get(7031400)).toMatchObject({ name: 'Unknown effect 7031400', known: false })
    expect(issues(c.relics[0]!).map((i) => i.kind)).toContain('unknown')
  })

  it.each<[string, Uint8Array, string]>([
    ['another kind of file', new TextEncoder().encode('hello there, this is not a save'), 'not-a-save'],
    ['an empty file', new Uint8Array(0), 'not-a-save'],
    ['an encrypted PlayStation save', new Uint8Array(0x12a00a0).fill(9), 'encrypted-ps'],
    ['a file cut short', fakeSave().slice(0, -100), 'damaged'],
    ['a flipped bit', fakeSave().map((x, i) => (i === 5000 ? x ^ 1 : x)), 'damaged'],
    ['a newer version of the game', fakeSave({ version: 0x135 }), 'unknown-version'],
    ['an unknown kind of item', fakeSave({ tamper: (b) => setU32(b, 0x14, 0xd0000001) }), 'unknown-version'],
    ['a relic without a number', fakeSave({ relics: [{ id: 0xffffff, effects: [7000000] }] }), 'damaged'],
    ['a preset with a relic that is gone', fakeSave({ presets: [{ hero: 0, vessel: redVessel, slots: [77], name: 'x' }] }), 'damaged'],
  ])('refuses %s', async (_, bytes, code) => {
    await expect(openSave(bytes)).rejects.toMatchObject({ name: 'SaveError', code })
  })
})

describe('writing', () => {
  it('returns the same bytes when nothing changed, or when a change was undone', async () => {
    const bytes = fakeSave()
    const file = await openSave(bytes)
    expect(await file.write([])).toEqual(bytes)
    const c = file.read(0)
    expect(await file.write([c])).toEqual(bytes)
    const changed = await openSave(await file.write([{ ...c, murks: 1 }]))
    expect(await changed.write([{ ...changed.read(0), murks: c.murks }])).toEqual(bytes)
  })

  it('stores effects in the game order, with each curse beside its effect', async () => {
    const c = await edit({}, (c) => ({ ...c, relics: [relic({ deep: true, effects: [7000801, 6001400, 0], curses: [0, 6820000, 0] }), ...c.relics] }))
    expect(c.relics[0]).toMatchObject({ handle: handleOf(4), effects: [6001400, 7000801, 0], curses: [6820000, 0, 0] })
  })

  it('adds, deletes and equips in one go', async () => {
    const c = await edit({}, (c) => ({
      ...withHero(c, { loadouts: { ...c.heroes[0]!.loadouts, [redVessel]: first(-1) } }),
      relics: [relic({}), ...c.relics.filter((r) => r.itemId !== 102)],
    }))
    expect(c.relics.map((r) => r.itemId)).toEqual([100, 1000, 109, 100])
    expect(c.heroes[0]!.loadouts[redVessel]).toEqual(first(c.relics[0]!.handle))
  })

  it('makes the game look as far as the new relics, and number the next item after them', async () => {
    const bag = (bytes: Uint8Array) => {
      const b = openContainer(bytes).character(0)
      const l = parse(b)
      return { b, l, last: u32(b, l.entriesEnd + 102) - 384, next: u32(b, l.entriesEnd + 106) }
    }
    const file = await openSave(fakeSave())
    const c = file.read(0)
    const out = await file.write([{ ...c, relics: [relic({ handle: -2 }), relic({}), ...c.relics] }])
    const { b, l, last, next } = bag(out)
    expect(last).toBe(l.entries.findLastIndex((e) => e.handle))
    expect(next).toBe(1 + Math.max(...l.entries.map((e) => u32(b, e.at + 8))))
    const again = await openSave(out)
    const fewer = bag(await again.write([{ ...again.read(0), relics: c.relics }]))
    expect(fewer.last).toBe(last - 2)
    expect(fewer.next).toBe(next)
  })

  it('refuses to add a relic where the end of the inventory is not stored as expected, but still edits', async () => {
    const file = await openSave(fakeSave({ tamper: (b) => setU32(b, parse(b).entriesEnd + 102, 7) }))
    const c = file.read(0)
    await expect(file.write([{ ...c, relics: [relic({}), ...c.relics] }])).rejects.toMatchObject({ code: 'unknown-version' })
    await file.write([{ ...c, murks: 1 }])
  })

  it('mends relics that the game does not find, even without an edit', async () => {
    const file = await openSave(fakeSave({ tamper: (b) => setU32(b, parse(b).entriesEnd + 102, 384 + 2) }))
    expect(file.characters[0]!.unseen).toBe(2)
    for (const edits of [[], [file.read(0)]]) {
      const back = await openSave(await file.write(edits))
      expect(back.characters[0]!.unseen).toBe(0)
      expect(back.read(0)).toEqual(file.read(0))
    }
  })

  it('keeps the relics worn right now in step with the vessel in use', async () => {
    const file = await openSave(fakeSave())
    const c = file.read(0)
    const out = await file.write([{ ...withHero(c, { loadouts: { ...c.heroes[0]!.loadouts, [c.heroes[0]!.vessel]: first(-1) } }), relics: [relic({}), ...c.relics] }])
    const b = openContainer(out).character(0)
    const l = parse(b)
    const worn = (before: number) => [0, 1, 2, 3, 4, 5].map((i) => u32(b, l.countAt - before + i * 4))
    const none = Array(5).fill(0xffffffff)
    const handle = (await openSave(out)).read(0).relics[0]!.handle
    expect(worn(24)).toEqual([handle, 0, 0, 0, 0, 0])
    expect(worn(308)).toEqual([384 + l.entries.findIndex((e) => e.handle === handle), ...none])
    expect(worn(152)).toEqual([100, ...none])
  })

  it('moves a Steam ID over', async () => {
    const file = await openSave(fakeSave())
    const out = await openSave(await file.write([], { steamId: '76561190000000002' }))
    expect(out.steamId).toBe('76561190000000002')
    await expect(file.write([], { steamId: '123' })).rejects.toMatchObject({ code: 'verify' })
  })

  it('refuses what the game would not accept, without touching the opened save', async () => {
    const bytes = fakeSave()
    const file = await openSave(bytes)
    const c = file.read(0)
    const blue = c.relics.find((r) => r.itemId === 109)!.handle
    const load = (slots: Slots) => withHero(c, { loadouts: { ...c.heroes[0]!.loadouts, [redVessel]: slots } })
    const refused: Character[] = [
      load(first(blue)),
      load([0, 0, 0, handleOf(1), 0, 0]),
      load(first(12345)),
      { ...c, murks: -1 },
      { ...c, sigs: 1.5 },
      { ...c, relics: [...c.relics, c.relics[0]!] },
      { ...c, relics: c.relics.map((r) => ({ ...r, effects: [1234567, 0, 0] })) },
      { ...c, relics: c.relics.map((r) => ({ ...r, color: 3 })) },
      withHero(c, { vessel: 2000 }),
      withHero(c, { presets: [{ key: -1, name: 'Empty', vessel: redVessel, slots: NONE }] }),
      withHero(c, { presets: [{ key: -1, name: 'A name that is far too long', vessel: redVessel, slots: first(handleOf(1)) }] }),
    ]
    for (const bad of refused) await expect(file.write([bad])).rejects.toMatchObject({ code: 'verify' })
    expect(await file.write([c])).toEqual(bytes)
  })

  it('stops at the number of relics the game allows, but only for new ones', async () => {
    const relics = Array.from({ length: MAX_RELICS + 5 }, () => SOME_RELICS[1]!)
    const file = await openSave(fakeSave({ relics }))
    const c = file.read(0)
    await expect(file.write([{ ...c, relics: [relic({}), ...c.relics] }])).rejects.toMatchObject({ code: 'full' })
    await file.write([{ ...c, murks: 1 }])
  })
})

describe('presets', () => {
  /** Every hero has this one, and all its slots are red. */
  const vessel = 19010
  const presets = [0, 1, 3].map((held, n) => ({ hero: n % 2, vessel, slots: [held], name: `P${n}` }))
  const names = (c: Character) => c.heroes.map((h) => h.presets.map((p) => p.name)).slice(0, 2)

  it('reads, renames, deletes and adds', async () => {
    expect(names(await edit({ presets }, (c) => c))).toEqual([['P0', 'P2'], ['P1']])
    const c = await edit({ presets }, (c) =>
      withHero(c, {
        presets: [
          { ...c.heroes[0]!.presets[0]!, name: 'Renamed' },
          { key: -1, name: 'New', vessel, slots: c.heroes[1]!.presets[0]!.slots },
        ],
      }),
    )
    expect(names(c)).toEqual([['Renamed', 'New'], ['P1']])
  })

  it('deletes the only preset, which the original cannot', async () => {
    const c = await edit({ presets: presets.slice(0, 1) }, (c) => withHero(c, { presets: [] }))
    expect(names(c)).toEqual([[], []])
  })

  it('survives any order of deleting', async () => {
    for (const gone of ['P0', 'P1', 'P2']) {
      const c = await edit({ presets }, (c) => ({ ...c, heroes: c.heroes.map((h) => ({ ...h, presets: h.presets.filter((p) => p.name !== gone) })) }))
      expect(names(c).flat().sort()).toEqual(['P0', 'P1', 'P2'].filter((n) => n !== gone))
    }
  })

  it('refuses to delete a relic that a preset still holds', async () => {
    const file = await openSave(fakeSave({ presets }))
    const c = file.read(0)
    await expect(file.write([{ ...c, relics: c.relics.filter((r) => r.handle !== handleOf(0)) }])).rejects.toMatchObject({ code: 'verify' })
  })
})
