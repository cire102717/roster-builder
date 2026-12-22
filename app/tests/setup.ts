import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(cleanup)

if (typeof window !== 'undefined') {
  // The router scrolls to the top after a navigation, unless it's told not to, as a page is when it
  // changes its own link. A link to another page still does. jsdom doesn't implement scrolling,
  // so it's a spy, which tells a route test whether a navigation scrolled.
  window.scrollTo = vi.fn()
  afterEach(() => vi.mocked(window.scrollTo).mockClear())
  // The board sizes its scroll padding to its header. jsdom lays nothing out, so nothing
  // ever resizes and the observer has nothing to report.
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}
