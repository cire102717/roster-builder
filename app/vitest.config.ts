import { fileURLToPath } from 'node:url'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

/** `@/` is `src/`, as in tsconfig.json. shadcn/ui's components import through it. */
export const alias = { '@': fileURLToPath(new URL('./src', import.meta.url)) }

// Tests run in the club's time zone, which test workers inherit. A date the board
// shows in local time rather than UTC then fails here and in CI, which runs in UTC.
process.env.TZ = 'America/New_York'

// Separate from vite.config.ts so the TanStack Start plugin, which builds the
// server and client bundles, stays out of the tests.
export default defineConfig({
  resolve: { alias },
  plugins: [viteReact()],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
})
