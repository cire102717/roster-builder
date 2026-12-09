import { defineConfig, devices } from '@playwright/test'

// Seam 6 always runs against a deployment, never a local dev server: the security
// headers come from vercel.json, and only Vercel serves them.
const baseURL = process.env.BASE_URL
if (!baseURL) {
  throw new Error('Set BASE_URL to the deployment to smoke-test, e.g. BASE_URL=https://example.vercel.app pnpm smoke')
}

export default defineConfig({
  testDir: 'smoke',
  forbidOnly: !!process.env.CI,
  // Requests carry the bypass secret, so record nothing that would keep a copy of
  // them: no traces, videos or HTML report. Failures are reported in the log, where
  // GitHub Actions masks the secret.
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
