import { Flag, LogIn, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { RoomPanel } from "@/components/room-panel"
import { playerCount, RoomTable } from "@/components/room-table"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { errorMessage, list, post, type RaceEndStatus, type Room } from "@/lib/api"
import { relativeTime, roomType } from "@/lib/format"
import { usePanel } from "@/pages/panel/panel-context"

const RACE_END_RESULTS: Record<string, string> = {
  race_decided: "Finished",
  finished: "Race over",
  waiting_for_race: "Waiting for the race to start",
  not_in_race: "Not in a race",
  end_failed: "The game did not end the race",
  // Reported by older payloads.
  server_decision_message: "Ending the race",
  server_decision_message_failed: "Ending the race",
  native_timeout: "Finished",
  native_timeout_failed: "The game did not end the race",
}

const raceEndResultLabel = (result: string) => RACE_END_RESULTS[result] ?? result

const people = (n: number) => `${n} player${n === 1 ? "" : "s"}`

/** The 30-second rule of the game, for the players the command cannot reach. */
const waitingText = (n: number) => `${people(n)} without the payload: the game ends their race about 30 seconds after the first player finishes.`

function RaceEndSummary({ status }: { status: RaceEndStatus }) {
  return (
    <Alert>
      <Flag />
      <AlertTitle>{status.ended ? "Race over" : "Ending the race"}</AlertTitle>
      <AlertDescription>
        {status.payload > 0 && <p>{`${status.finished} of ${people(status.payload)} with the payload finished. Requested ${relativeTime(status.requested)}.`}</p>}
        {status.disconnect > 0 && <p>{`Connections closed for ${people(status.disconnect)}.`}</p>}
        {!status.ended && status.waiting > 0 && <p>{waitingText(status.waiting)}</p>}
      </AlertDescription>
    </Alert>
  )
}

/** The rooms of the panel. */
export function PanelRooms({ rooms, loading, empty }: { rooms: Room[]; loading: boolean; empty: string }) {
  const { openRoom, account } = usePanel()
  return <RoomTable rooms={rooms} account={account} loading={loading} empty={empty} onOpen={(room) => openRoom(room.id)} />
}

export function RoomSheet() {
  const { roomId, closeRoom, dashboard, account, can, openPlayer, openJoinDialog, refreshDashboard } = usePanel()
  const { confirm } = useConfirm()
  const room = dashboard.rooms.find((r) => r.id === roomId)

  async function deleteRoom(room: Room) {
    const ok = await confirm({
      title: `Delete room ${room.id}?`,
      description: `This kicks ${playerCount(room)} from the room.`,
      confirmLabel: "Delete room",
      destructive: true,
    })
    if (!ok) return
    try {
      const response = await post<{ room?: { id?: string; players?: unknown[] } }>("/api/panel/delete-room", { room_id: room.id })
      const kicked = list(response.room?.players).length
      toast.success(`Deleted room ${room.id}`, { description: `Kicked ${kicked} player${kicked === 1 ? "" : "s"}.` })
      closeRoom()
      void refreshDashboard()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function endRace(room: Room) {
    const ok = await confirm({
      title: `End ${room.race?.num ? `race ${room.race.num}` : "the race"}?`,
      description: "Players see that the race has been decided, then the results. Everyone stays in the room and goes on to the next course selection.",
      confirmLabel: "End race",
    })
    if (!ok) return
    try {
      const response = await post<{ room?: { payload_targets?: number; waiting_players?: number } }>("/api/panel/end-game", { room_id: room.id, end_mode: "auto" })
      const waiting = Number(response.room?.waiting_players || 0)
      toast.success("Ending the race", { description: waiting ? waitingText(waiting) : `Sent to ${people(Number(response.room?.payload_targets || 0))}.` })
      void refreshDashboard()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const isPrivate = !!room && roomType(room) === "private"
  const canEndRace = can("manage_rooms_end_game")

  return (
    <RoomPanel
      open={!!roomId}
      onClose={closeRoom}
      room={room}
      account={account}
      showPid
      notice={
        room?.race_end ? (
          <RaceEndSummary status={room.race_end} />
        ) : (
          canEndRace &&
          room?.race_end_support === "no_payload" && (
            <Alert>
              <Flag />
              <AlertTitle>Races here cannot be ended</AlertTitle>
              <AlertDescription>No player in this room has the payload. One is enough.</AlertDescription>
            </Alert>
          )
        )
      }
      playerNote={(player) => {
        const result = room?.race_end?.results?.[String(player.pid ?? "")]
        return result && <span className="block text-xs">{raceEndResultLabel(result)}</span>
      }}
      playerActions={(player) => (
        <Button size="xs" variant="outline" onClick={() => openPlayer({ pid: player.pid, fc: player.fc, name: player.name })}>
          Details
        </Button>
      )}
    >
      {room && !isPrivate && can("manage_rooms_join") && (
        <Button onClick={() => openJoinDialog(room.id)}>
          <LogIn data-icon="inline-start" /> Join room
        </Button>
      )}
      {canEndRace && room?.race_end_support === "ready" && (
        <Button variant="outline" onClick={() => void endRace(room)}>
          <Flag data-icon="inline-start" /> End race
        </Button>
      )}
      {room && can("manage_rooms_delete") && (
        <Button variant="destructive" onClick={() => void deleteRoom(room)}>
          <Trash2 data-icon="inline-start" /> Delete
        </Button>
      )}
    </RoomPanel>
  )
}
