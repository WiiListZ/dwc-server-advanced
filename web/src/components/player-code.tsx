import { CopyButton } from "@/components/copy-button"
import { cn } from "@/lib/utils"

/** The codes that identify a player, each ready to copy. */
export function PlayerCodes({ fc, pid, className }: { fc?: string; pid?: number; className?: string }) {
  const codes = [
    { label: "FC", name: "friend code", value: fc },
    { label: "PID", name: "profile ID", value: pid ? String(pid) : undefined },
  ].filter((code) => code.value)
  if (!codes.length) return null
  return (
    <dl className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-sm", className)}>
      {codes.map((code) => (
        <div key={code.label} className="flex items-center gap-1.5">
          <dt className="text-muted-foreground">{code.label}</dt>
          <dd className="flex items-center gap-0.5 font-mono">
            {code.value} <CopyButton value={code.value!} label={`Copy ${code.name}`} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The same codes for lists: plain text that only wraps between the codes. */
export function PlayerCodeText({ fc, pid, className }: { fc?: string; pid?: number; className?: string }) {
  if (!fc && !pid) return null
  return (
    <span className={cn("flex flex-wrap gap-x-3 font-mono text-xs text-muted-foreground *:whitespace-nowrap", className)}>
      {fc && <span>FC {fc}</span>}
      {!!pid && <span>PID {pid}</span>}
    </span>
  )
}
