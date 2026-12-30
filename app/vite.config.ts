import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { chooseClub, clubModule, showBriefs, showConnector, showPlans, writeClubFrame } from './scripts/club-choice.ts'

// The club the site is built for, by its abbreviation. There's no default: without CLUB, or
// with a club that has no folder in data/clubs, the build and the dev server stop here.
const club = chooseClub(process.env.CLUB, fileURLToPath(new URL('../data/clubs', import.meta.url)))
// Only the chosen club's name and colors are written for Vercel Routing Middleware (ADR-0010, ADR-0012).
writeClubFrame(club, fileURLToPath(new URL('.tanstack/club-frame.json', import.meta.url)))

export default defineConfig({
  // Nitro builds the server. On Vercel it detects the platform and writes Vercel's
  // build output; elsewhere it builds a Node server in .output/.
  plugins: [
    clubModule(club, {
      withBriefs: showBriefs(process.env.SHOW_BRIEFS),
      withConnector: showConnector(process.env.SHOW_CONNECTOR),
      withPlans: showPlans(process.env.SHOW_PLANS),
    }),
    tailwindcss(),
    tanstackStart(),
    nitro(),
    viteReact(),
  ],
})
