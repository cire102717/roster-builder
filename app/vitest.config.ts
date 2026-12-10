import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Tests run in a time zone behind UTC (US Eastern), which test workers inherit. A date
// the board shows in local time rather than UTC then fails here and in CI, which runs in UTC.
process.env.TZ = 'America/New_York'

// Separate from vite.config.ts so the TanStack Start plugin, which builds the
// server and client bundles, stays out of the tests.
export default defineConfig({
  plugins: [viteReact()],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
})
