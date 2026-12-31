import { CircleAlert, DoorOpen, ShieldAlert, UserRound } from "lucide-react"
import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { CopyButton } from "@/components/copy-button"
import { SearchInput } from "@/components/filters"
import { LoadError } from "@/components/load-error"
import { SidePanel, SidePanelBody, SidePanelDescription, SidePanelFooter, SidePanelHeader, SidePanelTitle } from "@/components/side-panel"
import { StatusBadge, logLevelTone } from "@/components/status-badge"
import { TimeAgo } from "@/components/time-ago"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toggle } from "@/components/ui/toggle"
import { api, errorMessage, list, type LogEntry } from "@/lib/api"
import { fmtDate, fmtLogTime, relativeTime } from "@/lib/format"
import { LOG_TYPES } from "@/lib/rights"
import { eventTarget, eventTargetLabel } from "@/pages/panel/event-list"
import { LOG_DESCRIPTIONS, logTypeLabel } from "@/pages/panel/log-types"
import { useLiveArea, usePanel } from "@/pages/panel/panel-context"

const STEP = 60

function dayKey(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function dayLabel(key: string) {
  if (key === dayKey(new Date())) return "Today"
  if (key === dayKey(new Date(Date.now() - 86400_000))) return "Yesterday"
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })
}

function shortDay(key: string) {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("en", { month: "short", day: "numeric" })
}

const DAY_OPTIONS = (() => {
  const options = [{ value: "all", label: "Last 14 days" }]
  for (let i = 0; i < 14; i++) {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    d.setDate(d.getDate() - i)
    options.push({ value: dayKey(d), label: dayLabel(dayKey(d)) })
  }
  return options
})()

function rangeFor(day: string) {
  if (day === "all") return ""
  const [y, m, d] = day.split("-").map(Number)
  const start = new Date(y, m - 1, d)
  return `?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(new Date(start.getTime() + 86400_000).toISOString())}`
}

// parseExtra turns the server's "key=value | key=value" string into pairs.
function parseExtra(extra?: string): [string, string][] {
  if (!extra) return []
  return extra
    .split(" | ")
    .map((part) => {
      const i = part.indexOf("=")
      return (i > 0 ? [part.slice(0, i).replace(/_/g, " "), part.slice(i + 1)] : ["info", part]) as [string, string]
    })
    .filter(([, v]) => v !== "")
}

const isAlert = (log: LogEntry) => ["warning", "danger"].includes(logLevelTone(log.level))

const LEVEL_LABELS: Record<string, string> = { success: "Success", info: "Information", warn: "Warning", danger: "Alert", error: "Alert" }

function Histogram({ logs, day }: { logs: LogEntry[]; day: string }) {
  const data = useMemo(() => {
    if (day === "all") {
      return DAY_OPTIONS.slice(1)
        .reverse()
        .map((d) => ({ label: shortDay(d.value), key: d.value, events: logs.filter((l) => dayKey(new Date(l.created)) === d.value).length }))
    }
    return Array.from({ length: 24 }, (_, h) => ({
      label: String(h).padStart(2, "0"),
      key: String(h),
      events: logs.filter((l) => new Date(l.created).getHours() === h).length,
    }))
  }, [logs, day])
  return (
    <ChartContainer config={{ events: { label: "Events", color: "var(--chart-1)" } }} className="aspect-auto h-28 w-full">
      <BarChart data={data} margin={{ top: 4, left: 0, right: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={12} tick={{ fontSize: 10 }} />
        <YAxis hide allowDecimals={false} />
        <ChartTooltip content={<ChartTooltipContent hideIndicator />} />
        <Bar dataKey="events" fill="var(--color-events)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  )
}

function EventRow({ log, onOpen }: { log: LogEntry; onOpen: () => void }) {
  const { openPlayer } = usePanel()
  const target = eventTarget(log)
  return (
    <TableRow
      className="cursor-pointer"
      onClick={(event) => {
        // The player and the summary have their own buttons.
        if (!(event.target as HTMLElement).closest("button")) onOpen()
      }}
    >
      <TableCell className="px-3 py-2.5 align-top text-muted-foreground tabular-nums">
        <time dateTime={log.created} title={`${fmtDate(log.created)} (${relativeTime(log.created)})`}>
          {fmtLogTime(log.created).slice(11, 16)}
        </time>
      </TableCell>
      <TableCell className="px-3 py-2.5 align-top max-sm:hidden">
        <StatusBadge tone={logLevelTone(log.level)}>{logTypeLabel(log.type)}</StatusBadge>
      </TableCell>
      <TableCell className="px-3 py-2.5 align-top whitespace-normal">
        <p>
          {target && (
            <button type="button" className="mr-1.5 rounded-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => openPlayer(target)}>
              {eventTargetLabel(log)}
            </button>
          )}
          <button type="button" className="rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={onOpen}>
            {log.summary}
          </button>
        </p>
        {log.reason && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{log.reason}</p>}
      </TableCell>
      <TableCell className="px-3 py-2.5 align-top text-muted-foreground max-xl:hidden">{log.moderator || "-"}</TableCell>
      <TableCell className="px-3 py-2.5 align-top font-mono text-xs text-muted-foreground max-xl:hidden">{log.room_id || "-"}</TableCell>
    </TableRow>
  )
}

function EventPanel({ log, onClose }: { log: LogEntry | null; onClose: () => void }) {
  const { openPlayer, openRoom, dashboard } = usePanel()
  // The last event stays visible while the panel slides away.
  const [shown, setShown] = useState(log)
  if (log && log !== shown) setShown(log)
  if (!shown) return null
  const target = eventTarget(shown)
  const roomOpen = shown.room_id && dashboard.rooms.some((r) => r.id === shown.room_id)
  const fields: [string, React.ReactNode][] = [
    ["Time", <TimeAgo key="time" value={shown.created}>{fmtDate(shown.created)}</TimeAgo>],
    ["Severity", LEVEL_LABELS[shown.level] ?? "Information"],
    ["Player", target && eventTargetLabel(shown)],
    ["Friend code", shown.target_fc && <Code value={shown.target_fc} label="Copy friend code" />],
    ["Profile ID", shown.target_pid && <Code value={String(shown.target_pid)} label="Copy profile ID" />],
    ["Moderator", shown.moderator],
    ["Room", shown.room_id && <Code value={shown.room_id} label="Copy room ID" />],
    ["Reason", shown.reason],
    ["Note", shown.note],
    ["Expires", shown.expires ? fmtDate(shown.expires) : null],
    ...parseExtra(shown.extra).map(([k, v]) => [k.charAt(0).toUpperCase() + k.slice(1), v] as [string, string]),
  ]
  return (
    <SidePanel open={!!log} onClose={onClose}>
      <SidePanelHeader>
        <div className="grid justify-items-start gap-3 pr-8 text-left">
          <StatusBadge tone={logLevelTone(shown.level)}>{logTypeLabel(shown.type)}</StatusBadge>
          <div className="grid gap-1.5">
            <SidePanelTitle className="text-balance">{shown.summary}</SidePanelTitle>
            <SidePanelDescription>{relativeTime(shown.created)}</SidePanelDescription>
          </div>
        </div>
      </SidePanelHeader>
      <SidePanelBody>
        <dl className="divide-y rounded-lg border text-sm">
          {fields
            .filter(([, v]) => v)
            .map(([k, v], i) => (
              <div key={`${k}-${i}`} className="grid min-h-10 grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 px-3 py-2">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-medium break-words">{v}</dd>
              </div>
            ))}
        </dl>
      </SidePanelBody>
      <SidePanelFooter>
        {target && (
          <Button
            onClick={() => {
              onClose()
              openPlayer(target)
            }}
          >
            <UserRound data-icon="inline-start" /> Open player
          </Button>
        )}
        {roomOpen && (
          <Button
            variant="outline"
            onClick={() => {
              onClose()
              openRoom(shown.room_id!)
            }}
          >
            <DoorOpen data-icon="inline-start" /> Open room
          </Button>
        )}
      </SidePanelFooter>
    </SidePanel>
  )
}

function Code({ value, label }: { value: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 font-mono">
      {value} <CopyButton value={value} label={label} />
    </span>
  )
}

export function ActivitySection() {
  const { activityQuery, setActivityQuery, session, account, isOwner, navigate } = usePanel()
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [day, setDay] = useState("all")
  const [type, setType] = useState("all")
  const [alertsOnly, setAlertsOnly] = useState(false)
  const [error, setError] = useState("")
  const [live, setLive] = useState(true)
  const [limit, setLimit] = useState(STEP)
  const [selected, setSelected] = useState<LogEntry | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setLogs(list(await api<LogEntry[]>(`/api/panel/logs${rangeFor(day)}`)))
      setError("")
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [day])
  useEffect(() => {
    void load()
  }, [load])
  useLiveArea("logs", () => live && void load())
  useEffect(() => setLimit(STEP), [type, alertsOnly, activityQuery, day])

  const searched = useMemo(() => {
    const q = activityQuery.trim().toLowerCase()
    return logs
      .filter((log) => !alertsOnly || isAlert(log))
      .filter((log) => !q || [log.summary, log.moderator, log.target_name, log.target_fc, log.target_pid, log.room_id, log.reason, log.note, log.extra].some((v) => String(v ?? "").toLowerCase().includes(q)))
      .sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime())
  }, [logs, activityQuery, alertsOnly])

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const log of searched) map.set(log.type, (map.get(log.type) ?? 0) + 1)
    return map
  }, [searched])

  const rows = useMemo(() => (type === "all" ? searched : searched.filter((l) => l.type === type)), [searched, type])
  const groups = useMemo(() => {
    const out: { day: string; entries: LogEntry[] }[] = []
    for (const log of rows.slice(0, limit)) {
      const key = dayKey(new Date(log.created))
      const last = out[out.length - 1]
      if (last?.day === key) last.entries.push(log)
      else out.push({ day: key, entries: [log] })
    }
    return out
  }, [rows, limit])

  const visibleTypes = LOG_TYPES.filter((t) => isOwner || account.rights.log_types?.includes(t.key))
  const categories = [{ key: "all", label: "All events", count: searched.length }, ...visibleTypes.map((t) => ({ key: t.key, label: t.label, count: counts.get(t.key) ?? 0 }))]

  return (
    <div className="grid gap-6">
      {session.features?.event_log === false && (
        <Alert>
          <CircleAlert />
          <AlertTitle>Event recording is off</AlertTitle>
          <AlertDescription>
            Security alerts, network events, logins, and matches are not saved. {isOwner ? "Turn on “Store events in the database” in the server settings." : "The owner can turn this on in the server settings."}
          </AlertDescription>
          {isOwner && (
            <AlertAction>
              <Button size="sm" variant="outline" onClick={() => navigate("server", "events")}>
                Settings
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      <Tabs value={type} onValueChange={setType} orientation="vertical" className="grid items-start gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="w-full lg:hidden" aria-label="Category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {categories.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.label} ({c.count})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <TabsList variant="line" className="sticky top-20 w-full items-stretch max-lg:hidden" aria-label="Categories">
          {categories.map((c) => (
            <TabsTrigger key={c.key} value={c.key} className="h-9 flex-none justify-between! px-3">
              {c.label}
              <span className="text-xs text-muted-foreground tabular-nums">{c.count}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={type} className="grid min-w-0 gap-4">
          {error && <LoadError title="The activity log could not be loaded" message={error} onRetry={() => void load()} />}
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={activityQuery} onChange={setActivityQuery} placeholder="Player, moderator, reason, room" />
            <Select value={day} onValueChange={setDay}>
              <SelectTrigger className="flex-1 sm:w-44 sm:flex-none" aria-label="Period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DAY_OPTIONS.map((d) => (
                  <SelectItem key={d.value} value={d.value}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Toggle variant="outline" pressed={alertsOnly} onPressedChange={setAlertsOnly}>
              <ShieldAlert /> Only alerts
            </Toggle>
            <Field orientation="horizontal" className="w-auto sm:ml-auto">
              <Switch id="live-updates" checked={live} onCheckedChange={setLive} />
              <FieldLabel htmlFor="live-updates" className="font-normal">
                Live updates
              </FieldLabel>
            </Field>
          </div>
          <div className="grid gap-3 rounded-lg border p-4">
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground tabular-nums">
                {rows.length} event{rows.length === 1 ? "" : "s"}
              </span>{" "}
              · {LOG_DESCRIPTIONS[type] ?? (day === "all" ? "Each day of the last 14 days." : `Each hour of ${dayLabel(day).toLowerCase()}.`)}
            </p>
            <Histogram logs={rows} day={day} />
          </div>
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-16 px-3">Time</TableHead>
                  <TableHead className="w-44 px-3 max-sm:hidden">Category</TableHead>
                  <TableHead className="px-3">Event</TableHead>
                  <TableHead className="px-3 max-xl:hidden">Moderator</TableHead>
                  <TableHead className="px-3 max-xl:hidden">Room</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((group) => (
                  <Fragment key={group.day}>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableCell colSpan={5} className="px-3 py-2 font-semibold">
                        {dayLabel(group.day)}
                        <span className="ml-2 font-normal text-muted-foreground tabular-nums">{group.entries.length}</span>
                      </TableCell>
                    </TableRow>
                    {group.entries.map((log) => (
                      <EventRow key={log.id} log={log} onOpen={() => setSelected(log)} />
                    ))}
                  </Fragment>
                ))}
                {!groups.length && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="h-28 text-center whitespace-normal text-muted-foreground">
                      {loading ? <Spinner className="mx-auto" /> : activityQuery || alertsOnly || day !== "all" ? "Nothing matches these filters." : "No events yet. New ones show up here on their own."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {rows.length > 0 && (
            <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
              <p aria-live="polite">
                Showing {Math.min(limit, rows.length)} of {rows.length} events
              </p>
              {rows.length > limit && (
                <Button variant="outline" size="sm" onClick={() => setLimit(limit + STEP)}>
                  Show {Math.min(STEP, rows.length - limit)} more
                </Button>
              )}
            </div>
          )}
        </TabsContent>
      </Tabs>
      <EventPanel log={selected} onClose={() => setSelected(null)} />
    </div>
  )
}
