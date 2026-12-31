import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { FormDialog } from "@/components/form-dialog"
import { FormSection, FormSections } from "@/components/form-section"
import { LoadError } from "@/components/load-error"
import { OpenHostSteps } from "@/components/open-host-steps"
import { PageHeading, SiteShell } from "@/components/site-header"
import { StatusBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  api,
  errorMessage,
  list,
  post,
  type Account,
  type ConsoleSummary,
  type OpenHostMode,
  type OpenHostProfile,
} from "@/lib/api"
import { fmtDate, relativeTime } from "@/lib/format"
import { PAGE_SIZES, loadDisplaySettings, saveDisplaySettings, useSession } from "@/lib/hooks"
import { isLinked } from "@/lib/open-host"
import { LOG_TYPES, RIGHT_GROUPS } from "@/lib/rights"
import { ConsoleLinkSteps } from "@/pages/settings-link"
import { OpenHostProfileForm } from "@/pages/settings-open-host"
import { PublicProfileForm } from "@/pages/settings-profile"

const TABS = [
  { id: "open-host", label: "Open Host" },
  { id: "consoles", label: "Consoles" },
  { id: "profile", label: "Profile" },
  { id: "preferences", label: "Preferences" },
]

function tabFromHash() {
  const hash = window.location.hash.replace(/^#/, "")
  return TABS.some((tab) => tab.id === hash) ? hash : TABS[0].id
}

function AccountRights({ account }: { account: Account }) {
  const owner = account.role === "owner"
  const rights = account.rights
  const groups = RIGHT_GROUPS.map((group) => ({
    title: group.title,
    items: group.items.filter((item) => owner || item.keys.some((key) => rights?.[key])).map((item) => item.label),
    logs: group.items.some((item) => item.logsToggle) && (owner || rights?.view_logs),
  })).filter((group) => group.items.length)
  const logs = owner ? LOG_TYPES.map((t) => t.label) : LOG_TYPES.filter((t) => rights?.log_types?.includes(t.key)).map((t) => t.label)

  if (!groups.length) return null
  return (
    <FormSection title="Your rights" description={owner ? "The owner always has every right." : "The owner of this server gave them to your account."}>
      <dl className="divide-y text-sm">
        {groups.map((group) => (
          <div key={group.title} className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-3 sm:gap-4">
            <dt className="font-medium">{group.title}</dt>
            <dd className="text-muted-foreground sm:col-span-2">
              <ul className="grid gap-1">
                {group.items.map((label) => (
                  <li key={label}>{label}</li>
                ))}
                {group.logs && <li className="text-xs">{logs.length ? `Log categories: ${logs.join(", ")}` : "No log categories picked, so the log is empty."}</li>}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </FormSection>
  )
}

function consoleMeta(c: ConsoleSummary) {
  return [c.type || "Wii", c.last_login ? `last online ${relativeTime(c.last_login)}` : "never online", `linked ${fmtDate(c.assigned_at || c.linked_at, "-")}`].join(" · ")
}

/** The nickname of a console, or its place in the list of the account. */
function consoleLabel(consoles: ConsoleSummary[], id: number, nickname?: string) {
  if (nickname) return nickname
  const index = consoles.findIndex((c) => c.id === id)
  return consoles.length === 1 || index < 0 ? "Your console" : `Console ${index + 1}`
}

/** One console with its game profiles. */
function ConsoleTable({ data, label, onChange, onUnlinked }: { data: ConsoleSummary; label: string; onChange: (c: ConsoleSummary[]) => void; onUnlinked: (a?: Account) => void }) {
  const { confirm } = useConfirm()
  const [name, setName] = useState(data.placeholder || "")
  const [renaming, setRenaming] = useState(false)
  const [savingName, setSavingName] = useState(false)
  const profiles = list(data.profiles)
  const primary = profiles.find((p) => p.primary)

  async function saveName() {
    setSavingName(true)
    try {
      const response = await api<{ consoles: ConsoleSummary[] }>("/api/panel/console/me", { method: "PATCH", body: { console_id: data.id, placeholder: name.trim() } })
      toast.success("Console nickname saved")
      onChange(list(response.consoles))
      setRenaming(false)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setSavingName(false)
    }
  }

  async function unlink() {
    const ok = await confirm({ title: `Unlink ${data.placeholder || "this console"}?`, description: "Its Open Host choice stays as it is, and you cannot change it until you link the console again. Bans stay too.", confirmLabel: "Unlink", destructive: true })
    if (!ok) return
    try {
      const response = await post<{ account?: Account }>("/api/panel/link/unlink", { console_id: data.id })
      toast.success("Console unlinked")
      onUnlinked(response.account)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function setPrimary(pid: string) {
    try {
      const response = await post<{ consoles: ConsoleSummary[] }>("/api/panel/console/primary", { pid: Number(pid) })
      toast.success("Primary profile updated")
      onChange(list(response.consoles))
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const chosen = primary ? String(primary.pid) : ""
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-x-3 font-medium">
            {label}
            {data.has_ban && <StatusBadge tone="danger">Banned</StatusBadge>}
          </h3>
          <p className="text-sm text-muted-foreground">{consoleMeta(data)}</p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            aria-label={`Rename ${label}`}
            onClick={() => {
              setName(data.placeholder || "")
              setRenaming(true)
            }}
          >
            Rename
          </Button>
          <Button size="sm" variant="outline" aria-label={`Unlink ${label}`} onClick={() => void unlink()}>
            Unlink
          </Button>
        </div>
      </div>
      <RadioGroup value={chosen} onValueChange={(v) => void setPrimary(v)} aria-label={`Main profile of ${label}`} className="block border-t">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-16 px-3">Main</TableHead>
              <TableHead className="px-3">Profile</TableHead>
              <TableHead className="px-3">Friend code</TableHead>
              <TableHead className="px-3 max-sm:hidden">PID</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {profiles.map((p) => (
              <TableRow key={p.pid}>
                <TableCell className="px-3">
                  <RadioGroupItem value={String(p.pid)} aria-label={p.name || `Profile ${p.pid}`} />
                </TableCell>
                <TableCell className="px-3 whitespace-normal">
                  <span className="block font-medium">{p.name || `Profile ${p.pid}`}</span>
                  {p.has_ban && <StatusBadge tone="danger">Banned</StatusBadge>}
                </TableCell>
                <TableCell className="px-3 font-mono">{p.fc || "-"}</TableCell>
                <TableCell className="px-3 font-mono text-muted-foreground max-sm:hidden">{p.pid}</TableCell>
              </TableRow>
            ))}
            {!profiles.length && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={4} className="h-28 px-3 text-center whitespace-normal text-muted-foreground">
                  No game profiles seen on this console yet. Go online once with a game and they show up here.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </RadioGroup>
      <FormDialog
        open={renaming}
        onClose={() => setRenaming(false)}
        title="Rename console"
        description="The nickname helps you tell your consoles apart. Only you see it."
        submitLabel="Save"
        busy={savingName}
        onSubmit={() => void saveName()}
      >
        <Field>
          <FieldLabel htmlFor={`console-name-${data.id}`}>Console nickname</FieldLabel>
          <Input id={`console-name-${data.id}`} maxLength={80} placeholder="Living room Wii" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
        </Field>
      </FormDialog>
    </div>
  )
}

export function SettingsPage() {
  const { session, setSession, reload } = useSession()
  const [consoles, setConsoles] = useState<ConsoleSummary[] | null>(null)
  const [openHost, setOpenHost] = useState<{ modes: OpenHostMode[]; profiles: OpenHostProfile[] } | null>(null)
  const [openHostError, setOpenHostError] = useState("")
  const [display, setDisplay] = useState(loadDisplaySettings)
  const account = session?.account
  const linked = isLinked(account)
  const [tab, setTab] = useState(tabFromHash)
  const [linking, setLinking] = useState(false)
  const { confirm } = useConfirm()

  useEffect(() => {
    const onHash = () => setTab(tabFromHash())
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])

  function openTab(id: string) {
    setTab(id)
    window.history.replaceState(null, "", `#${id}`)
  }

  useEffect(() => {
    if (session && !session.authenticated) window.location.replace(`/login?next=${encodeURIComponent("/settings" + window.location.hash)}`)
  }, [session])

  const loadConsoles = useCallback(async () => {
    try {
      const response = await api<{ linked: boolean; consoles: ConsoleSummary[] }>("/api/panel/console/me")
      setConsoles(response?.linked ? list(response.consoles) : [])
    } catch (error) {
      toast.error(errorMessage(error))
      setConsoles([])
    }
  }, [])

  const loadOpenHost = useCallback(async () => {
    setOpenHostError("")
    try {
      const response = await api<{ modes: OpenHostMode[]; profiles: OpenHostProfile[] }>("/api/panel/my/open-host")
      setOpenHost({ modes: list(response.modes), profiles: list(response.profiles) })
    } catch (error) {
      setOpenHostError(errorMessage(error))
    }
  }, [])

  useEffect(() => {
    if (!session?.authenticated) return
    void loadConsoles()
    if (linked) void loadOpenHost()
    else setOpenHost(null)
  }, [session?.authenticated, linked, loadConsoles, loadOpenHost])

  async function unlinkAll() {
    const ok = await confirm({ title: "Unlink all consoles?", description: "Their Open Host choices stay as they are, and you cannot change them until you link the consoles again. Bans stay too.", confirmLabel: "Unlink all", destructive: true })
    if (!ok) return
    try {
      const response = await post<{ account?: Account }>("/api/panel/link/unlink")
      toast.success("Consoles unlinked")
      accountChanged(response.account)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  function accountChanged(next?: Account) {
    setLinking(false)
    if (next && session) setSession({ ...session, account: next })
    else void reload()
    void loadConsoles()
  }

  function updateDisplay(next: typeof display) {
    setDisplay(next)
    saveDisplaySettings(next)
    toast.success("Preferences saved")
  }

  if (!session?.authenticated || !account) {
    return (
      <SiteShell session={session} page={tab === "open-host" ? "open-host" : "settings"}>
        <div className="grid gap-6">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-60 w-full" />
        </div>
      </SiteShell>
    )
  }

  return (
    <SiteShell session={session} page={tab === "open-host" ? "open-host" : "settings"}>
      <Tabs value={tab} onValueChange={openTab} className="gap-8">
        <PageHeading title="Settings" description={`Signed in as ${account.username}.`} />
        <div className="overflow-x-auto border-b pb-1">
          <TabsList variant="line" className="h-9! gap-4" aria-label="Settings">
            {TABS.map((t) => (
              <TabsTrigger key={t.id} value={t.id} className="px-0">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="open-host">
          {!linked ? (
            <FormSection title="Link your console first" description="Open Host is ready for every player. It only needs to know which game profiles are yours.">
              <div className="grid justify-items-start gap-6">
                <OpenHostSteps session={session} />
                <Button onClick={() => openTab("consoles")}>Link a console</Button>
              </div>
            </FormSection>
          ) : openHostError ? (
            <LoadError title="Open Host settings could not be loaded" message={openHostError} onRetry={() => void loadOpenHost()} />
          ) : !openHost ? (
            <Skeleton className="h-60 w-full" />
          ) : (
            <div className="grid gap-8">
              <p className="max-w-prose text-sm text-muted-foreground">Choose who can join the matches you host with just your friend code. Changes apply right away, even while you are playing.</p>
              {openHost.profiles.length ? (
                <FormSections>
                  {openHost.profiles.map((p) => (
                    <OpenHostProfileForm key={p.pid} profile={p} modes={openHost.modes} console={consoleLabel(consoles ?? [], Number(p.console_id), p.console_name)} />
                  ))}
                </FormSections>
              ) : (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>No game profiles yet</EmptyTitle>
                    <EmptyDescription>Go online once with a game on your console. Its profile shows up here.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          )}
        </TabsContent>

        <TabsContent value="consoles">
          {!consoles ? (
            <Skeleton className="h-60 w-full" />
          ) : consoles.length || linked ? (
            <FormSection title="Your consoles" description="Every profile on a console shares its bans. The main profile is the one shown on your account and in rooms.">
              <div className="grid gap-4">
                {consoles.map((c) => (
                  <ConsoleTable key={c.id} data={c} label={consoleLabel(consoles, c.id, c.placeholder)} onChange={setConsoles} onUnlinked={accountChanged} />
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setLinking(true)}>Link another console</Button>
                  {(consoles.length > 1 || !consoles.length) && (
                    <Button variant="destructive" onClick={() => void unlinkAll()}>
                      Unlink all consoles
                    </Button>
                  )}
                </div>
              </div>
            </FormSection>
          ) : (
            <FormSection title="Link your console" description="You need it to use Open Host and to report players.">
              <ConsoleLinkSteps onLinked={accountChanged} />
            </FormSection>
          )}
        </TabsContent>

        <TabsContent value="profile">
          <FormSections>
            {session.features?.profiles && <PublicProfileForm onAvatarChange={(url) => setSession({ ...session, avatar_url: url })} />}
            <AccountRights account={account} />
          </FormSections>
        </TabsContent>

        <TabsContent value="preferences">
          <FormSection title="Lists" description="Saved in this browser, for the pages of rooms, players and bans.">
            <FieldGroup>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="auto-refresh">Live updates</FieldLabel>
                  <FieldDescription>Refresh rooms, players and bans every 10 seconds.</FieldDescription>
                </FieldContent>
                <Switch id="auto-refresh" checked={display.autoRefresh} onCheckedChange={(v) => updateDisplay({ ...display, autoRefresh: v })} />
              </Field>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="page-size">Rows per page</FieldLabel>
                  <FieldDescription>In the lists of players and bans.</FieldDescription>
                </FieldContent>
                <Select value={String(display.pageSize)} onValueChange={(v) => updateDisplay({ ...display, pageSize: Number(v) })}>
                  <SelectTrigger id="page-size" className="w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </FormSection>
        </TabsContent>
      </Tabs>
      <ResponsiveDialog open={linking} onOpenChange={setLinking}>
        <ResponsiveDialogContent className="sm:max-w-lg">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Link another console</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>Every game profile on it comes along.</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className="max-sm:px-4 max-sm:pb-6">
            <ConsoleLinkSteps onLinked={accountChanged} onCancel={() => setLinking(false)} />
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </SiteShell>
  )
}
