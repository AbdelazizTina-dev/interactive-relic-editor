/**
 * The contract between the save engine (src/core) and the website (src/ui).
 *
 * The website works on plain, immutable data: it reads a Character, makes edited copies, and hands
 * the final copy back to `SaveFile.write`. The engine alone knows about bytes, offsets and encryption,
 * and works out what to add, change or remove by comparing with what it read.
 */

/** 0 red, 1 blue, 2 yellow, 3 green */
export type Color = 0 | 1 | 2 | 3
/** A vessel slot can also take any color (4). */
export type SlotColor = Color | 4
/** Effect or curse IDs, 0 for an empty slot. Curse i belongs to effect i. */
export type Triple = [number, number, number]
/** Relic handles in vessel order, 0 for empty. Slots 0 to 2 take normal relics, 3 to 5 deep ones. */
export type Slots = [number, number, number, number, number, number]
/** 0 Wylder ... 9 Undertaker: an index into HEROES, one less than the game's hero type. */
export type HeroIndex = number

export interface Relic {
  /** The save's own handle (gaitem handle). Relics made in the website use negative numbers until written. */
  handle: number
  /** The game's relic ID. It decides color, depth, name and which effects can roll. See `settle`. */
  itemId: number
  color: Color
  deep: boolean
  effects: Triple
  curses: Triple
  favorite: boolean
  /**
   * Set if the game tables do not have this relic, for example because a mod added it. It can only be
   * kept where it is, unequipped, marked as a favorite or deleted. Its color and depth are read off the slots it is in, or guessed.
   */
  foreign?: true
}

export interface Preset {
  /** Stable while the save is open. Presets made in the website use negative numbers. */
  key: number
  name: string
  vessel: number
  slots: Slots
}

export interface Hero {
  unlocked: boolean
  /** The vessel in use. */
  vessel: number
  /** What each vessel holds, by vessel ID. Every vessel this hero can have in the save is present. */
  loadouts: Record<number, Slots>
  presets: Preset[]
}

export interface Character {
  /** Position in the save file, 0 to 9. */
  slot: number
  name: string
  murks: number
  sigs: number
  /** In the order they were found, newest first, as the game lists them. */
  relics: Relic[]
  /** Always ten, in the order of HEROES. */
  heroes: Hero[]
  /** IDs of the vessels this character owns. */
  vessels: number[]
}

export interface CharacterInfo {
  slot: number
  name: string
  /** Relics the game does not find, left behind by an earlier version of this editor. Writing the file mends them. */
  unseen: number
}

export interface SaveFile {
  platform: 'PC' | 'PS'
  /** Decimal SteamID64 the save belongs to, or null on PlayStation. A string, as it does not fit a number. */
  steamId: string | null
  characters: CharacterInfo[]
  /** Throws a SaveError if this one character cannot be read. */
  read(slot: number): Character
  /**
   * The whole save file with these edited characters in it, and with unseen relics mended in all of them. Never changes the bytes that were opened,
   * so it can be called again. The result has been read back and compared before it is returned.
   */
  write(edited: Character[], options?: { steamId?: string }): Promise<Uint8Array>
}

export type SaveErrorCode =
  | 'not-a-save' // some other kind of file
  | 'encrypted-ps' // a PlayStation save that was not decrypted first
  | 'unknown-version' // looks like a save, but not laid out in a way we know
  | 'damaged' // checksum or structure does not add up
  | 'no-characters'
  | 'full' // no room left for another relic or preset
  | 'verify' // the written file did not read back the same, so it was not returned

/** `message` is written for the player. */
export class SaveError extends Error {
  readonly code: SaveErrorCode
  constructor(code: SaveErrorCode, message: string) {
    super(message)
    this.name = 'SaveError'
    this.code = code
  }
}

/* ---------- game data ---------- */

export interface Effect {
  id: number
  name: string
  /** Effects of the same group cannot be on one relic. -1 for none. */
  group: number
  sort: number
  needsCurse: boolean
  curse: boolean
  /** Bit h is set if hero h gets something out of it. */
  users: number
  /** Bit p is set if it can roll in pool p. Internal to the rules. */
  pools: number
  /** False for an effect found in a save but missing from the game tables this editor has. */
  known: boolean
}

export interface Vessel {
  id: number
  name: string
  /** Whose vessel it is, or null if every hero can use it. */
  hero: HeroIndex | null
  slots: [SlotColor, SlotColor, SlotColor, SlotColor, SlotColor, SlotColor]
}

/** A relic with fixed effects: boss rewards and shop relics. The game gives out one of each. */
export interface UniqueRelic {
  itemId: number
  name: string
  color: Color
  deep: boolean
  effects: Triple
  curses: Triple
}

export type IssueKind =
  | 'empty' // no effects at all
  | 'clash' // two effects of the same kind
  | 'stray' // a curse without an effect
  | 'pool' // the effect never rolls on relics of this depth
  | 'curse' // the effect needs a curse and has none
  | 'nocurse' // the effect cannot carry a curse
  | 'mix' // fine one by one, but no relic can roll them together
  | 'unique' // a unique relic whose fixed effects were changed
  | 'id' // the effects are possible, but not on this exact relic ID; editing the relic fixes it
  | 'unknown' // holds an effect this editor does not know, so it cannot be judged

export interface Issue {
  kind: IssueKind
  /** The slots involved: 0 to 2 effects, 3 to 5 curses. */
  slots: number[]
  text: string
}

/** What the rules need to know about a relic. */
export type RelicShape = Pick<Relic, 'itemId' | 'color' | 'deep' | 'effects' | 'curses' | 'foreign'>

/** A hero's loadouts as a shareable file, compatible with the original editor's JSON. */
export interface LoadoutFile {
  hero: HeroIndex
  vessel: number
  /** Relic handles in the slots below point into `relics`. */
  relics: Relic[]
  loadouts: Record<number, Slots>
  presets: Preset[]
}
