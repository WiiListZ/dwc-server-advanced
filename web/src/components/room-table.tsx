import { ChevronRight } from "lucide-react"

import { GameName } from "@/components/game-name"
import { StatusBadge, type Tone } from "@/components/status-badge"
import { TimeAgo } from "@/components/time-ago"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { Account, Room, RoomPlayer } from "@/lib/api"
import { playerName, roomContainsAccount, roomStateLabel, roomType, sortedPlayers } from "@/lib/format"
import { roomKindLabel } from "@/lib/mkw"

const stateTone = (state?: string): Tone => (state === "playing" ? "success" : state === "matchmaking" ? "info" : "neutral")

/** What a room is doing. */
export function RoomStatus({ room }: { room: Room }) {
  return (
    <StatusBadge tone={stateTone(room.state)}>
      {roomStateLabel(room.state)}
      {room.state === "playing" && room.race?.num ? ` · race ${room.race.num}` : ""}
    </StatusBadge>
  )
}

export const playerCount = (room: Room) => {
  const count = Object.keys(room.players || {}).length
  return `${count} player${count === 1 ? "" : "s"}`
}

/** Public or private, with the kind of match when the game tells it. */
export const roomTypeLabel = (room: Room) => [roomType(room) === "private" ? "Private" : "Public", room.rk && roomKindLabel(room.rk)].filter(Boolean).join(" · ")

export const isHost = (room: Room, player: RoomPlayer) => !!room.host_pid && String(room.host_pid) === String(player.pid ?? "")

/** The open rooms with the names of who is inside. A row opens the details of its room. */
export function RoomTable({
  rooms,
  account,
  loading,
  empty,
  onOpen,
}: {
  rooms: Room[]
  account?: Account
  loading?: boolean
  /** Said when there are no rooms. */
  empty: string
  onOpen: (room: Room) => void
}) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-3">Game</TableHead>
            <TableHead className="px-3 max-md:hidden">Players</TableHead>
            <TableHead className="px-3">Status</TableHead>
            <TableHead className="px-3 max-lg:hidden">Opened</TableHead>
            <TableHead className="px-3">
              <span className="sr-only">Details</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <TableRow key={i} className="hover:bg-transparent">
                <TableCell colSpan={5} className="px-3 py-3">
                  <Skeleton className="h-9 w-full max-w-md" />
                </TableCell>
              </TableRow>
            ))
          ) : rooms.length ? (
            rooms.map((room) => (
              <TableRow
                key={room.id}
                className="cursor-pointer"
                onClick={(event) => {
                  // The button of the row opens the room on its own.
                  if (!(event.target as HTMLElement).closest("button")) onOpen(room)
                }}
              >
                <TableCell className="w-2/5 max-w-0 min-w-40 px-3 py-2.5">
                  <span className="flex items-center gap-2 font-medium">
                    <GameName name={room.game} className="truncate" />
                    {roomContainsAccount(room, account) && (
                      <Badge variant="secondary" className="max-sm:hidden">
                        You
                      </Badge>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    <span className="md:hidden">
                      {playerCount(room)} · {roomType(room) === "private" ? "Private" : "Public"}
                    </span>
                    <span className="max-md:hidden">
                      {roomTypeLabel(room)} · <span className="font-mono">{room.id}</span>
                    </span>
                  </span>
                </TableCell>
                <TableCell className="w-2/5 max-w-0 min-w-32 px-3 py-2.5 max-md:hidden">
                  <span className="block truncate">
                    {sortedPlayers(room, account)
                      .map(([, player]) => playerName(player))
                      .join(", ") || "-"}
                  </span>
                  <span className="block text-xs text-muted-foreground">{playerCount(room)}</span>
                </TableCell>
                <TableCell className="px-3 py-2.5">
                  <RoomStatus room={room} />
                </TableCell>
                <TableCell className="px-3 py-2.5 text-muted-foreground max-lg:hidden">
                  <TimeAgo value={room.created} />
                </TableCell>
                <TableCell className="w-10 py-2.5 pr-2 pl-0 text-right">
                  <Button size="icon-sm" variant="ghost" className="text-muted-foreground" aria-label={`Open room ${room.id}`} onClick={() => onOpen(room)}>
                    <ChevronRight />
                  </Button>
                </TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={5} className="h-28 text-center whitespace-normal text-muted-foreground">
                {empty}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  )
}
