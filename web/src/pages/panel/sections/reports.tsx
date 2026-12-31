import type { ColumnDef } from "@tanstack/react-table"
import { ChevronRight } from "lucide-react"
import { useMemo, useState } from "react"

import { DataTable } from "@/components/data-table"
import { LoadError } from "@/components/load-error"
import { PlayerCodeText } from "@/components/player-code"
import { StatusBadge } from "@/components/status-badge"
import { TimeAgo } from "@/components/time-ago"
import type { ReportSummary } from "@/lib/api"
import { relativeTime } from "@/lib/format"
import { usePanel } from "@/pages/panel/panel-context"

const label = (r: ReportSummary) => r.name || r.fc || `PID ${r.pid}`

const COLUMNS: ColumnDef<ReportSummary>[] = [
  {
    id: "player",
    header: "Player",
    accessorFn: label,
    cell: ({ row }) => (
      <>
        <span className="block font-medium">{label(row.original)}</span>
        <PlayerCodeText fc={row.original.fc} pid={row.original.pid} />
      </>
    ),
  },
  { accessorKey: "last_reason", header: "Latest report", enableSorting: false, cell: ({ row }) => <span className="line-clamp-2 max-w-md text-muted-foreground">{row.original.last_reason}</span> },
  {
    accessorKey: "reports",
    header: "Reports",
    cell: ({ row }) => (
      <>
        <span className="tabular-nums">{row.original.reports}</span>
        {row.original.moderator_reports > 0 && <span className="block text-xs text-muted-foreground">{row.original.moderator_reports} by moderators</span>}
      </>
    ),
  },
  {
    accessorKey: "online",
    header: "Status",
    cell: ({ row }) => <StatusBadge tone={row.original.online ? "success" : "neutral"}>{row.original.online ? "Online" : "Offline"}</StatusBadge>,
  },
  {
    id: "last",
    header: "When",
    accessorFn: (r) => new Date(r.last_reported).getTime(),
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-muted-foreground">
        <TimeAgo value={row.original.last_reported} />
      </span>
    ),
  },
  { id: "open", header: () => <span className="sr-only">Details</span>, enableSorting: false, cell: () => <ChevronRight className="ml-auto size-4 text-muted-foreground" /> },
]

/** The players somebody reported. A row opens the player with everything that was said. */
export function ReportsSection() {
  const { reports, reportsError, refreshReports, openPlayer } = usePanel()
  const [query, setQuery] = useState("")
  const rows = useMemo(() => reports ?? [], [reports])

  if (!reports && reportsError) return <LoadError title="Reports could not be loaded" message={reportsError} onRetry={() => void refreshReports()} />

  return (
    <DataTable
      noun="reported player"
      columns={COLUMNS}
      data={rows}
      loading={!reports}
      getRowId={(r) => String(r.pid)}
      filterFn={(r, q) => [r.name, r.fc, r.pid, r.last_reason].some((v) => String(v ?? "").toLowerCase().includes(q))}
      search={{ value: query, onChange: setQuery, placeholder: "Name, code, profile ID or reason" }}
      emptyTitle="No open reports"
      emptyDescription="Players show up here when somebody reports them."
      onRowClick={(r) => openPlayer({ pid: r.pid, fc: r.fc, name: r.name }, "reports")}
      renderCard={(r) => (
        <div className="grid gap-1">
          <div className="flex items-center justify-between gap-3">
            <span className="truncate font-medium">{label(r)}</span>
            <span className="shrink-0 text-sm text-muted-foreground">{relativeTime(r.last_reported)}</span>
          </div>
          <p className="line-clamp-2 text-sm text-muted-foreground">{r.last_reason}</p>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>
              {r.reports} report{r.reports === 1 ? "" : "s"}
            </span>
            <StatusBadge tone={r.online ? "success" : "neutral"}>{r.online ? "Online" : "Offline"}</StatusBadge>
          </div>
        </div>
      )}
    />
  )
}
