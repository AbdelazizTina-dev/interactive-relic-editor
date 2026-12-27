/* Everything a click, a key or a drop can do. Each action makes a changed copy of the character. */
import { COLORS, HEROES, MAX_PRESETS, MAX_PRESET_NAME, MAX_RELICS, missingRelics, openSave, presetRefusal, relicName, SaveError, settle, unpackBuild } from '../core'
import type { Character, Color, Hero, Preset, Relic, Slots, UniqueRelic } from '../core'
import { preloadArt } from './art'
import { isCurse, nameOf, nextGap, withEffect } from './effects'
import { $, finePointer, flash, land, scrollTo, shake, startFrom, wide } from './flight'
import { fileOf, forget, keep } from './keep'
import type { Kept } from './keep'
import { colorBlocks, colorWord, compare, plural, refusal, relicOf, sameRelic, slotsOf, usesOf, withoutRelics } from './loadouts'
import { isDaybreak } from './names'
import { charOf, docOf, get, move, reset, set, watch } from './store'
import type { Dialog, Doc, Mid, Screen, State } from './store'

const char = () => charOf(get())
export const hero = () => char().heroes[get().hero]!
export const equipped = () => slotsOf(hero())
const heroWith = (i: number, h: Partial<Hero>, c = char()): Character => ({ ...c, heroes: c.heroes.map((x, k) => (k === i ? { ...x, ...h } : x)) })
const loadoutWith = (slots: Slots, vessel = hero().vessel) => heroWith(get().hero, { loadouts: { ...hero().loadouts, [vessel]: slots } })
const relicWith = (r: Relic): Character => {
  const c = char()
  return { ...c, relics: c.relics.map((x) => (x.handle === r.handle ? r : x)) }
}

/* ---------- history ---------- */
const withDoc = (d: Partial<Doc>): Pick<State, 'docs'> => {
  const s = get()
  return { docs: { ...s.docs, [s.char]: { ...docOf(s), ...d } } }
}
const edited = (now: Character) => {
  const d = docOf(get())
  return withDoc({ now, past: [...d.past.slice(-99), d.now], future: [] })
}
export function undo() {
  const d = docOf(get())
  const now = d.past.at(-1)
  if (now) step({ now, past: d.past.slice(0, -1), future: [...d.future, d.now] })
}
export function redo() {
  const d = docOf(get())
  const now = d.future.at(-1)
  if (now) step({ now, past: [...d.past, d.now], future: d.future.slice(0, -1) })
}
function step(d: Partial<Doc>) {
  const s = get()
  const gone = s.relic && !relicOf(d.now!, s.relic)
  move({ ...withDoc(d), want: null, toast: null, ...(gone ? { relic: 0, slot: null } : null) })
  setHash()
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function say(text: string, canUndo = false) {
  clearTimeout(toastTimer)
  set({ toast: { text, undo: canUndo, n: (get().toast?.n ?? 0) + 1 } })
  toastTimer = setTimeout(() => set({ toast: null }), 6000)
}

/* ---------- opening and closing saves ---------- */
const docsOf = (list: Character[]): State['docs'] => {
  preloadArt(list.flatMap((c) => c.relics))
  return Object.fromEntries(list.map((c) => [c.slot, { original: c, now: c, past: [], future: [], written: c }]))
}

export async function openFile(file: File): Promise<string> {
  if (isDaybreak(file.name)) return 'This is a save of the Daybreak mod, which changes what effects do. This editor supports NR0000.sl2 and Seamless Co-op’s NR0000.co2.'
  if (file.size > 64 * 1024 * 1024) return 'That file is far too large to be a Nightreign save.'
  try {
    return await openBytes(file.name, new Uint8Array(await file.arrayBuffer()))
  } catch (e) {
    return messageOf(e)
  }
}
/** Goes on with work that was left unsaved. */
export async function openKept(k: Kept): Promise<string> {
  const bytes = await fileOf(k).catch(() => undefined)
  if (!bytes) return 'Your browser no longer has the save this work belongs to.'
  const problem = await openBytes(k.name, bytes, k)
  // Under a name of its own: the page it was kept by may still be open and go on writing.
  const file = get().file
  if (!problem && file && (await keep({ ...k, id: file.id }, bytes, k.id)) && get().file === file) set({ safe: true })
  return problem
}

async function openBytes(name: string, bytes: Uint8Array, kept?: Kept): Promise<string> {
  if (keeping) void keepNow()
  try {
    const save = await openSave(bytes.slice())
    const read: Character[] = []
    const problems: string[] = []
    for (const c of save.characters)
      try {
        read.push(save.read(c.slot))
      } catch (e) {
        problems.push(`Character ${c.slot + 1}: ${messageOf(e)}`)
      }
    if (!read.length) return problems[0] ?? 'There are no characters in this save.'
    const docs = docsOf(read)
    // The kept state is one step after the file, so Undo leads back to what was opened.
    for (const now of kept?.now ?? []) {
      const d = docs[now.slot]
      if (d) docs[now.slot] = { ...d, now, past: [d.original], ...(kept!.written ? { written: now } : null) }
    }
    set({ file: { id: `${Date.now()}-${Math.random()}`, name, bytes, save, characters: read.map((c) => ({ slot: c.slot, name: c.name })) }, docs, char: kept?.now[0]?.slot ?? read[0]!.slot, safe: false })
    go('characters')
    if (problems.length) say(`One character could not be read and stays as it is. ${problems[0]}`)
    else {
      const lost = save.characters.reduce((n, c) => n + c.unseen, 0)
      if (lost) say(`${plural(lost, 'relic')} in this save ${lost === 1 ? 'does' : 'do'} nothing in the game. Save the file to repair that.`)
    }
    return ''
  } catch (e) {
    return messageOf(e)
  }
}
export function messageOf(e: unknown): string {
  if (e instanceof SaveError) return e.message
  console.error(e)
  return 'Something in this file could not be understood, so nothing was changed.'
}
export async function openSample() {
  const { sampleCharacter } = await import('../sample/sample')
  const c = sampleCharacter()
  set({ file: { id: '', name: 'NR0000.sl2', bytes: null, save: null, characters: [{ slot: c.slot, name: c.name }] }, docs: docsOf([c]), char: c.slot })
  go('characters')
}
export const unsaved = (s = get()) => !!s.file?.save && Object.values(s.docs).some((d) => d.now !== d.written)
export async function closeFile() {
  const file = get().file
  const safe = await Promise.race([keepNow(), new Promise<boolean>((r) => setTimeout(r, 3000, false))])
  if (get().file !== file) return
  if (unsaved() && !safe && !confirm('Close this save? This browser could not keep a copy, so your changes will be lost.')) return
  const kept = unsaved() && safe
  reset()
  setHash()
  if (kept) say('Your changes are kept. Continue them from here whenever you like.')
}
let keeping: ReturnType<typeof setTimeout> | undefined
/** Whether the browser holds the changes as they are now. */
async function keepNow(): Promise<boolean> {
  clearTimeout(keeping)
  keeping = undefined
  const s = get()
  const file = s.file
  if (!file?.save || !file.bytes) return true
  const changed = Object.values(s.docs).filter((d) => d.now !== d.original)
  if (!changed.length) return forget(file.id).then(() => true)
  const changes = changed.reduce((n, d) => n + compare(d.original, d.now).count, 0)
  const safe = await keep({ id: file.id, name: file.name, at: Date.now(), changes, written: !unsaved(s), now: changed.map((d) => d.now) }, file.bytes)
  if (get().file === file && get().safe !== safe) set({ safe })
  return safe
}
/** Keeps unsaved work in the browser a moment after every change. */
export function keepUnsaved() {
  let docs = get().docs
  const leaving = () => void (keeping && keepNow())
  document.addEventListener('visibilitychange', leaving)
  const stop = watch(() => {
    if (get().docs === docs) return
    docs = get().docs
    clearTimeout(keeping)
    keeping = setTimeout(() => void keepNow(), 300)
  })
  return () => {
    clearTimeout(keeping)
    document.removeEventListener('visibilitychange', leaving)
    stop()
  }
}
export const pickCharacter = (slot: number) => set({ char: slot })
export const setMoney = (m: Partial<Pick<Character, 'murks' | 'sigs'>>) => {
  const c = char()
  if ((m.murks ?? c.murks) !== c.murks || (m.sigs ?? c.sigs) !== c.sigs) set(edited({ ...c, ...m }))
}

/* ---------- moving between screens ---------- */
const CLOSED = { relic: 0, slot: null, want: null, q: '', cat: 'All', cursor: -1, mid: '' as Mid, look: 0, picked: null, dialog: null as Dialog, toast: null }
/** What fills the space under the crests when nothing else is asked for. */
const home = (): Mid => (get().rows ? 'detail' : '')
export function go(screen: Screen, more: Partial<State> = {}) {
  move({ ...CLOSED, ...(screen === 'loadout' && !more.relic ? { mid: home() } : null), ...more, screen })
  setHash()
  window.scrollTo(0, 0)
  if (finePointer()) $('h1')?.focus({ preventScroll: true })
}
export const turn = (d: number) => {
  const { hero: h, mid } = get()
  go('loadout', { hero: (h + d + HEROES.length) % HEROES.length, mid })
}
let quietHash = false
const hashName = (s = get()) => ({ gate: '', characters: 'characters', loadout: HEROES[s.hero]!.toLowerCase() + (s.relic ? `-relic-${s.relic}` : '') })[s.screen]
function setHash() {
  const name = hashName()
  if (location.hash.slice(1) === name) return
  quietHash = true
  location.hash = name
}
export function fromHash() {
  if (quietHash) return void (quietHash = false)
  if (takeLink(location.hash)) {
    // Without a save the link stays in the address, so that a reload shows the build again.
    if (get().file) dropLink()
    return
  }
  if (!get().file) return setHash()
  const m = /^(\w+)(?:-relic-(-?\d+))?$/.exec(location.hash.slice(1))
  const h = HEROES.findIndex((x) => x.toLowerCase() === m?.[1])
  if (h >= 0) go('loadout', { hero: h, relic: m![2] && relicOf(char(), +m![2]) ? +m![2] : 0 })
  else go('characters')
}
/** Puts the address of the current screen in place of a link, so that Back does not lead to it again. */
function dropLink() {
  try {
    history.replaceState(null, '', `#${hashName()}`)
  } catch {
    // Not allowed in some viewers. The link then stays in the address.
  }
}

/* ---------- builds shared by link ---------- */
export const BAD_LINK = 'This build link is incomplete, or was made with a newer version of this editor. Ask for it again, and copy all of it.'
/** The address that shows a build to whoever opens it. Browsers never send the part after # to a server. */
export function linkTo(code: string): string {
  const u = new URL(location.href)
  u.search = ''
  u.hash = `build=${code}`
  return u.href
}
/** Whether links to this page work for others: not when it is a file on this computer. */
export const linksTravel = () => /^https?:$/.test(location.protocol)
/** Takes the build out of a text with a link in it. False if there is none. */
export function takeLink(text: string): boolean {
  const code = /#build=([^\s&#]*)/.exec(text)?.[1]
  if (code === undefined) return false
  // What a sentence or a chat puts right behind a link is not part of it.
  const build = unpackBuild(/^[\w-]*/.exec(code)![0])
  set({ build, badLink: !build, linked: true })
  if (!build && get().file) say(BAD_LINK)
  return true
}
export function forgetLink() {
  set({ build: null, badLink: false, linked: false })
  dropLink()
}
/** Shows a waiting build as soon as there is a save to put it in and no other window in the way. */
export function offerBuild() {
  const { build, file, dialog } = get()
  if (build && file && !dialog) set({ dialog: { kind: 'build', build }, build: null, guide: null })
}

export function back() {
  const s = get()
  if (s.dialog) set({ dialog: null })
  else if (s.slot !== null) openSlot(null)
  else if (s.want !== null) move({ want: null })
  else if (s.picked) set({ picked: null })
  else if (s.relic) focusRelic(0)
  else if (s.mid && s.mid !== 'detail') move({ mid: home() })
  else if (s.screen === 'loadout') go('characters')
}

/** Brings a relic into the space under the loadout. It grows out of wherever it was picked. */
export function focusRelic(handle: number, slot: number | null = null) {
  if (handle && get().relic !== handle) startFrom(`b${handle}`, $(`[data-f="r${handle}"]`)?.getBoundingClientRect())
  move({ relic: handle, slot, want: null, q: '', cat: 'All', cursor: -1, mid: handle ? '' : home(), ...(handle ? { look: handle } : null) })
  setHash()
  if (handle && !wide()) scrollTo('.focusbox')
}
/** From the detailed view straight to one effect or curse. */
export function editLine(handle: number, slot: number) {
  if (relicOf(char(), handle)?.foreign) return focusRelic(handle)
  focusRelic(handle, slot)
  if (finePointer()) $('#q')?.focus({ preventScroll: true })
}
export function openSlot(slot: number | null) {
  move({ slot, q: '', cat: 'All', cursor: -1 })
  const list = $('#fxlist')
  if (list) list.scrollTop = 0
  if (slot === null) return
  if (finePointer()) $('#q')?.focus({ preventScroll: true })
  if (!wide()) scrollTo('.sockets')
}
export const toggleMid = (mid: Mid) => {
  const open = get().mid !== mid
  if (get().relic) focusRelic(0)
  if (mid === 'detail') move({ mid: open ? mid : '', rows: open })
  else move({ mid: open ? mid : home() })
}

/* ---------- changing a relic ---------- */
export function place(id: number, target: number, from?: DOMRect) {
  const s = get()
  const r = relicOf(char(), s.relic)
  if (!r || r.foreign) return
  if (isCurse(id) && target < 3) target += 3
  if (!isCurse(id) && target > 2) target -= 3
  if (target > 2 && !r.effects[target - 3]) return say('Give that slot an effect first, then its curse.')
  if ((target > 2 ? r.curses[target - 3] : r.effects[target]) === id) return
  const x = settle(withEffect(r, target, id))
  move({ ...edited(relicWith(x)), toast: null, slot: nextGap(x) ?? (wide() ? target : null), q: '', cursor: -1 })
  land(nameOf(id), from, target)
  if (finePointer()) $('#q')?.focus({ preventScroll: true })
}
export function clearSlot(slot: number | null) {
  const r = relicOf(char(), get().relic)
  if (!r || r.foreign || slot === null || !(slot > 2 ? r.curses[slot - 3] : r.effects[slot])) return
  move({ ...edited(relicWith(settle(withEffect(r, slot, 0)))), slot })
}
export function setColor(color: Color) {
  const r = relicOf(char(), get().relic)
  if (!r || r.foreign || r.color === color) return
  const no = colorBlocks(char(), r, color)
  if (no.length) return say(`A ${colorWord(color)} relic does not fit where this one is equipped (${no.slice(0, 2).join('; ')}${no.length > 2 ? ` and ${no.length - 2} more` : ''}). Unequip it there first.`)
  move(edited(relicWith(settle({ ...r, color }))))
  flash($('.bignest'), 'bloom')
}
/** Finds a relic ID that makes a relic legal without touching its effects. */
export function repair() {
  const r = relicOf(char(), get().relic)
  if (r) move(edited(relicWith(settle(r))))
}
export function toggleFavorite() {
  const r = relicOf(char(), get().relic)
  if (r) move(edited(relicWith({ ...r, favorite: !r.favorite })))
}
export function putBack(was: Relic) {
  const c = char()
  const clash = relicOf(c, was.handle) && colorBlocks(c, was, was.color)
  if (clash && clash.length) return say(`Unequip it first: its old color does not fit in ${clash[0]}.`)
  move(edited(relicOf(c, was.handle) ? relicWith(was) : { ...c, relics: [was, ...c.relics] }))
}

/* ---------- adding and deleting relics ---------- */
const newHandle = (c = char()) => Math.min(0, ...c.relics.map((r) => r.handle), ...docOf(get()).original.relics.map((r) => r.handle)) - 1
function add(list: Relic[]): Relic[] {
  let n = newHandle()
  return list.map((r) => ({ ...r, handle: n-- }))
}
/** Says so when this many more relics would not fit in the game's storage. */
function noRoom(n: number) {
  const over = char().relics.length + n - MAX_RELICS
  if (over > 0) say(`The game stores at most ${MAX_RELICS.toLocaleString('en')} relics, and this would be ${over} too many.`)
  return over > 0
}
export function newRelic(color: Color, deep: boolean, slot: number | null = null) {
  if (noRoom(1)) return
  const [r] = add([settle({ handle: 0, itemId: 0, color, deep, effects: [0, 0, 0], curses: [0, 0, 0], favorite: false })])
  let c: Character = { ...char(), relics: [r!, ...char().relics] }
  if (slot !== null) c = heroWith(get().hero, { loadouts: { ...hero().loadouts, [hero().vessel]: equipped().with(slot, r!.handle) as Slots } }, c)
  set({ ...edited(c), want: null, dialog: null })
  focusRelic(r!.handle, 0)
  $('#q')?.focus({ preventScroll: true })
}
export function addUnique(u: UniqueRelic) {
  if (noRoom(1)) return
  const [r] = add([{ handle: 0, itemId: u.itemId, color: u.color, deep: u.deep, effects: u.effects, curses: u.curses, favorite: false }])
  set({ ...edited({ ...char(), relics: [r!, ...char().relics] }), dialog: null })
  focusRelic(r!.handle)
}
export function addRelics(list: Relic[]) {
  const missing = missingRelics(char().relics, list)
  const owned = list.length - missing.length
  if (!missing.length) return say('You already own every relic in that file. Unique relics are left out.')
  if (noRoom(missing.length)) return
  const made = add(missing)
  move({ ...edited({ ...char(), relics: [...made, ...char().relics] }), dialog: null, filter: 'all', tq: '', sort: 'found' })
  say(`Added ${plural(made.length, 'relic')}.${owned ? ` Skipped ${owned} you already own.` : ''} Unique relics are left out.`, true)
}
export function duplicate() {
  const r = relicOf(char(), get().relic)
  if (!r || r.foreign || noRoom(1)) return
  const [x] = add([{ ...r, favorite: false }])
  set(edited({ ...char(), relics: [x!, ...char().relics] }))
  focusRelic(x!.handle)
  say(`This is the copy of ${relicName(r)}.`, true)
}
/** Asks first only when the relics are in use somewhere. */
export function askDelete(handles: number[]) {
  if (!handles.length) return
  const u = usesOf(char())
  if (handles.some((h) => u.has(h))) set({ dialog: { kind: 'delete', handles } })
  else deleteRelics(handles)
}
export function deleteRelics(handles: number[]) {
  const gone = new Set(handles)
  const s = get()
  move({ ...edited(withoutRelics(char(), gone)), dialog: null, picked: null, look: 0, ...(gone.has(s.relic) ? { relic: 0, slot: null, mid: home() } : null) })
  setHash()
  say(`Deleted ${plural(gone.size, 'relic')}.`, true)
}

/* ---------- changing a loadout ---------- */
export function want(slot: number) {
  const s = get()
  move({ want: s.want === slot ? null : slot, slot: null, tq: '', picked: null })
  if (!wide() && get().want !== null) scrollTo('#side')
}
export function equip(handle: number, slot: number) {
  const s = get()
  const l = equipped()
  const c = char()
  const r = relicOf(c, handle)
  if (!r) return
  const v = hero().vessel
  const from = l.indexOf(handle)
  const other = l[slot]!
  if (from === slot) return
  const no = refusal(v, slot, r) || (from >= 0 && other ? refusal(v, from, relicOf(c, other)!) : '')
  if (no) {
    say(no)
    return shake($(`[data-eq="${slot}"]`))
  }
  const next = l.with(slot, handle)
  if (from >= 0) next[from] = other
  const follow = s.relic && s.relic === other && from < 0
  move({ ...edited(loadoutWith(next as Slots)), want: null, toast: null, ...(follow ? { relic: handle, slot: null } : null) })
  setHash()
  flash($(`[data-eq="${slot}"]`), 'landed')
}
export const unequip = (slot: number) => {
  if (equipped()[slot]) move(edited(loadoutWith(equipped().with(slot, 0) as Slots)))
}
export function equipHeld() {
  const r = relicOf(char(), get().relic)
  if (!r) return
  const v = hero().vessel
  if (r.foreign) return say(refusal(v, 0, r))
  const free = equipped().findIndex((id, i) => !id && !refusal(v, i, r))
  if (free >= 0) return equip(r.handle, free)
  const fits = equipped().some((_, i) => !refusal(v, i, r))
  say(fits ? 'Every slot it fits is full. Drag it onto the relic you want to replace.' : `No slot in this vessel takes ${r.deep ? 'deep ' : ''}${COLORS[r.color].toLowerCase()} relics.`)
}
export const switchVessel = (vessel: number) => move({ ...edited(heroWith(get().hero, { vessel })), want: null, mid: home(), look: 0 })

/* ---------- presets ---------- */
export function savePreset(name: string): string {
  const c = char()
  const h = hero()
  const slots = equipped()
  const clean = name.trim().slice(0, MAX_PRESET_NAME)
  if (!clean) return 'Give it a name first.'
  if (c.heroes.reduce((n, x) => n + x.presets.length, 0) >= MAX_PRESETS) return `A character can hold ${MAX_PRESETS} presets, and yours are full.`
  const no = presetRefusal({ vessel: h.vessel, slots }, h.presets)
  if (no) return no
  const key = Math.min(0, ...c.heroes.flatMap((x) => x.presets.map((p) => p.key))) - 1
  move(edited(heroWith(get().hero, { presets: [...h.presets, { key, name: clean, vessel: h.vessel, slots: [...slots] }] })))
  return ''
}
const presetsWith = (f: (p: Hero['presets'][number]) => Hero['presets']) => heroWith(get().hero, { presets: hero().presets.flatMap(f) })
export function equipPreset(key: number) {
  const p = hero().presets.find((x) => x.key === key)
  if (!p) return
  move({ ...edited(heroWith(get().hero, { vessel: p.vessel, loadouts: { ...hero().loadouts, [p.vessel]: [...p.slots] } })), look: 0, want: null })
  say(`Equipped “${p.name}”.`, true)
}
export function updatePreset(key: number) {
  const h = hero()
  const slots = equipped()
  const no = presetRefusal(
    { vessel: h.vessel, slots },
    h.presets.filter((p) => p.key !== key),
  )
  if (no) return say(no)
  move(edited(presetsWith((p) => [p.key === key ? { ...p, vessel: h.vessel, slots: [...slots] } : p])))
  say(`“${h.presets.find((p) => p.key === key)?.name}” now holds this loadout.`, true)
}
export const renamePreset = (key: number, name: string) => {
  const clean = name.trim().slice(0, MAX_PRESET_NAME)
  if (clean && clean !== hero().presets.find((p) => p.key === key)?.name) set(edited(presetsWith((p) => [p.key === key ? { ...p, name: clean } : p])))
}
export function deletePreset(key: number) {
  const name = hero().presets.find((p) => p.key === key)?.name
  move(edited(presetsWith((p) => (p.key === key ? [] : [p]))))
  say(`Deleted “${name}”.`, true)
}

/** Brings chosen vessels and presets of a shared loadout file in, reusing relics that are already owned. */
export function importLoadouts(heroIndex: number, relics: Relic[], loadouts: [number, Slots][], presets: { name: string; vessel: number; slots: Slots }[]) {
  const c = char()
  const needed = new Set([...loadouts.flatMap(([, l]) => l), ...presets.flatMap((p) => p.slots)])
  const map = new Map<number, number>([[0, 0]])
  const taken = new Set<number>()
  const made: Relic[] = []
  let next = newHandle(c)
  for (const r of relics) {
    if (!needed.has(r.handle)) continue
    const mine = c.relics.find((x) => !taken.has(x.handle) && sameRelic({ ...x, handle: 0, favorite: false }, { ...r, handle: 0, favorite: false }))
    if (mine) {
      map.set(r.handle, mine.handle)
      taken.add(mine.handle)
    }
    else {
      made.push({ ...r, handle: next, favorite: false })
      map.set(r.handle, next--)
    }
  }
  const as = (l: Slots) => l.map((x) => map.get(x) ?? 0) as Slots
  const h = c.heroes[heroIndex]!
  let key = Math.min(0, ...c.heroes.flatMap((x) => x.presets.map((p) => p.key))) - 1
  const room = MAX_PRESETS - c.heroes.reduce((n, x) => n + x.presets.length, 0)
  if (noRoom(made.length)) return
  // Each one is compared with those before it in the file too: two that end up equal could not be saved.
  const fresh: Preset[] = []
  for (const p of presets) {
    const preset = { key, name: p.name, vessel: p.vessel, slots: as(p.slots) }
    if (fresh.length >= room || presetRefusal(preset, [...h.presets, ...fresh])) continue
    fresh.push(preset)
    key--
  }
  const now = heroWith(
    heroIndex,
    { loadouts: { ...h.loadouts, ...Object.fromEntries(loadouts.map(([v, l]) => [v, as(l)])) }, presets: [...h.presets, ...fresh] },
    { ...c, relics: [...made, ...c.relics] },
  )
  move({ ...edited(now), dialog: null, screen: 'loadout', hero: heroIndex, relic: 0, slot: null, want: null })
  setHash()
  const skipped = presets.length - fresh.length
  say(`Imported ${[loadouts.length && plural(loadouts.length, 'vessel'), fresh.length && plural(fresh.length, 'preset'), made.length && plural(made.length, 'new relic')].filter(Boolean).join(', ') || 'nothing new'}.${skipped ? ` Skipped ${plural(skipped, 'preset')}: already there, or no room left.` : ''}`, true)
}

/** Puts a build read from a picture on a hero, in the vessel it was planned for. */
export function wearPlan(heroIndex: number, plan: { vessel: number; slots: Slots; made?: Relic[] }): boolean {
  const c = char()
  const fresh = plan.made ?? []
  if (noRoom(fresh.length)) return false
  const made = add(fresh)
  const handles = new Map(fresh.map((r, i) => [r.handle, made[i]!.handle]))
  const slots = plan.slots.map((x) => handles.get(x) ?? x) as Slots
  const h = c.heroes[heroIndex]!
  const now = heroWith(heroIndex, { vessel: plan.vessel, loadouts: { ...h.loadouts, [plan.vessel]: slots } }, { ...c, relics: [...made, ...c.relics] })
  move({ ...edited(now), dialog: null, screen: 'loadout', hero: heroIndex, relic: 0, slot: null, want: null, mid: 'detail', look: 0 })
  setHash()
  say(made.length ? `Built with ${plural(made.length, 'new relic')}.` : 'Built from relics you own.', true)
  return true
}

/* ---------- files ---------- */
export function download(name: string, data: Uint8Array | string, type = 'application/octet-stream') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data as BlobPart], { type }))
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
interface Picked {
  createWritable(): Promise<{ write(data: BlobPart): Promise<void>; close(): Promise<void> }>
}
type Picker = (o: { suggestedName: string }) => Promise<Picked>
/**
 * Hands over one file. Where the browser has its own save window, the answer is certain. Elsewhere a download can only be
 * started: nobody tells the page whether it was blocked or dismissed.
 * The save window can hang behind the browser and never answer, so nothing may depend on an answer coming.
 * Call it once per click, because browsers block a page that starts several downloads by itself.
 */
export async function saveFile(name: string, data: Uint8Array, plain = false): Promise<'saved' | 'cancelled' | 'started'> {
  const pick = !plain && (window as { showSaveFilePicker?: Picker }).showSaveFilePicker
  let to: Picked | null = null
  try {
    to = pick ? await pick.call(window, { suggestedName: name }) : null
  } catch (e) {
    if ((e as Error).name === 'AbortError') return 'cancelled'
    // Not allowed inside another page's frame, or too long after the click.
  }
  if (!to) {
    download(name, data)
    return 'started'
  }
  const out = await to.createWritable()
  await out.write(data as BlobPart)
  await out.close()
  return 'saved'
}
/** Records what a file was made from, so that the page knows nothing is left to lose. */
export const markWritten = (of: State['file'], from: State['docs']) => {
  const { docs, file } = get()
  if (file !== of) return
  set({ docs: Object.fromEntries(Object.entries(docs).map(([k, d]) => [k, { ...d, written: from[+k]!.now }])) })
}

