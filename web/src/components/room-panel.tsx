import { Crown } from "lucide-react"
import type { ReactNode } from "react"

import { CopyButton } from "@/components/copy-button"
import { GameName } from "@/components/game-name"
import { PlayerCodeText } from "@/components/player-code"
import { isHost, playerCount, RoomStatus, roomTypeLabel } from "@/components/room-table"
import { SidePanel, SidePanelBody, SidePanelDescription, SidePanelFooter, SidePanelHeader, SidePanelTitle } from "@/components/side-panel"
import { TimeAgo } from "@/components/time-ago"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { Account, Room, RoomPlayer } from "@/lib/api"
import { playerMatchesAccount, playerName, playerStateLabel, sortedPlayers } from "@/lib/format"

/** One room and who is inside, beside the page. */
export function RoomPanel({
  open,
  onClose,
  room,
  account,
  showPid,
  notice,
  renderName = playerName,
  playerNote,
  playerActions,
  children,
}: {
  open: boolean
  onClose: () => void
  /** Missing once the room has closed. */
  room?: Room
  account?: Account
  showPid?: boolean
  notice?: ReactNode
  renderName?: (player: RoomPlayer) => ReactNode
  /** Said under the state of a player. */
  playerNote?: (player: RoomPlayer) => ReactNode
  playerActions?: (player: RoomPlayer) => ReactNode
  /** What can be done with the room. */
  children?: ReactNode
}) {
  return (
    <SidePanel open={open} onClose={onClose}>
      {room ? (
        <>
          <SidePanelHeader>
            <div className="grid gap-1.5 pr-8 text-left">
              <SidePanelTitle>
                <GameName name={room.game} />
              </SidePanelTitle>
              <SidePanelDescription className="flex items-center gap-1.5">
                {roomTypeLabel(room)} room <span className="font-mono">{room.id}</span>
                <CopyButton value={room.id} label="Copy room ID" />
              </SidePanelDescription>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <RoomStatus room={room} />
              {room.state !== "playing" && !!room.race?.num && <span>Race {room.race.num}</span>}
              {room.created && (
                <span className="text-muted-foreground">
                  Opened <TimeAgo value={room.created} />
                </span>
              )}
            </div>
          </SidePanelHeader>
          <SidePanelBody className="grid content-start gap-4">
            {notice}
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="px-3">{playerCount(room)}</TableHead>
                    <TableHead className="px-3">State</TableHead>
                    {playerActions && (
                      <TableHead className="px-3">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedPlayers(room, account).map(([slot, player]) => (
                    <TableRow key={slot}>
                      <TableCell className="px-3">
                        <span className="flex items-center gap-1.5 font-medium">
                          {renderName(player)}
                          {isHost(room, player) && <Crown className="size-3.5 text-muted-foreground" aria-label="Host" />}
                          {playerMatchesAccount(player, account) && <Badge variant="secondary">You</Badge>}
                        </span>
                        {player.fc || (showPid && player.pid) ? (
                          <PlayerCodeText fc={player.fc} pid={showPid ? player.pid : undefined} />
                        ) : (
                          <span className="text-xs text-muted-foreground">Slot {slot}</span>
                        )}
                      </TableCell>
                      <TableCell className="px-3 text-muted-foreground">
                        {playerStateLabel(player.state)}
                        {playerNote?.(player)}
                      </TableCell>
                      {playerActions && (
                        <TableCell className="px-3 text-right">
                          <span className="inline-flex gap-1.5">{playerActions(player)}</span>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </SidePanelBody>
          <SidePanelFooter>{children}</SidePanelFooter>
        </>
      ) : (
        <SidePanelHeader>
          <SidePanelTitle>Room closed</SidePanelTitle>
          <SidePanelDescription>This room no longer exists.</SidePanelDescription>
        </SidePanelHeader>
      )}
    </SidePanel>
  )
}
