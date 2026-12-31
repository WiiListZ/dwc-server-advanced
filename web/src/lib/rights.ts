import type { Account, RightKey, Rights } from "@/lib/api"

export type RightItem = { id: string; label: string; hint?: string; keys: RightKey[]; logsToggle?: boolean }
export type RightGroup = { title: string; description: string; items: RightItem[] }

export const RIGHT_GROUPS: RightGroup[] = [
  {
    title: "Players",
    description: "What they can do to a player.",
    items: [
      { id: "public_ban_kick", label: "Ban and kick players", keys: ["ban", "kick"] },
      { id: "unban", label: "Lift bans", keys: ["unban"] },
      { id: "message", label: "Send login messages", hint: "Shown in the game at the next login.", keys: ["message"] },
      { id: "private_kick", label: "Kick from own private rooms", hint: "On the public page, as the host of the room.", keys: ["private_room_kick"] },
    ],
  },
  {
    title: "Rooms",
    description: "What they can do to the open rooms.",
    items: [
      { id: "manage_rooms_create", label: "Create rooms", keys: ["manage_rooms_create"] },
      { id: "manage_rooms_join", label: "Pull a player into a room", keys: ["manage_rooms_join"] },
      { id: "manage_rooms_delete", label: "Delete rooms", hint: "Kicks everyone inside.", keys: ["manage_rooms_delete"] },
      { id: "manage_rooms_end_game", label: "End running Mario Kart Wii races", keys: ["manage_rooms_end_game"] },
    ],
  },
  {
    title: "Open Host",
    description: "Every account has this right unless you take it away.",
    items: [{ id: "open_host", label: "Use Open Host", hint: "Lets others join them with just a friend code.", keys: ["open_host"] }],
  },
  {
    title: "Panel pages",
    description: "What they can look at.",
    items: [
      { id: "view_users", label: "Players online", keys: ["view_users"] },
      { id: "view_bans", label: "Ban list with moderator notes", keys: ["view_bans"] },
      { id: "view_reports", label: "Player reports", hint: "They can also dismiss them.", keys: ["view_reports"] },
      { id: "view_logs", label: "Activity log", hint: "Only the categories picked below.", keys: ["view_logs"], logsToggle: true },
    ],
  },
  {
    title: "Content",
    description: "Rankings and blocked games.",
    items: [
      { id: "manage_ghosts", label: "Manage Mario Kart Wii ghosts and rankings", keys: ["manage_ghosts"] },
      { id: "manage_games", label: "Block and unblock games", keys: ["manage_games"] },
    ],
  },
]

export const LOG_TYPES = [
  { key: "ban", label: "Bans", short: "BAN" },
  { key: "unban", label: "Unbans", short: "UNBAN" },
  { key: "kick", label: "Kicks", short: "KICK" },
  { key: "message", label: "Login messages", short: "MSG" },
  { key: "match", label: "Match logs", short: "MATCH" },
  { key: "security", label: "Security alerts", short: "SEC" },
  { key: "network", label: "Network events", short: "NET" },
  { key: "ghost", label: "Ghost actions", short: "GHOST" },
  { key: "session", label: "Session events", short: "SESSION" },
  { key: "panel", label: "Panel actions", short: "PANEL" },
  { key: "error", label: "Errors", short: "ERROR" },
] as const

export const ROOM_RIGHTS: RightKey[] = ["manage_rooms_create", "manage_rooms_join", "manage_rooms_delete", "manage_rooms_end_game"]

export function can(account: Account | undefined, right: RightKey): boolean {
  if (!account) return false
  if (account.role === "owner") return true
  return !!account.rights?.[right]
}

export function canAny(account: Account | undefined, rights: RightKey[]): boolean {
  return rights.some((right) => can(account, right))
}

export const EMPTY_RIGHTS: Rights = {
  view_users: false,
  view_bans: false,
  ban: false,
  unban: false,
  kick: false,
  message: false,
  manage_rooms_create: false,
  manage_rooms_join: false,
  manage_rooms_delete: false,
  manage_rooms_end_game: false,
  view_logs: false,
  view_reports: false,
  manage_ghosts: false,
  manage_games: false,
  manage_rights: false,
  private_room_kick: false,
  report_players: false,
  open_host: false,
  log_types: [],
}

export function rightsCount(account: Account): number {
  return RIGHT_GROUPS.flatMap((group) => group.items).filter((item) => item.keys.some((key) => account.rights?.[key])).length
}
