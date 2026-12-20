/**
 * Seam 6: the deployed site. Smoke tests import `test` and `expect` from here, so
 * every request they make reaches the deployment the way Vercel expects automation to.
 * It also says what the deployment is: its pages, whether it's a preview, and its club.
 *
 * Previews are private. Requests to the deployment carry Vercel's automation bypass
 * secret, and only those requests: anything the page fetches from another origin,
 * including where a redirect leads, goes out without it.
 */

import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as base, expect } from '@playwright/test'
import type { ClubProfile } from '../src/club.ts'

export { expect }

/** The pages the smoke tests visit. Add each new route here. */
export const PAGES = [
  { path: '/', heading: 'Acquisition board' },
  { path: '/methodology', heading: 'Methodology' },
  { path: '/sources', heading: 'Data & Sources' },
  { path: '/design', heading: 'Design system' },
  { path: '/compare', heading: 'Comparison' },
] as const

/** Whether the deployment is a preview. CI sets DEPLOYMENT_ENVIRONMENT from Vercel's report. */
export const isPreview = /preview/i.test(process.env.DEPLOYMENT_ENVIRONMENT ?? '')

const DATA_DIR = fileURLToPath(new URL('../../data/', import.meta.url))

/**
 * The club the deployment is for, read from its club profile. CI sets CLUB from the Vercel
 * project the deployment comes from (vercel-projects.json).
 */
export function deployedClub(): ClubProfile {
  const abbreviation = process.env.CLUB
  if (!abbreviation) {
    throw new Error('Set CLUB to the abbreviation of the club the deployment is for, e.g. CLUB=WSH pnpm smoke')
  }
  const profiles = globSync('**/club.json', { cwd: DATA_DIR }).map(
    (path) => JSON.parse(readFileSync(join(DATA_DIR, path), 'utf8')) as ClubProfile,
  )
  const club = profiles.find((profile) => profile.abbreviation === abbreviation)
  if (!club) {
    const clubs = profiles.map((profile) => profile.abbreviation).join(', ')
    throw new Error(`No club profile has the abbreviation ${abbreviation}. The clubs are ${clubs}.`)
  }
  return club
}

/** Vercel's automation bypass secret, which lets the tests reach private previews. Never log it or save it. */
export function bypassSecret(): string | undefined {
  return process.env.VERCEL_AUTOMATION_BYPASS_SECRET || undefined
}

function deploymentHeaders(): Record<string, string> {
  const secret = bypassSecret()
  return {
    // Keeps the Vercel Toolbar off previews, so the page under test is only the app.
    'x-vercel-skip-toolbar': '1',
    ...(secret ? { 'x-vercel-protection-bypass': secret } : {}),
  }
}

export function originOf(baseURL: string | undefined): string {
  if (!baseURL) throw new Error('baseURL is not set')
  return new URL(baseURL).origin
}

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const origin = originOf(baseURL)
    // route.continue would keep the added headers on every redirect, wherever it
    // leads. Fetching without following redirects hands any redirect back to the
    // browser, so its next request is routed, and checked against the origin, afresh.
    await context.route(
      (url) => url.origin === origin,
      async (route) => {
        const response = await route.fetch({
          headers: { ...route.request().headers(), ...deploymentHeaders() },
          maxRedirects: 0,
        })
        await route.fulfill({ response })
      },
    )
    await use(context)
    // A test can pass while the page is still fetching, such as a script the next
    // route preloads. Those fetches are cut off when the test ends, and shouldn't fail it.
    await context.unrouteAll({ behavior: 'ignoreErrors' })
  },

  request: async ({ playwright, baseURL }, use) => {
    // No redirects, so the secret only ever goes to the URL a test names.
    const request = await playwright.request.newContext({
      baseURL: originOf(baseURL),
      extraHTTPHeaders: deploymentHeaders(),
      maxRedirects: 0,
    })
    await use(request)
    await request.dispose()
  },
})
