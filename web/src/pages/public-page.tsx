import type { ColumnDef } from "@tanstack/react-table"
import { WifiOff } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { BanCard, banKindColumn, banPeriodColumn, banReasonColumn, banRemainingColumn, banTargetColumn } from "@/components/ban-columns"
import { useConfirm } from "@/components/confirm"
import { CopyButton } from "@/components/copy-button"
import { DataTable } from "@/components/data-table"
import { BanFilterSelect, RoomFilterSelect, type RoomFilter } from "@/components/filters"
import { GameName } from "@/components/game-name"
import { PrivateKickDialog, type KickTarget } from "@/components/private-kick-dialog"
import { PageHeading, SiteShell, type PublicTab } from "@/components/site-header"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { profileHref, UserAvatar, useProfileLinks } from "@/components/user-avatar"
import { api, errorMessage, list, post, type BanRecord, type OnlineUser, type ProfileLink, type Room, type RoomPlayer, type Stats } from "@/lib/api"
import { filterBans, playerName, roomType, sortRoomsSelfFirst, type BanFilter } from "@/lib/format"
import { useGameTitles } from "@/lib/games"
import { loadDisplaySettings, serverName, useInterval, useSession } from "@/lib/hooks"
import { HomeTab } from "@/pages/public/home"
import { PublicRooms } from "@/pages/public/public-rooms"

const userColumns = (links: Map<string, ProfileLink>, gameTitle: (name?: string) => string): ColumnDef<OnlineUser>[] => [
  {
    accessorKey: "name",
    header: "Player",
    cell: ({ row }) => {
      const link = row.original.fc ? links.get(row.original.fc) : undefined
      return (
        <div className="flex items-center gap-2.5">
          <UserAvatar name={row.original.name} src={link?.avatar_url} className="size-8" />
          <div className="grid">
            <span className="font-medium">{row.original.name || "-"}</span>
            <span className="flex items-center gap-1 font-mono text-xs whitespace-nowrap text-muted-foreground">
              {row.original.fc || "-"}
              {row.original.fc && <CopyButton value={row.original.fc} label="Copy friend code" className="-my-1" />}
            </span>
          </div>
        </div>
      )
    },
  },
  {
    id: "profile",
    header: "Profile",
    accessorFn: (u) => (u.fc ? links.get(u.fc)?.username ?? "" : ""),
    cell: ({ row }) => {
      const link = row.original.fc ? links.get(row.original.fc) : undefined
      return link ? (
        <a href={profileHref(link.username)} className="font-medium underline-offset-4 hover:underline" onClick={(e) => e.stopPropagation()}>
          {link.username}
        </a>
      ) : (
        <span className="text-muted-foreground">-</span>
      )
    },
  },
  { id: "game", header: "Game", accessorFn: (u) => gameTitle(u.game || u.game_code), cell: ({ row }) => <GameName name={row.original.game || row.original.game_code} /> },
]

const banColumns: ColumnDef<BanRecord>[] = [banKindColumn(), banTargetColumn(false), banReasonColumn(), banPeriodColumn(), banRemainingColumn()]

const PUBLIC_TABS: PublicTab[] = ["home", "rooms", "players", "bans"]

const TAB_TITLES: Record<PublicTab, string> = { home: "Status", rooms: "Rooms", players: "Players", bans: "Ban list" }

function tabFromHash(): PublicTab {
  const hash = window.location.hash.replace(/^#/, "") as PublicTab
  return PUBLIC_TABS.includes(hash) ? hash : "home"
}

export function PublicPage() {
  const { session } = useSession()
  const { prompt } = useConfirm()
  const [settings] = useState(loadDisplaySettings)
  const [stats, setStats] = useState<Stats>({})
  const [users, setUsers] = useState<OnlineUser[]>([])
  const [rooms, setRooms] = useState<Room[]>([])
  const [bans, setBans] = useState<BanRecord[]>([])
  const [myBans, setMyBans] = useState<BanRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState("")
  const [updated, setUpdated] = useState<Date | null>(null)
  const [roomFilter, setRoomFilter] = useState<RoomFilter>("all")
  const [banFilter, setBanFilter] = useState<BanFilter>("all")
  const [banQuery, setBanQuery] = useState("")
  const [userQuery, setUserQuery] = useState("")
  const [kickTarget, setKickTarget] = useState<KickTarget | null>(null)
  const [tab, setTab] = useState<PublicTab>(tabFromHash)
  const account = session?.account
  const profileLinks = useProfileLinks(!!session?.features?.profiles, users)
  const gameTitle = useGameTitles(users.map((u) => u.game || u.game_code))
  const visibleUserColumns = useMemo(() => {
    const columns = userColumns(profileLinks, gameTitle)
    // Nobody online has a site profile: a column of dashes would say nothing.
    return users.some((u) => u.fc && profileLinks.has(u.fc)) ? columns : columns.filter((c) => c.id !== "profile")
  }, [profileLinks, gameTitle, users])

  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash())
      window.scrollTo({ top: 0 })
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])

  useEffect(() => {
    document.title = `${TAB_TITLES[tab]} · ${serverName()}`
  }, [tab])

  const load = useCallback(async () => {
    try {
      const [s, u, r, b, own] = await Promise.all([
        api<Stats>("/api/stats"),
        api<OnlineUser[]>("/api/public/users"),
        api<Room[]>("/api/public/rooms"),
        api<BanRecord[]>("/api/public/bans"),
        session?.authenticated ? api<BanRecord[]>("/api/panel/my/bans") : Promise.resolve([]),
      ])
      setStats(s || {})
      setUsers(list(u))
      setRooms(list(r))
      setBans(list(b))
      setMyBans(list(own))
      setUpdated(new Date())
      setLoading(false)
      setFailure("")
    } catch (error) {
      setFailure(errorMessage(error))
    }
  }, [session?.authenticated])

  useEffect(() => {
    void load()
  }, [load])
  useInterval(() => void load(), settings.autoRefresh ? 10000 : null)

  const allRooms = useMemo(() => {
    const byCreation = [...rooms].sort((a, b) => {
      const difference = new Date(b.created || 0).getTime() - new Date(a.created || 0).getTime()
      return difference || a.id.localeCompare(b.id)
    })
    return sortRoomsSelfFirst(byCreation, account)
  }, [rooms, account])
  const visibleRooms = allRooms.filter((room) => roomFilter === "all" || roomType(room) === roomFilter)
  const visibleBans = useMemo(() => banFilter === "mine"
    ? filterBans(myBans, "all", banQuery)
    : filterBans(bans, banFilter, banQuery, account), [bans, myBans, banFilter, banQuery, account])

  async function report(room: Room, player: RoomPlayer) {
    const reason = await prompt({
      title: `Report ${playerName(player)}`,
      description: "Moderators see this report together with the room it came from.",
      label: "What happened?",
      maxLength: 500,
      confirmLabel: "Submit report",
    })
    if (!reason) return
    try {
      await post("/api/panel/my/report", { room_id: room.id, pid: Number(player.pid || 0), fc: player.fc || "", reason })
      toast.success(`Report submitted for ${playerName(player)}`)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const roomProps = {
    account,
    links: profileLinks,
    loading,
    onReport: (room: Room, player: RoomPlayer) => void report(room, player),
    onKick: (room: Room, player: RoomPlayer) => setKickTarget({ room, player }),
  }

  return (
    <SiteShell session={session} page={tab}>
      <div className="grid gap-6">
        {failure && (
          <Alert variant="destructive">
            <WifiOff />
            <AlertTitle>{updated ? "Live data stopped updating" : "The server did not answer"}</AlertTitle>
            <AlertDescription>
              {settings.autoRefresh ? "Trying again every 10 seconds." : "Automatic refresh is off in your preferences."} ({failure})
            </AlertDescription>
            <AlertAction>
              <Button size="sm" variant="outline" onClick={() => void load()}>
                Try now
              </Button>
            </AlertAction>
          </Alert>
        )}
        {tab === "home" && <HomeTab session={session} stats={stats} rooms={allRooms} {...roomProps} />}
        {tab === "rooms" && (
          <>
            <PageHeading title="Rooms" description="Matchmaking rooms open right now." actions={<RoomFilterSelect value={roomFilter} onChange={setRoomFilter} />} />
            <PublicRooms rooms={visibleRooms} {...roomProps} empty={roomFilter === "all" ? "No rooms are open right now." : `No ${roomFilter} rooms are open right now.`} />
          </>
        )}
        {tab === "players" && (
          <>
            <PageHeading title="Players" description="Everyone connected to the server." />
            <DataTable
              noun="player"
              columns={visibleUserColumns}
              data={users}
              loading={loading}
              search={{ value: userQuery, onChange: setUserQuery, placeholder: "Name, friend code or game" }}
              filterFn={(user, query) =>
                [user.name, user.fc, user.game, gameTitle(user.game || user.game_code), user.fc && profileLinks.get(user.fc)?.username].some((value) =>
                  String(value ?? "").toLowerCase().includes(query),
                )
              }
              pageSize={settings.pageSize}
              emptyTitle="Nobody is online"
              emptyDescription="Players show up here as soon as they connect."
            />
          </>
        )}
        {tab === "bans" && (
          <>
            <PageHeading title="Ban list" description="Bans and room kicks on this server." />
            <DataTable
              noun="record"
              columns={banColumns}
              data={visibleBans}
              loading={loading}
              pageSize={settings.pageSize}
              emptyTitle={banFilter !== "all" ? "No matching bans" : "No bans"}
              renderCard={(ban) => <BanCard ban={ban} />}
              search={{ value: banQuery, onChange: setBanQuery, placeholder: "Name, friend code or reason" }}
              filters={<BanFilterSelect value={banFilter} onChange={setBanFilter} showMine={!!session?.authenticated} />}
            />
          </>
        )}
      </div>
      <PrivateKickDialog target={kickTarget} onClose={() => setKickTarget(null)} onDone={() => void load()} />
    </SiteShell>
  )
}
