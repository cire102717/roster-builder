import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(cleanup)

// The router resets scroll on every navigation, and jsdom doesn't implement scrolling.
if (typeof window !== 'undefined') {
  window.scrollTo = () => {}
}
