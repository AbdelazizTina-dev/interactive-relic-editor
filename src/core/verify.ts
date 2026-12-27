/** The last check before an edited character leaves the engine: read it back, and compare all that should be untouched. */
import { same } from './bytes'
import { readCharacter } from './character'
import { ENTRY, ENTRY_SIZE, RELIC, followUps, parse, unseenRelics } from './layout'
import type { State } from './layout'
import { SaveError } from './types'
import type { Character, Slots } from './types'

const TAIL = 28
const isRelic = (handle: number) => handle >>> 28 === 0xc

function fail(what: string): never {
  throw new SaveError('verify', `The finished save did not pass its own check (${what}), so nothing was saved. Your original file is untouched.`)
}

export function verify(before: Uint8Array, after: Uint8Array, wanted: Character, real: ReadonlyMap<number, number>): void {
  if (before.length !== after.length) fail('size')
  sameMeaning(readCharacter(after, wanted.slot), wanted, real)
  sameSurroundings(before, after)
  if (unseenRelics(after, parse(after))) fail('inventory')
}

function sameMeaning(got: Character, wanted: Character, real: ReadonlyMap<number, number>) {
  const mapped = (slots: Slots) => slots.map((h) => real.get(h))
  const relics = (c: Character, handle: (h: number) => number | undefined) => JSON.stringify(c.relics.map((r) => [handle(r.handle), r.itemId, r.effects, r.curses, r.favorite]).sort())
  if (got.murks !== wanted.murks) fail('murks')
  if (got.sigs !== wanted.sigs) fail('sigs')
  if (got.name !== wanted.name) fail('name')
  if (relics(got, (h) => h) !== relics(wanted, (h) => real.get(h))) fail('relics')
  wanted.heroes.forEach((hero, h) => {
    const back = got.heroes[h]!
    if (back.vessel !== hero.vessel) fail('vessels')
    for (const [id, slots] of Object.entries(hero.loadouts)) if (JSON.stringify(back.loadouts[+id]) !== JSON.stringify(mapped(slots))) fail('loadouts')
    const presets = (list: typeof hero.presets, slots: (s: Slots) => unknown) => JSON.stringify(list.map((p) => JSON.stringify([p.name, p.vessel, slots(p.slots)])).sort())
    if (presets(back.presets, (s) => s) !== presets(hero.presets, mapped)) fail('presets')
  })
}

/** Everything that is neither a relic nor a loadout has to be there exactly as before. */
function sameSurroundings(before: Uint8Array, after: Uint8Array) {
  const x = parse(before)
  const y = parse(after)
  const part = (what: string, from: number, to: number, at: number, changing: [number, number][] = []) => {
    const p = before.slice(from, to)
    const q = after.slice(at, at + to - from)
    for (const [offset, size] of changing) {
      p.fill(0, offset - from, offset - from + size)
      q.fill(0, offset - from, offset - from + size)
    }
    if (!same(p, q)) fail(what)
  }

  part('start', 0, x.states[0]!.at, 0)
  x.states.forEach((old: State, i) => {
    const now = y.states[i]!
    if (old.handle === now.handle && isRelic(old.handle))
      part('relics', old.at, old.at + old.size, now.at, [[old.at + RELIC.id, 8], [old.at + RELIC.effects, 12], [old.at + RELIC.curses, 12]]) // prettier-ignore
    else if ((old.handle && !isRelic(old.handle)) || (now.handle && !isRelic(now.handle)) || (!old.handle && !now.handle)) part('other items', old.at, old.at + old.size, now.at)
  })
  part('character', x.statesEnd, x.countAt, y.statesEnd, [[x.sigsAt, 4], [x.murksAt, 4], ...followUps(x).worn]) // prettier-ignore
  x.entries.forEach((old, i) => {
    const now = y.entries[i]!
    if (old.handle === now.handle) part('inventory', old.at, old.at + ENTRY_SIZE, now.at, isRelic(old.handle) ? [[old.at + ENTRY.favorite, 2]] : [])
    else if ((old.handle && !isRelic(old.handle)) || (now.handle && !isRelic(now.handle))) fail('inventory')
  })
  part('inventory', x.entriesEnd, x.heroesAt, y.entriesEnd, followUps(x).bag)
  const end = before.length - TAIL
  part('end', x.presetsEnd, Math.min(end, end - (y.presetsEnd - x.presetsEnd)), y.presetsEnd)
  part('end', end, before.length, end)
}
