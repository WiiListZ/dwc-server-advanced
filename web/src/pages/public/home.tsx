import { FormSection, FormSections } from "@/components/form-section"
import { GameName } from "@/components/game-name"
import { OpenHostSteps } from "@/components/open-host-steps"
import { PageHeading } from "@/components/site-header"
import { StatRow } from "@/components/stat-row"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { Session, Stats } from "@/lib/api"
import { serverName } from "@/lib/hooks"
import { openHostStep } from "@/lib/open-host"
import { PublicRooms, type PublicRoomsProps } from "@/pages/public/public-rooms"

type GameCount = { game: string; online: number; active: number }

function gamesPlayed(stats: Stats): GameCount[] {
  return Object.entries(stats)
    .filter(([game, value]) => game !== "global" && value.online > 0)
    .map(([game, value]) => ({ game, online: value.online, active: value.active }))
    .sort((a, b) => b.online - a.online)
}

function GameTable({ games, loading }: { games: GameCount[]; loading: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-3">Game</TableHead>
            <TableHead className="px-3 text-right">Players</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {games.slice(0, 6).map((row) => (
            <TableRow key={row.game}>
              <TableCell className="w-full max-w-0 truncate px-3 py-3">
                <GameName name={row.game} />
              </TableCell>
              <TableCell className="px-3 py-3 text-right tabular-nums">{row.online}</TableCell>
            </TableRow>
          ))}
          {!games.length && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={2} className="h-28 px-3 text-center whitespace-normal text-muted-foreground">
                {loading ? <Skeleton className="h-4 w-full" /> : "Nobody is playing right now."}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  )
}

export function HomeTab({ session, stats, ...rooms }: PublicRoomsProps & { session: Session | null; stats: Stats }) {
  const global = stats.global ?? { online: 0, active: 0, groups: 0 }
  const games = gamesPlayed(stats)
  const next = openHostStep(session)

  return (
    <div className="grid gap-10">
      <PageHeading title={serverName()} description="Online play for Nintendo DS and Wii games." />

      <StatRow
        loading={rooms.loading}
        stats={[
          { name: "Players online", value: global.online },
          { name: "In a match", value: global.active },
          { name: "Open rooms", value: rooms.rooms.length },
          { name: "Games played", value: games.length },
        ]}
      />

      <div className="grid gap-10 lg:grid-cols-3 lg:gap-6">
        <section className="grid min-w-0 content-start gap-4 lg:col-span-2">
          <h2 className="font-semibold">Open rooms</h2>
          <PublicRooms {...rooms} empty="No rooms are open right now. A room shows up here when players start matchmaking." />
        </section>
        <section className="grid min-w-0 content-start gap-4">
          <h2 className="font-semibold">Most played</h2>
          <GameTable games={games} loading={rooms.loading} />
        </section>
      </div>

      <Separator />

      <FormSections>
        <FormSection title="Open Host" description="Players who have your friend code can join the matches you host. You do not have to add them back.">
          <div className="grid justify-items-start gap-6">
            <OpenHostSteps session={session} />
            <Button asChild variant="outline">
              <a href={next.href}>{next.label}</a>
            </Button>
          </div>
        </FormSection>
        <FormSection title="Error codes" description="What the number on your screen means, and what to try.">
          <form action="/errors" className="flex max-w-sm gap-2">
            <Input name="q" required inputMode="numeric" autoComplete="off" placeholder="20100" aria-label="Error code" />
            <Button type="submit" variant="outline">
              Look up
            </Button>
          </form>
        </FormSection>
      </FormSections>
    </div>
  )
}
