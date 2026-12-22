/** Saves to test with, and the original editor to compare against. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/** A checkout of the original editor. Without it the comparisons are skipped, except in CI. */
export const ORIGINAL = process.env.NIGHTREIGN_ORIGINAL ?? ''
export const hasOriginal = ORIGINAL !== '' && existsSync(join(ORIGINAL, 'src/inventory_handler.py'))
if (process.env.CI && !hasOriginal) throw new Error('CI must set NIGHTREIGN_ORIGINAL to a checkout of the original editor')

/** Path to someone's real save. For local runs only: never set it in CI, never commit the file. */
const REAL = process.env.REAL_SAVE ?? ''
if (process.env.CI && REAL) throw new Error('A real save must not be used in CI')

const TOOLS = resolve(import.meta.dirname, '../reference')
const PYTHON = process.env.PYTHON ?? 'python3'
const scratch = mkdtempSync(join(tmpdir(), 'relic-checks-'))

export interface TestSave {
  label: string
  path: string
  bytes: Uint8Array
  /** Nothing read from a real save may show up in test output. */
  real: boolean
}

export function makeSave(label: string, ...args: string[]): TestSave {
  const path = join(scratch, `${label.replace(/\W+/g, '-')}.sav`)
  if (!existsSync(path)) execFileSync(PYTHON, [join(TOOLS, 'make_save.py'), path, '--original', ORIGINAL, ...args])
  return { label, path, bytes: new Uint8Array(readFileSync(path)), real: false }
}

let files = 0
/** Puts a save on disk, outside the repository, for the original to open. */
export function scratchFile(bytes: Uint8Array): string {
  const path = join(scratch, `file-${++files}.sav`)
  writeFileSync(path, bytes)
  return path
}

export function testSaves(): TestSave[] {
  if (!hasOriginal) return []
  const saves = [makeSave('made-up PC save', '--platform', 'pc'), makeSave('made-up PS4 save', '--platform', 'ps', '--seed', '2')]
  if (REAL) saves.push({ label: 'real save', path: REAL, bytes: new Uint8Array(readFileSync(REAL)), real: true })
  return saves
}

const NONE = 0xffffffff
export const toFile = (ids: readonly number[]) => ids.map((x) => x || NONE)
export const fromFile = (ids: readonly number[]) => ids.map((x) => (x === NONE ? 0 : x))

export interface OracleState {
  name: string
  murks: number
  sigs: number
  relics: { handle: number; id: number; effects: number[]; favorite: boolean; isNew: boolean; acquisition: number; illegal: boolean; strictInvalid: boolean; equippedBy: number[] }[]
  heroes: { hero: number; currentPreset: number; currentVessel: number; vessels: { id: number; relics: number[] }[] }[]
  presets: { index: number; hero: number; name: string; vessel: number; relics: number[]; counter: number }[]
}

export type Op = { op: string; [k: string]: unknown }

export function runOriginal(savePath: string, character: number, ops: Op[]) {
  const dir = mkdtempSync(join(scratch, 'run-'))
  mkdirSync(join(dir, 'out'))
  writeFileSync(join(dir, 'ops.json'), JSON.stringify({ character, ops }))
  execFileSync(PYTHON, [join(TOOLS, 'oracle.py'), savePath, join(dir, 'ops.json'), join(dir, 'out'), '--original', ORIGINAL], { stdio: ['ignore', 'ignore', 'inherit'] })
  const result = JSON.parse(readFileSync(join(dir, 'out/result.json'), 'utf8')) as {
    before: OracleState
    after: OracleState
    ops: { ok: boolean; value?: unknown; error?: string }[]
  }
  return { ...result, bytes: new Uint8Array(readFileSync(join(dir, 'out/save.bin'))) }
}

/** A small seeded generator, so a failure can be repeated. */
export function random(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]! }
}
