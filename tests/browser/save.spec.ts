/** Opening and saving files. Needs the original editor to invent the saves: see tests/README.md. */
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { createServer } from 'vite'
import { decrypt, replaceSection } from '../save/container'
import { hasOriginal, makeSave } from '../save/saves'

/** The save engine, through Vite, because Node alone does not load its game data. */
const engine = () => load<typeof import('../../src/core')>('/src/core/index.ts')
async function load<T>(path: string): Promise<T> {
  const vite = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } })
  try {
    return (await vite.ssrLoadModule(path)) as T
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

/** A test cannot press the buttons of the browser's own save window, so by default the page has none and downloads instead. */
test.beforeEach(({ page }) => page.addInitScript(() => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker))

test.describe('with a save', () => {
  test.skip(!hasOriginal, 'needs NIGHTREIGN_ORIGINAL')

  test('a dismissed save window is not a save, and it can be opened again', async ({ page }) => {
    const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
    await page.addInitScript(() => {
      const w = window as unknown as { answers: string[]; written: [string, number][]; showSaveFilePicker: unknown }
      w.answers = ['dismiss', 'dismiss', 'save']
      w.written = []
      w.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => {
        if (w.answers.shift() === 'dismiss') throw new DOMException('dismissed', 'AbortError')
        return { createWritable: async () => ({ write: async (b: Uint8Array) => void w.written.push([suggestedName, b.length]), close: async () => {} }) }
      }
    })
    let downloads = 0
    page.on('download', () => downloads++)
    await page.goto('/')
    await open(page, 'NR0000.sl2', Buffer.from(bytes))
    await page.locator('.money input').first().fill('777777')
    await page.keyboard.press('Enter')
    await page.locator('#bar').getByRole('button', { name: /^Save/ }).click()
    await page.getByTestId('download-save').click()
    const heading = (name: string) => page.getByRole('heading', { name, exact: true })
    await expect(heading('Not saved yet')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('save-plain'), 'a way out where no window opens at all').toBeVisible()
    await page.getByTestId('save-again').click()
    await expect(heading('Not saved yet')).toBeVisible()
    const warns = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))
    expect(await warns(), 'leaving now would lose the changes').toBe(true)
    await page.getByTestId('save-again').click()
    await expect(heading('Saved')).toBeVisible()
    expect(await warns()).toBe(false)
    expect(await page.evaluate(() => (window as unknown as { written: unknown }).written)).toEqual([['NR0000.sl2', bytes.length]])
    expect(downloads).toBe(0)
    // Dismissing a second copy does not undo the first.
    await page.evaluate(() => (window as unknown as { answers: string[] }).answers.push('dismiss'))
    await page.getByTestId('save-again').click()
    await expect(heading('Saved')).toBeVisible()
  })

  test('a late or failed save window never leads to the wrong file or message', async ({ page }) => {
    test.setTimeout(60_000)
    const { openSave } = await engine()
    const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
    await page.addInitScript(() => {
      const w = window as unknown as { asked: { fail: () => void; save: () => void }[]; written: Blob[]; showSaveFilePicker: unknown }
      w.asked = []
      w.written = []
      w.showSaveFilePicker = () =>
        new Promise((yes) => {
          const writable = { write: async (b: Uint8Array) => void w.written.push(new Blob([b as BlobPart])), close: async () => {} }
          w.asked.push({ fail: () => yes({ createWritable: () => Promise.reject(new DOMException('locked', 'NoModificationAllowedError')) }), save: () => yes({ createWritable: async () => writable }) })
        })
    })
    const answer = (n: number, how: 'fail' | 'save') => page.waitForFunction(([n, how]) => { const a = (window as unknown as { asked: Record<string, () => void>[] }).asked[n]; a?.[how]!(); return !!a }, [n, how] as const, { timeout: 30_000 }) // prettier-ignore
    const heading = (name: string | RegExp) => page.getByRole('heading', { name })
    const warns = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))
    const edit = async (murk: string) => {
      await page.locator('.money input').first().fill(murk)
      await page.keyboard.press('Enter')
      await page.locator('#bar').getByRole('button', { name: /^Save/ }).click()
    }
    await page.goto('/')
    await open(page, 'NR0000.sl2', Buffer.from(bytes))
    await edit('777777')
    await page.getByTestId('download-save').click()
    await answer(0, 'fail')
    await expect(page.getByRole('alert')).toContainText('could not be written')

    // Another Steam ID after a failure has to reach the file.
    await page.getByText('Move this save to another Steam account').click()
    await page.getByLabel('Steam ID').fill('76561190000000002')
    await page.getByTestId('download-save').click()
    await answer(1, 'save')
    await expect(heading('Saved')).toBeVisible({ timeout: 30_000 })
    const written = await page.evaluate(async () => {
      const read = new FileReader()
      read.readAsDataURL((window as unknown as { written: Blob[] }).written.at(-1)!)
      await new Promise((done) => (read.onload = done))
      return (read.result as string).split(',')[1]!
    })
    expect((await openSave(new Uint8Array(Buffer.from(written, 'base64')))).steamId).toBe('76561190000000002')
    await page.keyboard.press('Escape')

    // A window that fails after the plain download was chosen.
    await edit('888888')
    await page.getByTestId('download-save').click()
    await page.getByTestId('save-plain').click({ timeout: 30_000 })
    await answer(2, 'fail')
    await expect(heading('Did the file arrive?')).toBeVisible()
    await expect(page.locator('dialog').getByRole('alert')).toHaveCount(0)
    expect(await warns()).toBe(true)

    // A window that answers when another save is open already.
    await page.getByTestId('save-again').click()
    await expect(heading('Choose where to save it')).toBeVisible()
    await page.keyboard.press('Escape')
    page.on('dialog', (d) => void d.accept())
    await page.getByRole('button', { name: 'Close save' }).click()
    await open(page, 'NR0000.sl2', Buffer.from(bytes))
    await expect(page.locator('.money input').first()).not.toHaveValue('888888')
    await answer(3, 'save')
    await page.waitForFunction(() => (window as unknown as { written: Blob[] }).written.length === 2)
    expect(await warns()).toBe(false)
  })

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
    await expect(page.getByRole('heading', { name: 'Did the file arrive?' })).toBeVisible({ timeout: 30_000 })
    await page.getByTestId('download-backup').click()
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

  test('a save window that never answers leaves another way to the file', async ({ page }) => {
    const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
    await page.addInitScript(() => Object.assign(window, { showSaveFilePicker: () => new Promise(() => {}) }))
    await page.goto('/')
    await open(page, 'NR0000.sl2', Buffer.from(bytes))
    await page.locator('.money input').first().fill('777777')
    await page.keyboard.press('Enter')
    await page.locator('#bar').getByRole('button', { name: /^Save/ }).click()
    await page.getByTestId('download-save').click()
    const file = page.waitForEvent('download')
    await page.getByTestId('save-plain').click({ timeout: 30_000 })
    expect((await file).suggestedFilename()).toBe('NR0000.sl2')
    await expect(page.getByRole('heading', { name: 'Did the file arrive?' })).toBeVisible()
  })

  test('relics that the game does not find are pointed out, and repaired without an edit', async ({ page }) => {
    const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
    const section = decrypt(bytes)[0]!
    const { parse } = await load<typeof import('../../src/core/layout')>('/src/core/layout.ts')
    const { entriesEnd, entries } = parse(section)
    const last = entries.findLastIndex((e) => e.handle >>> 28 === 0xc)
    section.writeUInt32LE(384 + last - 1, entriesEnd + 102)
    const broken = Buffer.from(replaceSection(bytes, 0, section))
    await page.goto('/')
    await open(page, 'NR0000.co2', broken)
    await expect(page.locator('#toast')).toContainText('1 relic in this save does nothing')
    await page.locator('#bar').getByRole('button', { name: /^Save/ }).click()
    await expect(page.getByTestId('lost')).toContainText('1 relic in this save was added')
    const file = page.waitForEvent('download')
    await page.getByTestId('download-save').click()
    const fixed = await (await engine()).openSave(readFileSync(await (await file).path()))
    expect(fixed.characters[0]!.unseen).toBe(0)
  })

  for (const [own, other, label] of [['sl2', 'co2', 'Seamless Co-op'], ['co2', 'sl2', 'The game']] as const)
    test(`a .${own} can be saved as a .${other}, and keeps its own kind otherwise`, async ({ page }) => {
      const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
      const input = Buffer.from(bytes)
      await page.addInitScript(() => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker)
      await page.goto('/')
      await open(page, `NR0000.${own}`, input)
      const save = async () => {
        const file = page.waitForEvent('download')
        await page.getByTestId('download-save').click()
        const d = await file
        return { name: d.suggestedFilename(), data: readFileSync(await d.path()) }
      }
      const bar = page.locator('#bar').getByRole('button', { name: /^Save/ })
      await bar.click()
      await expect(page.getByTestId('download-save')).toBeDisabled()
      await expect(page.getByTestId('replaces')).toHaveCount(0)
      // Without edits it is the same file under the other name.
      await page.getByLabel(label).check()
      await expect(page.getByTestId('replaces')).toContainText(`NR0000.${other}`)
      const copy = await save()
      expect(copy.name).toBe(`NR0000.${other}`)
      expect(copy.data.equals(input)).toBe(true)
      await expect(page.getByTestId('replaces')).toBeVisible()
      // The pointer is on this button, and its text once turned white on white there.
      await page.getByTestId('arrived').hover()
      await expect(page.getByTestId('arrived')).toHaveCSS('color', 'rgb(18, 26, 54)')
      const backup = page.waitForEvent('download')
      await page.getByTestId('download-backup').click()
      expect((await backup).suggestedFilename()).toMatch(new RegExp(`original.*\\.${own}$`))
      await page.keyboard.press('Escape')
      // The choice is not remembered, so the next save cannot end up as the wrong kind.
      await page.locator('.money input').first().fill('777777')
      await page.keyboard.press('Enter')
      await bar.click()
      expect((await save()).name).toBe(`NR0000.${own}`)
      await expect(page.getByTestId('replaces')).toHaveCount(0)
    })

  test('a Daybreak save is refused with the reason', async ({ page }) => {
    const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
    await page.goto('/')
    await open(page, 'NR0000.db2', Buffer.from(bytes))
    await expect(page.locator('#gatemsg')).toContainText('Daybreak')
  })

  for (const [opened, handed] of [
    ['NR0000 (1).sl2', 'NR0000.sl2'],
    ['NR0000 - Copy.CO2', 'NR0000.co2'],
    ['NR0000-original-2026-12-23.sl2', 'NR0000.sl2'],
    ['memory (2).dat', 'memory.dat'],
  ] as const)
    test(`${opened} is handed back as ${handed}`, async () => {
      expect((await import('../../src/ui/names')).gameName(opened)).toBe(handed)
    })

  test('unsaved work survives a closed tab, a closed save and a lost file', async ({ page, context }) => {
    test.setTimeout(90_000)
    const { bytes } = makeSave('made-up PC save', '--platform', 'pc')
    await page.goto('/')
    await open(page, 'NR0000 (1).sl2', Buffer.from(bytes))
    const murk = (p: Page) => p.locator('.money input').first()
    const opened = await murk(page).inputValue()
    await murk(page).fill('777777')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1500)
    await page.close({ runBeforeUnload: false })

    const next = await context.newPage()
    await next.addInitScript(() => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker)
    await next.goto('/')
    await expect(next.locator('.kept')).toContainText(/1 changeNot saved to a file yet, NR0000 \(1\)\.sl2/)
    await next.getByTestId('continue').click()
    await expect(murk(next)).toHaveValue('777777', { timeout: 20_000 })
    await next.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(murk(next)).toHaveValue(opened)
    await next.getByRole('button', { name: 'Redo', exact: true }).click()
    await next.locator('#bar').getByRole('button', { name: /^Save/ }).click()
    const file = next.waitForEvent('download')
    await next.getByTestId('download-save').click()
    // The game reads no "NR0000 (1).sl2".
    expect((await file).suggestedFilename()).toBe('NR0000.sl2')
    await expect(next.getByRole('dialog')).toContainText('kept in this browser')
    await next.getByTestId('arrived').click({ timeout: 30_000 })
    await next.waitForTimeout(1500)
    await next.reload()
    await expect(next.locator('.kept')).toContainText('Saved to a file')
    await next.getByTestId('continue').click()
    await expect(murk(next)).toHaveValue('777777', { timeout: 20_000 })
    // Closing the save at once after an edit keeps it as well. Only "Throw away" deletes.
    await murk(next).fill('5')
    await next.keyboard.press('Enter')
    await next.getByRole('button', { name: 'Close save' }).click()
    await expect(next.locator('.kept')).toContainText('Not saved to a file yet')
    await next.getByTestId('continue').click()
    await expect(murk(next)).toHaveValue('5', { timeout: 20_000 })
    await next.getByRole('button', { name: 'Close save' }).click()
    // However many are unfinished, none is dropped.
    for (const n of [11, 12, 13, 14, 15]) {
      await open(next, 'NR0000.sl2', Buffer.from(bytes))
      await murk(next).fill(String(n))
      await next.keyboard.press('Enter')
      await next.getByRole('button', { name: 'Close save' }).click()
      await expect(next.locator('.kept')).toBeVisible()
    }
    await expect(next.getByTestId('continue')).toHaveCount(6)
    next.on('dialog', (d) => void d.accept())
    for (let n = 6; n; n--) {
      await next.getByRole('button', { name: 'Throw away' }).first().click()
      await expect(next.getByTestId('continue')).toHaveCount(n - 1)
    }
    await expect(next.locator('.kept')).toHaveCount(0)
    await next.reload()
    await expect(next.getByTestId('save-input')).toBeEnabled()
    await next.waitForTimeout(500)
    await expect(next.locator('.kept')).toHaveCount(0)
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
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(1)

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
