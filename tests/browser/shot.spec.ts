import { expect, test, type Page } from '@playwright/test'

/** Draws a page of relics the way the game lays it out, on a restless background. No picture of the game is kept here. */
const draw = (page: Page, title: string, relics: { color: string; lines: string[]; curses?: Record<number, string> }[], from: number) =>
  page.evaluate(
    async ({ title, relics, from }) => {
      await document.fonts.load('20px "EB Garamond"')
      const c = document.createElement('canvas')
      c.width = 1920
      c.height = 1000
      const g = c.getContext('2d')!
      const sky = g.createLinearGradient(0, 0, 1920, 1000)
      ;['#1b1a35', '#2c2c55', '#14131f', '#33304d'].forEach((x, i) => sky.addColorStop(i / 3, x))
      g.fillStyle = sky
      g.fillRect(0, 0, 1920, 1000)
      for (let i = 0; i < 60; i++) {
        g.fillStyle = `rgba(${60 + (i % 5) * 14},50,${70 + (i % 7) * 10},.18)`
        g.beginPath()
        g.ellipse((i * 397) % 1920, (i * 211) % 1000, 90 + (i % 9) * 20, 40, i, 0, 7)
        g.fill()
      }
      const say = (t: string, x: number, y: number, size: number, color = '#d9d9e6') => {
        g.font = `${size}px "EB Garamond"`
        g.fillStyle = color
        g.fillText(t, x, y)
      }
      say(title, 665, 275, 22)
      relics.forEach((r, i) => {
        const y = 355 + i * 213
        say(`Slot ${from + i}`, 825, y - 30, 21)
        const glow = g.createRadialGradient(745, y + 48, 5, 745, y + 48, 40)
        glow.addColorStop(0, r.color)
        glow.addColorStop(1, '#101018')
        g.fillStyle = glow
        g.fillRect(690, y - 15, 118, 130)
        r.lines.forEach((t, k) => {
          say(t, 866, y + 7 + k * 59.7, 20)
          if (r.curses?.[k]) say(r.curses[k], 884, y + 35 + k * 59.7, 20, '#8fb4e6')
        })
      })
      return c.toDataURL('image/png').split(',')[1]!
    },
    { title, relics, from },
  )

const file = (name: string, data: string) => ({ name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })
const pages = async (page: Page) => [
  file('upper.png', await draw(page, 'Relics', [
    { color: '#e8402c', lines: ['Vigor +3', 'Improved Initial Standard Attack', 'Strength +2'] },
    { color: '#3cc46a', lines: ['Improved Initial Standard Attack', 'Dexterity +1', '-'] },
    { color: '#f0c23c', lines: ['Ultimate Art Auto Charge +2', '-', '-'] },
  ], 1)),
  file('lower.png', await draw(page, 'Depths Relics', [
    { color: '#4c8cf0', lines: ['Improved Damage Negation at Low HP', '-', '-'] },
    { color: '#e8402c', lines: ['Improved Sleep Resistance +1', '-', '-'] },
    { color: '#f0c23c', lines: ['Defeating enemies fills more of the Art gauge +1', 'Improved Initial Standard Attack', '-'], curses: { 0: 'Taking Damage Causes Madness Buildup' } },
  ], 4)),
]
const read = (page: Page) => page.getByTestId('shot-relic').evaluateAll((all) => all.map((r) => [...r.querySelectorAll('input')].map((i) => i.value).filter(Boolean)))

test('a build is copied from two pictures, in any order', async ({ page, baseURL }) => {
  test.setTimeout(90_000)
  const outside: string[] = []
  page.on('request', (r) => !/^(data|blob):/.test(r.url()) && !r.url().startsWith(new URL(baseURL!).origin) && outside.push(r.url()))
  page.on('pageerror', (e) => { throw e })
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  const [upper, lower] = await pages(page)
  await page.locator('[data-do=shot]').click()
  await page.getByTestId('shot-input').setInputFiles([lower!, upper!])
  await expect(page.getByTestId('shot-relic')).toHaveCount(6, { timeout: 60_000 })
  await expect(page.locator('.shot .drop')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
  expect(await read(page)).toEqual([
    ['Vigor +3', 'Improved Initial Standard Attack', 'Strength +2'],
    ['Improved Initial Standard Attack', 'Dexterity +1'],
    ['Ultimate Art Auto Charge +2'],
    ['Improved Damage Negation at Low HP'],
    ['Improved Sleep Resistance +1'],
    ['Defeating enemies fills more of the Art gauge +1', 'Taking Damage Causes Madness Buildup', 'Improved Initial Standard Attack'],
  ])

  // Nothing is offered before the player says who it is for.
  await expect(page.getByRole('button', { name: /^Use my relics|and build$/ })).toHaveCount(0)
  await page.getByRole('radio', { name: 'Wylder' }).check({ force: true })
  await expect(page.locator('.offers')).toContainText(/Replaces the \d relics? now in/)
  await page.getByRole('radio', { name: 'Raider' }).check({ force: true })
  await page.getByLabel('Slot 3, effect 1').fill('Mind +3')
  await page.getByRole('button', { name: /^Add \d relics? and build$/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('loadout-slot')).toHaveCount(6)
  await page.getByTestId('loadout-slot').nth(5).click()
  await expect(page.getByTestId('effect-slot').first()).toContainText('Art gauge +1')
  await page.getByTestId('loadout-slot').nth(2).click()
  await expect(page.getByTestId('effect-slot').first()).toContainText('Mind +3')
  expect(outside).toEqual([])
})

test('a picture without relics is refused', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  const blank = file('blank.png', await draw(page, 'Settings', [], 1))
  await page.locator('[data-do=shot]').click()
  await page.getByTestId('shot-input').setInputFiles([blank])
  await expect(page.locator('.shot [role=alert]')).toContainText('No relic effects were found', { timeout: 45_000 })
  await expect(page.getByTestId('shot-relic')).toHaveCount(0)
})

test('says why when a picture cannot be opened', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  await page.locator('[data-do=shot]').click()
  await page.getByTestId('shot-input').setInputFiles([{ name: 'game.jxr', mimeType: 'image/jxr', buffer: Buffer.from('not a picture') }])
  await expect(page.locator('.shot').getByRole('alert')).toContainText('Save it as PNG or JPEG')
})

test('says so at once when the viewer does not allow the text reader', async ({ page }) => {
  await page.addInitScript(() => {
    WebAssembly.Module = class { constructor() { throw new WebAssembly.CompileError('blocked') } } as never
  })
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  await page.locator('[data-do=shot]').click()
  await page.getByTestId('shot-input').setInputFiles([{ name: 'game.png', mimeType: 'image/png', buffer: Buffer.from('any') }])
  await expect(page.locator('.shot').getByRole('alert')).toContainText('Open it in a browser')
})
