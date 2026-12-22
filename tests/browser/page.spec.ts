import { expect, test } from '@playwright/test'

test('the page loads under the real security policy, without errors @touch', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('/favicon.ico') && problems.push(`${r.status()} ${r.url()}`))
  await page.goto('/')
  await expect(page.locator('#root')).not.toBeEmpty()
  expect(problems).toEqual([])
})

test('the browser itself refuses to send anything out', async ({ page }) => {
  await page.goto('/')
  const sent = await page.evaluate(() =>
    Promise.all([
      fetch('/index.html').then(() => 'sent', () => 'blocked'),
      fetch('https://example.com', { method: 'POST', body: 'x' }).then(() => 'sent', () => 'blocked'),
    ]),
  )
  expect(sent).toEqual(['blocked', 'blocked'])
})

test('license notices are served', async ({ request }) => {
  const text = await (await request.get('/licenses.txt')).text()
  expect(text).toContain('Copyright (c) 2024 Ahmed')
  expect(text).toContain('SIL OPEN FONT LICENSE')
})
