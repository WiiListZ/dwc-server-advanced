import type { ColumnDef } from "@tanstack/react-table"
import { Monitor } from "lucide-react"

import { StatusBadge, remainingTone } from "@/components/status-badge"
import { PlayerCodeText } from "@/components/player-code"
import { TimeAgo } from "@/components/time-ago"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { BanRecord } from "@/lib/api"
import { banDurationText, fmtDate, fmtOptionalDate, isKickRecord, moderationKind, remainingBanTime } from "@/lib/format"

export function banKindColumn(): ColumnDef<BanRecord> {
  return {
    id: "kind",
    header: "Type",
    accessorFn: (ban) => moderationKind(ban),
    cell: ({ row }) => (
      <StatusBadge tone={isKickRecord(row.original) ? "warning" : "danger"}>{moderationKind(row.original)}</StatusBadge>
    ),
  }
}

export function banTargetColumn(showPid: boolean): ColumnDef<BanRecord> {
  return {
    id: "target",
    header: "Player",
    accessorFn: (ban) => ban.name || ban.fc || "",
    cell: ({ row }) => {
      const ban = row.original
      return (
        <div className="grid gap-0.5">
          <span className="flex items-center gap-1.5 font-medium">
            {ban.name || "-"}
            {ban.console_id ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Monitor className="size-3.5 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent>Whole console banned</TooltipContent>
              </Tooltip>
            ) : null}
          </span>
          <PlayerCodeText fc={ban.fc} pid={showPid ? ban.pid : undefined} />
        </div>
      )
    },
  }
}

export function banReasonColumn(): ColumnDef<BanRecord> {
  return {
    accessorKey: "reason",
    header: "Reason",
    cell: ({ row }) => <span className="line-clamp-3 max-w-72 text-sm">{row.original.reason || "-"}</span>,
  }
}

export function banPeriodColumn(): ColumnDef<BanRecord> {
  return {
    id: "period",
    header: "Period",
    accessorFn: (ban) => ban.issued || "",
    cell: ({ row }) => {
      const ban = row.original
      return (
        <div className="grid gap-0.5 text-xs whitespace-nowrap">
          <TimeAgo value={ban.issued} />
          <span className="text-muted-foreground">{isKickRecord(ban) ? banDurationText(ban) : ban.expires ? `until ${fmtDate(ban.expires)}` : "No end date"}</span>
        </div>
      )
    },
  }
}

export function banRemainingColumn(): ColumnDef<BanRecord> {
  return {
    id: "remaining",
    header: "Remaining",
    accessorFn: (ban) => remainingBanTime(ban),
    cell: ({ row }) => {
      const label = remainingBanTime(row.original)
      return <StatusBadge tone={remainingTone(label)}>{label}</StatusBadge>
    },
  }
}

/** The same record for narrow screens, where the table would be cut off. */
export function BanCard({ ban, showPid = false }: { ban: BanRecord; showPid?: boolean }) {
  const remaining = remainingBanTime(ban)
  return (
    <div className="grid gap-1.5">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 truncate font-medium">{ban.name || ban.fc || "-"}</span>
        <StatusBadge tone={remainingTone(remaining)}>{remaining}</StatusBadge>
      </div>
      <PlayerCodeText fc={ban.fc} pid={showPid ? ban.pid : undefined} />
      {ban.reason && <p className="text-sm">{ban.reason}</p>}
      <span className="text-xs text-muted-foreground">
        {moderationKind(ban)} · {fmtOptionalDate(ban.issued)}
      </span>
    </div>
  )
}
