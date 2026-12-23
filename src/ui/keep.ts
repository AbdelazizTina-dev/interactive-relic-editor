/* Work kept in the browser's own storage on this computer, so that a closed tab, a crash or a lost download does not cost it. */
import type { Character } from '../core'

export interface Kept {
  /** One per opened file, so that two tabs do not overwrite each other. */
  id: string
  name: string
  at: number
  changes: number
  /** Whether a file was made from exactly this. It is kept all the same: files get lost too. */
  written: boolean
  /** The edited characters. */
  now: Character[]
}

/** How many that were saved to a file stay. */
const MOST = 3

/** The opened file lies apart from the edits, so that a change does not write all of it again. */
function store<T>(mode: IDBTransactionMode, act: (work: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((yes, no) => {
    const opening = indexedDB.open('relic-editor', 1)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('work', { keyPath: 'id' })
      opening.result.createObjectStore('files')
    }
    opening.onerror = () => no(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const t = db.transaction(['work', 'files'], mode)
      const asked = act(t.objectStore('work'), t.objectStore('files'))
      t.oncomplete = () => (db.close(), yes(asked?.result))
      t.onabort = () => (db.close(), no(t.error))
    }
  })
}

/** Newest first. Empty where the browser allows no storage, such as in some private windows. */
export const allKept = async (): Promise<Kept[]> => {
  try {
    return ((await store('readonly', (work) => work.getAll() as IDBRequest<Kept[]>)) ?? []).sort((a, b) => b.at - a.at)
  } catch {
    return []
  }
}
export const fileOf = (k: Kept) => store('readonly', (_, files) => files.get(k.id) as IDBRequest<Uint8Array | undefined>)

/** Whether it worked. `instead` is dropped in the same step, so there is never a moment with neither. */
export async function keep(k: Kept, bytes: Uint8Array, instead?: string): Promise<boolean> {
  try {
    await store('readwrite', (work, files) => {
      const there = files.count(k.id)
      there.onsuccess = () => there.result || files.put(bytes, k.id)
      work.put(k)
      if (instead) {
        work.delete(instead)
        files.delete(instead)
      }
    })
    // Only work that made it to a file ever makes room. The rest goes when the player throws it away.
    const done = (await allKept()).filter((x) => x.written && x.id !== k.id)
    for (const old of done.slice(MOST)) await forget(old.id)
    return true
  } catch (e) {
    console.warn('Unsaved work is not kept:', e)
    return false
  }
}
export async function forget(id: string) {
  try {
    await store('readwrite', (work, files) => {
      work.delete(id)
      files.delete(id)
    })
  } catch {
    // Nothing was kept then.
  }
}
