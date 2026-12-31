import { useEffect, useState } from "react"

import { SkipLink } from "@/components/site-header"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { serverName, useSession } from "@/lib/hooks"
import { cn } from "@/lib/utils"
import { ActionDialog, CreateRoomDialog } from "@/pages/panel/action-dialogs"
import { CommandMenu, useCommandMenu } from "@/pages/panel/command-menu"
import { JoinRoomDialog, type ForceJoin } from "@/pages/panel/join-dialog"
import { allowedViews, navItem } from "@/pages/panel/nav"
import { PanelProvider, usePanel } from "@/pages/panel/panel-context"
import { PanelHeader } from "@/pages/panel/panel-header"
import { PanelSidebar } from "@/pages/panel/panel-sidebar"
import { PlayerSheet } from "@/pages/panel/player-sheet"
import { RoomSheet } from "@/pages/panel/room-views"
import { ActivitySection } from "@/pages/panel/sections/activity"
import { BansSection } from "@/pages/panel/sections/bans"
import { DashboardSection } from "@/pages/panel/sections/dashboard"
import { GamesSection } from "@/pages/panel/sections/games"
import { GhostsSection } from "@/pages/panel/sections/ghosts"
import { LiveSection } from "@/pages/panel/sections/live"
import { ReportsSection } from "@/pages/panel/sections/reports"
import { ServerSection } from "@/pages/panel/sections/server"
import { TeamSection } from "@/pages/panel/sections/team"

// The sidebar keeps its state in this cookie.
const sidebarOpen = () => !/(?:^|;\s*)sidebar_state=false/.test(document.cookie)

function PanelShell() {
  const { account, section, view } = usePanel()
  const { open, setOpen } = useCommandMenu()
  const [forceJoin, setForceJoin] = useState<ForceJoin | null>(null)
  const item = navItem(section)
  const { label, description } = allowedViews(item, account).find((v) => v.id === view) ?? item

  useEffect(() => {
    document.title = `${label} · ${serverName()}`
  }, [label])

  return (
    <SidebarProvider defaultOpen={sidebarOpen()}>
      <SkipLink />
      <PanelSidebar />
      <SidebarInset className="min-w-0">
        <PanelHeader title={label} description={description} onSearch={() => setOpen(true)} />
        {/* The dashboard fills the page from edge to edge, everything else keeps a margin. */}
        <div id="content" tabIndex={-1} className={cn("w-full min-w-0 outline-none", section !== "dashboard" && "p-4 sm:py-6 lg:px-7")}>
          {section === "dashboard" && <DashboardSection />}
          {section === "live" && <LiveSection forceJoin={forceJoin} clearForceJoin={() => setForceJoin(null)} />}
          {section === "reports" && <ReportsSection />}
          {section === "bans" && <BansSection />}
          {section === "activity" && <ActivitySection />}
          {section === "ghosts" && <GhostsSection />}
          {section === "games" && <GamesSection />}
          {section === "team" && <TeamSection />}
          {section === "server" && <ServerSection />}
        </div>
      </SidebarInset>
      <CommandMenu open={open} onOpenChange={setOpen} />
      <PlayerSheet />
      <RoomSheet />
      <ActionDialog />
      <CreateRoomDialog />
      <JoinRoomDialog onStarted={setForceJoin} />
    </SidebarProvider>
  )
}

function PanelSkeleton() {
  return (
    <div className="flex min-h-svh bg-sidebar">
      <div className="hidden w-64 shrink-0 content-start gap-3 p-4 md:grid">
        <Skeleton className="h-8" />
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-7" />
        ))}
      </div>
      <div className="grid flex-1 content-start gap-6 bg-background p-6 md:m-2 md:ml-0 md:rounded-xl">
        <Skeleton className="h-8 w-60" />
        <Skeleton className="h-24" />
        <Skeleton className="h-72" />
      </div>
    </div>
  )
}

export function PanelApp() {
  const { session } = useSession()

  useEffect(() => {
    if (!session) return
    if (!session.authenticated) window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`)
    else if (session.account?.role === "player") window.location.replace("/settings")
  }, [session])

  if (!session?.authenticated || !session.account || session.account.role === "player") return <PanelSkeleton />

  return (
    <PanelProvider session={session}>
      <PanelShell />
    </PanelProvider>
  )
}
