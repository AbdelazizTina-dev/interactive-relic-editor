/**
 * A build as a short code that fits in a link: whose it is, the vessel, and what each relic does.
 * Nothing else of the save goes in, so a link says nothing about the player who made it.
 *
 * The bytes, written as base64url:
 *   version (4 bits) and hero (4 bits), vessel (2 bytes), which slots are filled (1 byte, slot 1 lowest)
 *   per filled slot: color (2 bits), deep (1), number of effects (2), which of them have a curse (3),
 *     then each effect (3 bytes) and, if it has one, its curse (3 bytes)
 *   checksum of all that (2 bytes), as links are easily cut short when copied
 *
 * Links stay around for years. To change the layout, raise VERSION and keep reading the old one.
 */
import { EFFECTS, HEROES, VESSELS } from './data'
import { relicLike } from './match'
import type { WantedBuild } from './match'
import type { Color, HeroIndex, Relic, Triple } from './types'

const VERSION = 1
/** The longest code there can be: six relics with three effects and three curses each. */
const MAX_BYTES = 6 + 6 * 19
const MAX_CODE = Math.ceil((MAX_BYTES * 4) / 3)

export interface SharedBuild {
  hero: HeroIndex
  vessel: number
  /** By slot. Handles are negative and only tell the relics apart. */
  relics: (Relic | null)[]
}

const known = (id: number) => !!EFFECTS.get(id)?.known
/** A relic without effects does nothing, and the number of an unknown effect may mean something else to others. */
const canShare = (r: Relic) => r.effects.some(Boolean) && [...r.effects, ...r.curses].every((id) => !id || (known(id) && id < 1 << 24))

function checksum(bytes: readonly number[]): number {
  let crc = 0xffff
  for (const b of bytes) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff
  }
  return crc
}

/** The code for a build, and the slots whose relics cannot be put in it. */
export function packBuild(hero: HeroIndex, vessel: number, relics: readonly (Relic | null | undefined)[]): { code: string; leftOut: number[] } {
  const bytes = [(VERSION << 4) | hero, vessel >> 8, vessel & 255, 0]
  const leftOut: number[] = []
  relics.forEach((r, slot) => {
    if (!r) return
    if (!canShare(r)) return void leftOut.push(slot)
    const lines = r.effects.flatMap((effect, i) => (effect ? [{ effect, curse: r.curses[i]! }] : []))
    const cursed = lines.reduce((bits, l, i) => bits | (l.curse ? 1 << i : 0), 0)
    bytes[3]! |= 1 << slot
    bytes.push((r.color << 6) | (r.deep ? 32 : 0) | (lines.length << 3) | cursed)
    for (const id of lines.flatMap((l) => (l.curse ? [l.effect, l.curse] : [l.effect]))) bytes.push(id >> 16, (id >> 8) & 255, id & 255)
  })
  const sum = checksum(bytes)
  const code = btoa(String.fromCharCode(...bytes, sum >> 8, sum & 255))
  return { code: code.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', ''), leftOut }
}

/** Reads a code back. Null if it is damaged, or made by a newer version of this editor. */
export function unpackBuild(code: string): SharedBuild | null {
  if (code.length > MAX_CODE || !/^[\w-]+$/.test(code)) return null
  let bytes: number[]
  try {
    bytes = [...atob(code.replaceAll('-', '+').replaceAll('_', '/'))].map((c) => c.charCodeAt(0))
  } catch {
    return null
  }
  const sum = bytes.splice(-2)
  if (bytes.length < 4 || checksum(bytes) !== sum[0]! * 256 + sum[1]!) return null

  let at = 0
  const next = () => bytes[at++] ?? NaN
  const first = next()
  const hero = first & 15
  const vessel = next() * 256 + next()
  const filled = next()
  const v = VESSELS.get(vessel)
  if (first >> 4 !== VERSION || hero >= HEROES.length || !v || (v.hero !== null && v.hero !== hero) || !filled || filled > 63) return null

  const relics: (Relic | null)[] = []
  for (let slot = 0; slot < 6; slot++) {
    if (!((filled >> slot) & 1)) {
      relics.push(null)
      continue
    }
    const head = next()
    const count = (head >> 3) & 3
    const effects: Triple = [0, 0, 0]
    const curses: Triple = [0, 0, 0]
    if (!count) return null
    for (let i = 0; i < count; i++)
      for (const list of (head >> i) & 1 ? [effects, curses] : [effects]) {
        list[i] = next() * 65536 + next() * 256 + next()
        if (!known(list[i]!)) return null
      }
    relics.push(relicLike({ color: (head >> 6) as Color, deep: !!(head & 32), effects, curses }, -(slot + 1)))
  }
  return at === bytes.length ? { hero, vessel, relics } : null
}

/** A shared build as something to look for in a save, in the same form as one read from a picture. */
export const wantedFrom = (build: SharedBuild): WantedBuild => ({
  vessel: build.vessel,
  relics: build.relics.map(
    (r) =>
      r && {
        color: r.color,
        deep: r.deep,
        lines: r.effects.flatMap((id, i) => (id ? [{ options: [{ id, confidence: 1 }], curses: r.curses[i] ? [{ id: r.curses[i]!, confidence: 1 }] : [] }] : [])),
      },
  ),
})
