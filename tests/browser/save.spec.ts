/** Opening and saving files. Needs the original editor to invent the saves: see tests/README.md. */
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { hasOriginal, makeSave } from '../save/saves'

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

  test('opens a PS4 save', async ({ page }) => {
    await page.goto('/')
    await open(page, 'memory.dat', Buffer.from(makeSave('made-up PS4 save', '--platform', 'ps', '--seed', '2').bytes))
    await expect(page.getByTestId('character-choice').first()).toContainText('Tarnished', { timeout: 20_000 })
  })
})
