import { DoorClosed, DoorOpen, ListChecks, type LucideIcon } from "lucide-react"

import type { Account, Session } from "@/lib/api"

/** Values are the ones of the API; the block list only matters while everyone can join. */
export const OPEN_HOST_ICONS: Record<string, LucideIcon> = {
  disabled: DoorClosed,
  whitelist: ListChecks,
  blacklist: DoorOpen,
}

export const isLinked = (account?: Account) => !!(account && (account.pid || account.linked_profiles?.length))

/** The next step towards using Open Host, for whoever is looking at the page. */
export function openHostStep(session: Session | null): { href: string; label: string } {
  if (!session?.authenticated) return { href: `/login?mode=register&next=${encodeURIComponent("/settings#open-host")}`, label: "Create an account" }
  if (!isLinked(session.account)) return { href: "/settings#consoles", label: "Link your console" }
  return { href: "/settings#open-host", label: "Choose who can join" }
}
