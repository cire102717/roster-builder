import { useState } from 'react'
import { Button } from './ui/button.tsx'

/** An address with a button that copies it. It says whether that worked, on the page and to assistive technology. */
export function CopyAddress({ address }: { address: string }) {
  const [outcome, setOutcome] = useState('')
  const copy = async () => {
    try {
      // Absent on a page that isn't served over HTTPS, and it can be refused.
      await navigator.clipboard.writeText(address)
      setOutcome('Copied.')
    } catch {
      setOutcome("Couldn't copy. Select the address and copy it instead.")
    }
  }
  return (
    <div className="my-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      {/* Breaks anywhere, so a long address stays on a phone's screen, and one click selects all of it. */}
      <code className="select-all break-all">{address}</code>
      <Button type="button" variant="outline" className="text-foreground print:hidden" onClick={copy}>
        Copy the address
      </Button>
      <span role="status" className="type-small print:hidden">
        {outcome}
      </span>
    </div>
  )
}
