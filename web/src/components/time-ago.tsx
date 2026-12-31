import type { ComponentProps } from "react"

import { RelativeTimeCard } from "@/components/ui/relative-time-card"
import { relativeTime } from "@/lib/format"
import { cn } from "@/lib/utils"

/** How long ago something happened. Hovering or focusing it shows the exact time, here and in UTC. */
export function TimeAgo({ value, className, children, ...props }: Omit<ComponentProps<typeof RelativeTimeCard>, "date"> & { value?: string }) {
  if (!value || Number.isNaN(new Date(value).getTime())) return <span className={className}>-</span>
  return (
    <RelativeTimeCard date={value} updateInterval={15_000} openDelay={250} className={cn("rounded-sm text-[length:inherit] text-inherit hover:text-foreground", className)} {...props}>
      {children ?? <time dateTime={value}>{relativeTime(value)}</time>}
    </RelativeTimeCard>
  )
}
