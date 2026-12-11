import { createRootRouteWithContext, HeadContent, Link, Outlet, Scripts } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { ClubProfile } from '../club.ts'
import { CHADWICK, LAHMAN, notAffiliated, SAVANT } from '../credits.ts'
import { tokenStylesheet } from '../design/tokens.ts'
import type { Snapshot } from '../snapshot/snapshot.gen.ts'
import appCss from '../styles.css?url'

interface RouterContext {
  snapshot: Snapshot
  club: ClubProfile
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: ({ match }) => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'roster-builder' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
    // The design tokens, the club's colors among them, as CSS variables that styles.css
    // paints with.
    styles: [{ children: tokenStylesheet(match.context.club) }],
  }),
  shellComponent: RootDocument,
  component: RootLayout,
})

/**
 * Every page, with the site's navigation, how current the data is and the credits its
 * sources require. The Data & Sources page gives them in full.
 */
function RootLayout() {
  const { snapshot, club } = Route.useRouteContext()
  return (
    <>
      {/* The club's colors frame the page. The club is named in text, never with a logo. */}
      <header className="frame border-b-4 border-club-accent">
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2 px-8 py-3">
          <p className="my-0 type-subsection">{club.name}</p>
          <nav aria-label="Site" className="flex gap-6">
            {/* Link marks the current page's link with aria-current="page". The underline and
                weight show it to sighted users. */}
            <Link to="/" className={NAV_LINK_CLASSES}>
              Board
            </Link>
            <Link to="/methodology" className={NAV_LINK_CLASSES}>
              Methodology
            </Link>
            <Link to="/sources" className={NAV_LINK_CLASSES}>
              Data &amp; Sources
            </Link>
          </nav>
        </div>
      </header>
      <Outlet />
      <footer className="frame mt-12 px-8 py-4 type-small [&_p]:my-2">
        <p>
          Data built {BUILD_DATE_FORMAT.format(new Date(snapshot.built_at))} (UTC) · schema v{snapshot.schema_version}
        </p>
        <p>
          Stats adapted from the <a href={LAHMAN.url}>{LAHMAN.name}</a>, {LAHMAN.copyright}, used under{' '}
          <a href={LAHMAN.license.url}>{LAHMAN.license.name}</a>.
        </p>
        <p>
          Player IDs from the <a href={CHADWICK.url}>{CHADWICK.name}</a>, used under{' '}
          <a href={CHADWICK.license.url}>{CHADWICK.license.name}</a>.
        </p>
        <p>
          {snapshot.season} stats, and every season's fielding and baserunning run values, from{' '}
          <a href={SAVANT.url}>{SAVANT.name}</a>, {SAVANT.copyright}
        </p>
        <p>{notAffiliated(club)}</p>
        <p>
          What each source is used for, and its license: <Link to="/sources">Data &amp; Sources</Link>.
        </p>
      </footer>
    </>
  )
}

const NAV_LINK_CLASSES =
  'no-underline hover:underline aria-[current=page]:font-semibold aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-4'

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
