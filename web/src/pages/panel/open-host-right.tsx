import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { api, ApiError, errorMessage, post } from "@/lib/api"

/** Lets the owner take Open Host away from one player, or give it back. */
export function OpenHostRight({ pid }: { pid: number }) {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [problem, setProblem] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    api<{ rights: { open_host: boolean } }>(`/api/panel/misc-rights?pid=${pid}`)
      .then((response) => !cancelled && setAllowed(response.rights.open_host))
      .catch((error) => {
        if (!cancelled) setProblem(error instanceof ApiError && error.status === 404 ? "This profile is not stored on the server." : errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [pid])

  async function change(value: boolean) {
    setBusy(true)
    setAllowed(value)
    try {
      await post("/api/panel/misc-rights", { pid, key: "open_host", value })
      toast.success(value ? "This player can use Open Host" : "Open Host taken away from this player")
    } catch (error) {
      setAllowed(!value)
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Field orientation="horizontal" className="rounded-lg border p-3">
      <FieldContent>
        <FieldLabel htmlFor="open-host-right">May use Open Host</FieldLabel>
        <FieldDescription>{problem || "On for every player. Switch it off for someone who misuses it: only their friends can join them then."}</FieldDescription>
      </FieldContent>
      {!problem && (allowed === null ? <Skeleton className="h-5 w-8" /> : <Switch id="open-host-right" checked={allowed} disabled={busy} onCheckedChange={(value) => void change(value)} />)}
    </Field>
  )
}
