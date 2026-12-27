/** A small made-up PC save for unit tests. Everything in it is invented. */
import { cbc } from '@noble/ciphers/aes.js'
import { md5 } from '@noble/hashes/legacy.js'
import { setText, setU32, setU64 } from '../bytes'
import { VESSELS } from '../data'
import { KNOWN_VERSION } from '../layout'

const KEY = Uint8Array.of(0x18, 0xf6, 0x32, 0x66, 0x05, 0xbd, 0x17, 0x8a, 0x55, 0x24, 0x52, 0x3a, 0xc0, 0xa0, 0xc6, 0x09)
const EMPTY = 0xffffffff
export const FAKE_STEAM_ID = '76561190000000001'
const DATA_SIZE = 0x50010

export interface FakeRelic {
  id: number
  effects: number[]
  curses?: number[]
}
export interface FakePreset {
  hero: number
  vessel: number
  slots: number[]
  name: string
}
export interface FakeOptions {
  relics?: FakeRelic[]
  /** Oldest first. Slots hold positions in `relics`, or -1. */
  presets?: FakePreset[]
  version?: number
  /** Changes a character's data before it is sealed with a valid checksum. */
  tamper?: (data: Uint8Array) => void
}

export const handleOf = (position: number) => (0xc0800060 + position) >>> 0

export const SOME_RELICS: FakeRelic[] = [
  { id: 102, effects: [7340200, 7040200, 7000801] },
  { id: 100, effects: [7000000] },
  { id: 109, effects: [7000000] },
  { id: 1000, effects: [7000000] },
]

export function fakeCharacter({ relics = SOME_RELICS, presets = [], version = KNOWN_VERSION, tamper }: FakeOptions = {}): Uint8Array {
  const b = new Uint8Array(DATA_SIZE)
  setU32(b, 4, version)
  let at = 0x14
  for (let i = 0; i < 5120; i++) {
    const r = relics[i - 90]
    if (i === 60) {
      // Armor, to see that other items stay as they are.
      setU32(b, at, 0x90800055)
      b.fill(7, at + 4, at + 16)
      at += 16
    } else if (r) {
      setU32(b, at, handleOf(i - 90))
      setU32(b, at + 4, (r.id | 0x80000000) >>> 0)
      setU32(b, at + 8, (r.id | 0x80000000) >>> 0)
      b.fill(0xff, at + 12, at + 36)
      b[at + 39] = 0xff
      b.fill(0xff, at + 48, at + 72)
      r.effects.forEach((x, k) => setU32(b, at + 16 + k * 4, x || EMPTY))
      r.curses?.forEach((x, k) => setU32(b, at + 56 + k * 4, x || EMPTY))
      at += 80
    } else {
      setU32(b, at + 4, EMPTY)
      at += 8
    }
  }
  const nameAt = at + 0x94
  setU32(b, nameAt - 64, 12)
  setText(b, nameAt, 16, 'Tester')
  setU32(b, nameAt + 52, 3456)
  at = nameAt + 0x5b8
  setU32(b, at, relics.length + 1)
  at += 4
  setU32(b, at, 0x90800055)
  relics.forEach((_, i) => {
    const entry = at + 14 * (i + 1)
    setU32(b, entry, handleOf(i))
    setU32(b, entry + 4, 1)
    setU32(b, entry + 8, 100 + i)
    b[entry + 13] = 1
  })
  // The last entry in use, counted from 384, and the number of the next item.
  setU32(b, at + 3065 * 14 + 102, 384 + relics.length)
  setU32(b, at + 3065 * 14 + 106, 100 + relics.length)
  // Wylder is being played, with an empty vessel: no positions, no relic IDs, no handles.
  b.fill(0xff, at - 4 - 308, at - 4 - 284)
  b.fill(0xff, at - 4 - 152, at - 4 - 128)
  at += 3065 * 14 + 558 - 20
  b.set([0xc2, 0, 3, 0, 0, 0x2c, 0, 0, 3, 0, 0x0a, 0, 4, 0, 0x46, 0, 0x64, 0, 0, 0], at)
  at += 20
  const all = [...VESSELS.values()]
  for (let hero = 0; hero < 10; hero++) {
    b[at] = hero + 1
    b[at + 1] = 0xff
    setU32(b, at + 4, all.find((v) => v.hero === hero)!.id)
    at += 8
    for (const v of all.filter((v) => v.hero === null)) {
      setU32(b, at, v.id)
      at += 28
    }
  }
  for (const v of all.filter((v) => v.hero !== null)) {
    setU32(b, at, v.id)
    at += 28
  }
  at += 4
  presets.forEach((p, i) => {
    b.set([1, p.hero + 1, 0, presets.length - 1 - i], at)
    setText(b, at + 4, 18, p.name)
    setU32(b, at + 44, p.vessel)
    p.slots.forEach((x, k) => setU32(b, at + 48 + k * 4, x < 0 ? 0 : handleOf(x)))
    at += 80
  })
  at += 80 * (100 - presets.length)
  // Real saves hold leftovers behind the presets, not zeros.
  for (; at < b.length - 28; at++) b[at] = (at * 31) & 0xff
  tamper?.(b)
  return b
}

export function fakeSave(options: FakeOptions = {}): Uint8Array {
  const menu = new Uint8Array(0x410)
  setU64(menu, 8, BigInt(FAKE_STEAM_ID))
  menu.set([1, 0, 0, 0, 0, 0, 0, 0, 0, 0], 200)
  menu.set([0x27, 0, 0, 0x46, 0x41, 0x43, 0x45], 261)
  const sections = Array.from({ length: 12 }, (_, i) => (i === 0 ? fakeCharacter(options) : i === 10 ? menu : new Uint8Array(0x50).fill(i)))
  const start = 64 + 32 * sections.length
  const out = new Uint8Array(start + sections.reduce((n, s) => n + s.length + 16, 0))
  out.set([0x42, 0x4e, 0x44, 0x34])
  setU32(out, 12, sections.length)
  let at = start
  sections.forEach((data, i) => {
    const head = 64 + 32 * i
    setU32(out, head, 0x40)
    setU32(out, head + 4, EMPTY)
    setU32(out, head + 8, data.length + 16)
    setU32(out, head + 16, at)
    data.set(md5(data.subarray(4, -28)), data.length - 28)
    data.fill(0x0c, data.length - 12)
    const iv = new Uint8Array(16).fill(i + 1)
    out.set(iv, at)
    out.set(cbc(KEY, iv, { disablePadding: true }).encrypt(data), at + 16)
    at += data.length + 16
  })
  return out
}
