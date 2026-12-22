import { type AssumptionInUse, shownInUse, shownValue } from '../assumptions.ts'
import { Button } from './ui/button.tsx'

/**
 * The indicator that the page's values rest on assumptions other than the defaults: each that's
 * changed, against its default, with a reset that returns every one to it, so a scenario is never
 * mistaken for the baseline. It shows nothing at the defaults.
 */
export function ChangedAssumptions({ changed, onReset }: { changed: AssumptionInUse[]; onReset: () => void }) {
  if (changed.length === 0) return null
  return (
    <section
      aria-label="Changed assumptions"
      className="my-4 flex max-w-[70ch] flex-wrap items-center gap-x-6 gap-y-2 rounded-md border-l-4 border-club-accent bg-muted px-4 py-2 [&_p]:my-0"
    >
      <div>
        <p>Valued under assumptions that differ from the defaults:</p>
        <ul className="my-0">
          {changed.map((assumption) => (
            <li key={assumption.param}>
              {assumption.label}: {shownInUse(assumption)}, default {shownValue(assumption)}
            </li>
          ))}
        </ul>
      </div>
      <Button type="button" variant="outline" className="print:hidden" onClick={onReset}>
        Reset assumptions
      </Button>
    </section>
  )
}
