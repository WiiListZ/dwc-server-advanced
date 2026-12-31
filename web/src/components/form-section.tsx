import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** A form made of parts with a line between them. */
export function FormSections({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("divide-y *:py-8 *:first:pt-0 *:last:pb-0", className)}>{children}</div>
}

/** One part of a form: what it is about on the left, its fields on the right. */
export function FormSection({ id, title, description, children }: { id?: string; title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="grid grid-cols-1 gap-x-10 gap-y-5 md:grid-cols-3">
      <div>
        <h2 className="font-semibold text-balance">{title}</h2>
        {description && <div className="mt-1 text-sm leading-6 text-pretty text-muted-foreground">{description}</div>}
      </div>
      <div className="min-w-0 sm:max-w-3xl md:col-span-2">{children}</div>
    </section>
  )
}
