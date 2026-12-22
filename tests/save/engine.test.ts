/** Cases the random edits rarely reach. */
import { describe, expect, it } from 'vitest'
import { openSave } from '../../src/core'
import type { Character, Relic } from '../../src/core'
import { checksumOK, decrypt } from './container'
import { hasOriginal, makeSave, runOriginal, scratchFile } from './saves'

describe.skipIf(!hasOriginal)('special cases', () => {
  const pc = () => makeSave('made-up PC save', '--platform', 'pc')
  const presets = (c: Character) => c.heroes.flatMap((h) => h.presets)
  const keep = (c: Character, keys: number[]): Character => ({ ...c, heroes: c.heroes.map((h) => ({ ...h, presets: h.presets.filter((p) => keys.includes(p.key)) })) })

  it('deletes the newest preset, then all of them, and can start again', async () => {
    const file = await openSave(pc().bytes)
    const c = file.read(0)
    const keys = presets(c).map((p) => p.key)
    for (const left of [keys.slice(0, -1), keys.slice(1), keys.slice(0, 1), []]) {
      const out = await file.write([keep(c, left)])
      const again = (await openSave(out)).read(0)
      expect(presets(again).map((p) => p.name).sort()).toEqual(presets(keep(c, left)).map((p) => p.name).sort())
      const seen = runOriginal(scratchFile(out), 0, []).before
      expect(seen.presets.length).toBe(left.length)
      // The game numbers presets by age: 0 is the newest, without gaps at the start.
      if (left.length) expect(Math.min(...seen.presets.map((p) => p.counter))).toBe(0)
    }
    const none = await openSave(await file.write([keep(c, [])]))
    const n = none.read(0)
    const hero = c.heroes.findIndex((h) => h.presets.length)
    const p = c.heroes[hero]!.presets[0]!
    const out = await none.write([{ ...n, heroes: n.heroes.map((h, i) => (i === hero ? { ...h, presets: [{ ...p, key: -1 }] } : h)) }])
    expect(runOriginal(scratchFile(out), 0, []).before.presets.map((x) => x.name)).toEqual([p.name])
  }, 60_000)

  it('edits two characters in one go and leaves the rest alone', async () => {
    const save = pc()
    const file = await openSave(save.bytes)
    const [a, b] = [file.read(0), file.read(1)]
    const out = await file.write([{ ...a, murks: 111 }, { ...b, murks: 222 }])
    const again = await openSave(out)
    expect([again.read(0).murks, again.read(1).murks]).toEqual([111, 222])
    const [x, y] = [decrypt(save.bytes), decrypt(out)]
    expect(x.flatMap((s, i) => (s.equals(y[i]!) ? [] : [i]))).toEqual([0, 1])
    expect(y.every(checksumOK)).toBe(true)
  }, 60_000)

  it('stops at the relic limit of the game', async () => {
    const file = await openSave(pc().bytes)
    const c = file.read(0)
    const more = (total: number): Relic[] => [...Array.from({ length: total - c.relics.length }, (_, i) => ({ ...c.relics[0]!, handle: -1 - i })), ...c.relics]
    const out = await file.write([{ ...c, relics: more(1950) }])
    expect((await openSave(out)).read(0).relics.length).toBe(1950)
    expect(runOriginal(scratchFile(out), 0, []).before.relics.length).toBe(1950)
    await expect(file.write([{ ...c, relics: more(1951) }])).rejects.toMatchObject({ code: 'full' })
  }, 60_000)

  it('writes the same file twice, and never touches what was opened', async () => {
    const bytes = pc().bytes.slice()
    const file = await openSave(bytes)
    const c = file.read(0)
    const frozen = JSON.stringify(c)
    const edit = { ...c, sigs: 5 }
    const [one, two] = [await file.write([edit]), await file.write([edit])]
    expect(Buffer.compare(one, two)).toBe(0)
    expect(Buffer.compare(bytes, pc().bytes)).toBe(0)
    expect(JSON.stringify(file.read(0))).toBe(frozen)
  }, 60_000)

  it('moves a save to another Steam account', async () => {
    const file = await openSave(pc().bytes)
    expect(file.steamId).toBe('76561190000000001')
    const out = await file.write([], { steamId: '76561190000000002' })
    expect((await openSave(out)).steamId).toBe('76561190000000002')
    expect(decrypt(out).every(checksumOK)).toBe(true)
    await expect(file.write([], { steamId: '123' })).rejects.toMatchObject({ name: 'SaveError' })
  }, 60_000)

  it('refuses edits that would break a loadout', async () => {
    const file = await openSave(pc().bytes)
    const c = file.read(0)
    const used = c.heroes[0]!.loadouts[c.heroes[0]!.vessel]!.find(Boolean) ?? Object.values(c.heroes[0]!.loadouts).flat().find(Boolean)!
    await expect(file.write([{ ...c, relics: c.relics.filter((r) => r.handle !== used) }])).rejects.toMatchObject({ name: 'SaveError' })
    const deep = c.relics.find((r) => r.deep)!
    const wrong = c.heroes.map((h, i) => (i ? h : { ...h, loadouts: { ...h.loadouts, [h.vessel]: [deep.handle, 0, 0, 0, 0, 0] as never } }))
    await expect(file.write([{ ...c, heroes: wrong }])).rejects.toMatchObject({ name: 'SaveError' })
    await expect(file.write([{ ...c, murks: -1 }])).rejects.toMatchObject({ name: 'SaveError' })
  }, 60_000)
})
