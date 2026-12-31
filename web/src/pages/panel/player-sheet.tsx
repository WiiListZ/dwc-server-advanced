import { Ban, CheckCheck, DoorOpen, LogIn, MessageSquare, ScrollText, Undo2, UserMinus } from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { GameName } from "@/components/game-name"
import { PlayerCodes } from "@/components/player-code"
import { SidePanel, SidePanelBody, SidePanelDescription, SidePanelHeader, SidePanelTitle } from "@/components/side-panel"
import { StatusBadge, remainingTone } from "@/components/status-badge"
import { TimeAgo } from "@/components/time-ago"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, errorMessage, list, type BanRecord, type LogEntry, type ReportDetail, type Room } from "@/lib/api"
import { banStatus, isKickRecord, moderationKind, playerStateLabel, remainingBanTime, roomStateLabel, roomType } from "@/lib/format"
import { useGameTitles } from "@/lib/games"
import { EventList } from "@/pages/panel/event-list"
import { OpenHostRight } from "@/pages/panel/open-host-right"
import { playerLabel, usePanel, type PlayerRef, type PlayerTab } from "@/pages/panel/panel-context"
import { ReportTable } from "@/pages/panel/report-table"
import { useUnban } from "@/pages/panel/sections/bans"

const samePlayer = (ref: PlayerRef, pid?: number, fc?: string) =>
  (!!ref.pid && !!pid && String(ref.pid) === String(pid)) || (!!ref.fc && !!fc && ref.fc === fc)

function useResolvedPlayer(ref: PlayerRef | null) {
  const { dashboard } = usePanel()
  return useMemo(() => {
    if (!ref) return null
    const online = dashboard.users.find((u) => samePlayer(ref, u.pid, u.fc))
    let room: Room | undefined
    let state: string | undefined
    for (const r of dashboard.rooms) {
      const hit = Object.values(r.players || {}).find((p) => samePlayer(ref, p.pid, p.fc))
      if (hit) {
        room = r
        state = hit.state
        break
      }
    }
    const roomPlayer = room && Object.values(room.players).find((p) => samePlayer(ref, p.pid, p.fc))
    const bans = dashboard.bans.filter((b) => samePlayer(ref, b.pid, b.fc))
    const pid = ref.pid || online?.pid || roomPlayer?.pid || bans.find((b) => b.pid)?.pid
    const fc = ref.fc || online?.fc || roomPlayer?.fc || bans.find((b) => b.fc)?.fc
    const name = ref.name || online?.name || roomPlayer?.name || bans.find((b) => b.name)?.name
    const activeBan = bans.find((b) => banStatus(b) === "active" && !isKickRecord(b))
    return { pid, fc, name, online, room, state, bans, activeBan }
  }, [ref, dashboard])
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="rounded-lg border py-10 text-center text-sm text-muted-foreground">{children}</p>

function BanTable({ bans }: { bans: BanRecord[] }) {
  if (!bans.length) return <Nothing>No bans or kicks for this player.</Nothing>
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-3">Reason</TableHead>
            <TableHead className="px-3">Issued</TableHead>
            <TableHead className="px-3">Remaining</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {bans.map((ban, i) => {
            const remaining = remainingBanTime(ban)
            return (
              <TableRow key={`${ban.issued}-${i}`}>
                <TableCell className="px-3 align-top whitespace-normal">
                  <p className="font-medium">{ban.reason || moderationKind(ban)}</p>
                  <p className="text-xs text-muted-foreground">
                    {moderationKind(ban)}
                    {ban.moderator ? ` by ${ban.moderator}` : ""}
                  </p>
                  {ban.reason_hidden && <p className="text-xs text-muted-foreground">Note: {ban.reason_hidden}</p>}
                </TableCell>
                <TableCell className="px-3 align-top text-muted-foreground">
                  <TimeAgo value={ban.issued} />
                </TableCell>
                <TableCell className="px-3 align-top">
                  <StatusBadge tone={remainingTone(remaining)}>{remaining}</StatusBadge>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-3 px-3 py-2.5">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="flex flex-wrap items-center gap-x-2 gap-y-1.5">{children}</dd>
    </div>
  )
}

export function PlayerSheet() {
  const { player, playerTab, closePlayer, can, isOwner, openAction, openJoinDialog, openCreateRoom, openRoom, showActivityFor, reports: reported, refreshReports } = usePanel()
  const { confirm } = useConfirm()
  const resolved = useResolvedPlayer(player)
  const unban = useUnban()
  const [tab, setTab] = useState<PlayerTab>(playerTab)
  const [reports, setReports] = useState<ReportDetail[] | null>(null)
  const [logs, setLogs] = useState<LogEntry[] | null>(null)
  const gameTitle = useGameTitles((reports ?? []).map((r) => r.game))
  const pid = resolved?.pid
  const fc = resolved?.fc

  // Changes when somebody reports the player while the panel is open.
  const lastReported = reported?.find((r) => r.pid === pid)?.last_reported

  useEffect(() => {
    if (player) setTab(playerTab)
  }, [player, playerTab])

  useEffect(() => setReports(null), [player])
  useEffect(() => {
    if (!player || !pid || !can("view_reports")) return
    let cancelled = false
    api<ReportDetail[]>(`/api/panel/reports/details?pid=${pid}`)
      .then((rows) => {
        if (!cancelled) setReports(list(rows).sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()))
      })
      .catch(() => {
        if (!cancelled) setReports((rows) => rows ?? [])
      })
    return () => {
      cancelled = true
    }
  }, [player, pid, can, lastReported])

  useEffect(() => {
    setLogs(null)
    if (!player) return
    if (can("view_logs")) {
      api<LogEntry[]>("/api/panel/logs")
        .then((rows) =>
          setLogs(
            list(rows)
              .filter((l) => (pid && l.target_pid === pid) || (fc && l.target_fc === fc))
              .sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime())
              .slice(0, 40),
          ),
        )
        .catch(() => setLogs([]))
    }
  }, [player, pid, fc, can])

  const identifier = pid ? String(pid) : fc || ""
  const ref: PlayerRef = { pid, fc, name: resolved?.name }

  async function dismissReports() {
    const ok = await confirm({ title: `Dismiss all reports for ${playerLabel(ref)}?`, description: "The reports are deleted. Logs keep a record.", confirmLabel: "Dismiss" })
    if (!ok) return
    try {
      const response = await api<{ removed?: number }>(`/api/panel/reports?pid=${pid}`, { method: "DELETE" })
      toast.success(`Dismissed ${response.removed || 0} report${response.removed === 1 ? "" : "s"}`)
      setReports([])
      void refreshReports()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const online = resolved?.online
  const room = resolved?.room

  return (
    <SidePanel open={!!player} onClose={closePlayer}>
      {resolved && (
        <>
          <SidePanelHeader>
            <div className="grid gap-1.5 pr-8 text-left">
              <SidePanelTitle className="truncate">{playerLabel(ref)}</SidePanelTitle>
              <SidePanelDescription className="flex flex-wrap items-center gap-x-4 gap-y-1" asChild>
                <div>
                  <StatusBadge tone={online ? "success" : "neutral"}>{online ? "Online" : "Offline"}</StatusBadge>
                  {online?.restricted && <StatusBadge tone="danger">Restricted</StatusBadge>}
                  {resolved.activeBan && <StatusBadge tone="danger">Banned · {remainingBanTime(resolved.activeBan)}</StatusBadge>}
                </div>
              </SidePanelDescription>
            </div>
            <PlayerCodes fc={fc} pid={pid} />
            <div className="flex flex-wrap gap-2 empty:hidden">
              {can("ban") && !resolved.activeBan && (
                <Button size="sm" variant="destructive" onClick={() => openAction("ban", ref)}>
                  <Ban data-icon="inline-start" /> Ban
                </Button>
              )}
              {can("unban") && resolved.activeBan && (
                <Button size="sm" variant="outline" onClick={() => void unban(identifier)}>
                  <Undo2 data-icon="inline-start" /> Unban
                </Button>
              )}
              {can("kick") && online && (
                <Button size="sm" variant="outline" onClick={() => openAction("kick", ref)}>
                  <UserMinus data-icon="inline-start" /> Kick
                </Button>
              )}
              {can("message") && (!online || online.payload_features) && (
                <Button size="sm" variant="outline" onClick={() => openAction("message", ref)}>
                  <MessageSquare data-icon="inline-start" /> Message
                </Button>
              )}
              {online && can("manage_rooms_create") && !room && (
                <Button size="sm" variant="outline" onClick={() => openCreateRoom(identifier)}>
                  <DoorOpen data-icon="inline-start" /> Host a room
                </Button>
              )}
            </div>
          </SidePanelHeader>
          <Tabs value={tab} onValueChange={(next) => setTab(next as PlayerTab)} className="min-h-0 flex-1 gap-0">
            <TabsList variant="line" className="scrollbar-thin w-full shrink-0 justify-start gap-2 overflow-x-auto border-b px-5 max-md:px-3">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="bans">Bans{resolved.bans.length > 0 && ` (${resolved.bans.length})`}</TabsTrigger>
              {can("view_reports") && <TabsTrigger value="reports">Reports{!!reports?.length && ` (${reports.length})`}</TabsTrigger>}
              {can("view_logs") && <TabsTrigger value="activity">Activity</TabsTrigger>}
            </TabsList>
            <SidePanelBody className="pt-5">
              <TabsContent value="overview" className="grid gap-5">
                <dl className="divide-y rounded-lg border">
                  <Fact name="Playing">{online ? <GameName name={room?.game || online.game || online.game_code} /> : room ? <GameName name={room.game} /> : "Not connected"}</Fact>
                  {(online || room) && (
                    <Fact name="Room">
                      {room ? (
                        <>
                          <span>
                            {roomType(room) === "private" ? "Private" : "Public"} <span className="font-mono text-xs">{room.id}</span> · {[...new Set([roomStateLabel(room.state), playerStateLabel(resolved.state)])].join(" · ")}
                          </span>
                          <span className="flex gap-1.5 sm:ml-auto">
                            <Button size="xs" variant="outline" onClick={() => openRoom(room.id)}>
                              Open
                            </Button>
                            {roomType(room) !== "private" && can("manage_rooms_join") && (
                              <Button size="xs" variant="outline" onClick={() => openJoinDialog(room.id)}>
                                <LogIn data-icon="inline-start" /> Join
                              </Button>
                            )}
                          </span>
                        </>
                      ) : (
                        "In the menus"
                      )}
                    </Fact>
                  )}
                  {online?.game === "mariokartwii" && <Fact name="Payload">{online.payload_features ? "Yes: messages and race commands reach the game" : "No"}</Fact>}
                  <Fact name="Bans">{resolved.bans.filter((b) => !isKickRecord(b)).length}</Fact>
                  <Fact name="Kicks">{resolved.bans.filter(isKickRecord).length}</Fact>
                  {can("view_reports") && <Fact name="Open reports">{reports ? reports.length : "…"}</Fact>}
                </dl>
                {isOwner && pid && <OpenHostRight key={pid} pid={pid} />}
              </TabsContent>
              <TabsContent value="bans">
                <BanTable bans={resolved.bans} />
              </TabsContent>
              <TabsContent value="reports" className="grid gap-4">
                {!reports && pid ? (
                  <Skeleton className="h-24" />
                ) : reports?.length ? (
                  <>
                    <div className="overflow-hidden rounded-lg border">
                      <ReportTable reports={reports} gameTitle={gameTitle} />
                    </div>
                    <Button variant="outline" size="sm" className="w-fit" onClick={() => void dismissReports()}>
                      <CheckCheck data-icon="inline-start" /> Dismiss {reports.length === 1 ? "report" : "all"}
                    </Button>
                  </>
                ) : (
                  <Nothing>Nobody reported this player.</Nothing>
                )}
              </TabsContent>
              <TabsContent value="activity" className="grid gap-4">
                {!logs ? <Skeleton className="h-24" /> : logs.length ? <EventList logs={logs} /> : <Nothing>Nothing logged for this player in the last 14 days.</Nothing>}
                <Button variant="outline" size="sm" className="w-fit" onClick={() => showActivityFor(identifier)}>
                  <ScrollText data-icon="inline-start" /> Open in Activity
                </Button>
              </TabsContent>
            </SidePanelBody>
          </Tabs>
        </>
      )}
    </SidePanel>
  )
}
