import {
  BookOpen,
  DoorOpen,
  Flag,
  Gamepad2,
  Gavel,
  Ghost,
  HardDrive,
  LayoutDashboard,
  Radio,
  ScrollText,
  Server,
  Settings2,
  SpellCheck,
  SquareTerminal,
  UsersRound,
  UserX,
  type LucideIcon,
} from "lucide-react"

import type { Account } from "@/lib/api"
import { ROOM_RIGHTS, can, canAny } from "@/lib/rights"

export type SectionId = "dashboard" | "live" | "reports" | "bans" | "activity" | "ghosts" | "games" | "team" | "server"

/** A page inside a section, addressed as /panel/<section>#<view>. The first one a user may open is the default. */
export type NavView = { id: string; label: string; icon: LucideIcon; description: string; allowed?: (account: Account) => boolean }
export type NavItem = { id: SectionId; label: string; icon: LucideIcon; description: string; views?: NavView[] }

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, description: "" },
  {
    id: "live",
    label: "Live",
    icon: Radio,
    description: "Open right now",
    views: [
      { id: "rooms", label: "Rooms", icon: DoorOpen, description: "Open right now", allowed: (account) => canAny(account, ROOM_RIGHTS) },
      { id: "players", label: "Players", icon: UsersRound, description: "Connected right now", allowed: (account) => can(account, "view_users") },
    ],
  },
  { id: "reports", label: "Reports", icon: Flag, description: "Waiting for a decision" },
  {
    id: "bans",
    label: "Bans",
    icon: Gavel,
    description: "Bans and room kicks",
    views: [
      { id: "list", label: "Ban list", icon: UserX, description: "Bans and room kicks" },
      { id: "name-filter", label: "Name filter", icon: SpellCheck, description: "Words a Mii name may not contain" },
    ],
  },
  { id: "activity", label: "Activity", icon: ScrollText, description: "The last 14 days" },
  { id: "ghosts", label: "Ghosts", icon: Ghost, description: "Mario Kart Wii time trials" },
  { id: "games", label: "Games", icon: Gamepad2, description: "Blocked games and their error codes" },
  { id: "team", label: "Team", icon: UsersRound, description: "Site accounts and their rights" },
  {
    id: "server",
    label: "Server",
    icon: Server,
    description: "Version, updates and configuration",
    views: [
      { id: "settings", label: "Settings", icon: Settings2, description: "Version, updates and configuration" },
      { id: "console", label: "Console", icon: SquareTerminal, description: "What the server prints, live" },
      { id: "files", label: "Files", icon: HardDrive, description: "The server folder" },
      { id: "docs", label: "Docs", icon: BookOpen, description: "Guides for this version" },
    ],
  },
]

export const navItem = (id: SectionId) => NAV_ITEMS.find((item) => item.id === id) ?? NAV_ITEMS[0]

export const allowedViews = (item: NavItem, account: Account) => (item.views ?? []).filter((view) => !view.allowed || view.allowed(account))

/** The page a location hash stands for, or the default page of the section. */
export function resolveView(section: SectionId, hash: string, account: Account): string {
  const views = allowedViews(navItem(section), account)
  return (views.find((view) => view.id === hash) ?? views[0])?.id ?? ""
}
