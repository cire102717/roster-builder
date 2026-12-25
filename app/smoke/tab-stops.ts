/** What a closed details element holds, other than its summary. */
const CLOSED_DETAILS = 'details:not([open]) > :not(summary), details:not([open]) > :not(summary) *'

/** What a popover holds while it's closed. */
const CLOSED_POPOVER = '[popover]:not(:popover-open) *'

/**
 * Everything Tab can reach, as a CSS selector. A tabindex of -1 takes an element out of the
 * order, as it does the board's hitters but the one on the player card. Of a group of radio
 * buttons, Tab reaches only the checked one. A details element's summary, which opens and closes
 * it, is a stop, and what it holds isn't while it's closed, and the same
 * goes for a popover. The smoke tests' keyboard check Tabs
 * through these in a browser, and the route tests' `tab()` moves focus through them in jsdom,
 * which has no Tab.
 */
export const TAB_STOPS = [
  'details > summary:first-of-type',
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="radio"])',
  'input[type="radio"]:checked:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
]
  .map((selector) => `${selector}:not([tabindex="-1"]):not(${CLOSED_DETAILS}):not(${CLOSED_POPOVER})`)
  .join(', ')
