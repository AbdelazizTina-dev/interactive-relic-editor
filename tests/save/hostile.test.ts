/** Files that are cut short, altered, or not saves at all. */
import { describe, expect, it } from 'vitest'
import { openSave, SaveError } from '../../src/core'
import { decrypt, replaceSection, sections } from './container'
import { hasOriginal, makeSave, random } from './saves'

const text = (s: string) => new TextEncoder().encode(s)

/**
 * The only acceptable outcomes: a SaveError with a sentence for the player, or a save that opens
 * and is written back exactly as it was. Anything else could damage somebody's file.
 */
async function survives(bytes: Uint8Array) {
  const before = bytes.slice()
  let save
  try {
    save = await openSave(bytes)
  } catch (e) {
    expect(Buffer.compare(bytes, before), 'the opened bytes were changed').toBe(0)
    expect(e, String((e as Error).stack)).toBeInstanceOf(SaveError)
    expect((e as SaveError).message).toMatch(/^[A-Z].{10,}/)
    return (e as SaveError).code
  }
  const problems: string[] = []
  const characters = save.characters.flatMap(({ slot }) => {
    try {
      return [save.read(slot)]
    } catch (e) {
      expect(e, String((e as Error).stack)).toBeInstanceOf(SaveError)
      problems.push((e as SaveError).code)
      return []
    }
  })
  try {
    const out = await save.write(characters)
    // Relics that the game does not find are mended without asking, so only those saves may change.
    if (save.characters.some((c) => c.unseen)) expect((await openSave(out)).characters.every((c) => !c.unseen)).toBe(true)
    else expect(Buffer.compare(out, before), 'an unedited save came back different').toBe(0)
  } catch (e) {
    expect(e, String((e as Error).stack)).toBeInstanceOf(SaveError)
    problems.push((e as SaveError).code)
  }
  expect(Buffer.compare(bytes, before), 'the opened bytes were changed').toBe(0)
  return problems[0] ?? 'opened'
}

describe('files that are not Nightreign saves', () => {
  const rng = random(7)
  const noise = (n: number) => Uint8Array.from({ length: n }, () => rng.int(256))
  it.each<[string, Uint8Array]>([
    ['an empty file', new Uint8Array()],
    ['one byte', new Uint8Array([66])],
    ['a text file', text('hello')],
    ['a web page', text('<!doctype html><title>x</title>'.repeat(100))],
    ['a picture', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...noise(5000)])],
    ['a zip', Uint8Array.from([0x50, 0x4b, 3, 4, ...noise(5000)])],
    ['just the save marker', text('BND4')],
    ['the save marker and noise', Uint8Array.from([...text('BND4'), ...noise(5000)])],
    ['the save marker and zeros', Uint8Array.from([...text('BND4'), ...new Uint8Array(5000)])],
    ['the PS4 marker and noise', Uint8Array.from([0x4b, 1, 0x34, 0x1b, ...noise(5000)])],
    ['a PS4 sized file of noise', new Uint8Array(0x12a00a0).map((_, i) => (i * 167 + (i >> 8)) & 255)],
  ])('refuses %s', async (_, bytes) => {
    expect(await survives(bytes)).not.toBe('opened')
  })
})

describe.skipIf(!hasOriginal)('altered saves', () => {
  const pc = hasOriginal ? makeSave('made-up PC save', '--platform', 'pc').bytes : new Uint8Array()
  const ps = hasOriginal ? makeSave('made-up PS4 save', '--platform', 'ps', '--seed', '2').bytes : new Uint8Array()

  it('refuses a save cut short anywhere', async () => {
    for (const whole of [pc, ps])
      for (const keep of [3, 63, 64, 500, 0x370, 0x371, 0x1003a0, 0x500000, whole.length >> 1, whole.length - 0x200040, whole.length - 16, whole.length - 1])
        expect(await survives(whole.slice(0, keep)), `cut to ${keep}`).not.toBe('opened')
  }, 60_000)

  it('never loses extra bytes at the end', async () => {
    for (const whole of [pc, ps]) await survives(new Uint8Array(Buffer.concat([whole, Buffer.alloc(100, 7)])))
  }, 60_000)

  it('notices one changed byte in any section', async () => {
    for (const [i, s] of sections(pc).entries()) {
      const bad = pc.slice()
      bad[s.offset + (s.size >> 1)]! ^= 1
      expect(await survives(bad), `section ${i}`).not.toBe('opened')
    }
  }, 60_000)

  it('copes with a damaged header', async () => {
    const rng = random(11)
    for (let n = 0; n < 60; n++) {
      const bad = pc.slice()
      new DataView(bad.buffer).setInt32(4 * rng.int(130), rng.pick([-1, 0, 1, 0x7fffffff, -0x80000000, 0x370, 15, 200, 100000]), true)
      await survives(bad)
    }
  }, 120_000)

  /** Changes the decrypted character data and fixes the checksum, as a different game version or a buggy tool would. */
  const alter = (change: (section: Buffer) => void) => {
    const section = Buffer.from(decrypt(pc)[0]!)
    change(section)
    return replaceSection(pc, 0, section)
  }
  const FIRST_RELIC = 0x14 + 84 * 8
  const marker = Buffer.from('c2000300002c000003000a000400460064000000', 'hex')
  const heroesAt = (s: Buffer) => s.indexOf(marker) + marker.length

  it('copes with data that does not add up', async () => {
    const outcomes: Record<string, string> = {}
    const cases: Record<string, (s: Buffer) => void> = {
      'loadout marker missing': (s) => s.fill(0, s.indexOf(marker), s.indexOf(marker) + 4),
      'a second loadout marker in the leftover area': (s) => marker.copy(s, 0xf0000),
      'a second loadout marker in front': (s) => marker.copy(s, heroesAt(s) - 300),
      'relic without data': (s) => s.writeUInt32LE(0xc0ffffff, FIRST_RELIC),
      'two relics with one handle': (s) => s.writeUInt32LE(s.readUInt32LE(FIRST_RELIC), FIRST_RELIC + 80),
      'unknown relic ID': (s) => s.writeUInt32LE(0x80ffffff, FIRST_RELIC + 4),
      'unknown effect': (s) => s.writeUInt32LE(123456789, FIRST_RELIC + 16),
      'effect of zero': (s) => s.writeUInt32LE(0, FIRST_RELIC + 20),
      'unknown item type': (s) => s.writeUInt32LE(0x50000001, 0x14),
      'every item an armor': (s) => { for (let i = 0; i < 5000; i++) s.writeUInt32LE(0x90000001 + i, 0x14 + i * 16) },
      'item list of noise': (s) => { const r = random(3); for (let i = 0x14; i < 0x60000; i++) s[i] = r.int(256) },
      'all zeros': (s) => s.fill(0, 4, s.length - 28),
      'all ones': (s) => s.fill(255, 4, s.length - 28),
      'unknown hero': (s) => { s[heroesAt(s)] = 77 },
      'hero listed twice': (s) => { s[heroesAt(s) + 120] = 1 },
      'unknown vessel': (s) => s.writeUInt32LE(31337, heroesAt(s) + 1200),
      'loadout with a relic nobody owns': (s) => s.writeUInt32LE(0xc0123456, heroesAt(s) + 12),
      'preset of an unknown hero': (s) => { s[heroesAt(s) + 1200 + 70 * 28 + 4 + 1] = 55 },
    }
    for (const [name, change] of Object.entries(cases)) outcomes[name] = await survives(alter(change))
    console.log(outcomes)
  }, 120_000)

  it('copes with random damage to the character data', async () => {
    const rng = random(99)
    for (let n = 0; n < 60; n++)
      await survives(alter((s) => {
        for (let k = 0; k < 8; k++) s.writeUInt32LE(rng.pick([0, 1, 0xffffffff, 0xc0800060, 0x90000001, rng.int(2 ** 32)]), 0x14 + rng.int(0x25000))
      }))
  }, 240_000)
})
