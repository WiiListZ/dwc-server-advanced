import { useState } from "react"

import { RoomPanel } from "@/components/room-panel"
import { RoomTable } from "@/components/room-table"
import { Button } from "@/components/ui/button"
import { profileHref } from "@/components/user-avatar"
import type { Account, ProfileLink, Room, RoomPlayer } from "@/lib/api"
import { accountProfileIDs, playerIdentifier, playerName, roomContainsAccount, roomType } from "@/lib/format"

function canKick(room: Room, player: RoomPlayer, account?: Account) {
  return (
    !!account &&
    account.role === "player" &&
    !!account.pid &&
    !!account.rights?.private_room_kick &&
    roomType(room) === "private" &&
    String(room.host_pid || "") === String(account.pid) &&
    String(player.pid || "") !== String(account.pid) &&
    !!playerIdentifier(player)
  )
}

function canReport(room: Room, player: RoomPlayer, account?: Account) {
  const ids = accountProfileIDs(account)
  return !!account && !!room.id && roomContainsAccount(room, account) && !(player.pid && ids.has(String(player.pid))) && !!playerIdentifier(player)
}

export type PublicRoomsProps = {
  rooms: Room[]
  account?: Account
  links: Map<string, ProfileLink>
  loading: boolean
  onReport: (room: Room, player: RoomPlayer) => void
  onKick: (room: Room, player: RoomPlayer) => void
}

/** The open rooms, with what a player may do to the others in their own room. */
export function PublicRooms({ rooms, account, links, loading, onReport, onKick, empty = "No rooms are open right now." }: PublicRoomsProps & { empty?: string }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const room = rooms.find((r) => r.id === openId)
  return (
    <>
      <RoomTable rooms={rooms} account={account} loading={loading} empty={empty} onOpen={(r) => setOpenId(r.id)} />
      <RoomPanel
        open={!!openId}
        onClose={() => setOpenId(null)}
        room={room}
        account={account}
        renderName={(player) => {
          const link = player.fc ? links.get(player.fc) : undefined
          if (!link) return playerName(player)
          return (
            <a href={profileHref(link.username)} title={`Profile of ${link.username}`} className="underline underline-offset-4 hover:text-muted-foreground">
              {playerName(player)}
            </a>
          )
        }}
        playerActions={
          room && roomContainsAccount(room, account)
            ? (player) => (
                <>
                  {canReport(room, player, account) && (
                    <Button size="xs" variant="outline" onClick={() => onReport(room, player)}>
                      Report
                    </Button>
                  )}
                  {canKick(room, player, account) && (
                    <Button size="xs" variant="destructive" onClick={() => onKick(room, player)}>
                      Kick
                    </Button>
                  )}
                </>
              )
            : undefined
        }
      />
    </>
  )
}
