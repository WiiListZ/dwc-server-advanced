import type { ColumnDef } from "@tanstack/react-table"
import { useCallback, useEffect, useMemo, useState } from "react"

import { DataTable } from "@/components/data-table"
import { FilterSelect } from "@/components/filters"
import { LoadError } from "@/components/load-error"
import { PageHeading, SiteShell } from "@/components/site-header"
import { api, errorMessage, list, type ErrorCodeEntry } from "@/lib/api"
import { useSession } from "@/lib/hooks"

function matchesCode(codeValue: string, query: string) {
  const code = String(codeValue || "").toLowerCase().replace(/[^a-z0-9]/g, "")
  if (code.includes(query)) return true
  if (!/^\d+$/.test(query)) return false
  const range = String(codeValue || "").match(/(\d+)\D+(\d+)/)
  if (!range) return false
  const n = Number(query)
  return n >= Number(range[1]) && n <= Number(range[2])
}

function matchesError(row: ErrorCodeEntry, raw: string) {
  const query = raw.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (!query) return true
  if (matchesCode(row.code, query)) return true
  return [row.title, row.description, row.action].some((v) => String(v || "").toLowerCase().includes(raw.toLowerCase()))
}

type Source = "server" | "game"
type Row = ErrorCodeEntry & { source: Source }

const SOURCES: Record<Source, string> = { server: "This server", game: "The game" }

const COLUMNS: ColumnDef<Row>[] = [
  { accessorKey: "code", header: "Code", cell: ({ row }) => <span className="font-mono font-medium whitespace-nowrap">{row.original.code}</span> },
  { accessorKey: "title", header: "Meaning", cell: ({ row }) => row.original.title || "Error" },
  {
    id: "action",
    header: "What to do",
    accessorFn: (r) => r.action || r.description,
    cell: ({ row }) => <span className="block max-w-prose text-muted-foreground">{row.original.action || row.original.description || "-"}</span>,
  },
  { id: "source", header: "Sent by", accessorFn: (r) => SOURCES[r.source], cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground">{SOURCES[row.original.source]}</span> },
]

/** The server lists a code once per reason; readers only need each answer once. */
function unique(rows: ErrorCodeEntry[], source: Source): Row[] {
  const seen = new Set<string>()
  return rows
    .filter((row) => {
      const key = [row.code, row.title, row.action || row.description].join("\n")
      return !seen.has(key) && !!seen.add(key)
    })
    .map((row) => ({ ...row, source }))
}

export function ErrorsPage() {
  const { session } = useSession()
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get("q") ?? "")
  const [source, setSource] = useState<Source | "all">("all")
  const [errors, setErrors] = useState<Row[] | null>(null)
  const [failure, setFailure] = useState("")

  const load = useCallback(() => {
    setFailure("")
    api<{ custom_errors: ErrorCodeEntry[]; default_errors: ErrorCodeEntry[] }>("/api/public/errors")
      .then((body) => setErrors([...unique(list(body?.custom_errors), "server"), ...unique(list(body?.default_errors), "game")]))
      .catch((error) => setFailure(errorMessage(error)))
  }, [])
  useEffect(load, [load])
  const rows = useMemo(() => (errors ?? []).filter((row) => source === "all" || row.source === source), [errors, source])

  return (
    <SiteShell session={session} page="errors">
      <div className="grid gap-6">
        <PageHeading title="Error codes" description="Enter the code your game shows to see what it means and what to try." />
        {failure ? (
          <LoadError title="The error codes could not be loaded" message={failure} onRetry={load} />
        ) : (
          <DataTable
            noun="code"
            columns={COLUMNS}
            data={rows}
            loading={!errors}
            pageSize={25}
            filterFn={matchesError}
            emptyTitle="No error codes"
            search={{ value: query, onChange: setQuery, placeholder: "A code like 20100, or a word" }}
            filters={
              <FilterSelect
                label="Sent by"
                value={source}
                onChange={setSource}
                options={[
                  { value: "all", label: "All codes" },
                  { value: "server", label: "From this server" },
                  { value: "game", label: "From the game" },
                ]}
              />
            }
            renderCard={(row) => (
              <div className="grid gap-1 text-sm">
                <span className="flex items-baseline gap-2 font-medium">
                  <span className="font-mono">{row.code}</span>
                  <span className="min-w-0">{row.title || "Error"}</span>
                </span>
                <span className="text-muted-foreground">{row.action || row.description}</span>
              </div>
            )}
          />
        )}
      </div>
    </SiteShell>
  )
}
