/** Things that must never end up in a public repository, and notices that must stay. */
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { licensesText } from '../../scripts/licenses.mjs'

const root = join(import.meta.dirname, '../..')
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp|tga|dds|tpf|svg|ico)$/i

describe('the repository', () => {
  it('holds no saves', () => {
    const bad = files.filter((f) => {
      const start = readFileSync(join(root, f)).subarray(0, 4)
      return /\.(sl2|co2|db2)(\.|$)|memory\.dat|\.sav$/i.test(f) || start.equals(Buffer.from('BND4')) || start.equals(Buffer.from([0x4b, 1, 0x34, 0x1b])) || statSync(join(root, f)).size > 5_000_000
    })
    expect(bad).toEqual([])
  })

  it('holds no Steam ID except the invented one', () => {
    const found = files.filter((f) => !PICTURE.test(f)).flatMap((f) => [...readFileSync(join(root, f), 'utf8').matchAll(/\b7656119\d{10}\b/g)].map((m) => m[0]))
    expect(found.filter((id) => !/^76561190{8}\d{2}$/.test(id))).toEqual([])
  })

  it('has pictures only where our own artwork lives', () => {
    // Game artwork must not be added. Every picture here is one of our own renders: see DESIGN.md.
    expect(files.filter((f) => PICTURE.test(f) && !/^public\/(art\/[\w-]+\.webp|[\w-]+\.(svg|ico|png))$/.test(f))).toEqual([])
  })

  it('ships current license notices', () => {
    const shipped = readFileSync(join(root, 'public/licenses.txt'), 'utf8')
    expect(shipped).toContain('Copyright (c) 2024 Ahmed')
    expect(shipped, 'run: npm run licenses').toBe(licensesText())
  })
})
