/** Little-endian reads and writes, and small byte helpers. */

export const u32 = (b: Uint8Array, at: number): number => {
  if (at < 0 || at + 4 > b.length) throw new RangeError(`Read past the end at ${at}`)
  return (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0
}

export const setU32 = (b: Uint8Array, at: number, value: number): void => {
  if (at < 0 || at + 4 > b.length) throw new RangeError(`Write past the end at ${at}`)
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new RangeError(`${value} does not fit in 32 bits`)
  b[at] = value
  b[at + 1] = value >>> 8
  b[at + 2] = value >>> 16
  b[at + 3] = value >>> 24
}

export const u64 = (b: Uint8Array, at: number): bigint => BigInt(u32(b, at)) | (BigInt(u32(b, at + 4)) << 32n)

export const setU64 = (b: Uint8Array, at: number, value: bigint): void => {
  setU32(b, at, Number(value & 0xffffffffn))
  setU32(b, at + 4, Number(value >> 32n))
}

export const same = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Where `needle` first occurs at or after `from`, or -1. */
export function find(b: Uint8Array, needle: Uint8Array, from = 0): number {
  const last = b.length - needle.length
  for (let i = b.indexOf(needle[0]!, from); i >= 0 && i <= last; i = b.indexOf(needle[0]!, i + 1)) {
    let k = 1
    while (k < needle.length && b[i + k] === needle[k]) k++
    if (k === needle.length) return i
  }
  return -1
}

/** UTF-16 text up to the first zero character. */
export function text(b: Uint8Array, at: number, maxChars: number): string {
  let out = ''
  for (let i = 0; i < maxChars; i++) {
    const code = b[at + i * 2]! | (b[at + i * 2 + 1]! << 8)
    if (!code) break
    out += String.fromCharCode(code)
  }
  return out
}

/** Fills the whole field: the text, then zeros. */
export function setText(b: Uint8Array, at: number, maxChars: number, value: string): void {
  if (value.length > maxChars) throw new RangeError(`"${value}" is longer than ${maxChars} characters`)
  b.fill(0, at, at + maxChars * 2)
  for (let i = 0; i < value.length; i++) {
    b[at + i * 2] = value.charCodeAt(i)
    b[at + i * 2 + 1] = value.charCodeAt(i) >> 8
  }
}
