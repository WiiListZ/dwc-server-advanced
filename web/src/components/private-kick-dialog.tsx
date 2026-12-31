import { useEffect, useState } from "react"
import { toast } from "sonner"

import { FormDialog } from "@/components/form-dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage, post, type Room, type RoomPlayer } from "@/lib/api"
import { playerIdentifier, playerName, roomType } from "@/lib/format"

export type KickTarget = { room: Room; player: RoomPlayer }

export function PrivateKickDialog({ target, onClose, onDone }: { target: KickTarget | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("")
  const [keepOut, setKeepOut] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setReason("")
    setKeepOut(false)
  }, [target])

  const isPrivate = target ? roomType(target.room) === "private" : false

  async function submit() {
    if (!target || !reason.trim()) return
    setBusy(true)
    try {
      const response = await post<{ open_host_block?: boolean }>("/api/panel/my/kick", {
        room_id: target.room.id,
        identifier: playerIdentifier(target.player),
        reason: reason.trim(),
        blacklist_open_host: isPrivate && keepOut,
      })
      toast.success(`Kick sent to ${playerName(target.player)}`, {
        description: response?.open_host_block ? "They can no longer join you through Open Host." : undefined,
      })
      onDone()
      onClose()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open={!!target}
      onClose={onClose}
      title={`Kick ${target ? playerName(target.player) : "player"}`}
      description={
        <>
          {isPrivate ? "Private" : "Public"} room <span className="font-mono">{target?.room.id}</span>. Players with the payload see the reason in the game.
        </>
      }
      submitLabel="Kick player"
      destructive
      busy={busy}
      disabled={!reason.trim()}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="kick-reason">Reason</FieldLabel>
          <Textarea id="kick-reason" required autoFocus maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          <FieldDescription>{reason.length}/200</FieldDescription>
        </Field>
        {isPrivate && (
          <Field orientation="horizontal">
            <Checkbox id="kick-keep-out" checked={keepOut} onCheckedChange={(v) => setKeepOut(v === true)} />
            <FieldContent>
              <FieldLabel htmlFor="kick-keep-out">Also keep out of my Open Host</FieldLabel>
              <FieldDescription>They can no longer join you with just your friend code. Nothing changes for other players.</FieldDescription>
            </FieldContent>
          </Field>
        )}
      </FieldGroup>
    </FormDialog>
  )
}
