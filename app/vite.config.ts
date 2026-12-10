import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'
import { alias } from './vitest.config.ts'

export default defineConfig({
  resolve: { alias },
  // Nitro builds the server. On Vercel it detects the platform and writes Vercel's
  // build output; elsewhere it builds a Node server in .output/.
  plugins: [tailwindcss(), tanstackStart(), nitro(), viteReact()],
})
