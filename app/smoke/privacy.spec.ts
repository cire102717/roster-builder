import { expect, isPreview, PAGES, test } from './deployment.ts'

// Previews need a Vercel login; the production domain is public.
test('a preview turns away visitors without a Vercel login', async ({ playwright, baseURL }) => {
  test.skip(!isPreview, 'Only previews are private. Set DEPLOYMENT_ENVIRONMENT=Preview to run this.')

  // A fresh context: no bypass secret, no cookies.
  const visitor = await playwright.request.newContext({ baseURL, maxRedirects: 0 })
  for (const { path } of PAGES) {
    const response = await visitor.get(path)
    const status = response.status()
    const location = response.headers()['location']
    const loginHost = location ? new URL(location, baseURL).hostname : ''
    const turnedAway =
      status === 401 ||
      status === 403 ||
      (status >= 300 && status < 400 && (loginHost === 'vercel.com' || loginHost.endsWith('.vercel.com')))
    expect(turnedAway, `${path} answered ${status} without a Vercel login`).toBe(true)
  }
  await visitor.dispose()
})
