import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import { ChartKey, HISTORY_KEY, MatchesPerHourChart, OnlineHistoryChart, PER_GAME_KEY, PlayersByGameChart } from "@/components/charts"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { api, list, type LogEntry, type MatchLog } from "@/lib/api"
import { banStatus, isKickRecord } from "@/lib/format"
import { ROOM_RIGHTS } from "@/lib/rights"
import { cn } from "@/lib/utils"
import { EventList, eventTarget } from "@/pages/panel/event-list"
import { useLiveArea, usePanel } from "@/pages/panel/panel-context"
import { PanelRooms } from "@/pages/panel/room-views"

type Metric = { label: string; value: number; note?: string; attention?: boolean; loading?: boolean; onOpen?: () => void }

function Metrics({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="@container/metrics border-b">
      {/* The margins hide the hairlines at the edges, whatever the number of cells in a row. */}
      <div className="overflow-hidden">
        <dl className="-mb-px -ml-px grid grid-cols-2 @3xl/metrics:auto-cols-fr @3xl/metrics:grid-flow-col @3xl/metrics:grid-cols-none">
          {metrics.map((metric) => (
            <div key={metric.label} className={cn("relative flex min-w-0 flex-col justify-center gap-2 border-b border-l px-4 py-6 last:odd:col-span-2 @3xl/metrics:px-7 @3xl/metrics:last:odd:col-span-1", metric.onOpen && "hover:bg-muted/50")}>
              <dt className="truncate text-sm text-muted-foreground">
                {metric.onOpen ? (
                  // The whole cell is the target of this button.
                  <button type="button" onClick={metric.onOpen} className="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
                    {metric.label}
                  </button>
                ) : (
                  metric.label
                )}
              </dt>
              <dd className="flex flex-wrap items-baseline gap-x-2.5">
                <span className="text-[1.75rem] font-semibold tracking-tight tabular-nums">{metric.loading ? <Skeleton className="h-8 w-12" /> : metric.value.toLocaleString("en-US")}</span>
                {metric.note && !metric.loading && <span className={cn("text-[0.8125rem] font-medium", metric.attention ? "text-warning" : "text-muted-foreground")}>{metric.note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}

/** One half of a row: a title with its figure or legend, and what belongs to it. */
function Panel({ title, figure, note, aside, children }: { title: string; figure?: ReactNode; note?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="@container/panel flex min-w-0 flex-col gap-6 p-4 py-7 not-first:border-t sm:px-7 xl:not-first:border-t-0 xl:not-first:border-l">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="grid gap-2">
          <h2 className="text-[0.9375rem] text-muted-foreground">{title}</h2>
          {figure !== undefined && (
            <p className="flex flex-wrap items-baseline gap-2.5">
              <span className="text-[1.75rem] font-semibold tracking-tight tabular-nums">{figure}</span>
              {note && <span className="text-[0.8125rem] text-muted-foreground">{note}</span>}
            </p>
          )}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

const Row = ({ children }: { children: ReactNode }) => <div className="grid border-b xl:auto-cols-fr xl:grid-flow-col">{children}</div>

function hourlyBuckets(matches: MatchLog[]) {
  const now = new Date()
  now.setMinutes(0, 0, 0)
  const buckets = Array.from({ length: 24 }, (_, i) => {
    const start = new Date(now.getTime() - (23 - i) * 3600_000)
    return { start: start.getTime(), hour: start.toLocaleTimeString([], { hour: "2-digit" }), matches: 0 }
  })
  for (const match of matches) {
    const t = new Date(match.created).getTime()
    const bucket = buckets.find((b) => t >= b.start && t < b.start + 3600_000)
    if (bucket) bucket.matches += 1
  }
  return buckets.map(({ hour, matches }) => ({ hour, matches }))
}

export function DashboardSection() {
  const { dashboard, dashboardLoading, history, reports, can, canAny, navigate, openPlayer } = usePanel()
  const [feed, setFeed] = useState<LogEntry[] | null>(null)
  const [matches, setMatches] = useState<MatchLog[] | null>(null)
  const global = dashboard.stats.global ?? { online: 0, active: 0, groups: 0 }
  const activeBans = dashboard.bans.filter((b) => banStatus(b) === "active" && !isKickRecord(b)).length

  const loadLogs = useCallback(() => {
    if (!can("view_logs")) return
    const from = new Date(Date.now() - 24 * 3600_000).toISOString()
    api<LogEntry[]>(`/api/panel/logs?from=${encodeURIComponent(from)}&to=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`)
      .then((rows) => setFeed(
          list(rows)
            // Logins and panel changes would push everything else out of the list.
            .filter((log) => log.type !== "session" && log.type !== "panel")
            .sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime())
            .slice(0, 8),
        ))
      .catch(() => setFeed([]))
    api<MatchLog[]>("/api/panel/matches?limit=500")
      .then((rows) => setMatches(list(rows)))
      .catch(() => setMatches([]))
  }, [can])
  useEffect(loadLogs, [loadLogs])
  useLiveArea("logs", loadLogs)

  const waiting = reports?.length ?? 0
  const buckets = useMemo(() => hourlyBuckets(matches ?? []), [matches])

  const manageRooms = canAny(ROOM_RIGHTS)
  const inRooms = dashboard.rooms.reduce((sum, room) => sum + Object.keys(room.players || {}).length, 0)

  const metrics: Metric[] = [
    { label: "Online", value: global.online, loading: dashboardLoading, onOpen: can("view_users") ? () => navigate("live", "players") : undefined },
    { label: "In a match", value: global.active, loading: dashboardLoading },
    { label: "Rooms", value: global.groups, note: manageRooms && inRooms ? `${inRooms} player${inRooms === 1 ? "" : "s"} inside` : undefined, loading: dashboardLoading, onOpen: manageRooms ? () => navigate("live") : undefined },
  ]
  if (can("view_bans")) metrics.push({ label: "Active bans", value: activeBans, loading: dashboardLoading, onOpen: () => navigate("bans") })
  if (can("view_reports")) metrics.push({ label: "Reported players", value: waiting, note: waiting ? "To review" : undefined, attention: true, loading: !reports, onOpen: () => navigate("reports") })

  return (
    <>
      <Metrics metrics={metrics} />
      <Row>
        <Panel title="Players and rooms" figure={dashboardLoading ? <Skeleton className="h-8 w-12" /> : global.online} note="online now" aside={<ChartKey measures={HISTORY_KEY} />}>
          {history.length < 2 ? (
            <p className="flex h-63 items-center justify-center text-sm text-muted-foreground">The chart starts in a few seconds.</p>
          ) : (
            <OnlineHistoryChart samples={history} />
          )}
        </Panel>
        {can("view_logs") && (
          <Panel title="Matches started" figure={matches === null ? <Skeleton className="h-8 w-12" /> : buckets.reduce((sum, bucket) => sum + bucket.matches, 0)} note="in the last 24 hours">
            {matches === null ? <Skeleton className="h-63" /> : <MatchesPerHourChart buckets={buckets} />}
          </Panel>
        )}
      </Row>
      {manageRooms && (
        <section className="grid min-w-0 gap-5 border-b p-4 py-7 sm:px-7">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Open rooms</h2>
            <Button variant="outline" size="sm" onClick={() => navigate("live")}>
              View all
            </Button>
          </div>
          <PanelRooms rooms={dashboard.rooms.slice(0, 5)} loading={dashboardLoading} empty="No rooms are open right now." />
        </section>
      )}
      <Row>
        <Panel title="Players by game" aside={<ChartKey measures={PER_GAME_KEY} />}>
          <PlayersByGameChart stats={dashboard.stats} />
        </Panel>
        {can("view_logs") && (
          <Panel
            title="Latest events"
            aside={
              <Button variant="outline" size="sm" onClick={() => navigate("activity")}>
                View all
              </Button>
            }
          >
            {feed === null ? (
              <Skeleton className="h-63" />
            ) : feed.length ? (
              <EventList
                logs={feed}
                withTarget
                onOpen={(log) => {
                  const target = eventTarget(log)
                  if (target) openPlayer(target)
                }}
              />
            ) : (
              <p className="flex h-63 items-center justify-center text-sm text-muted-foreground">Nothing happened in the last 24 hours.</p>
            )}
          </Panel>
        )}
      </Row>
    </>
  )
}
