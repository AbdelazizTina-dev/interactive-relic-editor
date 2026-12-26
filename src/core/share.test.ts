import { expect, test } from 'vitest'
import { sampleCharacter } from '../sample/sample'
import { exactBuild, issues, packBuild, sorted, UNIQUE_RELICS, unpackBuild, wantedFrom } from '.'
import type { Relic } from '.'
import { noteUnknownEffect } from './data'

const c = sampleCharacter()
const worn = (hero: number) => {
  const h = c.heroes[hero]!
  return { vessel: h.vessel, relics: h.loadouts[h.vessel]!.map((id) => c.relics.find((r) => r.handle === id)) }
}
const look = (r: Relic | null | undefined) => r && { color: r.color, deep: r.deep, effects: r.effects, curses: r.curses, legal: !issues(r).length }

test('every loadout comes back the same, an illegal relic included', () => {
  let illegal = 0
  c.heroes.forEach((_, hero) => {
    const { vessel, relics } = worn(hero)
    const { code, leftOut } = packBuild(hero, vessel, relics)
    const back = unpackBuild(code)!
    expect(leftOut).toEqual([])
    expect(code.length).toBeLessThan(170)
    expect(back).toMatchObject({ hero, vessel })
    relics.forEach((r, i) => {
      if (r && issues(r).length) illegal++
      expect(look(back.relics[i])).toEqual(r ? look(sorted(r)) : null)
    })
  })
  expect(illegal).toBeGreaterThan(0)
})

test('unique relics are recognized again', () => {
  for (const u of UNIQUE_RELICS) {
    const back = unpackBuild(packBuild(0, 1000, [{ ...u, handle: 1, favorite: false }]).code)!.relics[0]!
    expect(look(back)).toEqual(look({ ...u, handle: 1, favorite: false }))
  }
})

test('a shared build can be put on by someone who owns none of it', () => {
  const { vessel, relics } = worn(0)
  const back = unpackBuild(packBuild(0, vessel, relics).code)!
  const plan = exactBuild({ ...c, relics: [], heroes: c.heroes.map((h) => ({ ...h, loadouts: Object.fromEntries(Object.keys(h.loadouts).map((v) => [v, [0, 0, 0, 0, 0, 0]])) })) as typeof c.heroes }, wantedFrom(back), 0)!
  expect(plan).toMatchObject({ vessel, otherVessel: null, unplaced: [], leftOut: [] })
  expect(plan.outcomes.every((x) => x.result === 'full')).toBe(true)
  relics.forEach((r, i) => expect(look(plan.made.find((m) => m.handle === plan.slots[i]))).toEqual(r ? look(sorted(r)) : undefined))
})

test('links made today have to open forever', () => {
  const { vessel, relics } = worn(0)
  expect(packBuild(0, vessel, relics).code).toBe('EAPqPxhrHeBv2Zhqz8KYcACoa2zIatLhUGyoBGrVOihlUeRwZVGAb95I-GVR5GUU9GrcpCLG')
})

test('damaged codes are refused', () => {
  const { vessel, relics } = worn(0)
  const { code } = packBuild(0, vessel, relics)
  for (let i = 0; i < code.length; i++) {
    expect(unpackBuild(code.slice(0, i))).toBeNull()
    expect(unpackBuild(code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1))).toBeNull()
  }
  for (const x of ['', '%', 'x', code + code, code + 'A', 'A'.repeat(1e6)]) expect(unpackBuild(x)).toBeNull()
})

test('what others could not read is left out, and said so', () => {
  const r = worn(0).relics[0]!
  noteUnknownEffect(7999999, false)
  const { code, leftOut } = packBuild(0, 1000, [{ ...r, effects: [7999999, 0, 0] }, { ...r, effects: [0, 0, 0] }, r])
  expect(leftOut).toEqual([0, 1])
  expect(unpackBuild(code)!.relics.map(Boolean)).toEqual([false, false, true, false, false, false])
  expect(unpackBuild(packBuild(0, 1000, []).code)).toBeNull()
})
