import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(cleanup)

if (typeof window !== 'undefined') {
  // The router resets scroll on every navigation, and jsdom doesn't implement scrolling.
  window.scrollTo = () => {}
  // The board sizes its scroll padding to its header. jsdom lays nothing out, so nothing
  // ever resizes and the observer has nothing to report.
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}
