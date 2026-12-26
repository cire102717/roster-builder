/**
 * Seam 6: the deployed site. Smoke tests import `test` and `expect` from here, so
 * every request they make reaches the deployment the way Vercel expects automation to.
 * It also says what the deployment is: its pages, whether it's a preview, and its club.
 *
 * Previews are private and sit behind the access gate; production is open. Requests to the
 * deployment carry Vercel's automation bypass secret and the club's access passphrase when
 * set, and only those requests: anything the page fetches from another origin, including
 * where a redirect leads, goes out without them.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test as base, expect } from '@playwright/test'
import { chooseClub, readClubProfile } from '../scripts/club-choice.ts'
import type { ClubProfile } from '../src/club.ts'

export { expect }

/** The security headers app/vercel.json sets on every path. */
export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
} as const

const { projects } = JSON.parse(readFileSync(new URL('../vercel-projects.json', import.meta.url), 'utf8')) as {
  projects: { club: string; connector: boolean }[]
}

/** Whether vercel-projects.json says the site of the club CLUB names serves the connector. */
export const servesConnector = projects.some(({ club, connector }) => connector && club === process.env.CLUB)

/** The pages the smoke tests visit. Add each new page here. */
export const PAGES = [
  { path: '/', heading: 'Acquisition board' },
  { path: '/methodology', heading: 'Methodology' },
  { path: '/sources', heading: 'Data & Sources' },
  { path: '/design', heading: 'Design system' },
  { path: '/compare', heading: 'Comparison' },
  // No hitter has this ID, so it reads the same whichever Briefs the club has.
  { path: '/brief/0', heading: 'Acquisition & Development Brief' },
  ...(servesConnector ? [{ path: '/connector', heading: 'Connect an AI assistant' }] : []),
]

/** Whether the deployment is a preview. CI sets DEPLOYMENT_ENVIRONMENT from Vercel's report. */
export const isPreview = /preview/i.test(process.env.DEPLOYMENT_ENVIRONMENT ?? '')

const CLUBS_DIR = fileURLToPath(new URL('../../data/clubs', import.meta.url))

/**
 * The club the deployment is for, read from its club profile. CI sets CLUB from the Vercel
 * project the deployment comes from (vercel-projects.json).
 */
export function deployedClub(): ClubProfile {
  const club = process.env.CLUB
  if (!club) {
    throw new Error('Set CLUB to the abbreviation of the club the deployment is for, e.g. CLUB=WSH pnpm smoke')
  }
  return readClubProfile(chooseClub(club, CLUBS_DIR))
}

/** Vercel's automation bypass secret, which lets the tests reach private previews. Never log it or save it. */
export function bypassSecret(): string | undefined {
  return process.env.VERCEL_AUTOMATION_BYPASS_SECRET || undefined
}

/** The club's preview access gate passphrase (ADR-0012). Never log it or save it. */
export function accessPassphrase(): string | undefined {
  return process.env.ACCESS_PASSPHRASE || undefined
}

/** Headers that reach a deployment past Vercel Deployment Protection, without the access gate passphrase. */
export function previewBypassHeaders(): Record<string, string> {
  const secret = bypassSecret()
  return {
    // Keeps the Vercel Toolbar off previews, so the page under test is only the app.
    'x-vercel-skip-toolbar': '1',
    ...(secret ? { 'x-vercel-protection-bypass': secret } : {}),
  }
}

function deploymentHeaders(): Record<string, string> {
  const passphrase = accessPassphrase()
  return {
    ...previewBypassHeaders(),
    ...(passphrase ? { 'x-access-passphrase': passphrase } : {}),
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
    // browser, which follows it without this route or its headers. A preview answers that
    // with its login page, so load an address that doesn't redirect: ?flagged=1, not =true.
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
    // No redirects, so the secrets only ever go to the URL a test names.
    const request = await playwright.request.newContext({
      baseURL: originOf(baseURL),
      extraHTTPHeaders: deploymentHeaders(),
      maxRedirects: 0,
    })
    await use(request)
    await request.dispose()
  },
})
