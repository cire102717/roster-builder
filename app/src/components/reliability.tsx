import { reliabilityText } from '../format.ts'
import { isLowReliability } from '../marcel.ts'
import { Badge } from './ui/badge.tsx'

/** A projection's reliability to two decimals, badged when it's low. */
export function Reliability({ value }: { value: number }) {
  return (
    <>
      {reliabilityText(value)}
      {isLowReliability(value) && (
        <>
          {' '}
          <Badge>Low</Badge>
        </>
      )}
    </>
  )
}
