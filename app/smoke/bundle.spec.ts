import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Response } from '@playwright/test'
import { accessPassphrase, bypassSecret, expect, originOf, PAGES, test } from './deployment.ts'

// Vercel builds the site again, with its own environment variables, so CI's Bundle scan
// can't vouch for what a deployment ships. This test collects what it does ship: each
// page, inline scripts included, and every same-origin script and stylesheet the page
// loads. The Smoke workflow then scans the collection for credentials, with
// scripts/scan-bundle.sh (app/README.md#bundle-scan).
const SHIPPED_TYPES = ['document', 'script', 'stylesheet']

test('the deployed pages, and every script and stylesheet they load, are collected for the credentials scan', async ({
  page,
  baseURL,
}, testInfo) => {
  // .github/workflows/smoke.yml scans this directory: change it there too. It's saved to
  // as the pages load, so if this test fails partway, what it collected is still scanned.
  const bundle = path.join(testInfo.project.outputDir, 'deployed-bundle')
  await rm(bundle, { recursive: true, force: true })
  await mkdir(bundle, { recursive: true })
  const origin = originOf(baseURL)
  const secrets = [
    { value: bypassSecret(), label: '<the bypass secret>' },
    { value: accessPassphrase(), label: '<the access passphrase>' },
  ].filter((entry): entry is { value: string; label: string } => Boolean(entry.value))
  const collected = new Set<string>()
  const withSecret: string[] = []

  async function save(response: Response) {
    const url = new URL(response.url())
    const body = await response.body()
    collected.add(url.pathname)
    // Leaving out anything with a deployment secret in it, in its body or its path, keeps
    // the secret out of the scan and the scan's output.
    for (const { value, label } of secrets) {
      if (body.includes(value) || url.pathname.includes(value)) {
        withSecret.push(url.pathname.replaceAll(value, label))
        return
      }
    }
    const target = path.join(bundle, fileFor(url, response.request().resourceType()))
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, body)
  }

  let saving: Promise<void>[] = []
  page.on('response', (response) => {
    const status = response.status()
    const isRedirect = status >= 300 && status < 400
    // A redirect has no body: the browser follows it, and what it leads to is saved instead.
    if (new URL(response.url()).origin !== origin || isRedirect) return
    if (!SHIPPED_TYPES.includes(response.request().resourceType())) return
    saving.push(save(response))
  })

  for (const { path: pagePath } of PAGES) {
    await page.goto(pagePath)
    await page.waitForLoadState('networkidle')
    // Save each body before the next page replaces this one.
    await Promise.all(saving)
    saving = []

    // The page itself, and every script and stylesheet it names. A soft check, so the
    // rest of the pages are still collected.
    const named = await page.evaluate(() =>
      [...document.querySelectorAll('script[src], link[rel="stylesheet"], link[rel="modulepreload"]')].map(
        (element) => new URL(element.getAttribute('src') ?? element.getAttribute('href')!, location.href).href,
      ),
    )
    const shipped = [page.url(), ...named].map((href) => new URL(href)).filter((url) => url.origin === origin)
    expect
      .soft(
        shipped.map((url) => url.pathname).filter((pathname) => !collected.has(pathname)),
        `what ${pagePath} ships that wasn't collected`,
      )
      .toEqual([])
  }

  expect(withSecret, 'files the deployment served with a deployment secret in them, left out of the scan').toEqual([])
})

/** Where a collected response is saved: a page as `<path>.html`, the board as `index.html`, anything else at its own path. */
function fileFor(url: URL, resourceType: string): string {
  if (resourceType !== 'document') return url.pathname
  return `${url.pathname === '/' ? '/index' : url.pathname.replace(/\/$/, '')}.html`
}
