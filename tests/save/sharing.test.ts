/** Loadout files, from one save to the file and back into a save. */
import { describe, expect, it } from 'vitest'
import { exportLoadouts, openSave, parseLoadouts } from '../../src/core'
import type { Character, HeroIndex, Slots } from '../../src/core'
import { hasOriginal, makeSave } from './saves'

describe.skipIf(!hasOriginal)('sharing loadouts', () => {
  it('keeps two equal relics apart when one vessel holds both', async () => {
    const file = await openSave(makeSave('made-up PC save', '--platform', 'pc').bytes)
    const c = file.read(0)
    let tried = 0
    for (const [h, hero] of c.heroes.entries())
      for (const [vessel, slots] of Object.entries(hero.loadouts))
        for (const from of [0, 1, 2])
          for (const to of [0, 1, 2]) {
            const relic = c.relics.find((r) => r.handle === slots[from])
            if (from === to || !relic || tried >= 3) continue
            const both = slots.with(to, -1) as Slots
            const heroes = c.heroes.map((x, i) => (i === h ? { ...x, loadouts: { ...x.loadouts, [vessel]: both } } : x))
            const twins: Character = { ...c, heroes, relics: [{ ...relic, handle: -1 }, ...c.relics] }
            // Not every slot takes the relic's color.
            if (!(await file.write([twins]).then(() => true, () => false))) continue // prettier-ignore
            tried++
            const back = parseLoadouts(exportLoadouts(twins, h as HeroIndex)).loadouts[+vessel]!
            const used = back.filter(Boolean)
            expect(new Set(used).size).toBe(used.length)
          }
    expect(tried).toBeGreaterThan(0)
  })
})
