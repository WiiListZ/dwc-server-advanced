import { ChevronDown, ChevronsUpDown, ChevronUp, CircleUser, Home, LogOut, RadioTower, Settings } from "lucide-react"
import { useEffect, useState } from "react"

import { LogoIcon } from "@/components/brand"
import { logout } from "@/components/site-header"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { profileHref, UserAvatar } from "@/components/user-avatar"
import { roleLabel } from "@/lib/format"
import { serverName } from "@/lib/hooks"
import { allowedViews, NAV_ITEMS, type NavItem } from "@/pages/panel/nav"
import { sectionAllowed, useNavLink, usePanel } from "@/pages/panel/panel-context"

const ITEM = "h-9 rounded-lg font-medium text-muted-foreground"

function NavEntry({ item, count, open, onToggle }: { item: NavItem; count?: number; open: boolean; onToggle: () => void }) {
  const { account, section, view } = usePanel()
  const { setOpen, setOpenMobile, isMobile, state } = useSidebar()
  const link = useNavLink(() => setOpenMobile(false))
  const active = section === item.id
  const views = allowedViews(item, account)
  const folded = !isMobile && state === "collapsed"

  if (views.length < 2) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={active} tooltip={item.label} className={ITEM}>
          <a {...link(item.id)} aria-current={active ? "page" : undefined}>
            <item.icon />
            <span className="flex-1">{item.label}</span>
            {!!count && !folded && <span className="text-xs tabular-nums">{count}</span>}
          </a>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }
  return (
    <SidebarMenuItem>
      <Collapsible
        open={open && !folded}
        onOpenChange={() => {
          // A folded sidebar has no room for the pages of a section, so it opens for them.
          if (folded) setOpen(true)
          if (!folded || !open) onToggle()
        }}
      >
        <CollapsibleTrigger asChild>
          <SidebarMenuButton isActive={active && folded} tooltip={item.label} className={ITEM}>
            <item.icon />
            <span className="flex-1">{item.label}</span>
            {open ? <ChevronUp /> : <ChevronDown />}
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub className="my-1 ml-3.5">
            {views.map((sub) => {
              const current = active && view === sub.id
              return (
                <SidebarMenuSubItem key={sub.id}>
                  <SidebarMenuSubButton asChild isActive={current} className="h-8 px-3 font-medium text-muted-foreground">
                    <a {...link(item.id, sub === views[0] ? "" : sub.id)} aria-current={current ? "page" : undefined}>
                      {sub.label}
                    </a>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              )
            })}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  )
}

function Navigation() {
  const { account, section, reports } = usePanel()
  const [open, setOpen] = useState<string | null>(section)
  useEffect(() => setOpen(section), [section])
  return (
    <SidebarMenu className="gap-0.5">
      {NAV_ITEMS.filter((item) => sectionAllowed(item.id, account)).map((item) => (
        <NavEntry key={item.id} item={item} count={item.id === "reports" ? reports?.length : undefined} open={open === item.id} onToggle={() => setOpen((id) => (id === item.id ? null : item.id))} />
      ))}
    </SidebarMenu>
  )
}

function AccountMenu() {
  const { account, session } = usePanel()
  const { isMobile } = useSidebar()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" aria-label="Account menu" className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
          <UserAvatar name={account.username} src={session.avatar_url} className="size-8" fallbackClassName="text-xs" />
          <span className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-semibold">{account.username}</span>
            <span className="truncate text-xs">{roleLabel(account.role)}</span>
          </span>
          <ChevronsUpDown className="ml-auto" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={isMobile ? "bottom" : "right"} align="end" sideOffset={4} className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Account</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <a href="/">
            <Home /> Public page
          </a>
        </DropdownMenuItem>
        {session.features?.profiles && (
          <DropdownMenuItem asChild>
            <a href={profileHref(account.username)}>
              <CircleUser /> My profile
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <a href="/settings#open-host">
            <RadioTower /> My Open Host
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href="/settings">
            <Settings /> Account settings
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void logout()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function PanelSidebar() {
  const { isMobile, state } = useSidebar()
  return (
    <Sidebar variant="inset" collapsible="icon" role="complementary" aria-label="Sidebar">
      <SidebarHeader className="md:pt-3.5">
        <a href="/" className="flex items-center gap-2 rounded-md focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none" aria-label={`${serverName()}, public page`}>
          <LogoIcon className="size-8" />
          {(isMobile || state === "expanded") && <span className="truncate font-semibold">{serverName()}</span>}
        </a>
      </SidebarHeader>
      <SidebarContent className="px-2 py-4 group-data-[collapsible=icon]:px-2">
        <nav aria-label="Panel">
          <Navigation />
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <AccountMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
