import { useEffect, useState } from "react"
import { toast } from "sonner"

import { FormDialog } from "@/components/form-dialog"
import { errorMessage, post } from "@/lib/api"
import { PlayerField } from "@/pages/panel/action-dialogs"
import { usePanel } from "@/pages/panel/panel-context"

export type ForceJoin = { identifier: string; roomId: string; expires: string }

export function JoinRoomDialog({ onStarted }: { onStarted: (join: ForceJoin) => void }) {
  const { joinRoomId, closeJoinDialog, account, refreshDashboard } = usePanel()
  const [identifier, setIdentifier] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (joinRoomId !== null) setIdentifier(account.fc || (account.pid ? String(account.pid) : ""))
  }, [joinRoomId, account])

  async function submit() {
    if (!joinRoomId || !identifier.trim()) return
    setBusy(true)
    try {
      const response = await post<{ room_id?: string; expires: string }>("/api/panel/join-room", { room_id: joinRoomId, identifier: identifier.trim() })
      onStarted({ identifier: identifier.trim(), roomId: response.room_id || joinRoomId, expires: response.expires })
      toast.success("Force join started", { description: `${identifier.trim()} → ${response.room_id || joinRoomId}` })
      closeJoinDialog()
      void refreshDashboard()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open={joinRoomId !== null}
      onClose={closeJoinDialog}
      title={`Join room ${joinRoomId ?? ""}`}
      description="For the next 2 minutes, this player is pulled into the room when they search for a match."
      submitLabel="Start"
      busy={busy}
      disabled={!identifier.trim()}
      onSubmit={() => void submit()}
      className="sm:max-w-md"
    >
      <PlayerField value={identifier} onChange={setIdentifier} autoFocus />
    </FormDialog>
  )
}
