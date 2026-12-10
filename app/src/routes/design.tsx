import { createFileRoute, Link } from '@tanstack/react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { AA_MINIMUM, colorPairs, colorTokens, contrastRatio, DATA_PALETTE } from '../design/tokens.ts'
import { TYPE_SCALE } from '../design/type.ts'

export const Route = createFileRoute('/design')({
  head: () => ({ meta: [{ title: 'Design system · roster-builder' }] }),
  component: Design,
})

/** The style guide: the tokens, type and components every page is built from, so new
 * views stay consistent. Everything on it is drawn from the same tokens the pages use. */
function Design() {
  const { club } = Route.useRouteContext()
  return (
    <main>
      <h1>Design system</h1>
      <p>
        The colors, type and components every page is built from. The colors of the {club.name}, from the club
        profile, frame each page; a separate palette, the same for every club, is used for data.
      </p>

      <section aria-labelledby="colors">
        <h2 id="colors">Colors</h2>
        <p>
          Every color is a token: a CSS variable with a role. Pages paint only with tokens, through Tailwind utilities
          such as <code>bg-club</code> and <code>text-muted-foreground</code>.
        </p>
        <table>
          <caption>Color tokens</caption>
          <thead>
            <tr>
              <th scope="col">Token</th>
              <th scope="col">Value</th>
              <th scope="col">Use</th>
            </tr>
          </thead>
          <tbody>
            {colorTokens(club).map(({ name, value, use }) => (
              <tr key={name}>
                <th scope="row">
                  <Swatch token={name} />
                  <code>--{name}</code>
                </th>
                <td className="text-left">
                  <code>{value}</code>
                </td>
                <td className="text-left">{use}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Every color in use meets WCAG AA against what it sits on, for any club: 4.5:1 for text, and 3:1 for what
          isn't text but has to be seen, such as a focus ring or a chart mark. A test checks each pair, for this club
          and a fake one.
        </p>
        <table>
          <caption>Contrast</caption>
          <thead>
            <tr>
              <th scope="col">Pair</th>
              <th scope="col">Sample</th>
              <th scope="col">Contrast</th>
              <th scope="col">AA needs</th>
            </tr>
          </thead>
          <tbody>
            {colorPairs(club).map(({ color, on, kind }) => (
              <tr key={`${color.name} on ${on.name}`}>
                <th scope="row">
                  {color.name} on {on.name}
                </th>
                <td className="text-left">
                  {kind === 'text' ? (
                    <span className="rounded-sm px-2 py-1" style={paint(color.name, on.name)}>
                      Aa
                    </span>
                  ) : (
                    <span className="inline-block rounded-sm p-1 align-middle" style={paint(color.name, on.name)}>
                      <Swatch token={color.name} />
                    </span>
                  )}
                </td>
                <td>{roundedDown(contrastRatio(color.value, on.value))}:1</td>
                <td>{AA_MINIMUM[kind]}:1</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="type">
        <h2 id="type">Type scale</h2>
        <p>
          One typeface, the reader's system font, at six sizes. Each role has a utility, and the page's elements take
          theirs from it. Numbers in tables use tabular figures, so columns line up.
        </p>
        <ul aria-labelledby="type" className="list-none pl-0">
          {TYPE_SCALE.map(({ role, utility }) => (
            <li key={utility}>
              <span className={utility}>{role}</span> · <code>{utility}</code>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="components">
        <h2 id="components">Components</h2>
        <p>
          Built on <a href="https://ui.shadcn.com/">shadcn/ui</a>, whose components live in the repo as source and
          paint only with the tokens above.
        </p>
        <h3>Buttons</h3>
        <div className="flex flex-wrap gap-3">
          <Button type="button">Primary</Button>
          <Button type="button" variant="outline">
            Outline
          </Button>
          <Button type="button" variant="ghost">
            Ghost
          </Button>
          <Button type="button" variant="link">
            Link
          </Button>
        </div>
        <h3>Badges</h3>
        <p>
          A caution badge marks what the reader should weigh with care, such as a projection's low reliability:{' '}
          <Badge variant="caution">Low</Badge>
        </p>
        <h3>Tables</h3>
        <table>
          <caption>A table, as the board sets one</caption>
          <thead>
            <tr>
              <th scope="col">Hitter</th>
              <th scope="col">PA</th>
              <th scope="col">wOBA</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">A hitter</th>
              <td>600</td>
              <td>.340</td>
            </tr>
          </tbody>
        </table>
        <h3>Links</h3>
        <p>
          <Link to="/methodology">A link to the methodology page</Link>
        </p>
      </section>

      <section aria-labelledby="data">
        <h2 id="data">Data palette</h2>
        <p>
          Charts use their own colors, never the club's, so a series can't be mistaken for part of the frame. They're
          the colors of <a href="https://jfly.uni-koeln.de/color/">Okabe and Ito's palette for color-blind readers</a>{' '}
          that stand out at least 3:1 on a white page: four, one for each hitter in a comparison. A test checks that
          every pair still looks distinct with protanopia, deuteranopia and tritanopia. Color is never the only cue:
          each series is also labeled.
        </p>
        <table>
          <caption>Data palette</caption>
          <thead>
            <tr>
              <th scope="col">Color</th>
              <th scope="col">Value</th>
              <th scope="col">Use</th>
            </tr>
          </thead>
          <tbody>
            {DATA_PALETTE.map(({ name, value, use }) => (
              <tr key={name}>
                <th scope="row">
                  <Swatch token={name} />
                  {name}
                </th>
                <td className="text-left">
                  <code>{value}</code>
                </td>
                <td className="text-left">{use}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  )
}

/** Text in one token's color on another's. */
function paint(color: string, on: string) {
  return { color: `var(--${color})`, backgroundColor: `var(--${on})` }
}

/** A contrast ratio to two decimals, rounded down, so it's never shown as passing when it
 * doesn't. */
function roundedDown(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2)
}

/** A square of the token's color, as the page has it. It's decorative: the token's name
 * and value say what it is. */
function Swatch({ token }: { token: string }) {
  return (
    <span
      aria-hidden="true"
      className="mr-2 inline-block size-4 rounded-sm border border-input align-middle"
      style={{ backgroundColor: `var(--${token})` }}
    />
  )
}
