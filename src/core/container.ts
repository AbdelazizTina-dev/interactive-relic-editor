/**
 * The outer save file: an encrypted BND4 archive on PC, plain sections one after another on
 * PlayStation. Ported from packer/ of the MIT licensed Nightreign Relic Editor, Copyright (c) 2024 Ahmed.
 *
 * Unlike the original, a section that was not changed is copied as it is, so it stays identical down to
 * the encrypted bytes. A changed section keeps its initialization vector, which the original replaces at random.
 */
import { cbc } from '@noble/ciphers/aes.js'
import { md5 } from '@noble/hashes/legacy.js'
import { find, same, setU64, u32, u64 } from './bytes'
import { SaveError } from './types'

export const CHARACTER_SLOTS = 10
/** Characters start with a 4 byte size on PC. PlayStation leaves it out, so it is added while editing. */
const SIZE_PREFIX = 4
/** After the data of a PC section: 16 bytes MD5, then padding to a full cipher block. */
const PC_TAIL = 28

const KEY = Uint8Array.of(0x18, 0xf6, 0x32, 0x66, 0x05, 0xbd, 0x17, 0x8a, 0x55, 0x24, 0x52, 0x3a, 0xc0, 0xa0, 0xc6, 0x09)
const IV = 16
const PC_MAGIC = [0x42, 0x4e, 0x44, 0x34]
const PC_HEADER = 64
const PC_ENTRY = 32
/** Sections 0 to 9 are characters, 10 holds the Steam ID and which slots are in use. */
const PC_MENU = 10

const PS_MAGIC = [0x4b, 0x01, 0x34, 0x1b]
const PS_SIZE = 0x12a00a0
const PS_HEADER = 0x80
const PS_CHUNK = 0x100000
const PS_PREFIX = Uint8Array.of(0x10, 0x00, 0x10, 0x00)

export interface Container {
  platform: 'PC' | 'PS'
  steamId: string | null
  /** Which of the ten character slots are in use. */
  used: boolean[]
  /** A fresh copy of one character's data, starting at its size prefix. */
  character(slot: number): Uint8Array
  /** The whole file with these characters replaced. Never touches the opened bytes. */
  build(characters: ReadonlyMap<number, Uint8Array>, steamId?: string): Uint8Array
}

const startsWith = (b: Uint8Array, magic: number[]) => magic.every((x, i) => b[i] === x)

export function openContainer(file: Uint8Array): Container {
  if (startsWith(file, PC_MAGIC)) return openPc(file)
  if (startsWith(file, PS_MAGIC)) return openPs(file)
  if (file.length === PS_SIZE)
    throw new SaveError('encrypted-ps', 'This looks like a PlayStation save that is still encrypted. Decrypt it with Save Wizard or a similar tool first, then open the decrypted memory.dat.')
  throw new SaveError('not-a-save', 'This is not a Nightreign save. On PC the file is called NR0000.sl2 or, with Seamless Co-op, NR0000.co2. On PlayStation it is a decrypted memory.dat.')
}

const FACE = Uint8Array.of(0x27, 0, 0, 0x46, 0x41, 0x43, 0x45)

function usedSlots(menu: Uint8Array): boolean[] {
  for (let at = find(menu, FACE); at >= 0; at = find(menu, FACE, at + 1)) {
    if (at < 61) continue
    const flags = menu.subarray(at - 61, at - 61 + CHARACTER_SLOTS)
    if (flags.every((x) => x <= 1)) return [...flags].map((x) => x === 1)
  }
  throw new SaveError('unknown-version', 'The list of characters is not where this editor expects it. The save may come from a different version of the game.')
}

/* ---------- PC ---------- */

interface Section {
  offset: number
  size: number
}

function pcSections(file: Uint8Array): Section[] {
  const damaged = () => new SaveError('damaged', 'This save is cut short or damaged: its table of contents does not add up.')
  if (file.length < PC_HEADER) throw damaged()
  const count = u32(file, 12)
  const headerEnd = PC_HEADER + PC_ENTRY * count
  if (count <= PC_MENU || headerEnd > file.length) throw damaged()
  const sections: Section[] = []
  for (let i = 0; i < count; i++) {
    const at = PC_HEADER + PC_ENTRY * i
    if (u32(file, at) !== 0x40 || u32(file, at + 4) !== 0xffffffff) throw damaged()
    const size = u32(file, at + 8)
    const offset = u32(file, at + 16)
    if (size < IV + PC_TAIL + SIZE_PREFIX || size % 16 || offset < headerEnd || offset + size > file.length) throw damaged()
    sections.push({ offset, size })
  }
  const inOrder = [...sections].sort((a, b) => a.offset - b.offset)
  if (inOrder.some((s, i) => i && s.offset < inOrder[i - 1]!.offset + inOrder[i - 1]!.size)) throw damaged()
  return sections
}

const pcChecksum = (data: Uint8Array) => md5(data.subarray(SIZE_PREFIX, data.length - PC_TAIL))
const storedChecksum = (data: Uint8Array) => data.subarray(data.length - PC_TAIL, data.length - PC_TAIL + 16)

function openPc(file: Uint8Array): Container {
  const sections = pcSections(file)
  const cipher = (section: Section) => cbc(KEY, file.slice(section.offset, section.offset + IV), { disablePadding: true })
  const decrypt = (i: number) => {
    const s = sections[i]!
    const data = cipher(s).decrypt(file.subarray(s.offset + IV, s.offset + s.size))
    if (!same(pcChecksum(data), storedChecksum(data)))
      throw new SaveError('damaged', i < CHARACTER_SLOTS ? `Character slot ${i + 1} is damaged: its checksum does not match.` : 'This save is damaged: a checksum does not match.')
    return data
  }
  // Reading every section once finds damage anywhere in the file, also in parts that are only copied.
  let menu: Uint8Array = new Uint8Array(0)
  sections.forEach((_, i) => {
    const data = decrypt(i)
    if (i === PC_MENU) menu = data
  })
  const steam = u64(menu, 8)

  return {
    platform: 'PC',
    steamId: String(steam),
    used: usedSlots(menu),
    character: decrypt,
    build(characters, steamId) {
      const changed = new Map(characters)
      if (steamId !== undefined && steamId !== String(steam)) {
        if (!/^7656119\d{10}$/.test(steamId)) throw new SaveError('verify', 'A Steam ID is a 17 digit number that starts with 7656119.')
        if (!steam) throw new SaveError('unknown-version', 'This save holds no Steam ID that could be replaced.')
        const before = new Uint8Array(8)
        setU64(before, 0, steam)
        for (let i = 0; i <= PC_MENU; i++) {
          const data = (changed.get(i) ?? decrypt(i)).slice()
          let hits = 0
          for (let at = find(data, before); at >= 0; at = find(data, before, at + 8), hits++) setU64(data, at, BigInt(steamId))
          if (hits) changed.set(i, data)
        }
      }
      const out = file.slice()
      for (const [i, data] of changed) {
        const s = sections[i]!
        if (data.length !== s.size - IV) throw new SaveError('verify', 'An edited character changed size, so nothing was saved.')
        const sealed = data.slice()
        sealed.set(pcChecksum(sealed), sealed.length - PC_TAIL)
        out.set(cipher(s).encrypt(sealed), s.offset + IV)
      }
      return out
    },
  }
}

/* ---------- PlayStation ---------- */

function openPs(file: Uint8Array): Container {
  if (file.length !== PS_SIZE) throw new SaveError('damaged', 'This PlayStation save does not have the size it should. It may be cut short.')
  const at = (slot: number) => PS_HEADER + PS_CHUNK * slot
  return {
    platform: 'PS',
    steamId: null,
    used: usedSlots(file.subarray(at(CHARACTER_SLOTS))),
    character(slot) {
      const data = new Uint8Array(SIZE_PREFIX + PS_CHUNK)
      data.set(PS_PREFIX)
      data.set(file.subarray(at(slot), at(slot + 1)), SIZE_PREFIX)
      return data
    },
    build(characters) {
      const out = file.slice()
      for (const [slot, data] of characters) {
        if (data.length !== SIZE_PREFIX + PS_CHUNK) throw new SaveError('verify', 'An edited character changed size, so nothing was saved.')
        out.set(data.subarray(SIZE_PREFIX), at(slot))
      }
      return out
    },
  }
}
