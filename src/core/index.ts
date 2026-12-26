/** The save engine as the website sees it. Import from here only, never from the files behind it. */
import { NAME_CHARS, PRESET_COUNT } from './layout'

export * from './types'
export { HEROES, EFFECTS, PICKABLE_EFFECTS, VESSELS, COLORS, UNIQUE_RELICS } from './data'
export { canCarryCurse, duplicateUniques, iconOf, issues, isUniqueRelic, presetRefusal, relicName, settle, slotRefusal, sorted } from './rules'
export { openSave } from './save'
export { exportLoadouts, exportRelics, missingRelics, parseLoadouts, parseRelics } from './transfer'
export { packBuild, unpackBuild, wantedFrom } from './share'
export type { SharedBuild } from './share'
export { closestBuild, exactBuild, heroOf, resolveRelic } from './match'
export type { ClosestBuild, ExactBuild, ExactSlot, Outcome, Reading, Target, WantedBuild, WantedLine, WantedPlace, WantedRelic } from './match'

export { MAX_MURKS, MAX_RELICS, MAX_SIGS } from './character'
/** The most presets one character can have, and the most letters in a preset's name. */
export const MAX_PRESETS = PRESET_COUNT
export const MAX_PRESET_NAME = NAME_CHARS
