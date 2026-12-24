import { expect, isPreview, PAGES, test } from './deployment.ts'

// Previews need a Vercel login (Deployment Protection), independent of the access gate.
test('a preview turns away visitors without a Vercel login', async ({ playwright, baseURL }) => {
  test.skip(!isPreview, 'Only previews are private. Set DEPLOYMENT_ENVIRONMENT=Preview to run this.')

  // A fresh context: no bypass secret, no access passphrase, no cookies.
  // Include /robots.txt because it bypasses our access gate, so only Vercel Deployment
  // Protection turns it away on a preview.
  const visitor = await playwright.request.newContext({ baseURL, maxRedirects: 0 })
  try {
    for (const path of ['/robots.txt', ...PAGES.map((page) => page.path)]) {
      const response = await visitor.get(path)
      const status = response.status()
      const location = response.headers()['location']
      const loginHost = location ? new URL(location, baseURL).hostname : ''
      const turnedAway =
        status === 401 ||
        status === 403 ||
        (status >= 300 && status < 400 && (loginHost === 'vercel.com' || loginHost.endsWith('.vercel.com')))
      expect(turnedAway, `${path} answered ${status} without a Vercel login`).toBe(true)
      if (status === 401) {
        // Must be Vercel Deployment Protection turning the visitor away, not only our access gate.
        expect(await response.text(), `${path} reached the access gate without Vercel Deployment Protection`).not.toContain(
          'action="/_access"',
        )
      }
    }
  } finally {
    await visitor.dispose()
  }
})
