# One deployment per club, chosen when it's built

The board was prepared for one club, the Washington Nationals. Serving the Detroit Tigers would have meant overwriting the Nationals' profile, and the Nationals' site would be gone. A front office wants the board as its own, and no site may show anything of another club. So each club gets its own deployment: the same app, built for one club. A required `CLUB` environment variable chooses the club, by the abbreviation Baseball Savant writes (`WSH`, `DET`), for the production build and the dev server alike. A missing or unknown club stops both, and there's no default. A club is a folder of data, named by its abbreviation: its hand-written club profile and the pool the pipeline builds for it. Everything that's the same for every club is shared: the hitters and their projections, the league contexts, the backtest, the upgrade margin and the contract rows. Each club has its own Vercel project, which sets `CLUB`.

## Considered options

- **One site with a club picker**: every club's data would ship to every reader, so one club's site would show the others.
- **A default club**: a project that forgot to choose would ship the Nationals' board under another club's name.
- **A branch or fork per club**: every fix and every refresh would have to be carried to each, and the clubs would drift onto different snapshots.
- **Contract rows per club**: a hitter who's a target for two clubs would be drafted and checked twice, and could show two different contracts.

## Consequences

- The app reads the chosen club through one module, which the build makes from that club's files and no others. CI builds the app once per club and checks every club on every PR, and a guard fails a build that holds another club's profile.
- Theming is the club's three colors only: no logos, fonts or layouts written for a club.
- This updates ADR-0005. The committed data includes each club's pool, derived from the committed snapshot and checked against it. One refresh rebuilds the snapshot and every club's pool, with one manifest and one `data:` PR.
- This updates ADR-0009. The pool check runs across every club: a contract row must be some club's target, and every club's targets need rows.
- Each club's Vercel project has its own bypass secret for the smoke tests, which check that the frame names the project's club.
