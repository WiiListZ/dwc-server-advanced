import { logLevelTone, StatusBadge } from "@/components/status-badge"
import { TimeAgo } from "@/components/time-ago"
import type { LogEntry } from "@/lib/api"
import { logTypeLabel } from "@/pages/panel/log-types"

export const eventTarget = (log: LogEntry) => (log.target_pid || log.target_fc ? { pid: log.target_pid, fc: log.target_fc, name: log.target_name } : null)
export const eventTargetLabel = (log: LogEntry) => log.target_name || (log.target_pid ? `PID ${log.target_pid}` : log.target_fc || "")

/** A few events, newest first: what kind, what happened, and when. */
export function EventList({ logs, withTarget, onOpen }: { logs: LogEntry[]; /** Name the player too. */ withTarget?: boolean; onOpen?: (log: LogEntry) => void }) {
  return (
    <ul className="divide-y">
      {logs.map((log) => {
        const text = withTarget && log.target_name ? `${log.target_name}: ${log.summary}` : log.summary
        return (
          <li key={log.id} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
            <div className="grid min-w-0 gap-0.5">
              {onOpen && eventTarget(log) ? (
                <button type="button" onClick={() => onOpen(log)} className="truncate rounded-sm text-left font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  {text}
                </button>
              ) : (
                <span className="truncate font-medium">{text}</span>
              )}
              <StatusBadge tone={logLevelTone(log.level)} className="text-xs text-muted-foreground">
                {logTypeLabel(log.type)}
              </StatusBadge>
            </div>
            <TimeAgo value={log.created} className="shrink-0 text-xs text-muted-foreground" />
          </li>
        )
      })}
    </ul>
  )
}
