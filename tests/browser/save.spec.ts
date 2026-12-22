/** Opening and saving files. Needs the original editor to invent the saves: see tests/README.md. */
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { createServer } from 'vite'
import { hasOriginal, makeSave } from '../save/saves'

/** The save engine, through Vite, because Node alone does not load its game data. */
async function engine(): Promise<typeof import('../../src/core')> {
  const vite = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } })
  try {
    return (await vite.ssrLoadModule('/src/core/index.ts')) as typeof import('../../src/core')
  } finally {
    await vite.close()
  }
}

const open = (page: Page, name: string, buffer: Buffer) => page.getByTestId('save-input').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })

test('files that are not saves get a plain message, and the page still works', async ({ page }) => {
  await page.goto('/')
  const files: [string, Buffer][] = [['empty.sl2', Buffer.alloc(0)], ['notes.txt', Buffer.from('hello')], ['noise.sl2', Buffer.alloc(200_000, 'BND4xyz')], ['zeros.dat', Buffer.alloc(0x12a00a0)]]
  for (const [name, data] of files) {
    await open(page, name, data)
    await expect(page.locator('#gatemsg'), name).toHaveText(/^[A-Z].{10,}/)
  }
  await expect(page.getByRole('button', { name: /sample/i })).toBeEnabled()
})

test.describe('with a save', () => {
  test.skip(!hasOriginal, 'needs NIGHTREIGN_ORIGINAL')

  test('edits one relic, and the backup is exactly the opened file', async ({ page }) => {
    const save = makeSave('made-up PC save', '--platform', 'pc')
    const input = Buffer.from(save.bytes)
    const requests: string[] = []
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    page.on('request', (r) => /^(data|blob):/.test(r.url()) || /\.(webp|woff2?|js|css)$/.test(new URL(r.url()).pathname) || requests.push(r.url()))
    await open(page, 'NR0000.sl2', input)
    await expect(page.getByTestId('character-choice').first()).toContainText('Tarnished', { timeout: 20_000 })
    await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
    await page.getByTestId('relic-cell').first().click()
    await page.getByTestId('effect-slot').first().click()
    await page.getByRole('combobox', { name: 'Search effects' }).fill('arcane')
    await page.getByTestId('effect-option').first().click()
    await expect(page.getByTestId('effect-slot').filter({ hasText: 'Arcane' })).not.toHaveCount(0)
    await page.locator('#bar').getByRole('button', { name: /^Save/ }).click()

    const downloads: { name: string; data: Buffer }[] = []
    page.on('download', async (d) => downloads.push({ name: d.suggestedFilename(), data: readFileSync(await d.path()) }))
    await page.getByTestId('download-save').click()
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(2)
    const edited = downloads.find((d) => d.name === 'NR0000.sl2')!
    const backup = downloads.find((d) => d.name !== 'NR0000.sl2')!
    expect(backup.name).toMatch(/original.*\.sl2$/)
    expect(backup.data.equals(input), 'the backup differs from the opened file').toBe(true)
    expect(edited.data.length).toBe(input.length)
    expect(edited.data.equals(input)).toBe(false)
    expect(requests).toEqual([])

    // The edited file opens again and shows the edit.
    await page.reload()
    await open(page, 'NR0000.sl2', edited.data)
    await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
    await page.locator('#tq').fill('arcane +3')
    await expect(page.getByTestId('relic-cell').first()).toBeVisible()
  })

  test('imports a loadout with two equal relics in one vessel, and saves it', async ({ page }) => {
    const { openSave, slotRefusal, VESSELS } = await engine()
    const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
    await page.goto('/')
    await open(page, 'NR0000.sl2', Buffer.from(bytes))
    await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
    await page.keyboard.press('p')
    const exported = page.waitForEvent('download')
    await page.locator('.presets .share').getByRole('button', { name: 'Export' }).click()
    const file = JSON.parse(readFileSync(await (await exported).path(), 'utf8'))

    // Two slots of one unlocked vessel that both take a relic it holds.
    const before = (await openSave(bytes)).read(0)
    const vessel = (id: number) => file.vessels.find((v: { vessel_id: number }) => v.vessel_id === id)
    const [id, from, to] = Object.entries(before.heroes[0]!.loadouts).flatMap(([v, l]) =>
      !before.vessels.includes(+v) ? [] : [0, 1, 2].flatMap((i) => [0, 1, 2].filter((k) => {
        const r = before.relics.find((x) => x.handle === l[i])
        return i !== k && r && !slotRefusal(VESSELS.get(+v)!.slots[k]!, k, r)
      }).map((k) => [+v, i, k] as const)))[0]! // prettier-ignore
    vessel(id).relics[to] = vessel(id).relics[from]
    file.presets = []

    await page.locator('.presets input[type=file]').setInputFiles({ name: 'twins.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
    await page.locator('dialog').getByRole('button', { name: 'Import' }).click()
    await expect(page.locator('#toast')).toContainText('Imported')
    await page.locator('#bar').getByRole('button', { name: /^Save/ }).click()
    const downloads: { name: string; path: string }[] = []
    page.on('download', async (d) => downloads.push({ name: d.suggestedFilename(), path: await d.path() }))
    await page.getByTestId('download-save').click()
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(2)

    const after = (await openSave(new Uint8Array(readFileSync(downloads.find((d) => d.name === 'NR0000.sl2')!.path)))).read(0)
    const [a, b] = [from, to].map((i) => after.relics.find((r) => r.handle === after.heroes[0]!.loadouts[id]![i])!)
    expect(a!.handle).not.toBe(b!.handle)
    expect({ ...a!, handle: 0, favorite: false }).toEqual({ ...b!, handle: 0, favorite: false })
  })

  test('opens a PS4 save', async ({ page }) => {
    await page.goto('/')
    await open(page, 'memory.dat', Buffer.from(makeSave('made-up PS4 save', '--platform', 'ps', '--seed', '2').bytes))
    await expect(page.getByTestId('character-choice').first()).toContainText('Tarnished', { timeout: 20_000 })
  })
})
