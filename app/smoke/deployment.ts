/**
 * Seam 6: the deployed site. Smoke tests import `test` and `expect` from here, so
 * every request they make reaches the deployment the way Vercel expects automation to.
 *
 * Previews are private. Requests to the deployment carry Vercel's automation bypass
 * secret, and only those requests: anything the page fetches from another origin,
 * and any redirect, goes out without it.
 */

import { test as base, expect } from '@playwright/test'

export { expect }

/** The pages the smoke tests visit. Add each new route here. */
export const PAGES = [{ path: '/', heading: 'Acquisition board' }] as const

function deploymentHeaders(): Record<string, string> {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  return {
    // Keeps the Vercel Toolbar off previews, so the page under test is only the app.
    'x-vercel-skip-toolbar': '1',
    ...(secret ? { 'x-vercel-protection-bypass': secret } : {}),
  }
}

function originOf(baseURL: string | undefined): string {
  if (!baseURL) throw new Error('baseURL is not set')
  return new URL(baseURL).origin
}

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const origin = originOf(baseURL)
    // route.continue sets headers on this request only, not on redirects it triggers.
    await context.route(
      (url) => url.origin === origin,
      (route) => route.continue({ headers: { ...route.request().headers(), ...deploymentHeaders() } }),
    )
    await use(context)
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
