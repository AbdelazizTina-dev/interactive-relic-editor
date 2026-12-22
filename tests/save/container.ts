/**
 * A second, separate reader and writer for the save container, built on Node's crypto.
 * It shares no code with src/core on purpose: the two have to agree.
 */
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto'

const KEY = Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex')
const PS_SIZE = 0x12a00a0

export interface Section {
  offset: number
  size: number
}

export const isPC = (save: Uint8Array) => Buffer.from(save.subarray(0, 4)).toString('latin1') === 'BND4'

export function sections(save: Uint8Array): Section[] {
  const b = Buffer.from(save.buffer, save.byteOffset, save.byteLength)
  if (!isPC(save)) {
    if (b.length !== PS_SIZE) throw new Error(`PS4 save of ${b.length} bytes`)
    return Array.from({ length: 10 }, (_, i) => ({ offset: 0x80 + i * 0x100000, size: 0x100000 }))
  }
  return Array.from({ length: b.readInt32LE(12) }, (_, i) => {
    const at = 64 + 32 * i
    return { offset: b.readInt32LE(at + 16), size: b.readInt32LE(at + 8) }
  })
}

/** Decrypted sections. Character sections start with 4 size bytes on PC, which PS4 saves lack. */
export function decrypt(save: Uint8Array): Buffer[] {
  return sections(save).map(({ offset, size }) => {
    const raw = Buffer.from(save.subarray(offset, offset + size))
    if (!isPC(save)) return raw
    const d = createDecipheriv('aes-128-cbc', KEY, raw.subarray(0, 16)).setAutoPadding(false)
    return Buffer.concat([d.update(raw.subarray(16)), d.final()])
  })
}

export const checksumOK = (section: Buffer) =>
  createHash('md5').update(section.subarray(4, -28)).digest().equals(section.subarray(-28, -12))

/** Puts one decrypted section back, with a correct checksum unless told otherwise. */
export function replaceSection(save: Uint8Array, index: number, section: Buffer, fixChecksum = true): Uint8Array {
  const out = Buffer.from(save)
  const { offset } = sections(save)[index]!
  const body = Buffer.from(section)
  if (isPC(save)) {
    if (fixChecksum) createHash('md5').update(body.subarray(4, -28)).digest().copy(body, body.length - 28)
    const iv = out.subarray(offset, offset + 16)
    const c = createCipheriv('aes-128-cbc', KEY, iv).setAutoPadding(false)
    Buffer.concat([c.update(body), c.final()]).copy(out, offset + 16)
  } else body.copy(out, offset)
  return new Uint8Array(out)
}

/** The part of a character section the game reads: no size prefix, checksum or padding. */
export const payload = (save: Uint8Array, section: Buffer) => (isPC(save) ? section.subarray(4, -28) : section)
