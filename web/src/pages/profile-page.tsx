import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { CopyButton } from "@/components/copy-button"
import { FormSection, FormSections } from "@/components/form-section"
import { GameName } from "@/components/game-name"
import { SiteShell } from "@/components/site-header"
import { StatRow } from "@/components/stat-row"
import { StatusBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { UserAvatar } from "@/components/user-avatar"
import { ApiError, api, errorMessage, post, type PublicProfile } from "@/lib/api"
import { relativeTime, roleLabel, roomStateLabel } from "@/lib/format"
import { useInterval, useSession } from "@/lib/hooks"
import { roomKindLabel } from "@/lib/mkw"

function usernameFromPath() {
  const raw = window.location.pathname.replace(/^\/u\//, "").replace(/\/$/, "")
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** What the player is doing right now, in one line. */
function nowPlaying({ room }: PublicProfile["status"]) {
  if (!room) return "In the menus, not in a room"
  return [
    `${room.host ? "Hosting" : "In"} a ${room.type === "private" ? "private" : "public"} room`,
    `${room.players} player${room.players === 1 ? "" : "s"}`,
    room.state && roomStateLabel(room.state),
    room.rk && roomKindLabel(room.rk),
  ]
    .filter(Boolean)
    .join(" · ")
}

export function ProfilePage() {
  const { session } = useSession()
  const { confirm } = useConfirm()
  const [username] = useState(usernameFromPath)
  const [profile, setProfile] = useState<PublicProfile | null>(null)
  const [missing, setMissing] = useState(false)

  const load = useCallback(async () => {
    try {
      setProfile(await api<PublicProfile>(`/api/public/profiles/${encodeURIComponent(username)}`))
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setMissing(true)
      // The page polls: one message is enough while the server is away.
      else toast.error(errorMessage(error), { id: "profile" })
    }
  }, [username])

  useEffect(() => {
    void load()
  }, [load])
  useInterval(() => void load(), missing ? null : 15000)

  useEffect(() => {
    if (profile) document.title = `${profile.username} · ${document.title.split(" · ").pop()}`
  }, [profile])

  async function moderate(clear: "avatar" | "bio") {
    if (!profile) return
    const ok = await confirm({
      title: clear === "avatar" ? `Remove ${profile.username}'s avatar?` : `Clear ${profile.username}'s bio?`,
      description: "The user can set a new one afterwards.",
      confirmLabel: clear === "avatar" ? "Remove avatar" : "Clear bio",
      destructive: true,
    })
    if (!ok) return
    try {
      await post("/api/panel/profile-moderation", { username: profile.username, clear })
      toast.success(clear === "avatar" ? "Avatar removed" : "Bio cleared")
      void load()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const stats = profile?.stats
  const status = profile?.status

  return (
    <SiteShell session={session} page={profile?.is_own ? "own-profile" : "profile"}>
      {missing ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Profile not found</EmptyTitle>
            <EmptyDescription>There is no account called {username}.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : !profile || !status ? (
        <div className="grid gap-8">
          <div className="flex items-center gap-4">
            <Skeleton className="size-16 rounded-full" />
            <div className="grid gap-2">
              <Skeleton className="h-7 w-48" />
              <Skeleton className="h-4 w-32" />
            </div>
          </div>
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <div className="grid gap-8">
          <div className="flex flex-wrap items-center gap-4">
            <UserAvatar name={profile.username} src={profile.avatar_url} className="size-16" fallbackClassName="text-xl" />
            <div className="grid min-w-0 flex-1 gap-1">
              <h1 className="truncate text-2xl font-semibold tracking-tight">{profile.username}</h1>
              <p className="text-sm text-muted-foreground">
                {[profile.role !== "player" && roleLabel(profile.role), `Member since ${new Date(profile.created).toLocaleDateString("en", { year: "numeric", month: "long" })}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 empty:hidden">
              {profile.is_own && (
                <Button asChild variant="outline">
                  <a href="/settings#profile">Edit profile</a>
                </Button>
              )}
              {profile.can_moderate && !profile.is_own && profile.avatar_url && (
                <Button variant="outline" onClick={() => void moderate("avatar")}>
                  Remove avatar
                </Button>
              )}
              {profile.can_moderate && !profile.is_own && profile.bio && (
                <Button variant="outline" onClick={() => void moderate("bio")}>
                  Clear bio
                </Button>
              )}
            </div>
          </div>

          {stats && (
            <StatRow
              stats={[
                { name: "Matches", value: stats.matches, note: stats.last_match ? `Last ${relativeTime(stats.last_match)}` : "None logged" },
                { name: "Versus rating", value: stats.vr, note: "Mario Kart Wii" },
                { name: "Battle rating", value: stats.br, note: "Mario Kart Wii" },
                { name: "Time trials", value: stats.time_trials, note: "Ghosts uploaded" },
              ]}
            />
          )}

          <FormSections>
            <FormSection title="Status">
              <div className="grid gap-1 text-sm">
                <StatusBadge tone={status.online ? "success" : "neutral"} className="font-medium">
                  {status.online ? "Online" : profile.linked ? "Offline" : "No console linked yet"}
                </StatusBadge>
                {status.online && (
                  <>
                    <p>
                      Playing <GameName name={status.game || status.game_code} />
                      {status.name && ` as ${status.name}`}
                    </p>
                    <p className="text-muted-foreground">{nowPlaying(status)}</p>
                  </>
                )}
              </div>
            </FormSection>
            {(profile.bio || profile.is_own) && (
              <FormSection title="About">
                <p className="max-w-prose text-sm leading-6 break-words whitespace-pre-line">{profile.bio || <span className="text-muted-foreground">You have not written a bio yet.</span>}</p>
              </FormSection>
            )}
            {(profile.profiles?.length ?? 0) > 0 && (
              <FormSection title="Friend codes">
                <div className="overflow-hidden rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-3">Name</TableHead>
                        <TableHead className="px-3">Friend code</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.profiles!.map((p, i) => (
                        <TableRow key={i}>
                          <TableCell className="px-3 font-medium whitespace-normal">{p.name || "Unnamed"}</TableCell>
                          <TableCell className="px-3 font-mono">
                            {p.fc ? (
                              <span className="flex items-center gap-1">
                                {p.fc} <CopyButton value={p.fc} label="Copy friend code" />
                              </span>
                            ) : (
                              "-"
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </FormSection>
            )}
            {!!stats?.games.length && (
              <FormSection title="Games played">
                <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  {stats.games.map((game) => (
                    <li key={game}>
                      <GameName name={game} />
                    </li>
                  ))}
                </ul>
              </FormSection>
            )}
          </FormSections>

          {profile.is_own && !profile.show_stats && <p className="text-sm text-muted-foreground">Your stats are hidden from everyone else: only you can see them.</p>}
          {!stats && !profile.show_stats && <p className="text-sm text-muted-foreground">{profile.username} keeps their stats private.</p>}
        </div>
      )}
    </SiteShell>
  )
}
