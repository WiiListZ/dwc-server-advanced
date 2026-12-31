import type { ReactNode } from "react"

import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/** Figures that belong together, joined into one strip. */
export function StatRow({ stats, loading }: { stats: { name: string; value?: number; note?: ReactNode }[]; loading?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
      {stats.map((stat) => (
        <Card key={stat.name} className="rounded-none py-0 ring-0">
          <CardContent className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 p-4 sm:p-6">
            <div className="text-sm font-medium text-muted-foreground">{stat.name}</div>
            {stat.note && <div className="text-xs font-medium text-muted-foreground tabular-nums">{stat.note}</div>}
            <div className="w-full flex-none text-3xl font-medium tracking-tight tabular-nums">{loading ? <Skeleton className="h-9 w-12" /> : (stat.value?.toLocaleString("en-US") ?? "-")}</div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
