import { CircleAlert, SquareTerminal } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { FilterSelect } from "@/components/filters"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  TailView,
  TailViewContent,
  TailViewEmpty,
  TailViewFilter,
  TailViewJump,
  TailViewLine,
  TailViewLines,
  TailViewLineText,
  TailViewStatus,
  TailViewToolbar,
} from "@/components/ui/tail-view"
import { api, errorMessage, list } from "@/lib/api"
import { useInterval } from "@/lib/hooks"
import { cn } from "@/lib/utils"

type ConsoleLine = { seq: number; time: string; text: string }
type ConsoleResponse = { source: "server" | "backend"; lines: ConsoleLine[]; next: number; dropped: boolean }
type Level = "all" | "warn" | "error"

const MAX_LINES = 5000
const ANSI = /\x1b\[([0-9;]*)m/g

const COLORS: Record<string, string> = {
  "30": "text-muted-foreground",
  "31": "text-red-700 dark:text-red-400",
  "32": "text-green-700 dark:text-green-400",
  "33": "text-amber-700 dark:text-amber-400",
  "34": "text-blue-700 dark:text-blue-400",
  "35": "text-fuchsia-700 dark:text-fuchsia-400",
  "36": "text-cyan-700 dark:text-cyan-400",
  "37": "text-foreground",
  "90": "text-muted-foreground",
}
COLORS["91"] = COLORS["31"]
COLORS["92"] = COLORS["32"]
COLORS["93"] = COLORS["33"]
COLORS["94"] = COLORS["34"]
COLORS["95"] = COLORS["35"]
COLORS["96"] = COLORS["36"]
COLORS["97"] = COLORS["37"]

const stripAnsi = (text: string) => text.replace(ANSI, "")

/** Renders a line with its ANSI colours as spans. */
function AnsiLine({ text }: { text: string }) {
  const parts: { text: string; className: string }[] = []
  let color = ""
  let bold = false
  let last = 0
  for (const match of text.matchAll(ANSI)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), className: cn(color, bold && "font-semibold") })
    for (const code of (match[1] || "0").split(";")) {
      if (code === "0" || code === "") {
        color = ""
        bold = false
      } else if (code === "1") bold = true
      else if (code === "22") bold = false
      else if (code === "39") color = ""
      else if (COLORS[code]) color = COLORS[code]
    }
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last), className: cn(color, bold && "font-semibold") })
  return (
    <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
      {parts.map((part, i) => (
        <span key={i} className={part.className || undefined}>
          {part.text}
        </span>
      ))}
    </span>
  )
}

function levelOf(text: string): "error" | "warn" | "other" {
  const plain = stripAnsi(text)
  if (/^\S+ \S+ E\[/.test(plain) || /^(panic|fatal error)/i.test(plain)) return "error"
  if (/^\S+ \S+ W\[/.test(plain)) return "warn"
  return "other"
}

const getLineText = (line: ConsoleLine) => stripAnsi(line.text)

function matchesLevel(line: ConsoleLine, level: Level) {
  if (level === "all") return true
  const own = levelOf(line.text)
  return own === "error" || (level === "warn" && own === "warn")
}

/** The server console, as printed in the terminal, live. */
export function ServerConsole() {
  const [lines, setLines] = useState<ConsoleLine[]>([])
  const [next, setNext] = useState(0)
  const [source, setSource] = useState<ConsoleResponse["source"]>("server")
  const [error, setError] = useState("")
  const [level, setLevel] = useState<Level>("all")
  const [query, setQuery] = useState("")
  const [clearedAt, setClearedAt] = useState(0)
  const loading = useRef(false)

  const poll = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    try {
      const response = await api<ConsoleResponse>(`/api/panel/server-console?since=${next}`)
      setSource(response.source)
      setError("")
      const incoming = list(response.lines)
      // A lower sequence number, or another process answering, means that the
      // numbers started over.
      if (response.next < next || response.source !== source) {
        setLines(incoming.slice(-MAX_LINES))
        setClearedAt(0)
      } else if (incoming.length) setLines((current) => [...current, ...incoming].slice(-MAX_LINES))
      setNext(response.next)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      loading.current = false
    }
  }, [next, source])

  useEffect(() => {
    void poll()
    // Only the first load; later polls run on the interval.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useInterval(() => void poll(), 1500)

  const visible = useMemo(() => lines.filter((line) => line.seq > clearedAt && matchesLevel(line, level)), [lines, level, clearedAt])

  function download() {
    const needle = query.trim().toLowerCase()
    const text = visible.map(getLineText).filter((line) => line.toLowerCase().includes(needle)).join("\n") + "\n"
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `console-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="grid gap-3">
      {source === "backend" && (
        <Alert>
          <SquareTerminal />
          <AlertTitle>Showing the backend only</AlertTitle>
          <AlertDescription>The frontend process did not answer, so lines printed by it (game connections, restarts) are missing.</AlertDescription>
        </Alert>
      )}
      {error && lines.length > 0 && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>The console stopped updating</AlertTitle>
          <AlertDescription>{error}. Trying again on its own.</AlertDescription>
        </Alert>
      )}
      {/* The view starts over for another level, because its lines are counted from zero. */}
      <TailView key={level} lines={visible} firstLineNumber={level === "all" ? visible[0]?.seq : undefined} getLineText={getLineText} filter={query} onFilterChange={setQuery} className="h-[calc(100svh-15rem)] min-h-96 gap-3">
        <TailViewToolbar>
          <TailViewFilter className="max-sm:max-w-none sm:max-w-80" />
          <FilterSelect
            label="Show"
            value={level}
            onChange={setLevel}
            options={[
              { value: "all", label: "All lines" },
              { value: "warn", label: "Warnings and errors" },
              { value: "error", label: "Errors only" },
            ]}
            className="w-48"
          />
          <TailViewStatus className="ml-auto" />
          <Button variant="outline" onClick={() => setClearedAt(lines.at(-1)?.seq ?? 0)}>
            Clear
          </Button>
          <Button variant="outline" onClick={download}>
            Download
          </Button>
        </TailViewToolbar>
        <TailViewContent className="rounded-lg">
          <TailViewLines<ConsoleLine> wrap className="scrollbar-thin py-2">
            {(line) => <TailViewLine>{query ? <TailViewLineText>{getLineText(line)}</TailViewLineText> : <AnsiLine text={line.text} />}</TailViewLine>}
          </TailViewLines>
          <TailViewEmpty>{(filter) => (error ? error : filter || (lines.length && level !== "all") ? "No line matches." : "Waiting for output…")}</TailViewEmpty>
          <TailViewJump />
        </TailViewContent>
      </TailView>
      <p className="text-xs text-muted-foreground">The last {MAX_LINES.toLocaleString()} lines are kept here. Older ones are in the logs/ folder.</p>
    </div>
  )
}
