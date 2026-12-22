import { describe, expect, it } from 'vitest'
import { EFFECTS } from '../core'
import { combine, recognize, relicsIn, swapPages } from './parse'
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

/** A page as other screens show it: no slot labels, `step` between effects and `block` between relics. */
const page = (block: number, relics: string[][], more: Line[] = []): Line[] => [...more, ...relics.flatMap((r, b) => r.map((text, i) => ({ text, x: 1000, y: 200 + b * block + i * 60, h: 15 })))]
const say = (text: string, x: number, y: number): Line => ({ text, x, y, h: 15 })
describe('other screens', () => {
  const mild = [['Vigor +3'], ['Strength +2', 'Improved Initial Standard Attack'], ['Dexterity +1']]
  it.each([['ritual', 195.6], ['preset', 243]])('keeps half empty relics apart on the %s screen', (_, block) => {
    const got = combine([relicsIn(page(block, mild))])
    expect(got.map((r) => names(r).filter(Boolean))).toEqual(mild)
  })
  it('asks which slots they are when nothing tells, and can swap them', () => {
    const got = combine([relicsIn(page(243, [['Improved Initial Standard Attack'], ['HP Restoration upon Bow Attacks', 'Improved Whip Attack Power'], ['Improved Gravity Sorcery']]))])
    expect(got.every((r) => r.guessed)).toBe(true)
    expect(swapPages(got).map((r) => [r.slot, r.deep, names(r)[0]])).toEqual([[3, true, 'Improved Initial Standard Attack'], [4, true, 'HP Restoration upon Bow Attacks'], [5, true, 'Improved Gravity Sorcery']])
  })
  it('takes the page with a curse for the deep one, also when it comes first', () => {
    const deep = [['Improved Holy Damage Negation +2'], ['Improved Frost Resistance +1'], ['Improved Whip Attack Power']]
    const got = combine([relicsIn([...page(243, deep), say('Taking Damage Causes Sleep Buildup', 1014, 222)]), relicsIn(page(243, mild))])
    expect(got.map((r) => names(r)[0])).toEqual([...mild, ...deep].map((r) => r[0]))
    expect(got.some((r) => r.guessed)).toBe(false)
  })
  it('takes a line that was read together with the picture beside it into its column', () => {
    const own = page(243, [['Vigor +3'], ['Strength +2'], ['', 'Improved Initial Standard Attack', 'Dexterity +1']]).filter((l) => l.text)
    const got = combine([relicsIn([...own, { text: 'OC e | [El Fire Artack Power Up +1', x: 560, y: 684, h: 60 }])])
    expect(got.map((r) => r.slot)).toEqual([0, 1, 2])
    expect(names(got[2]!)).toEqual(['Fire Attack Power Up +1', 'Improved Initial Standard Attack', 'Dexterity +1'])
    expect(got[2]!.effects[0].sure).toBe(false)
  })
  it('takes the worn relic, not the one pointed at in the list', () => {
    const one = (x: number, all: string[]) => all.map((t, i) => say(t, x, 818 + i * 60))
    const got = relicsIn([say('Relic Rites', 141, 63), say('Slot 2', 114, 237), say('All Relics', 926, 176), ...one(274, ['Vigor +3', 'Strength +2']), ...one(1112, ['Mind +1', 'Arcane +1'])])
    expect(got.map((r) => [r.slot, ...names(r)])).toEqual([[1, 'Vigor +3', 'Strength +2', '']])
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
    ['FIP Restoration upon Greataxe Attacks', 'FP Restoration upon Greataxe Attacks', false],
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
