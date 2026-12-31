import { LOG_TYPES } from "@/lib/rights"

/** What ends up in each category, shown when it is selected. */
export const LOG_DESCRIPTIONS: Record<string, string> = {
  ban: "Bans by moderators and by the Mii name filter.",
  unban: "Bans lifted before they ran out.",
  kick: "Players removed from the server or from a room.",
  message: "Messages sent to players when they log in.",
  match: "Matches and rooms, from creation to the last player leaving.",
  security: "Cheating reports, rejected logins, malformed packets, and blocked attempts on this panel.",
  network: "NAT negotiation between players, matchmaking sessions, timeouts, and server starts.",
  ghost: "Mario Kart Wii ghosts uploaded, downloaded, and removed.",
  session: "Logins and logouts, in games and on this site.",
  panel: "Changes made from this panel.",
  error: "Errors the server sent to a game.",
}

export const logTypeLabel = (type: string): string => LOG_TYPES.find((t) => t.key === type)?.label ?? type
