import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import type { Character, SaveFile, SharedBuild, Slots } from '../core'
import { fly, rects } from './flight'

/** One character of the open save, with its edit history. */
export interface Doc {
  original: Character
  now: Character
  past: Character[]
  future: Character[]
  /** The version last written to a file, to know whether leaving would lose work. */
  written: Character
}

export interface OpenFile {
  /** Under which unsaved work on it is kept. */
  id: string
  name: string
  /** The bytes exactly as they were opened. Never changed. */
  bytes: Uint8Array | null
  /** Null for the sample, which has no file behind it. */
  save: SaveFile | null
  characters: { slot: number; name: string }[]
}

export type Screen = 'gate' | 'characters' | 'loadout'
export type Mid = '' | 'vessels' | 'detail' | 'presets'
export type Sort = 'found' | 'effects' | 'color'
export type Dialog = null | { kind: 'save' } | { kind: 'new'; slot: number | null } | { kind: 'delete'; handles: number[] } | { kind: 'loadouts'; text: string; name: string } | { kind: 'shot'; files: File[] } | { kind: 'share'; hero: number; vessel: number; slots: Slots } | { kind: 'build'; build: SharedBuild }
export type Filter = 'all' | '0' | '1' | '2' | '3' | 'deep' | 'illegal' | 'favorite'

export interface State {
  file: OpenFile | null
  docs: Record<number, Doc>
  char: number
  screen: Screen
  hero: number
  /** The relic in focus, 0 for none. */
  relic: number
  /** The slot being filled on it: 0 to 2 effects, 3 to 5 curses. */
  slot: number | null
  /** The loadout slot waiting for a relic to be chosen. */
  want: number | null
  mid: Mid
  /** Whether the loadout shows what every relic does. Kept until the player switches it. */
  rows: boolean
  /** The relic described at the bottom left. */
  look: number
  /** Effect search. */
  q: string
  cat: string
  cursor: number
  /** Relic search. */
  tq: string
  filter: Filter
  sort: Sort
  /** Relics ticked in selection mode, or null outside it. */
  picked: ReadonlySet<number> | null
  dialog: Dialog
  /** The open step of the guide to screenshots, or null. */
  guide: number | null
  /** Pictures handed over before a save was open. */
  waiting: File[]
  /** A build from a link that is still to be offered: once a save is open and no other window is. */
  build: SharedBuild | null
  /** Whether the visitor came by a build link, a broken one included. The guide keeps out of their way. */
  linked: boolean
  /** The link that was opened could not be read. */
  badLink: boolean
  /** Whether this browser holds a copy of the changes. */
  safe: boolean
  toast: { text: string; undo: boolean; n: number } | null
}

const START: State = {
  file: null, docs: {}, char: 0, screen: 'gate', hero: 0, relic: 0, slot: null, want: null, mid: '', rows: true, look: 0,
  q: '', cat: 'All', cursor: -1, tq: '', filter: 'all', sort: 'found', picked: null, dialog: null, guide: null, waiting: [], build: null, linked: false, badLink: false, safe: false, toast: null,
} // prettier-ignore

let state = START
const subscribers = new Set<() => void>()
export const watch = (f: () => void) => {
  subscribers.add(f)
  return () => void subscribers.delete(f)
}

export const get = () => state
export function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  for (const f of subscribers) f()
}
/** Like `set`, but the page is updated at once and every relic flies from where it was to where it is. */
export function move(patch: Partial<State>) {
  const was = rects()
  flushSync(() => set(patch))
  fly(was)
}
export function reset() {
  set(START)
}

/** Reads part of the state. The selector must return the same value for the same state. */
export function use<T>(select: (s: State) => T): T {
  return useSyncExternalStore(watch, () => select(state))
}

export const docOf = (s: State): Doc => s.docs[s.char]!
export const charOf = (s: State): Character => docOf(s).now
export const useChar = () => use(charOf)
