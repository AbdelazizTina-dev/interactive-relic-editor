import { expect, test, type Page } from '@playwright/test'

const link = async (page: Page, hero = /Wylder/) => {
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: hero }).click()
  await page.locator('[data-do=share]').click()
  return page.getByTestId('share-link').inputValue()
}

test('a build travels by link to someone without a save open @touch', async ({ page, context, browserName, baseURL }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const url = await link(page)
  expect(url.startsWith(new URL(baseURL!).origin + '/#build=')).toBe(true)
  const sent = await page.getByTestId('shared-relic').allInnerTexts()
  expect(sent.length).toBeGreaterThan(3)
  await page.getByTestId('copy-link').click()
  await expect(page.getByTestId('copy-link')).toHaveText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)

  // Someone else, on their first visit, so the guide could come up.
  const other = await context.newPage()
  other.on('pageerror', (e) => { throw e })
  await other.addInitScript(() => localStorage.removeItem('relic-editor.guide'))
  await other.goto(url)
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('Someone shared this build with you')
  expect(await other.getByTestId('shared-relic').allInnerTexts()).toEqual(sent)
  await other.reload()
  await expect(other.getByTestId('shared-relic')).toHaveCount(sent.length)
  await other.getByRole('button', { name: /sample/i }).click()
  const offer = other.getByRole('dialog', { name: 'A build shared with you' })
  expect(await offer.getByTestId('shared-relic').allInnerTexts()).toEqual(sent)
  // The sample owns every one of these relics.
  await expect(offer).toContainText('You own every one of these relics.')
  await offer.getByRole('button', { name: 'Build it' }).click()
  await expect(other.getByRole('dialog')).toHaveCount(0)
  await expect(other.getByTestId('loadout-slot')).toHaveCount(6)
  await other.waitForTimeout(1000)
  await expect(other.locator('.guide')).toHaveCount(0)
})

test('relics the player lacks are added, and undo takes them back', async ({ page }) => {
  const url = await link(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByTestId('loadout-slot').first().click()
  await page.getByTestId('effect-slot').first().click()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // The link still holds the relic as it was, and can be pasted beside an open save.
  await page.evaluate((text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text', `look at this: ${text}).`)
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }))
  }, url)
  await page.getByRole('button', { name: 'Add 1 relic and build' }).click()
  await expect(page.locator('#toast')).toContainText('Built with 1 new relic.')
  await expect(page.locator('#bar')).toContainText('Save 3 changes')
  await page.locator('[data-do=undo]').click()
  await expect(page.locator('#bar')).toContainText('Save 1 change')
})

test('a link opened beside an open save is offered at once and leaves the address', async ({ page }) => {
  const url = await link(page, /Raider/)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.evaluate((u) => void (location.href = u), url)
  await expect(page.getByRole('dialog', { name: 'A build shared with you' })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#raider')
})

test('a link that was cut short says so', async ({ page }) => {
  const url = await link(page)
  const other = await page.context().newPage()
  await other.goto(url.slice(0, -5))
  await expect(other.getByRole('alert').first()).toContainText('This build link is incomplete')
  await expect(other.getByTestId('save-input')).toBeEnabled()
})

test('a build can be left behind', async ({ page }) => {
  const url = await link(page)
  const other = await page.context().newPage()
  await other.goto(url)
  await other.getByRole('button', { name: /just open the editor/ }).click()
  await expect(other.getByTestId('shared-relic')).toHaveCount(0)
  expect(new URL(other.url()).hash).toBe('')
  await other.getByRole('button', { name: /sample/i }).click()
  await expect(other.getByRole('dialog')).toHaveCount(0)
})
