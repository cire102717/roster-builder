import { expect, PAGES, SECURITY_HEADERS, test } from './deployment.ts'

// The values vercel.json sets, checked via SECURITY_HEADERS in deployment.ts.
// HSTS is Vercel's own default, so only a meaningful max-age is checked.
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
