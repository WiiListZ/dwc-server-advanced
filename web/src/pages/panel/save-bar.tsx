import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useUnsavedChanges } from "@/pages/panel/panel-context"

/** The buttons under a form. They stay at the bottom of the window while the form is longer than it. */
export function SaveBar({ dirty, what, busy, onSave, onReset }: { dirty: boolean; /** Names the changes, like "the name filter". */ what: string; busy: boolean; onSave: () => void; onReset: () => void }) {
  useUnsavedChanges(dirty, what)
  return (
    <div role="group" aria-label={`Save ${what}`} className="sticky bottom-0 z-10 -mx-4 -mb-4 flex items-center justify-end gap-2 border-t bg-background px-4 py-3 sm:-mb-6 md:rounded-b-xl lg:-mx-7 lg:px-7">
      <span className="mr-auto text-sm text-muted-foreground" aria-live="polite">
        {dirty ? "Unsaved changes" : ""}
      </span>
      <Button type="button" variant="outline" disabled={!dirty || busy} onClick={onReset}>
        Reset
      </Button>
      <Button type="button" disabled={!dirty || busy} onClick={onSave}>
        {busy && <Spinner />} Save changes
      </Button>
    </div>
  )
}
