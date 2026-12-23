import type { ReactNode, Ref } from 'react'

/** One of a group's choices: its key, what it reads, and how many hitters it lists, if it counts. */
export interface Choice<K extends string> {
  key: K
  label: string
  count?: number
}

/**
 * A group of radio buttons drawn as buttons: one Tab stop, the arrow keys move through it,
 * and the chosen one is filled. `joined` buttons share their borders, as a segmented control
 * does, except on a phone, where they part and wrap, each at least 32px tall. `tabs` are the
 * board's list, underlined when chosen. A count reads in brackets, "3B (30)", though only the
 * number shows.
 */
export function ButtonChoices<K extends string>({
  legend,
  name,
  choices,
  chosen,
  onChoose,
  look,
  legendShown = true,
  stackOnPhone = false,
  chosenRef,
}: {
  legend: string
  name: string
  choices: Choice<K>[]
  chosen: K
  onChoose: (key: K) => void
  look: 'joined' | 'tabs'
  /** Whether the legend shows, or is only for assistive technology. */
  legendShown?: boolean
  /** Whether, on a phone, the group takes a line of its own, with its legend above it. */
  stackOnPhone?: boolean
  /** The chosen radio button, for focus to go to. */
  chosenRef?: Ref<HTMLInputElement>
}) {
  return (
    <fieldset
      className={
        look === 'tabs'
          ? 'mb-0 flex flex-wrap items-end gap-x-5 gap-y-0'
          : `mb-0 flex flex-wrap items-center gap-x-0 gap-y-1.5 type-small max-sm:gap-1.5 ${stackOnPhone ? 'max-sm:w-full' : ''}`
      }
    >
      <legend className={legendShown ? `mr-2 type-small font-medium ${stackOnPhone ? 'max-sm:mb-1.5 max-sm:w-full' : ''}` : 'sr-only'}>
        {legend}
      </legend>
      {choices.map((choice) => (
        <label key={choice.key} className={look === 'tabs' ? TAB : JOINED}>
          <input
            ref={choice.key === chosen ? chosenRef : undefined}
            type="radio"
            name={name}
            className="absolute inset-0 m-0 size-full cursor-pointer appearance-none opacity-0"
            checked={choice.key === chosen}
            onChange={() => onChoose(choice.key)}
          />
          {choice.label}
          {choice.count !== undefined && (
            <>
              {' '}
              <Count count={choice.count} filled={look === 'joined'} />
            </>
          )}
        </label>
      ))}
    </fieldset>
  )
}

/** A choice's count: the number shows, and the brackets are for assistive technology, which reads
 * "3B (30)". */
function Count({ count, filled }: { count: number; filled: boolean }): ReactNode {
  // On a filled button, the number takes the button's text color.
  return (
    <span
      className={`pl-0.5 font-normal tabular-nums text-muted-foreground ${filled ? 'group-has-checked:text-primary-foreground' : ''}`}
    >
      <span className="sr-only">(</span>
      {count}
      <span className="sr-only">)</span>
    </span>
  )
}

// The radio button inside covers its button, unseen, so a click or a tap lands on it, and it takes
// focus, so its button shows the focus ring.
const FOCUS = 'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring'

// Joined on a wider screen: borders shared, the ends rounded. On a phone: apart, each rounded, 32px.
const JOINED =
  'group relative inline-flex h-8 cursor-pointer items-center whitespace-nowrap rounded-md border border-input bg-background px-2 ' +
  'has-checked:border-primary has-checked:bg-primary has-checked:font-semibold has-checked:text-primary-foreground ' +
  'sm:-ml-px sm:h-7 sm:rounded-none sm:first-of-type:ml-0 sm:first-of-type:rounded-l-md sm:last-of-type:rounded-r-md ' +
  FOCUS

// Underlined when chosen, on the board's title bar.
const TAB =
  'group relative inline-flex cursor-pointer items-baseline whitespace-nowrap border-b-3 border-transparent pt-2 pb-1.5 ' +
  'has-checked:border-primary has-checked:font-semibold ' +
  FOCUS
