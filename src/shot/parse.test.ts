import { describe, expect, it } from 'vitest'
import { EFFECTS } from '../core'
import { combine, recognize, relicsIn } from './parse'
import type { Line, ShotRelic } from './parse'
import recorded from './recorded.json'

/** What the text reader made of real pictures of the Status screen. Only the lines are kept, not the pictures. */
const lines = (page: keyof typeof recorded): Line[] => (recorded[page] as [string, number, number, number][]).map(([text, x, y, h]) => ({ text, x, y, h }))
const moved = (list: Line[], x: number, y: number, k = 1) => list.map((l) => ({ ...l, x: l.x * k + x, y: l.y * k + y, h: l.h * k }))
const names = (r: ShotRelic) => r.effects.map((e) => EFFECTS.get(e.id)?.name ?? '')
const curses = (r: ShotRelic) => r.curses.map((e) => EFFECTS.get(e.id)?.name ?? '')

const NORMAL = [
  ['[Wylder] Art activation spreads fire in area', 'Improved Initial Standard Attack', "Max FP increased for each Sorcerer's Rise unlocked"],
  ['Improved Initial Standard Attack', 'Strength +3', ''],
  ['[Scholar] Continuous damage inflicted on targets threaded by Ultimate Art', 'Improved Initial Standard Attack', 'Ultimate Art Auto Charge +2'],
]
const DEEP = [
  ['Improved Damage Negation at Low HP', 'Improved Initial Standard Attack', ''],
  ['Crimson Crystal Tear in possession at start of expedition', 'Improved Initial Standard Attack', 'Improved Sleep Resistance +1'],
  ['Defeating enemies fills more of the Art gauge +1', 'Greenspill Crystal Tear in possession at start of expedition', 'Improved Initial Standard Attack'],
]
const whole = (relics: ShotRelic[]) => {
  expect(relics.map((r) => r.slot)).toEqual([0, 1, 2, 3, 4, 5])
  expect(relics.map(names)).toEqual([...NORMAL, ...DEEP])
  expect(relics.map((r) => r.deep)).toEqual([false, false, false, true, true, true])
  expect(curses(relics[5]!)).toEqual(['Taking Damage Causes Madness Buildup', '', ''])
}

describe('a whole build', () => {
  it('from two pictures, in either order', () => {
    whole(combine([relicsIn(lines('normal')), relicsIn(lines('deep'))]))
    whole(combine([relicsIn(lines('deep')), relicsIn(lines('normal'))]))
  })
  it('counts the same picture once', () => whole(combine([relicsIn(lines('normal')), relicsIn(moved(lines('normal'), 9, 5)), relicsIn(lines('deep'))])))
  it('from one picture with the pages side by side', () => whole(combine([relicsIn([...lines('normal'), ...moved(lines('deep'), 1478, 0)])])))
  it('from one picture with the pages on top of each other', () => whole(combine([relicsIn([...lines('normal'), ...moved(lines('deep'), 0, 774)])])))
  it('at any size', () => whole(combine([relicsIn(moved(lines('normal'), 0, 0, 2.6)), relicsIn(moved(lines('deep'), 0, 0, 0.7))])))
  it('without the slot labels', () => {
    const bare = (page: 'normal' | 'deep') => lines(page).filter((l) => !/^slot/i.test(l.text))
    whole(combine([relicsIn(bare('normal')), relicsIn(bare('deep'))]))
  })
})

describe('what could not be read', () => {
  it('shows the slots of a page nothing was read for', () => {
    const got = combine([relicsIn(lines('normal').filter((l) => l.y > 400))])
    expect(got.map((r) => r.slot)).toEqual([0, 1, 2])
    expect(names(got[0]!)).toEqual(['', '', ''])
    expect(names(got[1]!)).toEqual(NORMAL[1])
  })
  it('marks the gap a missing line leaves, instead of closing it', () => {
    const [first] = relicsIn(lines('normal').filter((l) => !(l.y > 300 && l.y < 310)))
    expect(names(first!)).toEqual([NORMAL[0]![0], '', NORMAL[0]![2]])
    expect(first!.effects.map((e) => e.sure)).toEqual([true, false, true])
  })
  it('asks for a curse that must be there', () => {
    const last = relicsIn(lines('deep').filter((l) => !/madness/i.test(l.text)))[2]!
    expect(last.curses[0]).toMatchObject({ id: 0, sure: false })
  })
  it('finds nothing in text without effects', () => expect(relicsIn(lines('normal').filter((l) => !/slot|\w{4}.*\w{4}|strength/i.test(l.text)))).toEqual([]))
})

describe('lines that are hard to read', () => {
  it('never calls a wrong line sure in a small, blurry picture', () => {
    const got = combine([relicsIn(lines('small'))])
    for (const [i, r] of got.entries()) names(r).forEach((n, k) => n !== DEEP[i]![k] && expect(r.effects[k]!.sure, `${n} for ${DEEP[i]![k]}`).toBe(false))
  })
  it.each([
    ['Strength + 3', 'Strength +3', true],
    ['| %J Vigor +2', 'Vigor +2', true],
    ['Improved Sleep Resistance « §', '', false],
    ['Improvcd lnitial Standord Attaek', 'Improved Initial Standard Attack', false],
  ])('%s', (text, name, sure) => {
    const hit = recognize(text)!
    if (name) expect(hit.name.tiers.get(hit.tier)?.[0]?.name).toBe(name)
    expect(hit.sure).toBe(sure)
  })
  it('does not make names out of stray marks', () => for_(['mina', '132152', '|| e =', 'Relics', '(1):Swap screen']))
})
const for_ = (all: string[]) => all.forEach((t) => expect(recognize(t), t).toBeNull())

describe('every name in the game', () => {
  const all = [...EFFECTS.values()].filter((f) => f.known && f.name.length > 3)
  it('is recognized as itself, and never as another one for sure', () => {
    for (const f of all) {
      const hit = recognize(f.name)
      const names = hit && [...hit.name.tiers.values()].flat().map((x) => x.name)
      if (hit?.sure) expect(hit.name.tiers.get(hit.tier)!.map((x) => x.name), f.name).toContain(f.name)
      else expect(names, f.name).toContain(f.name)
    }
  })
})
