import { describe, expect, it } from 'vitest'
import { closestBuild, EFFECTS, exactBuild, heroOf, issues, PICKABLE_EFFECTS, resolveRelic, settle, slotRefusal, sorted, UNIQUE_RELICS, VESSELS } from '.'
import type { Character, Color, Relic, Slots, Triple, WantedBuild, WantedRelic } from '.'
import { SIGNATURES } from './data'

const WYLDER_URN = 1000 // red red yellow, red red yellow
const CHALICE = 1002 // red yellow any, red blue green
const idOf = (name: string) => PICKABLE_EFFECTS.find((e) => e.name === name)!.id
const [str1, str2, str3, dex1, dex3, vigor3, mind3] = ['Strength +1', 'Strength +2', 'Strength +3', 'Dexterity +1', 'Dexterity +3', 'Vigor +3', 'Mind +3'].map(idOf) as [number, number, number, number, number, number, number]

const relic = (handle: number, color: Color, effects: number[], curses: number[] = [], deep = curses.length > 0): Relic =>
  settle(sorted({ handle, itemId: 0, color, deep, effects: [0, 1, 2].map((i) => effects[i] ?? 0) as Triple, curses: [0, 1, 2].map((i) => curses[i] ?? 0) as Triple, favorite: false }))

function player(relics: Relic[], vessels = [WYLDER_URN, CHALICE], loadouts: Record<number, Slots> = {}): Character {
  const all = Object.fromEntries([...VESSELS.values()].filter((v) => v.hero === null || v.hero === 0).map((v) => [v.id, [0, 0, 0, 0, 0, 0] as Slots]))
  return { slot: 0, name: 'Tester', murks: 0, sigs: 0, relics, vessels, heroes: Array.from({ length: 10 }, () => ({ unlocked: true, vessel: WYLDER_URN, loadouts: { ...all, ...loadouts }, presets: [] })) }
}
const read = (id: number) => (id ? [{ id, confidence: 1 }] : [])
const want = (r: Pick<Relic, 'color' | 'deep' | 'effects' | 'curses'>): WantedRelic => ({
  color: r.color,
  deep: r.deep,
  lines: r.effects.flatMap((id, i) => (id ? [{ options: read(id), curses: read(r.curses[i]!) }] : [])),
})
const wanted = (...relics: (WantedRelic | null)[]): WantedBuild => ({ vessel: null, relics })

let seed = 1
const random = (n: number) => ((seed = (seed * 48271) % 2147483647), seed % n)
const pick = <T>(list: readonly T[]): T => list[random(list.length)]!
/** A relic the game could roll. A short list of effects makes for many near misses. */
function rolled(handle: number, deep: boolean, from = PICKABLE_EFFECTS): Relic {
  for (;;) {
    const { pools } = pick(SIGNATURES.filter((s) => s.deep === deep))
    const roll = (p: number) => (p < 0 ? 0 : (pick([...from, ...PICKABLE_EFFECTS.filter((e) => e.curse)].filter((e) => (e.pools >> p) & 1).concat(PICKABLE_EFFECTS.find((e) => (e.pools >> p) & 1)!)).id))
    const r = { ...relic(handle, random(4) as Color, pools.slice(0, 3).map(roll), pools.slice(3).map(roll), deep) }
    if (!issues(r).length) return r
  }
}

describe('resolveRelic', () => {
  it('lets the rules decide between readings that are about as likely', () => {
    const line = (...options: [number, number][]) => ({ options: options.map(([id, confidence]) => ({ id, confidence })), curses: [] })
    // Two tiers of one effect never share a relic.
    const unsure = { color: null, deep: false, lines: [line([str3, 1]), line([str2, 0.5], [dex3, 0.45])] }
    expect(resolveRelic(unsure).effects).toEqual([str3, dex3, 0])
    const sure = { ...unsure, lines: [line([str3, 1]), line([str2, 0.99], [dex3, 0.1])] }
    expect(resolveRelic(sure).effects).toEqual([str3, str2, 0])
  })
  it('counts lines nobody could read, and tells depth from the effects', () => {
    const deepOnly = PICKABLE_EFFECTS.find((e) => !e.curse && !e.needsCurse && e.pools & 0b11100 && !(e.pools & 0b11))!
    const t = resolveRelic({ color: 1, deep: null, lines: [{ options: read(deepOnly.id), curses: [] }, { options: [], curses: [] }] })
    expect(t).toMatchObject({ deep: true, unread: 1, effects: [deepOnly.id, 0, 0] })
  })
})

describe('closestBuild', () => {
  it('looks at the build as a whole, not relic by relic', () => {
    // No owned relic is much like either wanted one, yet together they give all four effects.
    const c = player([relic(1, 0, [str3, vigor3]), relic(2, 0, [dex3, mind3]), relic(3, 0, [str3, 7000000])])
    const plan = closestBuild(c, wanted(want(relic(0, 0, [str3, dex3])), want(relic(0, 0, [vigor3, mind3]))), 0)!
    expect(plan.score).toBe(1)
    expect([...plan.slots].sort()).toEqual([0, 0, 0, 0, 1, 2])
    expect(plan.outcomes.every((o) => o.got === o.id)).toBe(true)
  })
  it('says what is weaker and what is missing', () => {
    const plan = closestBuild(player([relic(1, 0, [str1])]), wanted(want(relic(0, 0, [str3, dex3]))), 0)!
    const byId = Object.fromEntries(plan.outcomes.map((o) => [o.id, o]))
    expect(byId[str3]).toMatchObject({ got: str1, slot: 0, result: 'weaker' })
    expect(byId[dex3]).toMatchObject({ got: null, slot: null, result: 'missing' })
    expect(plan.score).toBeGreaterThan(0)
    expect(plan.score).toBeLessThan(0.5)
  })
  it('needs two relics for an effect that is wanted twice', () => {
    const build = wanted(want(relic(0, 0, [str3])), want(relic(0, 0, [str3])))
    expect(closestBuild(player([relic(1, 0, [str3])]), build, 0)!.score).toBe(0.5)
    expect(closestBuild(player([relic(1, 0, [str3]), relic(2, 0, [str3])]), build, 0)!.score).toBe(1)
  })
  it('leaves deep slots alone for a build without deep relics', () => {
    const deep = relic(1, 0, [str3], [], true)
    expect(closestBuild(player([deep]), wanted(want(relic(0, 0, [str3]))), 0)).toBeNull()
    const plan = closestBuild(player([deep, relic(2, 0, [str3])], [WYLDER_URN], { [WYLDER_URN]: [0, 0, 0, 1, 0, 0] }), wanted(want(relic(0, 0, [str3]))), 0)!
    expect(plan.slots.slice(3)).toEqual([1, 0, 0])
  })

  /** Tries everything. */
  function bestByHand(c: Character, build: WantedBuild): number {
    let best = 0
    for (const id of c.vessels) {
      const slots = VESSELS.get(id)!.slots
      const go = (slot: number, used: Relic[]) => {
        if (slot === 6) {
          // One vessel and exactly these relics, so that the plan can only count what they give.
          const plan = used.length ? closestBuild({ ...c, relics: used, vessels: [id] }, build, 0) : null
          return void (best = Math.max(best, plan?.score ?? 0))
        }
        go(slot + 1, used)
        for (const r of c.relics) if (!used.includes(r) && !slotRefusal(slots[slot]!, slot, r)) go(slot + 1, [...used, r])
      }
      go(0, [])
    }
    return best
  }
  it('finds the best there is', () => {
    const few = [str1, str2, str3, dex1, dex3, vigor3, mind3].map((id) => EFFECTS.get(id)!)
    for (let i = 0; i < 12; i++) {
      const c = player(Array.from({ length: 6 }, (_, k) => rolled(k + 1, false, few)))
      const build = wanted(...[0, 1, 2].map(() => want(rolled(0, false, few))))
      expect(closestBuild(c, build, 0)?.score ?? 0).toBeCloseTo(bestByHand(c, build), 6)
    }
  })
  it('only ever uses relics that fit, each once', () => {
    const c = player(Array.from({ length: 1000 }, (_, k) => rolled(k + 1, k % 2 === 1)))
    for (let i = 0; i < 20; i++) {
      const plan = closestBuild(c, wanted(...[0, 1, 2, 3, 4, 5].map((k) => want(rolled(0, k > 2)))), 0)!
      const used = plan.slots.filter(Boolean)
      expect(new Set(used).size).toBe(used.length)
      plan.slots.forEach((h, slot) => h && expect(slotRefusal(VESSELS.get(plan.vessel)!.slots[slot]!, slot, c.relics.find((r) => r.handle === h)!)).toBe(''))
    }
  })
})

describe('exactBuild', () => {
  it('uses what is owned and makes the rest', () => {
    const owned = relic(5, 0, [str3, dex3])
    const plan = exactBuild(player([relic(-4, 1, [mind3]), owned]), wanted(want(relic(0, 0, [vigor3])), want(owned)), 0)!
    expect(plan.places.map((p) => [p.relic, p.owned])).toEqual([[0, false], [1, true]]) // prettier-ignore
    expect(plan.made).toHaveLength(1)
    expect(plan.made[0]!.handle).toBe(-5)
    expect(plan.slots).toEqual([-5, 5, 0, 0, 0, 0])
  })
  it('does not use one owned relic for two wanted ones', () => {
    const owned = relic(5, 0, [str3, dex3])
    const plan = exactBuild(player([owned]), wanted(want(owned), want(owned)), 0)!
    expect(plan.made).toHaveLength(1)
    expect(new Set(plan.slots.slice(0, 2)).size).toBe(2)
  })
  it('leaves other slots as they are, but never has a relic in one vessel twice', () => {
    const [a, b, d] = [relic(1, 0, [str3]), relic(2, 2, [dex3]), relic(3, 0, [vigor3], [], true)]
    const c = player([a, b, d], [WYLDER_URN], { [WYLDER_URN]: [0, 1, 2, 3, 0, 0] })
    expect(exactBuild(c, wanted(want(a)), 0)!.slots).toEqual([1, 0, 2, 3, 0, 0])
  })
  it('puts a relic in the slot it was seen in', () => {
    const plan = exactBuild(player([], [WYLDER_URN]), wanted(null, want(relic(0, 0, [str3])), null, null, null, want(relic(0, 2, [dex3], [], true))), 0)!
    expect(plan.places.map((p) => p.slot)).toEqual([1, 5])
  })
  it('takes the colors of the slots, and the vessel that fits best', () => {
    const plan = exactBuild(player([]), wanted(want(relic(0, 0, [str3])), want(relic(0, 2, [dex3])), want(relic(0, 3, [vigor3]))), 0)!
    expect(plan.vessel).toBe(CHALICE)
    expect(plan.places.some((p) => p.recolored)).toBe(false)
    const forced = exactBuild(player([], [WYLDER_URN]), { ...wanted(want(relic(0, 3, [str3]))), vessel: CHALICE }, 0)!
    expect(forced).toMatchObject({ vessel: WYLDER_URN, otherVessel: CHALICE })
    expect(forced.made[0]!.color).toBe(0)
    expect(forced.places[0]!.recolored).toBe(true)
  })
  it('fills an unread line from an owned relic, and says so when it cannot', () => {
    const half: WantedRelic = { color: 0, deep: false, lines: [{ options: read(str3), curses: [] }, { options: [], curses: [] }] }
    expect(exactBuild(player([relic(5, 0, [str3, dex3])]), wanted(half), 0)).toMatchObject({ made: [], places: [{ handle: 5, unread: 1 }] })
    expect(exactBuild(player([]), wanted(half), 0)).toMatchObject({ places: [{ owned: false, unread: 1 }] })
  })
  it('says when a curse still has to be chosen', () => {
    const cursed = PICKABLE_EFFECTS.find((e) => e.needsCurse)!
    expect(exactBuild(player([]), wanted(want(relic(0, 0, [cursed.id], [], true))), 0)!.places[0]!.needsCurse).toEqual([cursed.id])
  })
  it('knows unique relics by their effects, and does not change their color', () => {
    const nameId = (id: number) => (id && PICKABLE_EFFECTS.find((e) => e.name === EFFECTS.get(id)!.name)?.id) || id
    let refused = 0
    for (const u of UNIQUE_RELICS) {
      // A reader that only knows names gives the number of the effect that can be rolled.
      const plan = exactBuild(player([]), wanted(want({ ...u, effects: u.effects.map(nameId) as Triple, curses: u.curses.map(nameId) as Triple })), 0)!
      refused += plan.unplaced.length
      for (const r of plan.made) expect(issues(r), u.name).toEqual([])
      expect(plan.made.length + plan.unplaced.length).toBe(1)
    }
    expect(refused).toBe(0)
    const green = UNIQUE_RELICS.find((u) => u.color === 3 && !u.deep && exactBuild(player([]), wanted(want(u)), 0)!.made[0]!.itemId === u.itemId)!
    expect(exactBuild(player([], [WYLDER_URN]), wanted(want(green)), 0)).toMatchObject({ made: [], unplaced: [0], outcomes: green.effects.filter(Boolean).map((id) => ({ id, got: null })) })
  })
  it('makes only relics that the game could have made, and that fit', () => {
    for (let i = 0; i < 100; i++) {
      const plan = exactBuild(player([]), wanted(...[0, 1, 2, 3, 4, 5].map((k) => want(rolled(0, k > 2)))), 0)!
      expect(plan.made).toHaveLength(6)
      for (const p of plan.places) {
        const r = plan.made.find((x) => x.handle === p.handle)!
        expect(issues(r)).toEqual([])
        expect(slotRefusal(VESSELS.get(plan.vessel)!.slots[p.slot]!, p.slot, r)).toBe('')
      }
    }
  })
})

it('heroOf goes by the effects only one hero has', () => {
  const own = PICKABLE_EFFECTS.find((e) => e.name.startsWith('[Raider]'))!
  expect(heroOf(wanted(want(relic(0, 0, [own.id, str3]))))).toBe(4)
  expect(heroOf(wanted(want(relic(0, 0, [str3]))))).toBeNull()
})
