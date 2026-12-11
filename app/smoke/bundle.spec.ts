import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, PAGES, test } from './deployment.ts'

// Vercel builds the site again, with its own environment variables, so CI's Bundle scan
// can't vouch for what a deployment ships. This test collects what it does ship: each
// page, inline scripts included, and every same-origin script and stylesheet the page
// loads. The Smoke workflow then scans the collection for credentials, with
// scripts/scan-bundle.sh (app/README.md#bundle-scan).
const SHIPPED = ['document', 'script', 'stylesheet']

test('the deployed pages, and every script and stylesheet they load, are collected for the credentials scan', async ({
  page,
  baseURL,
}, testInfo) => {
  // .github/workflows/smoke.yml scans this directory: change it there too.
  const bundle = path.join(testInfo.project.outputDir, 'deployed-bundle')
  await rm(bundle, { recursive: true, force: true })
  const origin = new URL(baseURL!).origin
  const files = new Map<string, Buffer>()
  let reading: Promise<void>[] = []
  page.on('response', (response) => {
    const url = new URL(response.url())
    const type = response.request().resourceType()
    if (url.origin !== origin || response.status() !== 200 || !SHIPPED.includes(type)) return
    reading.push(response.body().then((body) => void files.set(fileFor(url, type), body)))
  })

  for (const { path: pagePath } of PAGES) {
    await page.goto(pagePath)
    await page.waitForLoadState('networkidle')
    // Read each body before the next page replaces this one.
    await Promise.all(reading)
    reading = []

    // The page itself, and every script and stylesheet it names.
    const named = await page.evaluate(() =>
      [...document.querySelectorAll('script[src], link[rel="stylesheet"], link[rel="modulepreload"]')].map(
        (element) => new URL(element.getAttribute('src') ?? element.getAttribute('href')!, location.href).href,
      ),
    )
    const expected = [
      fileFor(new URL(page.url()), 'document'),
      ...named
        .map((href) => new URL(href))
        .filter((url) => url.origin === origin)
        .map((url) => url.pathname),
    ]
    expect(
      expected.filter((file) => !files.has(file)),
      `what ${pagePath} ships that wasn't collected`,
    ).toEqual([])
  }

  // Leaving out anything that contains the bypass secret keeps it out of the scan and
  // the scan's output.
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  const withSecret = [...files].filter(([, body]) => secret && body.includes(secret)).map(([file]) => file)
  for (const [file, body] of files) {
    if (withSecret.includes(file)) continue
    const target = path.join(bundle, file)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, body)
  }
  expect(withSecret, 'files the deployment served with the bypass secret in them, left out of the scan').toEqual([])
})

/** Where a collected response is saved: a page as `<path>.html`, the board as `index.html`, anything else at its own path. */
function fileFor(url: URL, type: string): string {
  if (type !== 'document') return url.pathname
  return `${url.pathname === '/' ? '/index' : url.pathname.replace(/\/$/, '')}.html`
}
