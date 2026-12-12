/**
 * Everything Tab can reach, as a CSS selector. A tabindex of -1 takes an element out of the
 * order, as it does the board's hitters but the one on the player card. Of a group of radio
 * buttons, Tab reaches only the checked one. The smoke tests' keyboard check Tabs through these
 * in a browser, and the route tests' `tab()` moves focus through them in jsdom, which has no Tab.
 */
export const TAB_STOPS = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="radio"])',
  'input[type="radio"]:checked:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
]
  .map((selector) => `${selector}:not([tabindex="-1"])`)
  .join(', ')
