// Collects every license that has to travel with the built site into public/licenses.txt.
// Run it after adding or updating a dependency: npm run licenses
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n').trim()

const ELSEWHERE = new Set([
  // Has no license file of its own; licenses/tesseract-english-data.txt covers it.
  '@tesseract.js-data/eng',
  // tesseract.js needs these in Node only. They are not part of the site.
  'node-fetch', 'whatwg-url', 'tr46', 'webidl-conversions', 'opencollective-postinstall',
])

export function licensesText() {
  const parts = readdirSync(join(root, 'licenses')).sort().map((f) => [
    f === 'nightreign-relic-editor.txt' ? 'Nightreign Relic Editor (save format, relic rules, game data)\nhttps://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor' : f,
    read('licenses', f),
  ])
  const lock = JSON.parse(read('package-lock.json'))
  for (const [path, info] of Object.entries(lock.packages)) {
    if (!path || info.dev || info.optional) continue
    if (ELSEWHERE.has(path.replace(/^.*node_modules\//, ''))) continue
    const file = existsSync(join(root, path)) && readdirSync(join(root, path)).find((f) => /^licen[cs]e/i.test(f))
    if (!file) throw new Error(`No license file found in ${path}`)
    parts.push([path.replace(/^.*node_modules\//, ''), read(path, file)])
  }
  return parts.map(([name, text]) => `${name}\n${'-'.repeat(60)}\n${text}\n`).join('\n\n')
}

if (process.argv[1] === import.meta.filename) writeFileSync(join(root, 'public/licenses.txt'), licensesText())
