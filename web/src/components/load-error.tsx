import { CircleAlert } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

/** Says what could not be loaded, why, and lets the visitor try again. */
export function LoadError({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <Alert variant="destructive" className="has-data-[slot=alert-action]:pr-24">
      <CircleAlert />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="first-letter:uppercase">{message}</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  )
}
