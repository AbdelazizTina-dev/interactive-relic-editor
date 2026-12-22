/**
 * The save engine as the website sees it. Import from here only, never from the files behind it.
 *
 * Reading and writing saves is still being ported; until then `openSave` refuses every file and
 * the website runs on its sample character. The rules below are the mockup's.
 */
import { SaveError } from './types'
import type { LoadoutFile, Relic, SaveFile, UniqueRelic, Character, HeroIndex } from './types'

export * from './types'
export { HEROES, EFFECTS, VESSELS, COLORS } from './data'
export { canCarryCurse, issues, relicName, settle, slotRefusal, sorted, iconOf } from './rules'

/** Decrypts and checks a save file. Rejects with a SaveError. */
export async function openSave(_bytes: Uint8Array): Promise<SaveFile> {
  throw new SaveError('unknown-version', 'Reading real saves is not built yet. Try the sample save.')
}

/** Boss and shop relics, which come with fixed effects. */
export const UNIQUE_RELICS: UniqueRelic[] = []

/** The most presets one character can have, and the most letters in a preset's name. */
export const MAX_PRESETS = 100
export const MAX_PRESET_NAME = 18
export const MAX_MURKS = 999_999_999
export const MAX_SIGS = 999_999_999

/** A hero's vessels and presets as text to share, in the original editor's JSON format. */
export function exportLoadouts(_character: Character, _hero: HeroIndex): string {
  throw new Error('not built yet')
}
/** Rejects anything that is not a loadout file with a plain Error whose message is for the player. */
export function parseLoadouts(_text: string): LoadoutFile {
  throw new Error('Loadout files cannot be read yet.')
}
/** Relics as a CSV table that opens in Excel: IDs and names, one relic a row. */
export function exportRelics(_relics: Relic[]): string {
  throw new Error('not built yet')
}
/** Reads that table back. Handles are negative, as for any new relic. */
export function parseRelics(_text: string): Relic[] {
  throw new Error('Relic files cannot be read yet.')
}
