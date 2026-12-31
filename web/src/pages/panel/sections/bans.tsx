import type { ColumnDef } from "@tanstack/react-table"
import { Gavel, Undo2 } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"

import { BanCard, banKindColumn, banPeriodColumn, banReasonColumn, banRemainingColumn, banTargetColumn } from "@/components/ban-columns"
import { useConfirm } from "@/components/confirm"
import { DataTable } from "@/components/data-table"
import { BanFilterSelect } from "@/components/filters"
import { Button } from "@/components/ui/button"
import { errorMessage, post, type BanRecord } from "@/lib/api"
import { banStatus, filterBans, isKickRecord, type BanFilter } from "@/lib/format"
import { usePanel } from "@/pages/panel/panel-context"
import { NameFilterTab } from "@/pages/panel/sections/name-filter"

export function useUnban() {
  const { confirm } = useConfirm()
  const { refreshDashboard } = usePanel()
  return async (identifier: string) => {
    const ok = await confirm({ title: `Unban ${identifier}?`, description: "The console and every profile on it can connect again.", confirmLabel: "Unban" })
    if (!ok) return false
    try {
      await post("/api/panel/unban", { identifier })
      toast.success(`Unbanned ${identifier}`)
      void refreshDashboard()
      return true
    } catch (error) {
      toast.error(errorMessage(error))
      return false
    }
  }
}

function BanListTab() {
  const { dashboard, dashboardLoading, account, can, openAction, openPlayer } = usePanel()
  const unban = useUnban()
  const [filter, setFilter] = useState<BanFilter>("all")
  const [query, setQuery] = useState("")
  const rows = useMemo(() => filterBans(dashboard.bans, filter, query, account), [dashboard.bans, filter, query, account])

  const columns = useMemo<ColumnDef<BanRecord>[]>(
    () => [
      banKindColumn(),
      banTargetColumn(true),
      banReasonColumn(),
      {
        accessorKey: "reason_hidden",
        header: "Moderator notes",
        cell: ({ row }) => <span className="line-clamp-3 max-w-60 text-xs text-muted-foreground">{row.original.reason_hidden || "-"}</span>,
      },
      { accessorKey: "moderator", header: "Moderator", cell: ({ row }) => row.original.moderator || "-" },
      banPeriodColumn(),
      banRemainingColumn(),
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const ban = row.original
          if (banStatus(ban) !== "active" || isKickRecord(ban) || !can("unban") || !ban.pid) return null
          return (
            <Button size="sm" variant="outline" onClick={() => void unban(String(ban.pid))}>
              <Undo2 data-icon="inline-start" /> Unban
            </Button>
          )
        },
      },
    ],
    [can, unban],
  )

  return (
    <DataTable
      noun="record"
      columns={columns}
      data={rows}
      loading={dashboardLoading}
      emptyTitle={filter !== "all" ? "No matching bans" : "No bans"}
      onRowClick={(ban) => openPlayer({ pid: ban.pid, fc: ban.fc, name: ban.name })}
      renderCard={(ban) => <BanCard ban={ban} showPid />}
      search={{ value: query, onChange: setQuery, placeholder: "Name, code, reason, moderator" }}
      filters={
        <>
          {can("ban") && (
            <Button variant="destructive" className="sm:order-last" onClick={() => openAction("ban")}>
              <Gavel data-icon="inline-start" /> Ban a player
            </Button>
          )}
          <BanFilterSelect value={filter} onChange={setFilter} showMine={!!(account.pid || account.fc)} />
        </>
      }
    />
  )
}

export function BansSection() {
  const { view } = usePanel()
  // The filter stays once it was opened, so looking at the ban list does not lose unsaved words.
  const [filterOpened, setFilterOpened] = useState(false)
  if (view === "name-filter" && !filterOpened) setFilterOpened(true)

  return (
    <>
      {view === "list" && <BanListTab />}
      {(filterOpened || view === "name-filter") && (
        <div className="grid" hidden={view !== "name-filter"}>
          <NameFilterTab />
        </div>
      )}
    </>
  )
}
