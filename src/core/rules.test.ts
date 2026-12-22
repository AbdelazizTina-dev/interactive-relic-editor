import { describe, expect, it } from 'vitest'
import { PICKABLE_EFFECTS, UNIQUE_RELICS, duplicateUniques, iconOf, issues, relicName, settle } from '.'
import type { Color, Relic, Triple } from '.'

const relic = (effects: Triple, curses: Triple = [0, 0, 0], deep = curses.some(Boolean), color: Color = 0): Relic => settle({ handle: 1, itemId: 0, color, deep, effects, curses, favorite: false })
const kinds = (r: Relic) => issues(r).map((i) => i.kind)

describe('issues', () => {
  it('accepts what the game can roll', () => {
    expect(kinds(relic([7000000, 0, 0]))).toEqual([])
    expect(kinds(relic([7340200, 7040200, 7000801]))).toEqual([])
  })
  it('names what is wrong', () => {
    expect(kinds(relic([0, 0, 0]))).toEqual(['empty'])
    expect(kinds(relic([7000000, 7000000, 0]))).toEqual(['clash'])
    expect(kinds(relic([6001400, 0, 0], [0, 0, 0], true))).toEqual(['curse'])
    expect(kinds(relic([6001400, 0, 0], [0, 0, 0], false))).toEqual(['pool'])
  })
  it('does not accept a curse on the wrong effect, which the original lets pass', () => {
    // 6005600 always comes with a curse and 6500700 never does.
    const r: Relic = { handle: 1, itemId: 2010221, color: 2, deep: true, effects: [6500700, 6631300, 0], curses: [0, 6820400, 0], favorite: false }
    expect(kinds(r)).toContain('nocurse')
  })
  it('judges the exact relic, and settle finds the one that fits', () => {
    const wrong: Relic = { ...relic([7340200, 7040200, 7000801]), itemId: 100 }
    expect(kinds(wrong)).toEqual(['id'])
    expect(kinds(settle(wrong))).toEqual([])
  })
})

describe('settle', () => {
  it('keeps the color and gives an illegal relic an ID of the right size', () => {
    for (const color of [0, 1, 2, 3] as const) {
      const r = relic([7000000, 7000000, 0], [0, 0, 0], false, color)
      expect(relicName(r)).toMatch(/^Polished/)
      expect(settle(r)).toEqual(r)
    }
  })
})

describe('unique relics', () => {
  it('are legal as the game gives them, and only so', () => {
    expect(UNIQUE_RELICS.length).toBe(120)
    for (const u of UNIQUE_RELICS) {
      const r: Relic = { ...u, handle: 1, favorite: false }
      expect(kinds(r), u.name).toEqual([])
      expect(kinds(settle({ ...r, effects: [7000000, 7000001, 7000002] }))).toEqual(['unique'])
      expect(iconOf(u.itemId)).toBeGreaterThan(0)
    }
  })
  it('are marked when there is a second one', () => {
    const [newer, older] = [2, 1].map((handle): Relic => ({ ...UNIQUE_RELICS[0]!, handle, favorite: false }))
    expect([...duplicateUniques([newer!, older!])]).toEqual([2])
  })
})

it('offers only effects that can roll', () => {
  expect(PICKABLE_EFFECTS.length).toBe(497)
  expect(PICKABLE_EFFECTS.filter((e) => e.curse).length).toBeGreaterThan(0)
})
