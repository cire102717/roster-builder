import { LOW_RELIABILITY } from '../marcel.ts'
import { Badge } from './ui/badge.tsx'

/** A projection's reliability to two decimals, badged when it's low. */
export function Reliability({ value }: { value: number }) {
  return (
    <>
      {value.toFixed(2)}
      {value < LOW_RELIABILITY && (
        <>
          {' '}
          <Badge>Low</Badge>
        </>
      )}
    </>
  )
}
