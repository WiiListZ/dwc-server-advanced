import { Check } from "lucide-react"

import type { Session } from "@/lib/api"
import { isLinked } from "@/lib/open-host"
import { cn } from "@/lib/utils"

const STEPS = [
  { title: "Create an account", text: "It takes a username and a password." },
  { title: "Link your console", text: "Enter your friend code. The game shows you a code at the next login." },
  { title: "Choose who can join", text: "Everyone, or only the players on your list." },
]

/** The way to Open Host, with the steps the visitor already took. */
export function OpenHostSteps({ session, className }: { session: Session | null; className?: string }) {
  const done = !session?.authenticated ? 0 : isLinked(session.account) ? 2 : 1
  return (
    <ol className={cn("grid gap-6", className)}>
      {STEPS.map((step, i) => (
        <li key={step.title} className="relative flex gap-x-3" aria-current={i === done ? "step" : undefined}>
          <span className={cn("absolute top-0 left-0 flex w-6 justify-center", i === STEPS.length - 1 ? "h-6" : "-bottom-6")} aria-hidden>
            <span className="w-px bg-border" />
          </span>
          <span className="relative flex size-6 flex-none items-center justify-center bg-background">
            {i < done ? (
              <Check className="size-5 text-primary" aria-label="Done" />
            ) : (
              <span className={cn("rounded-full ring-4 ring-background", i === done ? "size-2.5 bg-primary" : "size-3 border bg-background")} aria-hidden />
            )}
          </span>
          <div className="mt-0.5 text-sm">
            <p className="font-medium">{step.title}</p>
            <p className="mt-0.5 leading-6 text-muted-foreground">{step.text}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}
