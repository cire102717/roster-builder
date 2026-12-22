import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import type { ComponentProps } from 'react'

// From shadcn/ui's Badge (radix-nova style, shadcn 4.24.1), cut to what the app uses and
// painted only with design tokens. Both variants are the app's own. A printout leaves the fill
// off, so printed, a badge is outlined in its text color instead.
const badgeVariants = cva(
  'inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 type-label whitespace-nowrap print:border-current',
  {
    variants: {
      variant: {
        // Marks what the reader should weigh with care, such as low reliability or an estimate.
        caution: 'bg-caution text-caution-foreground',
        // Marks a plain fact about a figure, such as that a report gives it.
        neutral: 'bg-muted text-foreground',
      },
    },
    defaultVariants: {
      variant: 'caution',
    },
  },
)

export function Badge({ className, variant = 'caution', ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" data-variant={variant} className={cn(badgeVariants({ variant }), className)} {...props} />
}
