/** Seam 6: access gate in Vercel Routing Middleware (ADR-0012). */

import type { APIResponse } from '@playwright/test'
import {
  accessPassphrase,
  expect,
  originOf,
  previewBypassHeaders,
  SECURITY_HEADERS,
  test,
} from './deployment.ts'

function setCookieHeaders(response: APIResponse): string[] {
  return response
    .headersArray()
    .filter((header) => header.name.toLowerCase() === 'set-cookie')
    .map((header) => header.value)
}

function accessCookies(response: APIResponse): string[] {
  return setCookieHeaders(response).filter((value) => value.startsWith('rb_access='))
}

function assertAccessCookie(cookieHeader: string): string {
  const parts = cookieHeader.split(';').map((part) => part.trim())
  expect(parts[0]).toMatch(/^rb_access=v1\.\d+\.[A-Za-z0-9_-]+$/)
  expect(parts).toContain('Path=/')
  expect(parts).toContain('HttpOnly')
  expect(parts).toContain('Secure')
  expect(parts).toContain('SameSite=Lax')
  expect(parts).toContain('Max-Age=2592000')
  return parts[0]!
}

function firstAssetScript(html: string): string {
  const match = /(?:src|href)=["'](\/assets\/[^"']+\.js(?:\?[^"']*)?)["']/.exec(html)
  expect(match?.[1], 'expected at least one /assets/*.js reference on /').toBeTruthy()
  return match![1]!
}

test('/robots.txt opens without the access passphrase and serves the security headers', async ({
  playwright,
  baseURL,
}) => {
  // Reaches a private preview past Vercel Deployment Protection, without any access gate credential.
  const visitor = await playwright.request.newContext({
    baseURL: originOf(baseURL),
    extraHTTPHeaders: previewBypassHeaders(),
    maxRedirects: 0,
  })
  try {
    const response = await visitor.get('/robots.txt')
    expect(response.status()).toBe(200)
    const body = await response.text()
    expect(body).toContain('User-agent: *')
    expect(body).toContain('Disallow: /')

    const headers = response.headers()
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(headers[name], name).toBe(value)
    }
  } finally {
    await visitor.dispose()
  }
})

test('/ and a direct /assets/*.js request return 401 without access and 200 with it', async ({
  playwright,
  request,
  baseURL,
}) => {
  const passphrase = accessPassphrase()
  expect(passphrase, 'Set ACCESS_PASSPHRASE to run the access gate smoke test.').toBeTruthy()

  // Discover an actual client JS asset from the authenticated home page.
  const authedHome = await request.get('/')
  expect(authedHome.status()).toBe(200)
  const assetPath = firstAssetScript(await authedHome.text())

  // With x-access-passphrase, the JS asset opens.
  const authedAsset = await request.get(assetPath)
  expect(authedAsset.status()).toBe(200)

  // Without x-access-passphrase or rb_access cookie (only preview bypass to reach the middleware).
  const visitor = await playwright.request.newContext({
    baseURL: originOf(baseURL),
    extraHTTPHeaders: previewBypassHeaders(),
    maxRedirects: 0,
  })
  try {
    const gatedHome = await visitor.get('/')
    expect(gatedHome.status()).toBe(401)
    expect(gatedHome.headers()['cache-control']).toBe('no-store')
    expect(gatedHome.headers()['x-robots-tag']).toBe('noindex, nofollow')
    expect(accessCookies(gatedHome)).toEqual([])
    const promptHtml = await gatedHome.text()
    expect(promptHtml).toContain('action="/_access"')
    expect(promptHtml).not.toContain('/assets/')

    const gatedAsset = await visitor.get(assetPath)
    expect(gatedAsset.status()).toBe(401)
    expect(gatedAsset.headers()['cache-control']).toBe('no-store')
    expect(gatedAsset.headers()['x-robots-tag']).toBe('noindex, nofollow')
    expect(accessCookies(gatedAsset)).toEqual([])
    expect(await gatedAsset.text()).toBe('Unauthorized')
  } finally {
    await visitor.dispose()
  }
})

test('?invite= sets the signed cookie and redirects without invite, while a wrong invite sets no cookie', async ({
  playwright,
  request,
  baseURL,
}) => {
  const passphrase = accessPassphrase()
  expect(passphrase, 'Set ACCESS_PASSPHRASE to run the access gate smoke test.').toBeTruthy()

  const authedHome = await request.get('/')
  expect(authedHome.status()).toBe(200)
  const assetPath = firstAssetScript(await authedHome.text())

  const visitor = await playwright.request.newContext({
    baseURL: originOf(baseURL),
    extraHTTPHeaders: previewBypassHeaders(),
    maxRedirects: 0,
  })
  try {
    // Wrong invite: 401 and no rb_access cookie.
    const wrongInvite = await visitor.get('/?invite=not-the-right-passphrase&position=SS')
    expect(wrongInvite.status()).toBe(401)
    expect(accessCookies(wrongInvite)).toEqual([])

    // Valid invite: 302 stripping invite, preserving board parameters, setting rb_access cookie.
    const inviteRes = await visitor.get(
      `/?position=SS&invite=${encodeURIComponent(passphrase!)}&shortlist=682928,677800`,
    )
    expect(inviteRes.status()).toBe(302)
    const location = inviteRes.headers()['location']
    expect(location).toBeTruthy()
    expect(location!.startsWith('/') && !location!.startsWith('//')).toBe(true)
    const redirectUrl = new URL(location!, originOf(baseURL))
    expect(redirectUrl.pathname).toBe('/')
    expect(redirectUrl.searchParams.has('invite')).toBe(false)
    expect(redirectUrl.searchParams.get('position')).toBe('SS')
    expect(redirectUrl.searchParams.get('shortlist')).toBe('682928,677800')
    expect(inviteRes.headers()['cache-control']).toBe('no-store')
    expect(inviteRes.headers()['x-robots-tag']).toBe('noindex, nofollow')

    const issued = accessCookies(inviteRes)
    expect(issued).toHaveLength(1)
    const cookieHeader = assertAccessCookie(issued[0]!)

    // The cookie unlocks both / and /assets/*.js without x-access-passphrase.
    const homeWithCookie = await visitor.get('/', { headers: { cookie: cookieHeader } })
    expect(homeWithCookie.status()).toBe(200)

    const assetWithCookie = await visitor.get(assetPath, { headers: { cookie: cookieHeader } })
    expect(assetWithCookie.status()).toBe(200)
  } finally {
    await visitor.dispose()
  }
})

test('POST /_access rejects a wrong passphrase and accepts the valid passphrase with a signed cookie', async ({
  playwright,
  request,
  baseURL,
}) => {
  const passphrase = accessPassphrase()
  expect(passphrase, 'Set ACCESS_PASSPHRASE to run the access gate smoke test.').toBeTruthy()

  const authedHome = await request.get('/')
  expect(authedHome.status()).toBe(200)
  const assetPath = firstAssetScript(await authedHome.text())

  const visitor = await playwright.request.newContext({
    baseURL: originOf(baseURL),
    extraHTTPHeaders: previewBypassHeaders(),
    maxRedirects: 0,
  })
  try {
    const wrongRes = await visitor.post('/_access', {
      form: { passphrase: 'not-the-right-passphrase', next: '/methodology' },
    })
    expect(wrongRes.status()).toBe(401)
    expect(accessCookies(wrongRes)).toEqual([])
    expect(await wrongRes.text()).toContain('role="alert"')

    const validRes = await visitor.post('/_access', {
      form: { passphrase: passphrase!, next: '/methodology' },
    })
    expect(validRes.status()).toBe(303)
    expect(validRes.headers()['location']).toBe('/methodology')
    expect(validRes.headers()['cache-control']).toBe('no-store')
    expect(validRes.headers()['x-robots-tag']).toBe('noindex, nofollow')

    const issued = accessCookies(validRes)
    expect(issued).toHaveLength(1)
    const cookieHeader = assertAccessCookie(issued[0]!)

    const pageWithCookie = await visitor.get('/methodology', { headers: { cookie: cookieHeader } })
    expect(pageWithCookie.status()).toBe(200)

    const assetWithCookie = await visitor.get(assetPath, { headers: { cookie: cookieHeader } })
    expect(assetWithCookie.status()).toBe(200)
  } finally {
    await visitor.dispose()
  }
})
