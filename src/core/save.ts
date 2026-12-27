import { readCharacter, unseen, writeCharacter } from './character'
import { openContainer } from './container'
import { same } from './bytes'
import { SaveError } from './types'
import type { Character, SaveFile } from './types'

/** A PC section ends in 16 bytes of checksum and 12 of padding. */
const CHECKSUM = 28

/** Decrypts and checks a save file. Rejects with a SaveError. */
export async function openSave(bytes: Uint8Array): Promise<SaveFile> {
  // A private copy, so that nothing outside can change what later gets written.
  const file = bytes.slice()
  const box = openContainer(file)
  const slots = box.used.flatMap((used, slot) => (used ? [slot] : []))
  if (!slots.length) throw new SaveError('no-characters', 'There are no characters in this save.')

  const problems: SaveError[] = []
  const characters = slots.map((slot) => {
    try {
      const data = box.character(slot)
      return { slot, name: readCharacter(data, slot).name, unseen: unseen(data) }
    } catch (e) {
      if (!(e instanceof SaveError)) throw e
      problems.push(e)
      return { slot, name: '', unseen: 0 }
    }
  })
  // One broken character does not lock the others, but a file with none that can be read is refused here.
  if (problems.length === slots.length) throw problems[0]!

  const read = (slot: number): Character => {
    if (!slots.includes(slot)) throw new SaveError('no-characters', 'There is no character in this place.')
    return readCharacter(box.character(slot), slot)
  }

  return {
    platform: box.platform,
    steamId: box.steamId,
    characters,
    read,
    async write(edited, options = {}) {
      const changed = new Map<number, Uint8Array>()
      const seen = new Set<number>()
      for (const character of edited) {
        if (!slots.includes(character.slot) || seen.has(character.slot)) throw new SaveError('verify', 'A character does not belong to this save. Nothing was saved.')
        seen.add(character.slot)
        const before = box.character(character.slot)
        const after = writeCharacter(before, character)
        if (!same(before, after)) changed.set(character.slot, after)
      }
      // Characters nobody touched are left alone, except that relics the game does not find are mended.
      for (const { slot, unseen } of characters) {
        if (!unseen || seen.has(slot)) continue
        const before = box.character(slot)
        changed.set(slot, writeCharacter(before, readCharacter(before, slot)))
      }
      const out = box.build(changed, options.steamId)
      check(out, changed, options.steamId)
      return out
    },
  }

  /** Opens the finished file as if it came from disk. Checksums are checked on the way. */
  function check(out: Uint8Array, changed: ReadonlyMap<number, Uint8Array>, steamId?: string) {
    const fail = (): never => {
      throw new SaveError('verify', 'The finished save did not pass its own check, so nothing was saved. Your original file is untouched.')
    }
    if (out.length !== file.length) fail()
    if (steamId === undefined || steamId === box.steamId) {
      if (!changed.size && !same(out, file)) fail()
      const back = openContainer(out)
      // The checksum at the end is new, and opening the section has already compared it.
      for (const [slot, data] of changed) if (!same(back.character(slot).subarray(0, -CHECKSUM), data.subarray(0, -CHECKSUM))) fail()
      return
    }
    const back = openContainer(out)
    if (back.steamId !== steamId) fail()
    for (const slot of slots) back.character(slot)
  }
}
