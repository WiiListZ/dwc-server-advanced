import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react"

import type { OnlineSample } from "@/components/charts"
import { useConfirm } from "@/components/confirm"
import { ApiError, api, errorMessage, list, type Account, type BanRecord, type OnlineUser, type RightKey, type ReportSummary, type Room, type Session, type Stats } from "@/lib/api"
import { ROOM_RIGHTS, can as canFor, canAny as canAnyFor } from "@/lib/rights"
import { resolveView, type SectionId } from "@/pages/panel/nav"

export type { SectionId }

export const SECTIONS: SectionId[] = ["dashboard", "live", "reports", "bans", "activity", "ghosts", "games", "team", "server"]

// PlayerRef identifies a player by whatever the caller knows; the player sheet
// resolves the rest from live data.
export type PlayerRef = { pid?: number; fc?: string; name?: string }
export type PlayerTab = "overview" | "bans" | "reports" | "activity"
export type ActionKind = "ban" | "kick" | "message"
export type ActionRequest = { kind: ActionKind; player?: PlayerRef }

type Dashboard = { stats: Stats; users: OnlineUser[]; rooms: Room[]; bans: BanRecord[] }

type PanelContextValue = {
  session: Session
  account: Account
  can: (right: RightKey) => boolean
  canAny: (rights: RightKey[]) => boolean
  isOwner: boolean
  section: SectionId
  /** The page inside the section, empty when it has only one. */
  view: string
  /** The location hash: the view, or a part of a page such as a group of settings. */
  hash: string
  navigate: (section: SectionId, hash?: string) => void
  /** Asks before unsaved changes are left behind; true when there are none or the user gives them up. */
  leave: () => Promise<boolean>
  setUnsaved: (what: string | null) => void
  dashboard: Dashboard
  dashboardLoading: boolean
  dashboardUpdated: Date | null
  /** Why the last refresh failed; empty while the data is current. */
  dashboardError: string
  /** Open player reports; null until loaded or when the account may not see them. */
  reports: ReportSummary[] | null
  reportsError: string
  refreshReports: () => Promise<void>
  refreshDashboard: () => Promise<void>
  history: OnlineSample[]
  player: PlayerRef | null
  /** The tab the details of the player open with. */
  playerTab: PlayerTab
  openPlayer: (player: PlayerRef, tab?: PlayerTab) => void
  closePlayer: () => void
  roomId: string | null
  openRoom: (roomId: string) => void
  closeRoom: () => void
  action: ActionRequest | null
  openAction: (kind: ActionKind, player?: PlayerRef) => void
  closeAction: () => void
  createRoomHost: string | null
  openCreateRoom: (host?: string) => void
  closeCreateRoom: () => void
  joinRoomId: string | null
  openJoinDialog: (roomId: string) => void
  closeJoinDialog: () => void
  activityQuery: string
  showActivityFor: (query: string) => void
  setActivityQuery: (query: string) => void
  subscribe: (area: string, handler: () => void) => () => void
}

const PanelContext = createContext<PanelContextValue | null>(null)

export function usePanel() {
  const ctx = useContext(PanelContext)
  if (!ctx) throw new Error("usePanel must be used inside PanelProvider")
  return ctx
}

export function canModerate(account: Account) {
  return account.role === "owner" || canAnyFor(account, ["ban", "kick", "unban", "message"])
}

export function sectionAllowed(section: SectionId, account: Account): boolean {
  const can = (right: RightKey) => canFor(account, right)
  switch (section) {
    case "dashboard":
      return true
    case "live":
      return can("view_users") || canAnyFor(account, ROOM_RIGHTS)
    case "reports":
      return can("view_reports")
    case "bans":
      return can("view_bans")
    case "activity":
      return can("view_logs")
    case "ghosts":
      return can("manage_ghosts")
    case "games":
      return can("manage_games")
    case "team":
    case "server":
      return account.role === "owner"
  }
}

export const sectionPath = (section: SectionId, hash = "") => `/panel/${section}${hash && `#${hash}`}`

const currentHash = () => window.location.hash.replace(/^#/, "")

// Each section has its own route (/panel/<section>). The server answers 404
// for sections the account cannot open, so the path is trusted here.
function sectionFromLocation(account: Account): SectionId {
  const fromPath = window.location.pathname.replace(/\/+$/, "").split("/")[2] as SectionId
  const fromHash = currentHash() as SectionId
  for (const candidate of [fromHash, fromPath]) {
    if (SECTIONS.includes(candidate) && sectionAllowed(candidate, account)) return candidate
  }
  return "dashboard"
}

const MAX_SAMPLES = 120

export function PanelProvider({ session, children }: { session: Session; children: ReactNode }) {
  const account = session.account!
  const { confirm } = useConfirm()
  const [section, setSection] = useState<SectionId>(() => sectionFromLocation(account))
  const [hash, setHash] = useState(currentHash)
  const view = resolveView(section, hash, account)
  const pageRef = useRef("")
  useEffect(() => {
    pageRef.current = `${section}/${view}`
  }, [section, view])
  const unsaved = useRef<string | null>(null)
  const [dashboard, setDashboard] = useState<Dashboard>({ stats: {}, users: [], rooms: [], bans: [] })
  const [dashboardLoading, setDashboardLoading] = useState(true)
  const [dashboardUpdated, setDashboardUpdated] = useState<Date | null>(null)
  const [dashboardError, setDashboardError] = useState("")
  const [reports, setReports] = useState<ReportSummary[] | null>(null)
  const [reportsError, setReportsError] = useState("")
  const [history, setHistory] = useState<OnlineSample[]>([])
  const [player, setPlayer] = useState<PlayerRef | null>(null)
  const [playerTab, setPlayerTab] = useState<PlayerTab>("overview")
  const [roomId, setRoomId] = useState<string | null>(null)
  const [action, setAction] = useState<ActionRequest | null>(null)
  const [createRoomHost, setCreateRoomHost] = useState<string | null>(null)
  const [joinRoomId, setJoinRoomId] = useState<string | null>(null)
  const [activityQuery, setActivityQuery] = useState("")
  const listeners = useRef(new Map<string, Set<() => void>>())
  const timers = useRef(new Map<string, number>())

  const can = useCallback((right: RightKey) => canFor(account, right), [account])
  const canAny = useCallback((rights: RightKey[]) => canAnyFor(account, rights), [account])

  const leave = useCallback(
    async () => !unsaved.current || confirm({ title: "Leave without saving?", description: `Your changes to ${unsaved.current} are lost.`, confirmLabel: "Leave", destructive: true }),
    [confirm],
  )

  const navigate = useCallback(
    (next: SectionId, nextHash = "") => {
      const target = sectionAllowed(next, account) ? next : "dashboard"
      const go = () => {
        setSection(target)
        setHash(nextHash)
        const path = sectionPath(target, nextHash)
        if (window.location.pathname + window.location.hash !== path) window.history.pushState(null, "", path)
        if (pageRef.current !== `${target}/${resolveView(target, nextHash, account)}`) window.scrollTo({ top: 0 })
      }
      // The pages of one section share their state: only another section loses it.
      if (window.location.pathname === sectionPath(target)) return go()
      void leave().then((ok) => ok && go())
    },
    [account, leave],
  )

  const setUnsaved = useCallback((what: string | null) => {
    unsaved.current = what
  }, [])
  useEffect(() => {
    // The browser asks on its own when the tab closes or loads another page.
    const onUnload = (event: BeforeUnloadEvent) => unsaved.current && event.preventDefault()
    window.addEventListener("beforeunload", onUnload)
    return () => window.removeEventListener("beforeunload", onUnload)
  }, [])

  useEffect(() => {
    // Old links used /panel#section; move them to the real route.
    const oldLink = SECTIONS.includes(currentHash() as SectionId)
    if (window.location.pathname !== sectionPath(section) || oldLink) {
      window.history.replaceState(null, "", sectionPath(section))
      setHash("")
    }
    const onPop = () => {
      setSection(sectionFromLocation(account))
      setHash(currentHash())
    }
    window.addEventListener("popstate", onPop)
    window.addEventListener("hashchange", onPop)
    return () => {
      window.removeEventListener("popstate", onPop)
      window.removeEventListener("hashchange", onPop)
    }
    // Runs once per account; section changes are pushed by navigate.
  }, [account])

  const refreshDashboard = useCallback(async () => {
    try {
      const [stats, users, rooms, bans] = await Promise.all([
        api<Stats>("/api/stats"),
        can("view_users") ? api<OnlineUser[]>("/api/panel/users") : Promise.resolve([]),
        canAny(ROOM_RIGHTS) ? api<Room[]>("/api/panel/rooms") : Promise.resolve([]),
        can("view_bans") ? api<BanRecord[]>("/api/panel/bans") : Promise.resolve([]),
      ])
      const next = { stats: stats || {}, users: list(users), rooms: list(rooms), bans: list(bans) }
      setDashboard(next)
      setDashboardUpdated(new Date())
      setDashboardError("")
      const global = next.stats.global ?? { online: 0, active: 0, groups: 0 }
      setHistory((prev) => [...prev, { time: Date.now(), online: global.online, active: global.active, rooms: global.groups }].slice(-MAX_SAMPLES))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`)
        return
      }
      setDashboardError(errorMessage(error))
    } finally {
      setDashboardLoading(false)
    }
  }, [can, canAny])

  const subscribe = useCallback((area: string, handler: () => void) => {
    const set = listeners.current.get(area) ?? new Set()
    set.add(handler)
    listeners.current.set(area, set)
    return () => {
      set.delete(handler)
    }
  }, [])

  // Server-sent events say which areas changed; refetches are debounced per area.
  useEffect(() => {
    if (!window.EventSource) return
    const source = new EventSource("/api/panel/events")
    source.addEventListener("panel-update", (event) => {
      let areas: string[] = []
      try {
        areas = list(JSON.parse((event as MessageEvent).data || "{}").areas)
      } catch {
        return
      }
      for (const area of areas) {
        window.clearTimeout(timers.current.get(area))
        timers.current.set(
          area,
          window.setTimeout(() => {
            if (area === "dashboard") void refreshDashboard()
            listeners.current.get(area)?.forEach((fn) => fn())
          }, 400),
        )
      }
    })
    const pending = timers.current
    return () => {
      source.close()
      pending.forEach((id) => window.clearTimeout(id))
    }
  }, [refreshDashboard])

  useEffect(() => {
    void refreshDashboard()
    const id = window.setInterval(() => void refreshDashboard(), 15000)
    return () => window.clearInterval(id)
  }, [refreshDashboard])

  const refreshReports = useCallback(async () => {
    if (!can("view_reports")) return
    try {
      const rows = list(await api<ReportSummary[]>("/api/panel/reports"))
      rows.sort((a, b) => b.reports - a.reports || new Date(b.last_reported).getTime() - new Date(a.last_reported).getTime())
      setReports(rows)
      setReportsError("")
    } catch (error) {
      setReportsError(errorMessage(error))
    }
  }, [can])
  useEffect(() => {
    void refreshReports()
    return subscribe("reports", () => void refreshReports())
  }, [refreshReports, subscribe])

  const showActivityFor = useCallback(
    (query: string) => {
      setActivityQuery(query)
      setPlayer(null)
      navigate("activity")
    },
    [navigate],
  )

  const value = useMemo<PanelContextValue>(
    () => ({
      session,
      account,
      can,
      canAny,
      isOwner: account.role === "owner",
      section,
      view,
      hash,
      navigate,
      leave,
      setUnsaved,
      dashboard,
      dashboardLoading,
      dashboardUpdated,
      dashboardError,
      reports,
      reportsError,
      refreshReports,
      refreshDashboard,
      history,
      player,
      playerTab,
      openPlayer: (next, tab = "overview") => {
        setPlayer(next)
        setPlayerTab(tab)
      },
      closePlayer: () => setPlayer(null),
      roomId,
      openRoom: setRoomId,
      closeRoom: () => setRoomId(null),
      action,
      openAction: (kind, target) => setAction({ kind, player: target }),
      closeAction: () => setAction(null),
      createRoomHost,
      openCreateRoom: (host) => setCreateRoomHost(host ?? ""),
      closeCreateRoom: () => setCreateRoomHost(null),
      joinRoomId,
      openJoinDialog: setJoinRoomId,
      closeJoinDialog: () => setJoinRoomId(null),
      activityQuery,
      showActivityFor,
      setActivityQuery,
      subscribe,
    }),
    [session, account, can, canAny, section, view, hash, navigate, leave, setUnsaved, dashboard, dashboardLoading, dashboardUpdated, dashboardError, reports, reportsError, refreshReports, refreshDashboard, history, player, playerTab, roomId, action, createRoomHost, joinRoomId, activityQuery, showActivityFor, subscribe],
  )

  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>
}

export function useLiveArea(area: string, handler: () => void) {
  const { subscribe } = usePanel()
  const saved = useRef(handler)
  useEffect(() => {
    saved.current = handler
  }, [handler])
  useEffect(() => subscribe(area, () => saved.current()), [area, subscribe])
}

/** Props of a link to a page of the panel, which opens without a page load. */
export function useNavLink(onNavigate?: () => void) {
  const { navigate } = usePanel()
  return (section: SectionId, hash = "") => ({
    href: sectionPath(section, hash),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      // Opening the page in a new tab still works.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
      event.preventDefault()
      navigate(section, hash)
      onNavigate?.()
    },
  })
}

/** Asks before unsaved changes are given up, for pages that switch between entries on their own. */
export const useLeave = () => usePanel().leave

/** Keeps the user from losing what they typed: `what` names it while there are unsaved changes. */
export function useUnsavedChanges(dirty: boolean, what: string) {
  const { setUnsaved } = usePanel()
  useEffect(() => {
    setUnsaved(dirty ? what : null)
    return () => setUnsaved(null)
  }, [dirty, what, setUnsaved])
}

export const playerKey = (p: PlayerRef) => (p.pid ? String(p.pid) : p.fc || "")
export const playerLabel = (p: PlayerRef) => p.name || p.fc || (p.pid ? `PID ${p.pid}` : "Player")
