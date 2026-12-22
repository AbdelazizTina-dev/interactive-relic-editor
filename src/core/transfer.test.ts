import { describe, expect, it } from 'vitest'
import { VESSELS, exportLoadouts, exportRelics, missingRelics, openSave, parseLoadouts, parseRelics } from '.'
import type { Slots } from '.'
import { fakeSave } from './test/fakeSave'

const read = async () => (await openSave(fakeSave())).read(0)
const vessel = [...VESSELS.values()].find((v) => v.hero === 0 && v.slots[0] === 0)!.id

describe('loadout files', () => {
  it('come back the same', async () => {
    const c = await read()
    const red = c.relics.find((r) => r.itemId === 102)!
    const slots: Slots = [red.handle, 0, 0, 0, 0, 0]
    c.heroes[0]!.loadouts[vessel] = slots
    c.heroes[0]!.presets = [{ key: 1, name: 'One', vessel, slots }]
    const back = parseLoadouts(exportLoadouts(c, 0))
    expect(back.relics).toEqual([{ ...red, handle: -1 }])
    expect(back.loadouts[vessel]).toEqual([-1, 0, 0, 0, 0, 0])
    expect(back.presets).toEqual([{ key: -1, name: 'One', vessel, slots: [-1, 0, 0, 0, 0, 0] }])
    expect(back).toMatchObject({ hero: 0, vessel: c.heroes[0]!.vessel })
  })
  it('keep two equal relics in one vessel apart, and share one between vessels', async () => {
    const c = await read()
    const red = c.relics.find((r) => r.itemId === 102)!
    c.relics.push({ ...red, handle: red.handle + 100 })
    c.heroes[0]!.loadouts[19010] = [red.handle, red.handle + 100, 0, 0, 0, 0]
    c.heroes[0]!.loadouts[vessel] = [red.handle, 0, 0, 0, 0, 0]
    const back = parseLoadouts(exportLoadouts(c, 0))
    expect(back.relics).toHaveLength(2)
    expect(back.loadouts[19010]).toEqual([-1, -2, 0, 0, 0, 0])
    expect(back.loadouts[vessel]).toEqual([-1, 0, 0, 0, 0, 0])
  })
  it('refuses a relic in a slot that cannot take it', async () => {
    const c = await read()
    const red = c.relics.find((r) => r.itemId === 102)!
    c.heroes[0]!.loadouts[19000] = [red.handle, 0, 0, 0, 0, 0]
    expect(() => parseLoadouts(exportLoadouts(c, 0))).toThrow(/Slot 1 .*yellow/)
  })
  it.each(['', 'null', '[]', '{}', '{"hero_type":1}', '{"hero_type":1,"cur_vessel_id":2000,"vessels":[],"presets":[]}'])('refuses %s', (content) => {
    expect(() => parseLoadouts(content)).toThrow(/not a loadout file/)
  })
})

describe('relic tables', () => {
  it('come back the same, without unique relics', async () => {
    const { relics } = await read()
    const back = parseRelics(exportRelics(relics))
    const rolled = relics.filter((r) => r.itemId !== 1000)
    expect(back.map((r) => ({ ...r, handle: 0 }))).toEqual(rolled.map((r) => ({ ...r, handle: 0 })))
    expect(missingRelics(relics, back)).toEqual([])
    expect(missingRelics([], back)).toEqual(back)
  })
  it('reads what Excel makes of it in countries that use semicolons', async () => {
    const { relics } = await read()
    const semicolons = exportRelics(relics.filter((r) => r.itemId === 100)).replaceAll(',', ';')
    expect(parseRelics(semicolons)).toHaveLength(1)
  })
  it('says what is wrong', () => {
    expect(() => parseRelics('a,b\n1,2')).toThrow(/not a relic table/)
    const head = exportRelics([])
    expect(() => parseRelics(head)).toThrow(/no relics/)
    expect(() => parseRelics(head + '100,,,abc,,,,,,,,,,,')).toThrow(/Row 2.*not a number/)
    expect(() => parseRelics(head + '99,,,7000000,,,,,,,,,,,')).toThrow(/Row 2.*no relic/)
  })
})
