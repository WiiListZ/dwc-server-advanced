import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

export type Tone = "neutral" | "success" | "warning" | "danger" | "info"

const DOTS: Record<Tone, string> = {
  neutral: "bg-muted-foreground/50",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  info: "bg-chart-1",
}

/** A state with its name: the text says what it is, the dot makes it quick to scan. */
export function StatusBadge({ tone = "neutral", className, children, ...props }: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-sm whitespace-nowrap", className)} {...props}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOTS[tone])} aria-hidden />
      {children}
    </span>
  )
}

export function remainingTone(label: string): Tone {
  switch (label) {
    case "Revoked":
    case "Expired":
      return "neutral"
    case "Logged":
      return "warning"
    default:
      return "danger"
  }
}

export function logLevelTone(level?: string): Tone {
  switch (level) {
    case "success":
      return "success"
    case "warn":
      return "warning"
    case "danger":
    case "error":
      return "danger"
    default:
      return "info"
  }
}
