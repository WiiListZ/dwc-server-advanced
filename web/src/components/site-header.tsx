import { CircleAlert, DoorOpen, House, LogOut, Menu, RadioTower, Settings, Shield, User, Users, UserX } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Brand } from "@/components/brand"
import { ModeToggle } from "@/components/mode-toggle"
import { profileHref, UserAvatar } from "@/components/user-avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, navigationMenuTriggerStyle } from "@/components/ui/navigation-menu"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { post, type Session } from "@/lib/api"
import { roleLabel } from "@/lib/format"
import { serverName } from "@/lib/hooks"
import { cn } from "@/lib/utils"

export async function logout(redirect = "/") {
  await post("/api/panel/logout").catch(() => undefined)
  window.location.replace(redirect)
}

export type PublicTab = "home" | "rooms" | "players" | "bans"
type Page = PublicTab | "errors" | "settings" | "open-host" | "profile" | "own-profile"

type NavItem = { id: Page | "panel"; href: string; label: string; icon: ReactNode }

const NAV: NavItem[] = [
  { id: "home", href: "/#home", label: "Home", icon: <House /> },
  { id: "rooms", href: "/#rooms", label: "Rooms", icon: <DoorOpen /> },
  { id: "players", href: "/#players", label: "Players", icon: <Users /> },
  { id: "bans", href: "/#bans", label: "Ban list", icon: <UserX /> },
  { id: "errors", href: "/errors", label: "Error codes", icon: <CircleAlert /> },
]

/** What a signed-in player can open from the menu of the profile picture. */
function accountLinks(session: Session): NavItem[] {
  const account = session.account
  if (!account) return []
  const links: NavItem[] = [
    { id: "settings", href: "/settings#consoles", label: "Settings", icon: <Settings /> },
    { id: "open-host", href: "/settings#open-host", label: "Open Host", icon: <RadioTower /> },
  ]
  if (session.features?.profiles) links.unshift({ id: "own-profile", href: profileHref(account.username), label: "Profile", icon: <User /> })
  if (account.role !== "player") links.push({ id: "panel", href: "/panel/dashboard", label: "Panel", icon: <Shield /> })
  return links
}

function BarNav({ page }: { page: Page }) {
  return (
    <NavigationMenu viewport={false} className="max-md:hidden" aria-label="Main">
      <NavigationMenuList>
        {NAV.map((item) => (
          <NavigationMenuItem key={item.id}>
            <NavigationMenuLink asChild active={page === item.id} className={cn(navigationMenuTriggerStyle(), "flex-row gap-1.5 px-2 text-muted-foreground hover:text-foreground data-active:bg-muted data-active:text-foreground")}>
              <a href={item.href}>
                {item.icon} {item.label}
              </a>
            </NavigationMenuLink>
          </NavigationMenuItem>
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  )
}

function PhoneNav({ page }: { page: Page }) {
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Menu">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left">
        <SheetHeader>
          <SheetTitle>{serverName()}</SheetTitle>
          <SheetDescription className="sr-only">Pages of this site</SheetDescription>
        </SheetHeader>
        <nav className="grid gap-1 px-2" aria-label="Main">
          {NAV.map((item) => (
            <SheetClose key={item.id} asChild>
              <Button asChild variant={page === item.id ? "secondary" : "ghost"} className="h-10 justify-start gap-2 px-2 text-base">
                <a href={item.href} aria-current={page === item.id ? "page" : undefined}>
                  {item.icon} {item.label}
                </a>
              </Button>
            </SheetClose>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  )
}

/** The profile picture: opens the account options. */
function AccountMenu({ session, page }: { session: Session; page: Page }) {
  const account = session.account
  if (!account) return null
  const links = accountLinks(session)
  const current = links.some((item) => item.id === page)
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("rounded-full", current && "ring-2 ring-primary")} aria-label="Account menu">
          <UserAvatar name={account.username} src={session.avatar_url} className="size-7" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="grid">
          <span className="truncate">{account.username}</span>
          <span className="text-xs font-normal text-muted-foreground">{roleLabel(account.role)}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {links.map((item) => (
            <DropdownMenuItem key={item.id} asChild className={cn(item.id === page && "bg-muted font-medium")}>
              <a href={item.href} aria-current={item.id === page ? "page" : undefined}>
                {item.icon} {item.label}
              </a>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void logout()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The right side of the bar: theme, then the account or the way to get one. */
function AccountBar({ session, page }: { session: Session | null; page: Page }) {
  return (
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <ModeToggle />
      {!session ? (
        <Skeleton className="size-7 rounded-full" />
      ) : session.authenticated ? (
        <AccountMenu session={session} page={page} />
      ) : (
        <>
          <Button asChild variant="outline" size="sm">
            <a href="/login">Sign in</a>
          </Button>
          <Button asChild size="sm" className="max-lg:hidden">
            <a href="/login?mode=register">Create an account</a>
          </Button>
        </>
      )}
    </div>
  )
}

/** Frame of every public page: header, content and footer. */
export function SiteShell({ session, page, children }: { session: Session | null; page: Page; children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <SkipLink />
      <header className="sticky top-0 z-40 border-b bg-background">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 md:gap-6">
          <PhoneNav page={page} />
          <Brand />
          <BarNav page={page} />
          <AccountBar session={session} page={page} />
        </div>
      </header>
      <main id="content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none md:py-10">
        {children}
      </main>
      <footer className="border-t">
        <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted-foreground">{serverName()} is a community server for Nintendo DS and Wii games. It is not affiliated with Nintendo.</p>
      </footer>
    </div>
  )
}

/** First tab stop of a page: jumps over the navigation. */
export function SkipLink() {
  return (
    <a
      href="#content"
      onClick={(event) => {
        // The hash drives the tabs of the home page, so it must not change.
        event.preventDefault()
        document.getElementById("content")?.focus()
      }}
      className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
    >
      Skip to content
    </a>
  )
}

export function PageHeading({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {description && <p className="max-w-2xl text-sm text-pretty text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
