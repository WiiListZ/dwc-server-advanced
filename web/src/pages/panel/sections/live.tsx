import type { ColumnDef } from "@tanstack/react-table"
import { ChevronRight, DoorOpen, Plus, Timer } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { DataTable } from "@/components/data-table"
import { RoomFilterSelect, type RoomFilter } from "@/components/filters"
import { GameName } from "@/components/game-name"
import { PlayerCodeText } from "@/components/player-code"
import { StatusBadge } from "@/components/status-badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { UserAvatar } from "@/components/user-avatar"
import type { OnlineUser } from "@/lib/api"
import { roomType, sortRoomsSelfFirst } from "@/lib/format"
import { useGameTitles } from "@/lib/games"
import { useNow } from "@/lib/hooks"
import type { ForceJoin } from "@/pages/panel/join-dialog"
import { usePanel } from "@/pages/panel/panel-context"
import { PanelRooms } from "@/pages/panel/room-views"

function ForceJoinBanner({ join, onEnd }: { join: ForceJoin; onEnd: () => void }) {
  const now = useNow(1000)
  const remaining = Math.max(0, Math.ceil((new Date(join.expires).getTime() - now) / 1000))
  useEffect(() => {
    if (remaining <= 0) onEnd()
  }, [remaining, onEnd])
  if (remaining <= 0) return null
  return (
    <Alert>
      <Timer />
      <AlertTitle>
        Force join active · {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
      </AlertTitle>
      <AlertDescription>
        <span>
          <span className="font-mono">{join.identifier}</span> joins room <span className="font-mono">{join.roomId}</span> on their next search.
        </span>
      </AlertDescription>
    </Alert>
  )
}

const isMKW = (u: OnlineUser) => u.game === "mariokartwii" || String(u.game_code || "").startsWith("RMC")

export function LiveSection({ forceJoin, clearForceJoin }: { forceJoin: ForceJoin | null; clearForceJoin: () => void }) {
  const { dashboard, dashboardLoading, account, can, openPlayer, openRoom, openCreateRoom, view } = usePanel()
  const [filter, setFilter] = useState<RoomFilter>("all")
  const [query, setQuery] = useState("")
  const gameTitle = useGameTitles(dashboard.users.map((u) => u.game || u.game_code))

  const rooms = useMemo(
    () => sortRoomsSelfFirst(dashboard.rooms.filter((r) => filter === "all" || roomType(r) === filter), account),
    [dashboard.rooms, filter, account],
  )

  const roomOf = useMemo(() => {
    const map = new Map<string, string>()
    for (const room of dashboard.rooms) for (const p of Object.values(room.players || {})) if (p.pid) map.set(String(p.pid), room.id)
    return map
  }, [dashboard.rooms])

  const columns = useMemo<ColumnDef<OnlineUser>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Player",
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <UserAvatar name={row.original.name || "?"} className="size-9" />
            <div className="grid">
              <span className="font-medium">{row.original.name || "-"}</span>
              <PlayerCodeText fc={row.original.fc} pid={row.original.pid} />
            </div>
          </div>
        ),
      },
      { id: "game", header: "Game", accessorFn: (u) => gameTitle(u.game || u.game_code), cell: ({ row }) => <GameName name={row.original.game || row.original.game_code} /> },
      {
        id: "where",
        header: "Where",
        accessorFn: (u) => (u.pid && roomOf.get(String(u.pid))) || "",
        cell: ({ row }) => {
          const room = row.original.pid && roomOf.get(String(row.original.pid))
          if (!room) return <span className="text-muted-foreground">In the menus</span>
          return (
            <Button size="xs" variant="outline" className="font-mono" onClick={() => openRoom(room)}>
              <DoorOpen data-icon="inline-start" /> {room}
            </Button>
          )
        },
      },
      {
        id: "status",
        header: "Status",
        accessorFn: (u) => (u.restricted ? "Restricted" : "Online"),
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <StatusBadge tone={row.original.restricted ? "danger" : "success"}>{row.original.restricted ? "Restricted" : row.original.status || "Online"}</StatusBadge>
            {isMKW(row.original) && <StatusBadge tone={row.original.payload_features ? "info" : "neutral"}>{row.original.payload_features ? "Payload" : "No payload"}</StatusBadge>}
          </div>
        ),
      },
      { id: "open", header: () => <span className="sr-only">Details</span>, enableSorting: false, cell: () => <ChevronRight className="ml-auto size-4 text-muted-foreground" /> },
    ],
    [roomOf, gameTitle, openRoom],
  )

  return (
    <div className="grid min-w-0 gap-4">
      {forceJoin && <ForceJoinBanner join={forceJoin} onEnd={clearForceJoin} />}
      {view === "rooms" ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <RoomFilterSelect value={filter} onChange={setFilter} />
            {can("manage_rooms_create") && (
              <Button onClick={() => openCreateRoom()}>
                <Plus data-icon="inline-start" /> Create room
              </Button>
            )}
          </div>
          <PanelRooms rooms={rooms} loading={dashboardLoading} empty={filter === "all" ? "No rooms are open right now." : `No ${filter} rooms are open right now.`} />
        </>
      ) : (
        <DataTable
          noun="player"
          columns={columns}
          data={dashboard.users}
          loading={dashboardLoading}
          filterFn={(u, q) => [u.pid, u.fc, u.name, u.game, u.game_code, gameTitle(u.game)].some((v) => String(v ?? "").toLowerCase().includes(q))}
          emptyTitle="Nobody is online"
          emptyDescription="Players show up here as soon as they connect."
          renderCard={(u) => {
            const room = u.pid && roomOf.get(String(u.pid))
            return (
              <div className="flex items-center gap-3">
                <UserAvatar name={u.name || "?"} className="size-9" />
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate font-medium">{u.name || u.fc || `PID ${u.pid}`}</span>
                  <span className="truncate text-sm text-muted-foreground">
                    <GameName name={u.game || u.game_code} />
                    {room ? ` · room ${room}` : ""}
                  </span>
                </div>
                <StatusBadge tone={u.restricted ? "danger" : "success"}>{u.restricted ? "Restricted" : u.status || "Online"}</StatusBadge>
              </div>
            )
          }}
          onRowClick={(u) => openPlayer({ pid: u.pid, fc: u.fc, name: u.name })}
          search={{ value: query, onChange: setQuery, placeholder: "Name, code, profile ID or game" }}
        />
      )}
    </div>
  )
}
