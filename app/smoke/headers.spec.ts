import { expect, PAGES, test } from './deployment.ts'

// Values the spec's v1 security section asks for. HSTS is Vercel's own default, so
// only its presence and a meaningful max-age are checked.
const ONE_YEAR_IN_SECONDS = 31_536_000

for (const { path } of PAGES) {
  test(`${path} serves the security headers`, async ({ request }) => {
    const response = await request.get(path)
    expect(response.status()).toBe(200)
    const headers = response.headers()

    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
      expect(headers['permissions-policy']).toContain(`${feature}=()`)
    }

    const hsts = headers['strict-transport-security']
    expect(hsts).toMatch(/max-age=\d+/)
    expect(Number(/max-age=(\d+)/.exec(hsts ?? '')?.[1])).toBeGreaterThanOrEqual(ONE_YEAR_IN_SECONDS)
  })
}
