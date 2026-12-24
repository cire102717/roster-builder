import { cn } from 'cn'
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'

/** Anything inside a table that Tab can reach on its own, so its scroll box doesn't need to be a
 * Tab stop or a region. */
const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'details > summary:first-of-type',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

/** Watches whether `box` scrolls sideways while `table` holds nothing focusable of its own. When
 * it does, the box becomes a focusable region so a keyboard user can scroll it with arrow keys;
 * when it fits (as on desktop) or holds links of its own, it takes neither role nor Tab stop. */
function useScrollableRegion(boxRef: RefObject<HTMLDivElement | null>, tableRef: RefObject<HTMLTableElement | null>) {
  const [region, setRegion] = useState(false)
  useEffect(() => {
    const box = boxRef.current
    const table = tableRef.current
    if (!box || !table) return
    const check = () => {
      const overflows = box.scrollWidth > box.clientWidth + 1
      const hasFocusable = table.querySelector(FOCUSABLE) !== null
      setRegion(overflows && !hasFocusable)
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(box)
    observer.observe(table)
    return () => observer.disconnect()
  }, [boxRef, tableRef])
  return region
}

/** A table that scrolls sideways within its own box on narrow screens, holding its first column in
 * place, keeping its caption to the box's width, and printing in full. When the box scrolls and
 * holds nothing focusable, it becomes a focusable region named by the table's caption so arrow
 * keys can scroll it; otherwise it adds no Tab stop and no region. */
export function ScrollTable({
  caption,
  captionClassName,
  className,
  children,
}: {
  caption: ReactNode
  captionClassName?: string
  className?: string
  children: ReactNode
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const captionId = useId()
  const focusableRegion = useScrollableRegion(boxRef, tableRef)

  return (
    <div
      ref={boxRef}
      tabIndex={focusableRegion ? 0 : undefined}
      role={focusableRegion ? 'region' : undefined}
      aria-labelledby={focusableRegion ? captionId : undefined}
      className="relative @container overflow-x-auto print:overflow-visible"
    >
      <table
        ref={tableRef}
        className={cn(
          "[&_thead_th:first-child]:sticky [&_thead_th:first-child]:left-0 [&_thead_th:first-child]:z-10 [&_thead_th:first-child]:bg-muted [&_tbody_th[scope=row]:first-child]:sticky [&_tbody_th[scope=row]:first-child]:left-0 [&_tbody_th[scope=row]:first-child]:z-[1] [&_tbody_th[scope=row]:first-child]:bg-background print:[&_th]:static",
          className,
        )}
      >
        <caption id={captionId} className={cn('max-w-[100cqw]', captionClassName)}>
          {caption}
        </caption>
        {children}
      </table>
    </div>
  )
}
