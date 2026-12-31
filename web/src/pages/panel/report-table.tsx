import { TimeAgo } from "@/components/time-ago"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ReportDetail } from "@/lib/api"
import { cn } from "@/lib/utils"

const HEAD = "h-9 px-3 text-xs text-muted-foreground"

/** The reports about one player: what was said, by whom, and where. */
export function ReportTable({ reports, gameTitle }: { reports: ReportDetail[]; gameTitle: (name?: string) => string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={HEAD}>Reason</TableHead>
          <TableHead className={cn(HEAD, "max-md:hidden")}>Reported by</TableHead>
          <TableHead className={cn(HEAD, "max-md:hidden")}>Where</TableHead>
          <TableHead className={HEAD}>When</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {reports.map((report) => {
          const reporter = `${report.reporter_name || report.reporter_fc || `PID ${report.reporter_pid}`}${report.reporter_type === "moderator" ? " (moderator)" : ""}`
          return (
            <TableRow key={report.id} className="align-top">
              <TableCell className="px-3 py-2 align-top whitespace-normal">
                <p className="text-pretty">{report.reason}</p>
                <p className="mt-0.5 text-xs text-muted-foreground md:hidden">{reporter}</p>
              </TableCell>
              <TableCell className="px-3 py-2 align-top text-muted-foreground max-md:hidden">{reporter}</TableCell>
              <TableCell className="px-3 py-2 align-top text-muted-foreground max-md:hidden">
                {gameTitle(report.game)}
                {report.room_id && <span className="block font-mono text-xs">{report.room_id}</span>}
              </TableCell>
              <TableCell className="px-3 py-2 align-top text-muted-foreground">
                <TimeAgo value={report.created} />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
