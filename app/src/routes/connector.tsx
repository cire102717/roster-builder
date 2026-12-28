import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { CopyAddress } from '../components/copy-address.tsx'
import { exampleQuestions } from '../connector/example-questions.ts'
import { MOST_HITTERS } from '../connector/limits.ts'
import { day } from '../format.ts'

export const Route = createFileRoute('/connector')({
  // A site without the connector has no page about it.
  beforeLoad: ({ context }) => {
    if (!context.connector) throw notFound()
  },
  head: () => ({ meta: [{ title: 'Connect an AI assistant · roster-builder' }] }),
  component: ConnectorSetup,
})

/** How to connect Claude to the connector (ADR-0013), what to ask it first, and what it can't do. */
function ConnectorSetup() {
  const { snapshot, club, pool, briefs } = Route.useRouteContext()
  // The site the page is read on, whether the server or the browser draws it.
  const { origin } = useRouter()
  return (
    <main>
      <h1>Connect an AI assistant</h1>
      <p>
        Ask the {club.name} acquisition board questions in plain English from Claude. The connector gives Claude the
        board's own numbers, with their sources and dates and a link back to the board. It's read-only and needs no
        login.
      </p>

      <section aria-labelledby="address">
        <h2 id="address">The address</h2>
        <CopyAddress address={new URL('/mcp', origin).href} />
      </section>

      <section aria-labelledby="steps">
        <h2 id="steps">Add it to Claude</h2>
        <ol>
          <li>
            Open <a href="https://claude.ai/customize/connectors">Claude's connectors page</a>.
          </li>
          <li>Choose Add, then Add custom connector.</li>
          <li>Paste the address above and choose Continue.</li>
          <li>Check that the sign-in method is No sign-in, then choose Add.</li>
          <li>In a new conversation, open the + menu, choose Connectors and turn this one on. Then ask a question.</li>
        </ol>
        <p>
          On a Team or Enterprise plan, an owner adds it once in the organization's settings, and then each member
          connects to it from the connectors page. Each club's site has its own connector, which answers only for that
          club, and a Free plan allows one custom connector. If Claude's screens have changed, follow{' '}
          <a href="https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp">
            Claude's own instructions
          </a>
          .
        </p>
      </section>

      <section aria-labelledby="questions">
        <h2 id="questions">Questions to try</h2>
        <ul>
          {exampleQuestions({ snapshot, pool, briefs }).map((question) => (
            <li key={question}>{question}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cannot">
        <h2 id="cannot">What it can't answer</h2>
        <p>
          When the board doesn't have something, the connector returns an error that says what's missing, and never an
          estimate to fill the gap. That isn't a fault. It can't answer a question about:
        </p>
        <ul>
          <li>pitchers, or anyone else who isn't a hitter on the board</li>
          <li>the contract, salary or value of most hitters who aren't the club's targets</li>
          <li>a Brief for a hitter who isn't a target, or whose Brief was blocked</li>
          <li>anything that happened after {day(snapshot.built_at)}, when its data was built</li>
          <li>an assumption set outside the limits the board accepts</li>
        </ul>
        <p>
          One answer lists at most {MOST_HITTERS} hitters. If more match, it says how many, so you can narrow the
          question. The connector can't save or change anything.
        </p>
      </section>

      <section aria-labelledby="check">
        <h2 id="check">Check what matters</h2>
        <p>
          The connector tells the assistant to report only what the board returns and not to fill gaps from memory, but
          it can't enforce that. The assistant's own wording isn't checked, so follow the link in its answer and check
          any number you mean to use.
        </p>
      </section>

      <section aria-labelledby="recorded">
        <h2 id="recorded">What is recorded</h2>
        <p>
          This project's logs record only which tool ran and whether it worked. They never hold what you asked, the
          hitters you named or the answer. Vercel, which hosts the site, handles requests{' '}
          <a href="https://vercel.com/legal/privacy-policy">under its own terms</a>.
        </p>
      </section>
    </main>
  )
}
