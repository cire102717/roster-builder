import { LIST } from '../format.ts'

/**
 * The notice at the top of a page whose link it can't wholly use: the values it's ignored, each as the link wrote
 * it, "position=XX", then anything else the page has to say about the link, a sentence each. It shows nothing when
 * there's nothing to say.
 */
export function LinkNotice({ page, ignored, notes = [] }: { page: string; ignored: string[]; notes?: string[] }) {
  if (ignored.length === 0 && notes.length === 0) return null
  return (
    <div
      role="alert"
      // Printed without its fill, it keeps an edge in its text color.
      className="max-w-[70ch] rounded-md bg-caution px-4 py-2 text-caution-foreground print:border print:border-current [&_code]:bg-inherit [&_code]:px-0 [&_p]:my-0"
    >
      {ignored.length > 0 && (
        <p>
          This link had values the {page} can't use, so it's ignored them:{' '}
          {LIST.formatToParts(ignored).map((part, i) =>
            part.type === 'element' ? <code key={i}>{part.value}</code> : part.value,
          )}
          .
        </p>
      )}
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  )
}
