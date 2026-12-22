/**
 * Builds src/core/gamedata.json from the tables shipped with the original editor.
 *
 *   node scripts/generate-gamedata.mjs path/to/Elden-Ring-Nightreign-Save-Editor
 *
 * The tables are part of the MIT licensed Nightreign Relic Editor, Copyright (c) 2024 Ahmed.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const original = process.argv[2]
if (!original) throw new Error('Pass the folder of the original editor.')
const resources = join(original, 'src/Resources')
const read = (path) => readFileSync(join(resources, path), 'utf8').replace(/^\uFEFF/, '')

function table(name) {
  const [head, ...lines] = read(`Param/${name}.csv`).split(/\r?\n/).filter(Boolean)
  const columns = head.split(',')
  return lines.map((line) => {
    const cells = line.split(',')
    return (column) => {
      const at = columns.indexOf(column)
      if (at < 0) throw new Error(`${name} has no column ${column}`)
      return Number(cells[at])
    }
  })
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
function names(base) {
  const out = new Map()
  for (const suffix of ['', '_dlc01'])
    for (const [, id, text] of read(`Text/en_US/${base}${suffix}.fmg.xml`).matchAll(/<text id="(\d+)">([^<]*)<\/text>/g)) {
      const clean = text.replace(/&(\w+);/g, (all, e) => ENTITIES[e] ?? all).replace(/\s+/g, ' ').trim()
      if (clean && clean !== '%null%' && !out.has(+id)) out.set(+id, clean)
    }
  return out
}

const effectNames = names('AttachEffectName')
const relicNames = names('AntiqueName')
const goodsNames = names('GoodsName')
const HEROES = ['Wylder', 'Guardian', 'Ironeye', 'Duchess', 'Raider', 'Revenant', 'Recluse', 'Executor', 'Scholar', 'Undertaker']

const params = new Map(table('AttachEffectParam').map((row) => [row('ID'), row]))

/** Which effects can roll in each pool. A DLC weight of -1 means "use the base weight". */
const pools = new Map()
for (const row of table('AttachEffectTableParam')) {
  const dlc = row('chanceWeight_dlc')
  if (!(dlc > 0 || (dlc === -1 && row('chanceWeight') !== 0))) continue
  const id = row('ID')
  if (!pools.has(id)) pools.set(id, new Set())
  if (params.has(row('attachEffectId'))) pools.get(id).add(row('attachEffectId'))
}

const SLOTS = ['1', '2', '3', 'curse1', 'curse2', 'curse3'].map((s) => `attachEffectTableId_${s}`)
/** The ID ranges the original calls safe: relics that are rolled, not handed out with fixed effects. */
const rolled = (id) => (id >= 100 && id <= 299) || (id >= 1000000 && id <= 1009999) || (id >= 2000000 && id <= 2019999)
const relics = table('EquipParamAntique').map((row) => ({
  id: row('ID'),
  color: row('relicColor'),
  icon: row('iconId'),
  pools: SLOTS.map(row),
}))

/* Shared pools come first and fit in a bitmask; 100, 200 and 300 can hold the same effects and then share a number. */
const sameAs = (a, b) => a.size === b.size && [...a].every((x) => b.has(x))
const poolNumber = new Map([[-1, -1]])
const poolSets = []
const none = new Set()
function number(id, alwaysNew) {
  if (poolNumber.has(id)) return
  const set = pools.get(id) ?? none
  const known = alwaysNew ? -1 : poolSets.findIndex((s) => sameAs(s, set))
  poolNumber.set(id, known < 0 ? poolSets.push(set) - 1 : known)
}
for (const id of [...new Set(relics.filter((r) => rolled(r.id)).flatMap((r) => r.pools))].sort((a, b) => a - b)) if (id !== -1) number(id, id >= 2000000)
const shared = poolSets.length
if (shared !== 6 || [2000000, 2100000, 2200000, 3000000].some((id, i) => poolNumber.get(id) !== i + 2)) throw new Error('The shared pools are not the six that rules.ts expects.')
for (const r of relics) for (const id of r.pools) number(id, false)

const inPool = (id, effect) => !!pools.get(id)?.has(effect)
const needsCurse = (e) => inPool(2000000, e) && !inPool(2100000, e) && !inPool(2200000, e)
const effects = [...params].filter(([id]) => id !== 0).map(([id, row]) => [
  id,
  effectNames.get(row('attachTextId')) ?? `Unnamed effect ${id}`,
  row('compatibilityId'),
  row('overrideEffectId'),
  +needsCurse(id),
  HEROES.reduce((bits, hero, h) => bits | (row(`allow${hero}`) === 1 ? 1 << h : 0), 0),
  poolSets.slice(0, shared).reduce((bits, set, p) => bits | (set.has(id) ? 1 << p : 0), 0),
])

/* Names of effects that have a text but no row in the tables. Real saves hold some of these. */
const textIds = new Set([...params.values()].map((row) => row('attachTextId')))
const otherNames = [...effectNames].filter(([id]) => !params.has(id) && !textIds.has(id))

const signatures = new Map()
for (const r of relics.filter((r) => rolled(r.id))) {
  const deep = r.id >= 2000000
  const numbers = r.pools.map((id) => poolNumber.get(id))
  const key = `${deep}|${numbers}`
  if (!signatures.has(key)) signatures.set(key, [+deep, numbers, []])
  signatures.get(key)[2][r.color] ??= r.id
}
for (const [, , ids] of signatures.values()) if (ids.filter(Boolean).length !== 4) throw new Error('A relic pattern is missing a color.')

const vessels = table('AntiqueStandParam').map((row) => [
  row('ID'),
  goodsNames.get(row('goodsId')) ?? `Vessel ${row('ID')}`,
  row('heroType'),
  ['relicSlot1', 'relicSlot2', 'relicSlot3', 'deepRelicSlot1', 'deepRelicSlot2', 'deepRelicSlot3'].map(row),
  row('goodsId'),
])

const data = {
  effects,
  /** Every relic in the game: id, color, icon, name, pool numbers. */
  relics: relics.map((r) => [r.id, r.color, r.icon, relicNames.get(r.id) ?? `Unnamed relic ${r.id}`, r.pools.map((id) => poolNumber.get(id))]),
  /** The pools of relics with fixed effects, numbered from 6 on. */
  fixedPools: poolSets.slice(shared).map((s) => [...s]),
  signatures: [...signatures.values()],
  vessels,
  otherNames,
}
const lines = Object.entries(data).map(([key, rows]) => `${JSON.stringify(key)}: [\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]`)
writeFileSync(new URL('../src/core/gamedata.json', import.meta.url), `{\n${lines.join(',\n')}\n}\n`)
console.log(`${effects.length} effects, ${relics.length} relics, ${signatures.size} patterns, ${data.fixedPools.length} fixed pools, ${vessels.length} vessels`)
