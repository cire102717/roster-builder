import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { chooseClub, clubModule } from './scripts/club-choice.ts'

// The club the site is built for, by its abbreviation. There's no default: without CLUB, or
// with a club that has no folder in data/clubs, the build and the dev server stop here.
const club = chooseClub(process.env.CLUB, fileURLToPath(new URL('../data/clubs', import.meta.url)))

export default defineConfig({
  // Nitro builds the server. On Vercel it detects the platform and writes Vercel's
  // build output; elsewhere it builds a Node server in .output/.
  plugins: [clubModule(club), tailwindcss(), tanstackStart(), nitro(), viteReact()],
})
