import { type Ref, useId, useState } from 'react'
import {
  type AssumptionInUse,
  type AssumptionsInUse,
  type AssumptionsSearch,
  acceptedValue,
  acceptsText,
  shownValue,
  stepOf,
} from '../assumptions.ts'
import { Button } from './ui/button.tsx'

/**
 * The assumptions panel: a box for each assumption, labeled with its unit and giving its default,
 * which the AGM can change to test the board against another CBA or payroll room, and a reset that
 * returns every one to its default. It's closed until it's opened, so the board's hitters still
 * start on a laptop's first screen.
 */
export function AssumptionsPanel({
  assumptions,
  onChange,
  onReset,
  summaryRef,
}: {
  assumptions: AssumptionsInUse['assumptions']
  /** Sets the assumption a link names `param` to `value`. */
  onChange: (param: keyof AssumptionsSearch, value: number) => void
  /** Returns every assumption to its default. */
  onReset: () => void
  /** The panel's summary, which opens and closes it, for focus to be moved to. */
  summaryRef: Ref<HTMLElement>
}) {
  const all = Object.values<AssumptionInUse>(assumptions)
  return (
    <details className="mb-4 print:hidden">
      <summary ref={summaryRef} className="type-small w-fit cursor-pointer font-medium">
        Assumptions
      </summary>
      {/* The boxes, then the reset under them, rather than in a row as a fieldset's choices are. */}
      <fieldset className="@container mt-2 mb-0 w-full min-w-0 flex-col items-start gap-3">
        <legend className="sr-only">Assumptions</legend>
        {/* As many columns as the panel has room for, not the window: beside the needs guide it's narrow
            however wide the window is. */}
        <div className="grid w-full gap-x-6 gap-y-3 @md:grid-cols-2 @3xl:grid-cols-3">
          {all.map((assumption) => (
            <AssumptionBox key={assumption.param} assumption={assumption} onChange={onChange} />
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          // Off at the defaults, as Clear filters is with no filter set.
          disabled={all.every(({ changed }) => !changed)}
          onClick={onReset}
        >
          Reset assumptions
        </Button>
      </fieldset>
    </details>
  )
}

/**
 * A box for one assumption, labeled with its unit, with its default under it. Each value typed
 * that the assumption accepts is used at once. While what's typed isn't one, such as an empty box
 * on the way to another value, the value in use stays, and the box says what it accepts. Leaving
 * the box puts the value in use back.
 */
function AssumptionBox({
  assumption,
  onChange,
}: {
  assumption: AssumptionInUse
  onChange: (param: keyof AssumptionsSearch, value: number) => void
}) {
  const id = useId()
  // What's typed, while the box is being typed in.
  const [typed, setTyped] = useState<string | null>(null)
  const invalid = typed !== null && acceptedValue(assumption, typed) === undefined
  const { min, max } = assumption.accepts
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="type-small font-medium">
        {assumption.label}, in {assumption.unit}
      </label>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={stepOf(assumption)}
          className="w-28"
          value={typed ?? assumption.inUse}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-default ${id}-accepts` : `${id}-default`}
          onChange={(event) => {
            setTyped(event.target.value)
            const value = acceptedValue(assumption, event.target.value)
            if (value !== undefined) onChange(assumption.param, value)
          }}
          onBlur={() => setTyped(null)}
        />
        <span id={`${id}-default`} className="type-small text-muted-foreground">
          Default: {shownValue(assumption)}
        </span>
      </div>
      {invalid && (
        <span id={`${id}-accepts`} className="type-small">
          {acceptsText(assumption)}
        </span>
      )}
    </div>
  )
}
