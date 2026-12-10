import { createRootRouteWithContext, HeadContent, Link, Outlet, Scripts } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { Snapshot } from '../snapshot/snapshot.gen.ts'
import appCss from '../styles.css?url'

interface RouterContext {
  snapshot: Snapshot
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'roster-builder' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  shellComponent: RootDocument,
  component: RootLayout,
})

/**
 * Every page, with the site's navigation, how current the data is and the credits its
 * sources require (#19 adds the full sources page).
 */
function RootLayout() {
  const { snapshot } = Route.useRouteContext()
  return (
    <>
      <header>
        <nav aria-label="Site">
          {/* Link marks the current page's link with aria-current="page". */}
          <Link to="/">Board</Link>
          <Link to="/methodology">Methodology</Link>
        </nav>
      </header>
      <Outlet />
      <footer>
        <p>
          Data built {BUILD_DATE_FORMAT.format(new Date(snapshot.built_at))} (UTC) · schema v{snapshot.schema_version}
        </p>
        <p>
          Stats adapted from the <a href="https://sabr.org/lahman-database/">Lahman Baseball Database</a>, © 1996–2025
          SABR, used under <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.
        </p>
        <p>
          Player IDs from the{' '}
          <a href="https://github.com/chadwickbureau/register">Chadwick Baseball Bureau Persons Register</a>, used under{' '}
          <a href="https://opendatacommons.org/licenses/by/1-0/">ODC-BY 1.0</a>.
        </p>
        <p>
          {snapshot.season} stats from <a href="https://baseballsavant.mlb.com/">Baseball Savant</a>, ©{' '}
          {snapshot.season} MLB Advanced Media, L.P.
        </p>
      </footer>
    </>
  )
}

// In UTC, so the server and the browser render the same date wherever they are.
const BUILD_DATE_FORMAT = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
