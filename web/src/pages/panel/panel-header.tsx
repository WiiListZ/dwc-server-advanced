import { Ban, DoorOpen, Download, MessageSquare, Plus, RefreshCw, Search, UserMinus } from "lucide-react"
import { useEffect, useState } from "react"

import { ModeToggle } from "@/components/mode-toggle"
import { StatusBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { api } from "@/lib/api"
import { canModerate, usePanel } from "@/pages/panel/panel-context"
import type { UpdateStatus } from "@/pages/panel/sections/server"

// UpdateButton tells the owner a new release is waiting.
function UpdateButton() {
  const { isOwner, navigate, section } = usePanel()
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    if (!isOwner) return
    const load = () => api<UpdateStatus>("/api/panel/update").then(setStatus).catch(() => undefined)
    load()
    const id = window.setInterval(load, 10 * 60_000)
    return () => window.clearInterval(id)
  }, [isOwner, section])
  if (!status?.available || !status.latest) return null
  return (
    <Button variant="outline" className="max-lg:hidden" onClick={() => navigate("server", "updates")}>
      <Download data-icon="inline-start" />
      {status.schedule ? `Update ${status.latest.tag} scheduled` : `Update to ${status.latest.tag}`}
    </Button>
  )
}

function QuickActions() {
  const { account, can, openAction, openCreateRoom } = usePanel()
  if (!canModerate(account) && !can("manage_rooms_create")) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label="New action">
          <Plus data-icon="inline-start" /> New
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {can("message") && (
          <DropdownMenuItem onSelect={() => openAction("message")}>
            <MessageSquare /> Login message
          </DropdownMenuItem>
        )}
        {can("manage_rooms_create") && (
          <DropdownMenuItem onSelect={() => openCreateRoom()}>
            <DoorOpen /> Room
          </DropdownMenuItem>
        )}
        {(can("kick") || can("ban")) && (can("message") || can("manage_rooms_create")) && <DropdownMenuSeparator />}
        {can("kick") && (
          <DropdownMenuItem onSelect={() => openAction("kick")}>
            <UserMinus /> Kick
          </DropdownMenuItem>
        )}
        {can("ban") && (
          <DropdownMenuItem variant="destructive" onSelect={() => openAction("ban")}>
            <Ban /> Ban
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Says when the numbers of the panel are from. */
function Freshness() {
  const { dashboardUpdated, dashboardError } = usePanel()
  if (dashboardError) return <StatusBadge tone="danger" title={dashboardError}>Reconnecting…</StatusBadge>
  return dashboardUpdated ? <>Updated at {dashboardUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</> : <>Connecting…</>
}

export function PanelHeader({ title, description, onSearch }: { title: string; description: string; onSearch: () => void }) {
  const { refreshDashboard, dashboardError } = usePanel()
  const [refreshing, setRefreshing] = useState(false)

  async function refresh() {
    setRefreshing(true)
    await refreshDashboard()
    setRefreshing(false)
  }

  return (
    <header className="sticky top-0 z-30 flex min-h-15 shrink-0 items-center justify-between gap-3 border-b bg-background px-4 md:rounded-t-xl lg:px-7">
      <div className="flex min-w-0 items-center gap-3">
        <SidebarTrigger />
        <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
        <p className="truncate text-[0.8125rem] text-muted-foreground max-lg:hidden">{description && !dashboardError ? description : <Freshness />}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <UpdateButton />
        <Button variant="outline" className="text-muted-foreground max-sm:hidden" onClick={onSearch}>
          <Search data-icon="inline-start" /> Search
          <Kbd className="ml-2">Ctrl K</Kbd>
        </Button>
        <Button variant="ghost" size="icon" className="sm:hidden" aria-label="Search" onClick={onSearch}>
          <Search />
        </Button>
        <QuickActions />
        <Separator orientation="vertical" className="mx-1 h-5! self-center! max-sm:hidden" />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="max-sm:hidden" aria-label="Refresh" onClick={() => void refresh()} disabled={refreshing}>
              {refreshing ? <Spinner /> : <RefreshCw />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh</TooltipContent>
        </Tooltip>
        <ModeToggle />
      </div>
    </header>
  )
}
