import { CalendarClock, CircleAlert, ExternalLink, RotateCcw } from "lucide-react"
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { FilterSelect } from "@/components/filters"
import { FormDialog } from "@/components/form-dialog"
import { LoadError } from "@/components/load-error"
import { SettingsFields, type SettingsSection } from "@/components/settings-form"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, errorMessage, list } from "@/lib/api"
import { fmtDate, relativeTime } from "@/lib/format"
import type { EventType, ServerSettings } from "@/lib/server-settings"
import { usePanel } from "@/pages/panel/panel-context"
import { SaveBar } from "@/pages/panel/save-bar"
import { ServerConsole } from "@/pages/panel/sections/server-console"
import { ServerFiles } from "@/pages/panel/sections/server-files"

export type UpdateStatus = {
  current: string
  latest?: { tag: string; name: string; notes: string; url: string; published: string; asset?: string }
  available: boolean
  mode: "self" | "notify" | "disabled"
  mode_reason?: string
  last_checked?: string
  error?: string
  schedule?: { version: string; at: string; moderator: string }
  installing: boolean
  platform: string
}

// waitForRestart polls until the server answers with a different version.
export function waitForRestart(previous: string, onBack: (version: string) => void) {
  const started = Date.now()
  const tick = () => {
    api<UpdateStatus>("/api/panel/update")
      .then((s) => {
        if (s.current !== previous || Date.now() - started > 15_000) onBack(s.current)
        else window.setTimeout(tick, 1500)
      })
      .catch(() => {
        if (Date.now() - started < 180_000) window.setTimeout(tick, 1500)
      })
  }
  window.setTimeout(tick, 3000)
}

function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function presetTime(preset: string): Date {
  const d = new Date()
  if (preset === "1h") return new Date(d.getTime() + 3600_000)
  if (preset === "4h") return new Date(d.getTime() + 4 * 3600_000)
  d.setHours(4, 0, 0, 0)
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1)
  return d
}

const PRESETS = [
  { value: "1h", label: "In 1 hour" },
  { value: "4h", label: "In 4 hours" },
  { value: "night", label: "At 04:00" },
  { value: "custom", label: "Pick a date and time" },
]

function ScheduleDialog({ open, onClose, onScheduled, version }: { open: boolean; onClose: () => void; onScheduled: (s: UpdateStatus) => void; version: string }) {
  const [preset, setPreset] = useState("night")
  const [custom, setCustom] = useState(() => toLocalInput(presetTime("night")))
  const [busy, setBusy] = useState(false)
  const when = preset === "custom" ? new Date(custom) : presetTime(preset)

  async function submit() {
    if (Number.isNaN(when.getTime())) return void toast.error("Pick a valid date and time")
    setBusy(true)
    try {
      const status = await api<UpdateStatus>("/api/panel/update", { method: "POST", body: { when: when.toISOString() } })
      toast.success(`Update to ${version} scheduled`, { description: fmtDate(when.toISOString()) })
      onScheduled(status)
      onClose()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`Install ${version} later`}
      description="The server installs the update by itself at the chosen time and restarts for a few seconds."
      submitLabel="Schedule"
      busy={busy}
      onSubmit={() => void submit()}
      className="sm:max-w-md"
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="update-when">When</FieldLabel>
          <Select value={preset} onValueChange={setPreset}>
            <SelectTrigger id="update-when" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESETS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {preset === "custom" && (
          <Field>
            <FieldLabel htmlFor="update-at">Date and time</FieldLabel>
            <Input id="update-at" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} />
          </Field>
        )}
        <FieldDescription>Installs {Number.isNaN(when.getTime()) ? "…" : `${fmtDate(when.toISOString())} (${relativeTime(when.toISOString())})`}. Players online at that time are disconnected briefly.</FieldDescription>
      </FieldGroup>
    </FormDialog>
  )
}

/** The version in use, and what to do about a newer one. */
function VersionStatus() {
  const { confirm } = useConfirm()
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [scheduling, setScheduling] = useState(false)

  const load = useCallback(() => {
    api<UpdateStatus>("/api/panel/update")
      .then(setStatus)
      .catch((error) => toast.error(errorMessage(error)))
  }, [])
  useEffect(load, [load])

  async function check() {
    setChecking(true)
    try {
      const s = await api<UpdateStatus>("/api/panel/update?action=check", { method: "POST", body: {} })
      setStatus(s)
      toast.success(s.available ? `Version ${s.latest?.tag} is available` : "You are on the latest version")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setChecking(false)
    }
  }

  async function installNow() {
    if (!status?.latest) return
    const ok = await confirm({
      title: `Install ${status.latest.tag} now?`,
      description: "The server downloads the update and restarts. Players are disconnected for a few seconds.",
      confirmLabel: "Install and restart",
    })
    if (!ok) return
    try {
      await api("/api/panel/update", { method: "POST", body: { when: "now" } })
      setRestarting(true)
      waitForRestart(status.current, (version) => {
        toast.success(`Server restarted on ${version}`)
        window.location.reload()
      })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function cancelSchedule() {
    try {
      setStatus(await api<UpdateStatus>("/api/panel/update", { method: "DELETE" }))
      toast.success("Scheduled update cancelled")
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  if (!status) return <Skeleton className="h-12" />
  const facts = [
    status.available ? `${status.latest?.tag} is available` : status.latest ? "Up to date" : status.mode === "disabled" ? "Update checks are off" : status.error ? "" : "No release published yet",
    status.platform,
    status.last_checked && `checked ${relativeTime(status.last_checked)}`,
  ]

  return (
    <div className="grid gap-4">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>Version {status.current}</FieldTitle>
          <FieldDescription>{facts.filter(Boolean).join(" · ")}</FieldDescription>
        </FieldContent>
        <Button variant="outline" onClick={() => void check()} disabled={checking || status.mode === "disabled"}>
          {checking && <Spinner />} Check now
        </Button>
      </Field>
      {status.error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Last check failed</AlertTitle>
          <AlertDescription>{status.error}</AlertDescription>
        </Alert>
      )}
      {restarting && (
        <Alert>
          <Spinner />
          <AlertTitle>Installing and restarting…</AlertTitle>
          <AlertDescription>This page reloads when the server is back.</AlertDescription>
        </Alert>
      )}
      {status.schedule && (
        <Alert>
          <CalendarClock />
          <AlertTitle>
            {status.schedule.version} installs {fmtDate(status.schedule.at)}
          </AlertTitle>
          <AlertDescription>
            Scheduled by {status.schedule.moderator} · {relativeTime(status.schedule.at)}
          </AlertDescription>
          <AlertAction>
            <Button size="sm" variant="outline" onClick={() => void cancelSchedule()}>
              Cancel
            </Button>
          </AlertAction>
        </Alert>
      )}
      {status.latest && (
        <div className="overflow-hidden rounded-lg border text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
            <span className="font-medium">{status.latest.name || status.latest.tag}</span>
            <span className="text-muted-foreground">released {relativeTime(status.latest.published)}</span>
            <a href={status.latest.url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 underline underline-offset-4">
              Release page <ExternalLink className="size-3.5" />
            </a>
          </div>
          {status.latest.notes && (
            <div tabIndex={0} role="region" aria-label="Release notes" className="max-h-[28rem] overflow-y-auto border-t p-4">
              <Suspense fallback={<Skeleton className="h-40" />}>
                <Markdown text={status.latest.notes} compact />
              </Suspense>
            </div>
          )}
          {status.available && (
            <div className="flex flex-wrap items-center gap-2 border-t p-3">
              {status.mode === "self" ? (
                <>
                  <Button onClick={() => void installNow()} disabled={restarting || status.installing}>
                    Install now and restart
                  </Button>
                  <Button variant="outline" onClick={() => setScheduling(true)} disabled={restarting}>
                    Install later
                  </Button>
                </>
              ) : (
                <p className="text-muted-foreground">{status.mode_reason}</p>
              )}
            </div>
          )}
        </div>
      )}
      {status.latest && <ScheduleDialog open={scheduling} onClose={() => setScheduling(false)} onScheduled={setStatus} version={status.latest.tag} />}
    </div>
  )
}

const GROUPS: { id: SettingsSection; label: string; description: string }[] = [
  { id: "general", label: "General", description: "Server name, welcome message, and logging." },
  { id: "network", label: "Network", description: "Addresses and ports of the game services and the website." },
  { id: "https", label: "HTTPS", description: "Certificates and the Wii and DS SSL exploits." },
  { id: "database", label: "Database", description: "PostgreSQL connection." },
  { id: "clients", label: "Clients", description: "Which consoles and emulators may connect." },
  { id: "moderation", label: "Moderation", description: "What happens to lifted bans and how long history stays visible." },
  { id: "updates", label: "Updates", description: "The version in use and the checks for a new one." },
  { id: "events", label: "Events", description: "Event log and Discord webhooks." },
  { id: "advanced", label: "Advanced", description: "Internal addresses and the API secret." },
]

const Markdown = lazy(() => import("@/components/markdown"))
const ServerDocs = lazy(() => import("@/pages/panel/sections/server-docs").then((m) => ({ default: m.ServerDocs })))

function ServerSettingsView() {
  const { confirm } = useConfirm()
  const { hash, navigate } = usePanel()
  // Other pages link to one group of settings, like /panel/server#events.
  const group = GROUPS.find((g) => g.id === hash)?.id ?? "general"
  const [saved, setSaved] = useState<ServerSettings | null>(null)
  const [draft, setDraft] = useState<ServerSettings | null>(null)
  const [path, setPath] = useState("")
  const [eventTypes, setEventTypes] = useState<EventType[]>([])
  const [loadError, setLoadError] = useState("")
  const [busy, setBusy] = useState(false)
  const [needsRestart, setNeedsRestart] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [certGenerating, setCertGenerating] = useState(false)

  const loadSettings = useCallback(() => {
    api<{ settings: ServerSettings; path: string; event_types?: EventType[] }>("/api/panel/server-settings")
      .then((r) => {
        setLoadError("")
        setEventTypes(list(r.event_types))
        setSaved(r.settings)
        setDraft({ ...r.settings, password: "" })
        setPath(r.path)
      })
      .catch((error) => setLoadError(errorMessage(error)))
  }, [])
  useEffect(loadSettings, [loadSettings])

  const dirty = useMemo(() => !!saved && !!draft && JSON.stringify({ ...draft, password: "" }) !== JSON.stringify({ ...saved, password: "" }) || !!draft?.password, [saved, draft])

  async function save() {
    if (!draft) return
    setBusy(true)
    try {
      const r = await api<{ settings: ServerSettings; restartRequired: boolean }>("/api/panel/server-settings", { method: "PUT", body: draft })
      setSaved(r.settings)
      setDraft({ ...r.settings, password: "" })
      if (r.restartRequired) setNeedsRestart(true)
      toast.success("Settings saved", { description: r.restartRequired ? "Some changes apply after a restart." : "Changes are already active." })
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function restart() {
    const ok = await confirm({ title: "Restart the server?", description: "Players are disconnected for a few seconds.", confirmLabel: "Restart" })
    if (!ok) return
    try {
      const status = await api<UpdateStatus>("/api/panel/update")
      await api("/api/panel/server-restart", { method: "POST", body: {} })
      setRestarting(true)
      waitForRestart(`${status.current}#restart`, () => window.location.reload())
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function generateCertificates() {
    setCertGenerating(true)
    try {
      await api("/api/panel/https-certificates", { method: "POST", body: {} })
      setNeedsRestart(true)
      toast.success("HTTPS certificate files are ready", { description: "Restart the server to load newly created files." })
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setCertGenerating(false)
    }
  }

  if (loadError) return <LoadError title="The settings could not be loaded" message={loadError} onRetry={loadSettings} />
  if (!draft) return <Skeleton className="h-96" />

  const open = (next: string) => navigate("server", next === "general" ? "" : next)
  return (
    <div className="grid gap-6">
      <Tabs value={group} onValueChange={open} orientation="vertical" className="grid items-start gap-6 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
        <FilterSelect className="w-full lg:hidden" label="Group of settings" value={group} onChange={open} options={GROUPS.map((g) => ({ value: g.id, label: g.label }))} />
        <TabsList variant="line" className="sticky top-20 w-full items-stretch max-lg:hidden" aria-label="Groups of settings">
          {GROUPS.map((g) => (
            <TabsTrigger key={g.id} value={g.id} className="h-9 flex-none px-3">
              {g.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {GROUPS.map((g) => (
          <TabsContent key={g.id} value={g.id} className="grid min-w-0 max-w-3xl gap-6">
            {needsRestart && (
              <Alert>
                <RotateCcw />
                <AlertTitle>{restarting ? "Restarting…" : "Restart to apply the saved changes"}</AlertTitle>
                <AlertDescription>Network, HTTPS, database and logging changes are read when the server starts.</AlertDescription>
              </Alert>
            )}
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-semibold">{g.label}</h2>
                <p className="mt-1 text-muted-foreground">{g.description}</p>
              </div>
              <Button variant={needsRestart ? "default" : "outline"} onClick={() => void restart()} disabled={restarting}>
                {restarting && <Spinner />} Restart server
              </Button>
            </div>
            <FieldGroup>
              {g.id === "updates" && (
                <>
                  <VersionStatus />
                  <Separator />
                </>
              )}
              <SettingsFields section={g.id} value={draft} onChange={setDraft} eventTypes={eventTypes} />
              {g.id === "https" && (
                <>
                  <Separator />
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldTitle>Certificate files</FieldTitle>
                      <FieldDescription>
                        {!draft.enableHttps
                          ? "Enable HTTPS to generate certificates."
                          : dirty
                            ? "Save the settings before generating certificates."
                            : "Creates the ones that are missing. Existing certificates and keys stay. Restart the server afterwards."}
                      </FieldDescription>
                    </FieldContent>
                    <Button type="button" variant="outline" onClick={() => void generateCertificates()} disabled={certGenerating || busy || dirty || !draft.enableHttps}>
                      {certGenerating && <Spinner />} {certGenerating ? "Generating…" : "Generate"}
                    </Button>
                  </Field>
                </>
              )}
            </FieldGroup>
            <p className="text-xs text-muted-foreground">
              Saved to <code className="font-mono break-all">{path}</code>
            </p>
          </TabsContent>
        ))}
      </Tabs>
      <SaveBar dirty={dirty} what="the server settings" busy={busy} onSave={() => void save()} onReset={() => saved && setDraft({ ...saved, password: "" })} />
    </div>
  )
}

export function ServerSection() {
  const { view } = usePanel()
  // The settings stay once they were opened, so a look at the console does not lose unsaved changes.
  const [settingsOpened, setSettingsOpened] = useState(false)
  if (view === "settings" && !settingsOpened) setSettingsOpened(true)

  return (
    <>
      {(settingsOpened || view === "settings") && (
        <div className="grid" hidden={view !== "settings"}>
          <ServerSettingsView />
        </div>
      )}
      {view === "console" && <ServerConsole />}
      {view === "files" && <ServerFiles />}
      {view === "docs" && (
        <Suspense fallback={<Skeleton className="h-96" />}>
          <ServerDocs />
        </Suspense>
      )}
    </>
  )
}
