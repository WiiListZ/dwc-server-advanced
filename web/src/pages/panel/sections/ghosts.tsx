import { Download, Search, Trash2 } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { LoadError } from "@/components/load-error"
import { PlayerIdInput, playerIdProblem } from "@/components/player-id-input"
import { TimeAgo } from "@/components/time-ago"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, errorMessage, list, post, type MKWRanking } from "@/lib/api"
import { MKW_CUPS, MKW_REGIONS, courseName, formatScore, regionName } from "@/lib/mkw"
import { usePanel } from "@/pages/panel/panel-context"

/** Times with their ghosts: ranked for one track, or every track of one player. */
function RankingTable({ rows, ranked, empty, onDelete }: { rows: MKWRanking[] | null; ranked?: boolean; empty: string; onDelete: (r: MKWRanking) => void }) {
  const { openPlayer } = usePanel()
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {ranked && <TableHead className="w-12 px-3">#</TableHead>}
            {!ranked && <TableHead className="px-3">Track</TableHead>}
            <TableHead className="px-3">Time</TableHead>
            {ranked && <TableHead className="px-3">Player</TableHead>}
            <TableHead className="px-3 max-lg:hidden">Region</TableHead>
            <TableHead className="px-3 max-md:hidden">Uploaded</TableHead>
            <TableHead className="px-3">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows?.map((r, i) => (
            <TableRow key={r.id}>
              {ranked && <TableCell className="px-3 text-muted-foreground tabular-nums">{i + 1}</TableCell>}
              {!ranked && <TableCell className="px-3 font-medium">{courseName(r.courseid)}</TableCell>}
              <TableCell className="px-3 font-mono">{formatScore(r.score)}</TableCell>
              {ranked && (
                <TableCell className="px-3">
                  <button type="button" className="rounded-sm font-mono text-xs underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => openPlayer({ pid: r.pid, fc: r.fc })}>
                    {r.fc || `PID ${r.pid}`}
                  </button>
                </TableCell>
              )}
              <TableCell className="px-3 text-muted-foreground max-lg:hidden">{regionName(r.regionid)}</TableCell>
              <TableCell className="px-3 text-muted-foreground max-md:hidden">
                <TimeAgo value={r.upload_time} />
              </TableCell>
              <TableCell className="px-3">
                <span className="flex items-center justify-end gap-1.5">
                  {r.has_ghost ? (
                    <Button asChild size="sm" variant="outline">
                      <a href={`/api/panel/mkw/ghost?id=${encodeURIComponent(r.id)}`} download aria-label={`Download the ghost of the ${formatScore(r.score)} time, ${(r.ghost_size / 1024).toFixed(1)} KB`}>
                        <Download data-icon="inline-start" /> <span className="max-sm:hidden">Ghost</span>
                      </a>
                    </Button>
                  ) : (
                    <span className="px-2 text-xs text-muted-foreground max-sm:hidden">No ghost</span>
                  )}
                  <Button size="icon-sm" variant="outline" className="text-destructive hover:text-destructive" aria-label={`Delete the ${formatScore(r.score)} time`} onClick={() => onDelete(r)}>
                    <Trash2 />
                  </Button>
                </span>
              </TableCell>
            </TableRow>
          ))}
          {!rows?.length && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={6} className="h-28 text-center whitespace-normal text-muted-foreground">
                {rows ? empty : <Skeleton className="mx-auto h-4 w-60" />}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  )
}

export function GhostsSection() {
  const { confirm } = useConfirm()
  const [course, setCourse] = useState(MKW_CUPS[0].courses[0])
  const [region, setRegion] = useState("0")
  const [top, setTop] = useState<MKWRanking[] | null>(null)
  const [identifier, setIdentifier] = useState("")
  const [problem, setProblem] = useState("")
  const [profile, setProfile] = useState<{ pid: number; rankings: MKWRanking[] } | null>(null)
  const [searching, setSearching] = useState(false)

  const [topError, setTopError] = useState("")
  const request = useRef(0)

  const loadTop = useCallback(async () => {
    const current = ++request.current
    setTop(null)
    setTopError("")
    try {
      const response = await api<{ rankings: MKWRanking[] }>(`/api/panel/mkw/top10?region=${region}&course=${course}`)
      // Clicking through tracks quickly must not show the times of an earlier one.
      if (current === request.current) setTop(list(response.rankings))
    } catch (error) {
      if (current === request.current) setTopError(errorMessage(error))
    }
  }, [course, region])
  useEffect(() => {
    void loadTop()
  }, [loadTop])

  async function remove(r: MKWRanking) {
    const ok = await confirm({ title: `Delete this ${formatScore(r.score)} time?`, description: `${courseName(r.courseid)} · PID ${r.pid}. The ghost is deleted too.`, confirmLabel: "Delete", destructive: true })
    if (!ok) return
    try {
      await post("/api/panel/mkw/delete-ranking", { id: r.id })
      toast.success("Ranking deleted")
      setTop((rows) => rows?.filter((x) => x.id !== r.id) ?? null)
      setProfile((p) => (p ? { ...p, rankings: p.rankings.filter((x) => x.id !== r.id) } : p))
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function search(event: React.FormEvent) {
    event.preventDefault()
    setProblem(playerIdProblem(identifier))
    if (playerIdProblem(identifier)) return
    setSearching(true)
    try {
      const response = await api<{ pid: number; rankings: MKWRanking[] }>(`/api/panel/mkw/search?identifier=${encodeURIComponent(identifier.trim())}`)
      setProfile({ pid: response.pid, rankings: list(response.rankings).sort((a, b) => a.courseid - b.courseid) })
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setSearching(false)
    }
  }

  async function clearProfile() {
    // The profile on screen, which is not always the one typed in the search box.
    if (!profile) return
    const name = profile.rankings[0]?.fc || `PID ${profile.pid}`
    const ok = await confirm({ title: `Wipe every time trial of ${name}?`, description: "Deletes all rankings and ghosts of this profile. This cannot be undone.", confirmLabel: "Wipe profile", destructive: true })
    if (!ok) return
    try {
      const response = await post<{ deleted: number; profile_id: number }>("/api/panel/mkw/clear-profile", { pid: profile.pid })
      toast.success(`Deleted ${response.deleted} rankings for profile ${response.profile_id}`)
      setProfile(null)
      void loadTop()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <div className="grid min-w-0 gap-8">
      <section className="grid min-w-0 gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold">Ten best times</h2>
          <div className="flex gap-2">
            <Select value={String(course)} onValueChange={(v) => setCourse(Number(v))}>
              <SelectTrigger className="min-w-0 flex-1 sm:w-56" aria-label="Track">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MKW_CUPS.map((cup) => (
                  <SelectGroup key={cup.name}>
                    <SelectLabel>{cup.name} Cup</SelectLabel>
                    {cup.courses.map((id) => (
                      <SelectItem key={id} value={String(id)}>
                        {courseName(id)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <Select value={region} onValueChange={setRegion}>
              <SelectTrigger className="w-36" aria-label="Region">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MKW_REGIONS.map((name, i) => (
                  <SelectItem key={name} value={String(i)}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {topError ? (
          <LoadError title="The leaderboard could not be loaded" message={topError} onRetry={() => void loadTop()} />
        ) : (
          <RankingTable rows={top} ranked empty={`Nobody uploaded a time on ${courseName(course)} in ${regionName(Number(region))}.`} onDelete={(r) => void remove(r)} />
        )}
      </section>

      <Separator />

      <section className="grid min-w-0 gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-semibold">Times of one player</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {profile ? (
                <>
                  {profile.rankings.length} {profile.rankings.length === 1 ? "time" : "times"} of {profile.rankings[0]?.fc ? "FC" : "PID"} <span className="font-mono">{profile.rankings[0]?.fc || profile.pid}</span>
                </>
              ) : (
                "Search a friend code or a profile ID."
              )}
            </p>
          </div>
          <div className="flex gap-2">
            <form onSubmit={search} role="search" className="min-w-0 flex-1 sm:w-80">
              <PlayerIdInput
                aria-label="Friend code or profile ID"
                aria-invalid={!!problem}
                value={identifier}
                onChange={(value) => {
                  setIdentifier(value)
                  setProblem("")
                }}
              >
                <InputGroupAddon align="inline-end">
                  <InputGroupButton type="submit" disabled={searching || !identifier}>
                    {searching ? <Spinner /> : <Search />} Search
                  </InputGroupButton>
                </InputGroupAddon>
              </PlayerIdInput>
              {problem && <FieldError className="mt-2">{problem}</FieldError>}
            </form>
            {!!profile?.rankings.length && (
              <Button variant="destructive" onClick={() => void clearProfile()}>
                <Trash2 data-icon="inline-start" /> Wipe
              </Button>
            )}
          </div>
        </div>
        {profile && <RankingTable rows={profile.rankings} empty="This player has no times." onDelete={(r) => void remove(r)} />}
      </section>
    </div>
  )
}
