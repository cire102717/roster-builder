import { expect, PAGES, test } from './deployment.ts'

// The values vercel.json sets, written out again so that changing one fails here.
// HSTS is Vercel's own default, so only a meaningful max-age is checked.
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
}
const ONE_YEAR_IN_SECONDS = 31_536_000

for (const { path } of PAGES) {
  test(`${path} serves the security headers`, async ({ request }) => {
    const response = await request.get(path)
    expect(response.status()).toBe(200)
    const headers = response.headers()

    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(headers[name], name).toBe(value)
    }
    const maxAge = /max-age=(\d+)/.exec(headers['strict-transport-security'] ?? '')?.[1]
    expect(Number(maxAge), 'strict-transport-security max-age').toBeGreaterThanOrEqual(ONE_YEAR_IN_SECONDS)
  })
}
