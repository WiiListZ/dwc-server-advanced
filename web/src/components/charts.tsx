import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import type { Stats } from "@/lib/api"
import { truncate } from "@/lib/format"
import { useGameTitles } from "@/lib/games"

// Each measure keeps its color in every chart of the panel.
const ONLINE = { label: "Online", color: "var(--chart-1)" }
const ACTIVE = { label: "In a match", color: "var(--chart-2)" }
const ROOMS = { label: "Rooms", color: "var(--chart-3)" }

/** What the colors of a chart stand for, next to its title. */
export function ChartKey({ measures }: { measures: { label: string; color: string }[] }) {
  return (
    <ul className="flex items-center gap-4 text-[0.8125rem]">
      {measures.map((measure) => (
        <li key={measure.label} className="flex items-center gap-2">
          <span aria-hidden className="h-0.75 w-2.5 rounded-full" style={{ background: measure.color }} />
          {measure.label}
        </li>
      ))}
    </ul>
  )
}

export const HISTORY_KEY = [ONLINE, ACTIVE, ROOMS]
export const PER_GAME_KEY = [ONLINE, ACTIVE]

const perGameConfig = { online: ONLINE, active: ACTIVE } satisfies ChartConfig

export function PlayersByGameChart({ stats }: { stats: Stats }) {
  const games = Object.entries(stats)
    .filter(([game, value]) => game !== "global" && value.online > 0)
    .sort(([, a], [, b]) => b.online - a.online)
    .slice(0, 6)
  const gameTitle = useGameTitles(games.map(([game]) => game))
  const data = games.map(([game, value]) => ({ game: gameTitle(game), online: value.online, active: value.active }))

  if (!data.length) {
    return (
      <Empty className="h-63">
        <EmptyHeader>
          <EmptyTitle>No players online</EmptyTitle>
          <EmptyDescription>Totals for each game show up once someone connects.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <ChartContainer config={perGameConfig} className="aspect-auto h-63 w-full">
      <BarChart data={data} layout="vertical" margin={{ left: 0, right: 8 }} barGap={2} barCategoryGap="25%">
        <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="game" width={124} tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickFormatter={(title: string) => truncate(title, 19)} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="online" fill="var(--color-online)" radius={[0, 4, 4, 0]} maxBarSize={14} />
        <Bar dataKey="active" fill="var(--color-active)" radius={[0, 4, 4, 0]} maxBarSize={14} />
      </BarChart>
    </ChartContainer>
  )
}

export type OnlineSample = { time: number; online: number; active: number; rooms: number }

const historyConfig = { online: ONLINE, active: ACTIVE, rooms: ROOMS } satisfies ChartConfig

export function OnlineHistoryChart({ samples }: { samples: OnlineSample[] }) {
  const data = samples.map((s) => ({ ...s, label: new Date(s.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) }))
  return (
    <ChartContainer config={historyConfig} className="aspect-auto h-63 w-full">
      <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={40} tick={{ fontSize: 11 }} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
        <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
        <Line dataKey="online" type="monotone" stroke="var(--color-online)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line dataKey="active" type="monotone" stroke="var(--color-active)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line dataKey="rooms" type="monotone" stroke="var(--color-rooms)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ChartContainer>
  )
}

const matchesConfig = { matches: { label: "Matches", color: "var(--chart-2)" } } satisfies ChartConfig

export function MatchesPerHourChart({ buckets }: { buckets: { hour: string; matches: number }[] }) {
  return (
    <ChartContainer config={matchesConfig} className="aspect-auto h-63 w-full">
      <BarChart data={buckets} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="hour" tickLine={false} axisLine={false} minTickGap={16} tick={{ fontSize: 11 }} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="matches" fill="var(--color-matches)" radius={[4, 4, 0, 0]} maxBarSize={18} />
      </BarChart>
    </ChartContainer>
  )
}
