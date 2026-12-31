import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

/** A short form over the page: a dialog, or a drawer on phones. */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  submitLabel,
  destructive,
  busy,
  disabled,
  onSubmit,
  children,
  className,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  submitLabel: string
  destructive?: boolean
  busy?: boolean
  disabled?: boolean
  onSubmit: () => void
  children: ReactNode
  className?: string
}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <ResponsiveDialogContent className={cn("md:max-h-[90svh] md:overflow-y-auto sm:max-w-lg", className)}>
        <form
          className="flex min-h-0 flex-col md:gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit()
          }}
        >
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle className="text-lg font-semibold">{title}</ResponsiveDialogTitle>
            {description && <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>}
          </ResponsiveDialogHeader>
          <div className="min-h-0 max-md:overflow-y-auto max-md:p-4 max-md:pt-1">{children}</div>
          <ResponsiveDialogFooter className="max-md:flex-row max-md:*:flex-1">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={busy || disabled}>
              {busy && <Spinner />} {submitLabel}
            </Button>
          </ResponsiveDialogFooter>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
