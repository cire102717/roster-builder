// @vitest-environment node
/** Seam 4: access gate in Vercel Routing Middleware (ADR-0012). */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import middleware, {
  ACCESS_COOKIE_MAX_AGE,
  ACCESS_COOKIE_NAME,
  config,
  handleAccessRequest,
  PASSPHRASE_HEADER,
  readClubFrame,
  signAccessToken,
} from '../middleware.ts'
import { FAKE_CLUB } from './fake-club.ts'

const PASSPHRASE = 'test-passphrase-not-a-real-secret-128bit'
const FIXED_NOW = Date.UTC(2026, 11, 24, 12, 0, 0)

const VERCEL_CONFIG = JSON.parse(
  readFileSync(fileURLToPath(new URL('../vercel.json', import.meta.url)), 'utf8'),
) as { headers: Array<{ headers: Array<{ key: string; value: string }> }> }

const EXPECTED_SECURITY_HEADERS: Record<string, string> = {
  ...Object.fromEntries(
    VERCEL_CONFIG.headers[0]!.headers.map(({ key, value }) => [key.toLowerCase(), value]),
  ),
  'x-robots-tag': 'noindex, nofollow',
}

function makeRequest(path: string, init?: RequestInit): Request {
  return new Request(`https://example.vercel.app${path}`, init)
}

function cookiePair(setCookie: string | null): string {
  expect(setCookie).toBeTruthy()
  return setCookie!.split(';')[0]!
}

function assertSecurityHeaders(res: Response) {
  for (const [name, value] of Object.entries(EXPECTED_SECURITY_HEADERS)) {
    expect(res.headers.get(name), name).toBe(value)
  }
}

function assertCookieAttributes(setCookie: string | null) {
  expect(setCookie).toBeTruthy()
  const parts = setCookie!.split(';').map((part) => part.trim())
  expect(parts[0]).toMatch(new RegExp(`^${ACCESS_COOKIE_NAME}=v1\\.\\d+\\.[A-Za-z0-9_-]+$`))
  expect(parts).toContain('Path=/')
  expect(parts).toContain('HttpOnly')
  expect(parts).toContain('Secure')
  expect(parts).toContain('SameSite=Lax')
  expect(parts).toContain(`Max-Age=${ACCESS_COOKIE_MAX_AGE}`)
  expect(ACCESS_COOKIE_MAX_AGE).toBe(2_592_000)
}

describe('access gate configuration', () => {
  test('matcher covers HTML pages and static assets while excluding /robots.txt', () => {
    expect(config.runtime).toBe('nodejs')
    const [pattern] = config.matcher
    expect(pattern).toBeTruthy()
    const regex = new RegExp(`^${pattern}$`)
    expect(regex.test('/')).toBe(true)
    expect(regex.test('/methodology')).toBe(true)
    expect(regex.test('/assets/index-abc123.js')).toBe(true)
    expect(regex.test('/_access')).toBe(true)
    expect(regex.test('/robots.txt')).toBe(false)
  })

  test('readClubFrame loads a valid frame and ignores missing or malformed files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'club-frame-'))
    try {
      expect(readClubFrame(join(dir, 'missing.json'))).toBeUndefined()

      const validFile = join(dir, 'valid.json')
      writeFileSync(validFile, JSON.stringify({ name: FAKE_CLUB.name, colors: FAKE_CLUB.colors }))
      expect(readClubFrame(validFile)).toEqual({ name: FAKE_CLUB.name, colors: FAKE_CLUB.colors })

      const badJson = join(dir, 'bad.json')
      writeFileSync(badJson, '{not json')
      expect(readClubFrame(badJson)).toBeUndefined()

      const incomplete = join(dir, 'incomplete.json')
      writeFileSync(incomplete, JSON.stringify({ name: FAKE_CLUB.name }))
      expect(readClubFrame(incomplete)).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('when ACCESS_PASSPHRASE is not set', () => {
  test('passes through HTML and static asset requests untouched', async () => {
    const pageRes = await handleAccessRequest(makeRequest('/'), { passphrase: undefined })
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('x-middleware-next')).toBe('1')

    const assetRes = await handleAccessRequest(makeRequest('/assets/index-abc.js'), { passphrase: '' })
    expect(assetRes.status).toBe(200)
    expect(assetRes.headers.get('x-middleware-next')).toBe('1')
  })

  test('default middleware export passes through when process.env.ACCESS_PASSPHRASE is unset', async () => {
    const previous = process.env.ACCESS_PASSPHRASE
    delete process.env.ACCESS_PASSPHRASE
    try {
      const res = await middleware(makeRequest('/'))
      expect(res.status).toBe(200)
      expect(res.headers.get('x-middleware-next')).toBe('1')
    } finally {
      if (previous !== undefined) process.env.ACCESS_PASSPHRASE = previous
    }
  })
})

describe('/robots.txt', () => {
  test('opens without credentials even when ACCESS_PASSPHRASE is set', async () => {
    const res = await handleAccessRequest(makeRequest('/robots.txt'), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW,
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
})

describe('unauthenticated requests', () => {
  test('returns a minimal 401 prompt with inline styles, no-store, noindex, and security headers on HTML routes', async () => {
    const res = await handleAccessRequest(makeRequest('/compare?shortlist=682928,677800'), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW,
    })
    expect(res.status).toBe(401)
    expect(res.headers.get('content-type')).toContain('text/html')
    expect(res.headers.get('cache-control')).toBe('no-store')
    assertSecurityHeaders(res)
    expect(res.headers.get('set-cookie')).toBeNull()

    const html = await res.text()
    expect(html).toContain('<style>')
    expect(html).toContain('action="/_access"')
    expect(html).toContain('method="post"')
    expect(html).toContain('name="passphrase"')
    expect(html).toContain('value="/compare?shortlist=682928,677800"')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('/assets/')
  })

  test('renders club framing when a club frame is provided', async () => {
    const res = await handleAccessRequest(makeRequest('/'), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW,
      club: FAKE_CLUB,
    })
    expect(res.status).toBe(401)
    const html = await res.text()
    expect(html).toContain(`<header><p>${FAKE_CLUB.name}</p></header>`)
    expect(html).toContain(`background: ${FAKE_CLUB.colors.primary};`)
    expect(html).toContain(`color: ${FAKE_CLUB.colors.on_primary};`)
    expect(html).toContain(`border-bottom: 4px solid ${FAKE_CLUB.colors.accent};`)
  })

  test('returns 401 without JS or HTML body on direct /assets/*.js and /fonts/* requests', async () => {
    for (const path of ['/assets/index-BU8Wedx8.js', '/fonts/PublicSans-Regular.woff2']) {
      const res = await handleAccessRequest(makeRequest(path), {
        passphrase: PASSPHRASE,
        now: FIXED_NOW,
      })
      expect(res.status, path).toBe(401)
      expect(res.headers.get('content-type')).toContain('text/plain')
      expect(res.headers.get('cache-control')).toBe('no-store')
      assertSecurityHeaders(res)
      expect(res.headers.get('set-cookie')).toBeNull()
      expect(await res.text()).toBe('Unauthorized')
    }
  })

  test('returns an empty body for HEAD 401 responses', async () => {
    const res = await handleAccessRequest(makeRequest('/', { method: 'HEAD' }), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW,
    })
    expect(res.status).toBe(401)
    expect(await res.text()).toBe('')
  })

  test('HTML-escapes the next path inside the 401 prompt', async () => {
    const res = await handleAccessRequest(makeRequest('/?q=%22%3E%3Cscript%3Ealert(1)%3C/script%3E'), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW,
    })
    expect(res.status).toBe(401)
    const html = await res.text()
    expect(html).not.toContain('<script>')
  })
})

describe('x-access-passphrase header', () => {
  test('passes through HTML and static assets with a valid header', async () => {
    const pageRes = await handleAccessRequest(
      makeRequest('/', { headers: { [PASSPHRASE_HEADER]: PASSPHRASE } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('x-middleware-next')).toBe('1')

    const assetRes = await handleAccessRequest(
      makeRequest('/assets/index-BU8Wedx8.js', { headers: { [PASSPHRASE_HEADER]: PASSPHRASE } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(assetRes.status).toBe(200)
    expect(assetRes.headers.get('x-middleware-next')).toBe('1')

    const accessRes = await handleAccessRequest(
      makeRequest('/_access', { headers: { [PASSPHRASE_HEADER]: PASSPHRASE } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(accessRes.status).toBe(302)
    expect(accessRes.headers.get('location')).toBe('/')
  })

  test('rejects a wrong header value with 401 and no cookie', async () => {
    const res = await handleAccessRequest(
      makeRequest('/', { headers: { [PASSPHRASE_HEADER]: 'wrong-passphrase' } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(res.status).toBe(401)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  test('rejects a header differing by one character or length', async () => {
    const almost = PASSPHRASE.slice(0, -1) + (PASSPHRASE.endsWith('a') ? 'b' : 'a')
    for (const candidate of [almost, `${PASSPHRASE}x`, PASSPHRASE.slice(0, -1), '']) {
      const res = await handleAccessRequest(
        makeRequest('/', { headers: { [PASSPHRASE_HEADER]: candidate } }),
        { passphrase: PASSPHRASE, now: FIXED_NOW },
      )
      expect(res.status).toBe(401)
    }
  })
})

describe('signed rb_access cookie', () => {
  test('passes through HTML and static assets with a valid signed cookie', async () => {
    const token = await signAccessToken(PASSPHRASE, FIXED_NOW)
    const headers = { cookie: `other=1; ${ACCESS_COOKIE_NAME}=${token}; theme=light` }

    const pageRes = await handleAccessRequest(makeRequest('/', { headers }), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW + 60_000,
    })
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('x-middleware-next')).toBe('1')

    const assetRes = await handleAccessRequest(makeRequest('/assets/index-BU8Wedx8.js', { headers }), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW + 60_000,
    })
    expect(assetRes.status).toBe(200)
    expect(assetRes.headers.get('x-middleware-next')).toBe('1')
  })

  test('accepts a valid cookie when preceded by a stale rb_access cookie in the same header', async () => {
    const valid = await signAccessToken(PASSPHRASE, FIXED_NOW)
    const headers = { cookie: `${ACCESS_COOKIE_NAME}=stale.0.invalid; ${ACCESS_COOKIE_NAME}=${valid}` }
    const res = await handleAccessRequest(makeRequest('/', { headers }), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW + 1000,
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })

  test('rejects a tampered signature, tampered expiry, malformed value, or wrong version', async () => {
    const token = await signAccessToken(PASSPHRASE, FIXED_NOW)
    const [version, exp, sig] = token.split('.') as [string, string, string]
    const flippedSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1)

    const badTokens = [
      `${version}.${exp}.${flippedSig}`,
      `${version}.${Number(exp) + 1}.${sig}`,
      `v2.${exp}.${sig}`,
      `${version}.${exp}`,
      `${version}.${exp}.${sig}.extra`,
      'not-a-valid-token',
      '',
    ]

    for (const bad of badTokens) {
      const res = await handleAccessRequest(
        makeRequest('/', { headers: { cookie: `${ACCESS_COOKIE_NAME}=${bad}` } }),
        { passphrase: PASSPHRASE, now: FIXED_NOW },
      )
      expect(res.status, `expected 401 for token ${bad}`).toBe(401)
      expect(res.headers.get('set-cookie')).toBeNull()
    }
  })

  test('rejects an expired cookie, including at the exact expiry second', async () => {
    const token = await signAccessToken(PASSPHRASE, FIXED_NOW)
    const exactExpiry = FIXED_NOW + ACCESS_COOKIE_MAX_AGE * 1000
    for (const timestamp of [exactExpiry, exactExpiry + 1000]) {
      const res = await handleAccessRequest(
        makeRequest('/', { headers: { cookie: `${ACCESS_COOKIE_NAME}=${token}` } }),
        { passphrase: PASSPHRASE, now: timestamp },
      )
      expect(res.status).toBe(401)
    }
  })

  test('invalidates prior cookies when ACCESS_PASSPHRASE is rotated', async () => {
    const oldToken = await signAccessToken(PASSPHRASE, FIXED_NOW)
    const res = await handleAccessRequest(
      makeRequest('/', { headers: { cookie: `${ACCESS_COOKIE_NAME}=${oldToken}` } }),
      { passphrase: 'rotated-new-passphrase-value', now: FIXED_NOW + 1000 },
    )
    expect(res.status).toBe(401)
  })
})

describe('?invite= links', () => {
  test('sets the signed cookie with required attributes and 302-redirects stripping invite while keeping board parameters', async () => {
    const res = await handleAccessRequest(
      makeRequest(`/?position=SS&invite=${encodeURIComponent(PASSPHRASE)}&shortlist=682928,677800&perWar=12.5`),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?position=SS&shortlist=682928,677800&perWar=12.5')
    expect(res.headers.get('cache-control')).toBe('no-store')
    assertSecurityHeaders(res)

    const setCookie = res.headers.get('set-cookie')
    assertCookieAttributes(setCookie)

    // The issued cookie unlocks subsequent HTML and static asset requests.
    const followUp = await handleAccessRequest(
      makeRequest('/assets/index-BU8Wedx8.js', { headers: { cookie: cookiePair(setCookie) } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW + 1000 },
    )
    expect(followUp.status).toBe(200)
    expect(followUp.headers.get('x-middleware-next')).toBe('1')
  })

  test('redirects to the bare path when invite is the only query parameter', async () => {
    const res = await handleAccessRequest(makeRequest(`/?invite=${encodeURIComponent(PASSPHRASE)}`), {
      passphrase: PASSPHRASE,
      now: FIXED_NOW,
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')
    assertCookieAttributes(res.headers.get('set-cookie'))
  })

  test('wrong invite (including duplicate invite parameters) returns 401 and sets no cookie', async () => {
    for (const path of [
      '/?invite=wrong-secret&position=SS',
      `/?invite=wrong-secret&invite=${encodeURIComponent(PASSPHRASE)}&position=SS`,
    ]) {
      const res = await handleAccessRequest(makeRequest(path), {
        passphrase: PASSPHRASE,
        now: FIXED_NOW,
      })
      expect(res.status, path).toBe(401)
      expect(res.headers.get('set-cookie')).toBeNull()
      expect(res.headers.get('cache-control')).toBe('no-store')
      assertSecurityHeaders(res)
      const html = await res.text()
      expect(html).not.toContain('wrong-secret')
      expect(html).toContain('value="/?position=SS"')
    }
  })

  test('a wrong invite does not turn away a visitor whose cookie is still valid', async () => {
    const token = await signAccessToken(PASSPHRASE, FIXED_NOW)
    const res = await handleAccessRequest(
      makeRequest('/?invite=wrong-secret&position=SS', { headers: { cookie: `${ACCESS_COOKIE_NAME}=${token}` } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW + 1000 },
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?position=SS')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('set-cookie')).toBeNull()
    assertSecurityHeaders(res)
  })
})

describe('POST /_access form submission', () => {
  test('sets the signed cookie and redirects to next on a valid passphrase', async () => {
    const body = new URLSearchParams({
      passphrase: PASSPHRASE,
      next: '/compare?shortlist=682928,677800',
    })
    const res = await handleAccessRequest(
      makeRequest('/_access', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/compare?shortlist=682928,677800')
    expect(res.headers.get('cache-control')).toBe('no-store')
    assertSecurityHeaders(res)

    const setCookie = res.headers.get('set-cookie')
    assertCookieAttributes(setCookie)

    const followUp = await handleAccessRequest(
      makeRequest('/', { headers: { cookie: cookiePair(setCookie) } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW + 1000 },
    )
    expect(followUp.status).toBe(200)
    expect(followUp.headers.get('x-middleware-next')).toBe('1')
  })

  test('accepts multipart/form-data and degrades cleanly on malformed multipart bodies', async () => {
    const form = new FormData()
    form.set('passphrase', PASSPHRASE)
    form.set('next', '/methodology')
    const okRes = await handleAccessRequest(
      makeRequest('/_access', { method: 'POST', body: form }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(okRes.status).toBe(303)
    expect(okRes.headers.get('location')).toBe('/methodology')
    assertCookieAttributes(okRes.headers.get('set-cookie'))

    const badRes = await handleAccessRequest(
      makeRequest('/_access', {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=broken' },
        body: 'not valid multipart',
      }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(badRes.status).toBe(401)
    expect(badRes.headers.get('set-cookie')).toBeNull()
  })

  test('rejects a wrong passphrase with an HTML 401 prompt even when next points to /assets/', async () => {
    for (const next of ['/methodology', '/assets/index-BU8Wedx8.js']) {
      const body = new URLSearchParams({ passphrase: 'wrong', next })
      const res = await handleAccessRequest(
        makeRequest('/_access', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        }),
        { passphrase: PASSPHRASE, now: FIXED_NOW },
      )
      expect(res.status, next).toBe(401)
      expect(res.headers.get('content-type')).toContain('text/html')
      expect(res.headers.get('set-cookie')).toBeNull()
      expect(res.headers.get('cache-control')).toBe('no-store')
      assertSecurityHeaders(res)
      const html = await res.text()
      expect(html).toContain('role="alert"')
      expect(html).toContain(`value="${next}"`)
    }
  })

  test('normalizes non-ASCII next values and rejects unsafe or self-referential next destinations', async () => {
    const unicodeBody = new URLSearchParams({ passphrase: PASSPHRASE, next: '/?q=⚾' })
    const unicodeRes = await handleAccessRequest(
      makeRequest('/_access', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: unicodeBody.toString(),
      }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(unicodeRes.status).toBe(303)
    expect(unicodeRes.headers.get('location')).toBe('/?q=%E2%9A%BE')

    for (const unsafe of [
      'https://evil.example/',
      '//evil.example/path',
      '/\\evil.example',
      // Dot segments the URL parser removes, leaving a path that starts with two slashes.
      '/.//evil.example/path',
      '/%2e//evil.example/path',
      '/x/..//evil.example/path',
      '/_access',
      '/_access#foo',
      '/\u0000bad',
      'evil',
    ]) {
      const body = new URLSearchParams({ passphrase: PASSPHRASE, next: unsafe })
      const res = await handleAccessRequest(
        makeRequest('/_access', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        }),
        { passphrase: PASSPHRASE, now: FIXED_NOW },
      )
      expect(res.status).toBe(303)
      expect(res.headers.get('location'), `unsafe next ${unsafe}`).toBe('/')
    }
  })

  test('redirects an authenticated GET /_access back to /', async () => {
    const token = await signAccessToken(PASSPHRASE, FIXED_NOW)
    const res = await handleAccessRequest(
      makeRequest('/_access', { headers: { cookie: `${ACCESS_COOKIE_NAME}=${token}` } }),
      { passphrase: PASSPHRASE, now: FIXED_NOW },
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')
  })
})
