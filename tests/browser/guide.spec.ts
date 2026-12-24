import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

const guide = (page: Page) => page.locator('.guide')
const start = async (page: Page) => {
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
}
/** A plain picture without text, handed over the way the browser does it. */
const hand = (page: Page, kind: 'paste' | 'drop') =>
  page.evaluate(async (kind) => {
    const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 })
    c.getContext('2d')!.fillRect(0, 0, 400, 300)
    const data = new DataTransfer()
    data.items.add(new File([await new Promise<Blob>((r) => c.toBlob((b) => r(b!)))], 'build.png', { type: 'image/png' }))
    const init = { bubbles: true, cancelable: true }
    const e = kind === 'paste' ? new ClipboardEvent('paste', { ...init, clipboardData: data }) : new DragEvent('drop', { ...init, dataTransfer: data })
    document.querySelector('main')!.dispatchEvent(e)
    return e.defaultPrevented
  }, kind)

test('the guide shows the screenshot feature once and changes nothing @touch', async ({ page }) => {
  page.on('pageerror', (e) => { throw e })
  await start(page)
  for (const [n, title] of ['Seen a build you like?', 'Drop in the picture', 'Check the orange lines', 'Choose who it is for'].entries()) {
    await expect(guide(page).getByRole('heading')).toHaveText(title)
    await expect(guide(page)).toContainText(`${n + 1} of 4`)
    // What it points at is lit, and its own buttons are within reach.
    await page.waitForTimeout(400)
    const at = page.locator(['[data-do=shot]', '.shot .drop', '.shot .doubt', '.shot .who-for'][n]!).first()
    const [ring, target] = [(await page.locator('.ring').boundingBox())!, (await at.boundingBox())!]
    expect(ring.y).toBeLessThanOrEqual(target.y + 1)
    expect(ring.y + ring.height).toBeGreaterThanOrEqual(target.y + target.height - 1)
    await expect(guide(page).locator('.go')).toBeInViewport({ ratio: 1 })
    expect((await new AxeBuilder({ page }).include('.guide').analyze()).violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([])
    await guide(page).locator('.go').click()
  }
  // It ends in the empty window, ready for a picture, without the example.
  await expect(guide(page)).toHaveCount(0)
  await expect(page.locator('.shot .drop')).toBeVisible()
  await expect(page.getByTestId('shot-relic')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-do=undo]')).toBeDisabled()
  await start(page)
  await page.waitForTimeout(1500)
  await expect(guide(page)).toHaveCount(0)
  // It comes back when asked for.
  await page.locator('[data-do=shot]').click()
  await page.getByRole('button', { name: 'Show me an example' }).click()
  await expect(guide(page)).toContainText('2 of 4')
})

for (const way of ['Skip', 'Escape'] as const)
  test(`${way} ends the guide for good`, async ({ page }) => {
    await start(page)
    await guide(page).locator('.go').click()
    await guide(page).locator('.go').click()
    await expect(page.getByTestId('shot-relic')).toHaveCount(3)
    if (way === 'Skip') await guide(page).getByRole('button', { name: 'Skip' }).click()
    else await page.keyboard.press('Escape')
    await expect(page.locator('dialog')).toHaveCount(0)
    await start(page)
    await page.waitForTimeout(1500)
    await expect(guide(page)).toHaveCount(0)
  })

test('a picture handed over before a save is open waits for it', async ({ page }) => {
  await page.goto('/')
  expect(await hand(page, 'paste')).toBe(true)
  expect(await hand(page, 'drop')).toBe(true)
  await expect(page.locator('.promise')).toContainText('2 screenshots ready')
  await page.getByRole('button', { name: /sample/i }).click()
  await expect(page.locator('.shot .problem')).toContainText('No relic effects were found', { timeout: 60_000 })
  await expect(guide(page)).toHaveCount(0)
})

test('the guide gives way to a real picture', async ({ page }) => {
  await start(page)
  for (let i = 0; i < 2; i++) await guide(page).locator('.go').click()
  await expect(page.getByTestId('shot-relic')).toHaveCount(3)
  expect(await hand(page, 'drop')).toBe(true)
  await expect(guide(page)).toHaveCount(0)
  await expect(page.locator('.shot .problem')).toContainText('No relic effects were found', { timeout: 60_000 })
  await expect(page.getByTestId('shot-relic')).toHaveCount(0)
})
