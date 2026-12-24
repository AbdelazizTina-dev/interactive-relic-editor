import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const option = (p: Page, text: string | RegExp) => p.getByTestId('effect-option').filter({ hasText: text }).first()
const slots = (p: Page) => p.getByTestId('effect-slot')
const settle = (p: Page) => p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity))

async function openSample(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  await expect(page.getByTestId('loadout-slot')).toHaveCount(6)
  await settle(page)
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('changing an effect by clicking, with undo and redo', async ({ page }) => {
  await openSample(page)
  await page.getByTestId('loadout-slot').first().click()
  const before = await slots(page).nth(0).textContent()
  await slots(page).nth(0).click()
  await page.getByRole('combobox', { name: 'Search effects' }).fill('arcane')
  await option(page, /^Arcane/).click()
  await expect(slots(page).nth(0)).toContainText('Arcane +3')
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  await expect(slots(page).nth(0)).toHaveText(before!)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(slots(page).nth(0)).toContainText('Arcane +3')
})

test('illegal combinations are allowed, with a clear warning', async ({ page }) => {
  await openSample(page)
  await page.getByTestId('loadout-slot').first().click()
  await expect(page.getByTestId('illegal-warning')).toHaveCount(0)
  for (const slot of [0, 1]) {
    await slots(page).nth(slot).click()
    await page.getByRole('combobox', { name: 'Search effects' }).fill('arcane')
    await option(page, /^Arcane/).click()
  }
  await expect(slots(page).nth(1)).toContainText('Arcane')
  await expect(page.getByTestId('illegal-warning')).toContainText('The game could not have made this relic')
  await expect(page.getByTestId('illegal-warning')).toContainText('twice')
})

test('dragging an effect with the mouse', async ({ page }) => {
  await openSample(page)
  await page.getByTestId('loadout-slot').first().click()
  await slots(page).nth(0).click()
  await page.getByRole('combobox', { name: 'Search effects' }).fill('stamina')
  await settle(page)
  const from = (await option(page, /stamina/i).boundingBox())!
  const name = (await option(page, /stamina/i).locator('.fxn').innerText()).split('\n')[0]!
  const to = (await slots(page).nth(2).boundingBox())!
  await page.mouse.move(from.x + 60, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 100, to.y + to.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect(slots(page).filter({ hasText: name })).not.toHaveCount(0)
})

test('dragging relics between loadout slots, and off the loadout', async ({ page }) => {
  await openSample(page)
  const slot = page.getByTestId('loadout-slot')
  const a = (await slot.nth(4).boundingBox())!
  const side = (await page.locator('#side').boundingBox())!
  await page.mouse.move(a.x + 40, a.y + 40)
  await page.mouse.down()
  await page.mouse.move(side.x + 200, side.y + 300, { steps: 12 })
  await page.mouse.up()
  await expect(slot.nth(4)).toHaveAccessibleName(/empty/)
  // A wrong color is refused and nothing changes.
  const first = await slot.nth(0).getAttribute('aria-label')
  const wrong = page.getByTestId('relic-cell').filter({ has: page.locator(':scope') }).and(page.locator('[aria-label*="Drizzly"]')).first()
  const w = (await wrong.boundingBox())!
  const s = (await slot.nth(0).boundingBox())!
  await page.mouse.move(w.x + 30, w.y + 30)
  await page.mouse.down()
  await page.mouse.move(s.x + 30, s.y + 30, { steps: 12 })
  await page.mouse.up()
  await expect(slot.nth(0)).toHaveAccessibleName(first!)
  await expect(page.getByRole('status')).not.toBeEmpty()
})

test('the whole edit by keyboard alone', async ({ page }) => {
  await page.goto('/')
  const press = (k: string) => page.keyboard.press(k)
  const tabTo = async (find: () => Promise<boolean>, what: string) => {
    for (let i = 0; i < 60; i++) {
      if (await find()) return
      await press('Tab')
    }
    throw new Error(`Tab never reached ${what}`)
  }
  const focused = (test: string) => page.evaluate((t) => {
    const at = document.activeElement
    return !!at && at !== document.body && new RegExp(t, 'i').test(at.getAttribute('aria-label') ?? at.textContent ?? '')
  }, test)
  await tabTo(() => focused('sample save'), 'the sample button')
  await press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nightfarer')
  await tabTo(() => focused('^\\s*Wylder'), 'Wylder')
  await press('Enter')
  await tabTo(() => focused('^Slot 1'), 'the first slot')
  await press('Enter')
  await tabTo(() => focused('^Effect 1'), 'the first effect')
  await press('Enter')
  await expect(page.getByRole('combobox', { name: 'Search effects' })).toBeFocused()
  await page.keyboard.type('arcane')
  await press('ArrowDown')
  await press('ArrowUp')
  await press('Enter')
  await expect(slots(page).nth(0)).toContainText('Arcane +3')
  // A lower tier can be reached without a mouse too.
  await page.getByRole('combobox', { name: 'Search effects' }).focus()
  await page.keyboard.type('arcane +1')
  await press('Enter')
  await expect(slots(page).filter({ hasText: 'Arcane +1' })).toHaveCount(1)
  await press('Escape')
  await press('Escape')
  await expect(slots(page)).toHaveCount(0)
})

test('editing by tapping on a phone @touch', async ({ page, isMobile }) => {
  test.skip(!isMobile)
  await openSample(page)
  await page.getByTestId('loadout-slot').first().tap()
  await slots(page).nth(0).tap()
  await page.getByRole('combobox', { name: 'Search effects' }).fill('arcane')
  await option(page, /^Arcane/).tap()
  await expect(slots(page).nth(0)).toContainText('Arcane +3')
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(wide, 'the page scrolls sideways').toBeLessThanOrEqual(0)
})

test('nothing is requested from the network while editing @touch', async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const own = new URL(page.url()).origin
  const outside: string[] = []
  const sent: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith(own) && !/^(data|blob):/.test(r.url())) outside.push(r.url())
    if (r.method() !== 'GET' || r.postData() || new URL(r.url()).search) sent.push(r.url())
  })
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  await page.getByTestId('loadout-slot').first().click()
  await slots(page).nth(0).click()
  await option(page, /./).click()
  await page.waitForTimeout(500)
  expect(outside).toEqual([])
  expect(sent).toEqual([])
  // All that is remembered is that the guide was seen.
  expect(await page.evaluate(() => [Object.keys(localStorage), sessionStorage.length, document.cookie])).toEqual([['relic-editor.guide'], 0, ''])
})

test('the back button goes back, and a reload does not break the page', async ({ page }) => {
  await openSample(page)
  await page.getByTestId('loadout-slot').first().click()
  await expect(slots(page).first()).toBeVisible()
  await page.goBack()
  await expect(slots(page)).toHaveCount(0)
  await expect(page.getByTestId('loadout-slot')).toHaveCount(6)
  await page.reload()
  await expect(page.getByTestId('save-input')).toBeAttached()
})

test('stays smooth with 800 relics', async ({ page }) => {
  await openSample(page)
  const total = Number((await page.locator('.count .n').innerText()).split('/')[1])
  expect(total).toBeGreaterThan(750)
  const time = (act: () => Promise<unknown>) => page.evaluate(() => performance.now()).then(async (t) => (await act(), (await page.evaluate(() => new Promise<number>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now())))))) - t))
  const search = await time(() => page.locator('#tq').fill('vigor'))
  const clear = await time(() => page.locator('#tq').fill(''))
  const open = await time(() => page.getByTestId('relic-cell').nth(5).click())
  const list = await time(() => slots(page).first().click())
  console.log({ search, clear, open, list })
  for (const t of [search, clear, open, list]) expect(t).toBeLessThan(1000)
  // Scrolling the relic list reaches every relic.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('.tray-grid').evaluate(async (g) => {
    for (let i = 0; i < 40; i++) {
      g.scrollTop = g.scrollHeight
      await new Promise((r) => setTimeout(r, 30))
    }
  })
  const left = Number(await page.locator('.count .n span').innerText())
  await expect(page.getByTestId('relic-cell')).toHaveCount(left)
})

test('no serious accessibility problems on any screen', async ({ page }) => {
  const check = async (where: string) => {
    await settle(page)
    const { violations } = await new AxeBuilder({ page }).analyze()
    const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect.soft(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 4).map((n) => n.target + ' ' + (n.any[0]?.message ?? '')).join(' | ')}`), where).toEqual([])
  }
  await page.goto('/')
  await check('first page')
  await page.getByRole('button', { name: /sample/i }).click()
  await check('characters')
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  await check('loadout')
  await page.keyboard.press('v')
  await check('without details')
  await page.keyboard.press('v')
  await page.getByTestId('loadout-slot').first().click()
  await check('relic')
  await slots(page).nth(0).click()
  await check('effects')
})

test('importing two equal presets from one file adds only one', async ({ page }) => {
  await openSample(page)
  await page.keyboard.press('p')
  const names = page.locator('.presets li b')
  const before = await names.count()
  const download = page.waitForEvent('download')
  await page.locator('.presets .share').getByRole('button', { name: 'Export' }).click()
  const file = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  // A new arrangement, under two names.
  const [vessel] = file.vessels.filter((v: { vessel_id: number }) => v.vessel_id === file.cur_vessel_id)
  const empty = { relic_id: 0, effect_1: 0, effect_2: 0, effect_3: 0, curse_1: 0, curse_2: 0, curse_3: 0 }
  const relics = vessel.relics.map((r: object, i: number) => (i ? empty : r))
  file.presets = ['Twin A', 'Twin B'].map((name) => ({ name, vessel_id: vessel.vessel_id, relics }))
  await page.locator('.presets input[type=file]').setInputFiles({ name: 'twins.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
  await page.locator('dialog').getByRole('button', { name: 'Import' }).click()
  await expect(page.locator('#toast')).toContainText('Skipped 1 preset')
  if (!(await names.count())) await page.keyboard.press('p')
  await expect(names).toHaveCount(before + 1)
})

test('the effect list keeps its warnings closed until asked', async ({ page }) => {
  await openSample(page)
  await page.getByTestId('loadout-slot').first().click()
  await slots(page).nth(0).click()
  await page.getByRole('combobox', { name: 'Search effects' }).fill('increased maximum hp')
  const row = option(page, /Increased Maximum HP/)
  const reason = row.locator('small')
  await expect(reason).toHaveClass('unseen')
  await row.locator('.tell').click()
  await expect(reason).not.toHaveClass('unseen')
  await expect(slots(page).nth(0)).not.toContainText('Increased Maximum HP')
})

test('the detailed view reads top to bottom and opens each line at its place', async ({ page, isMobile }) => {
  test.skip(isMobile)
  await page.goto('/')
  await page.getByRole('button', { name: /sample/i }).click()
  await page.locator('main').getByRole('button', { name: /Wylder/ }).click()
  const rows = page.locator('.rows .row')
  await expect(rows).toHaveCount(6)
  await expect(page.getByTestId('loadout-slot')).toHaveCount(6)
  const tops = await rows.evaluateAll((all) => all.map((r) => r.getBoundingClientRect().top))
  expect(tops).toEqual(tops.toSorted((a, b) => a - b))

  const second = rows.first().locator('.line').nth(1)
  const name = (await second.getAttribute('aria-label'))!.replace(', change', '')
  await second.click()
  await expect(page.locator('.socket.active')).toContainText(name)
  await expect(page.locator('#q')).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(rows).toHaveCount(6)

  // Hidden stays hidden, also for the next Nightfarer.
  await page.keyboard.press('v')
  await expect(rows).toHaveCount(0)
  await page.keyboard.press('e')
  await expect(page.getByTestId('loadout-slot')).toHaveCount(6)
  await expect(rows).toHaveCount(0)
})
