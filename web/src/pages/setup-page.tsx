import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { LogoIcon } from "@/components/brand"
import { ModeToggle } from "@/components/mode-toggle"
import { SettingsFields } from "@/components/settings-form"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Stepper, StepperContent, StepperIndicator, StepperItem, StepperList, StepperSeparator, StepperTitle, StepperTrigger } from "@/components/ui/stepper"
import { useIsMobile } from "@/hooks/use-mobile"
import { errorMessage } from "@/lib/api"
import { PASSWORD_HINT, passwordProblem, USERNAME_HINT, usernameProblem } from "@/lib/credentials"
import type { ServerSettings } from "@/lib/server-settings"
import { cn } from "@/lib/utils"

const token = new URLSearchParams(window.location.search).get("token") ?? ""

async function setupApi<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "X-Setup-Token": token },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
  return data as T
}

type DbStatus = { ok: boolean; hasSchema?: boolean; hasOwner?: boolean; error?: string }
type DockerStatus = { available: boolean; reason?: string; version?: string }
type FolderStatus = { path: string; exists: boolean; writable: boolean; hasConfig: boolean; entries: number; error?: string }
type DockerDatabase = { databaseAddress: string; databaseName: string; username: string; password: string; composeFile: string; reused: boolean }
type SetupState = { version: string; defaults: ServerSettings; addresses: string[]; port: string; dataDir: string; dataDirFixed: boolean; docker: DockerStatus }

const STEPS = [
  { id: "welcome", label: "Welcome", title: "Set up your server", description: "Name your server. The setup then prepares the database and creates your account. You can change every setting later in the panel." },
  { id: "folder", label: "Folder", title: "Server folder", description: "Where the server keeps its settings, certificates, payload, and logs. The folder is created if it does not exist." },
  { id: "database", label: "Database", title: "PostgreSQL database", description: "Create the database with Docker, or connect to a PostgreSQL server you already have. An empty database is set up for you." },
  { id: "network", label: "Network", title: "Network", description: "Where the game services and the website listen." },
  { id: "rules", label: "Rules", title: "Clients, moderation, and updates", description: "Good defaults are already chosen. Change them if you need to." },
  { id: "owner", label: "Owner", title: "Owner account", description: "The owner has every right and manages the other accounts." },
  { id: "finish", label: "Finish", title: "Ready to start", description: "Check your choices. You can change them later in the panel, under Server." },
] as const

type StepId = (typeof STEPS)[number]["id"]

export function SetupPage() {
  const mobile = useIsMobile()
  const [step, setStep] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const [settings, setSettings] = useState<ServerSettings | null>(null)
  const [meta, setMeta] = useState<Omit<SetupState, "defaults"> | null>(null)
  const [folder, setFolder] = useState("")
  const [folderStatus, setFolderStatus] = useState<FolderStatus | null>(null)
  const [checkingFolder, setCheckingFolder] = useState(false)
  const [docker, setDocker] = useState<DockerStatus | null>(null)
  const [dockerBusy, setDockerBusy] = useState(false)
  const [dockerError, setDockerError] = useState("")
  const [dockerDb, setDockerDb] = useState<DockerDatabase | null>(null)
  const [loadError, setLoadError] = useState("")
  const [db, setDb] = useState<DbStatus | null>(null)
  const [testing, setTesting] = useState(false)
  const [owner, setOwner] = useState({ username: "", password: "", confirm: "" })
  const [finishing, setFinishing] = useState(false)
  const [finishError, setFinishError] = useState("")
  const [done, setDone] = useState<{ url: string; state: "starting" | "ready" | "slow" } | null>(null)

  useEffect(() => {
    if (!token) return
    setupApi<SetupState>("/api/setup/state")
      .then((state) => {
        setSettings({ ...state.defaults, password: "" })
        setMeta(state)
        setFolder(state.dataDir)
        setDocker(state.docker)
      })
      .catch((error) => setLoadError(errorMessage(error)))
  }, [])

  async function checkFolder() {
    setCheckingFolder(true)
    let status: FolderStatus
    try {
      status = await setupApi<FolderStatus>("/api/setup/folder", { path: folder, create: true })
    } catch (error) {
      status = { path: folder, exists: false, writable: false, hasConfig: false, entries: 0, error: errorMessage(error) }
    }
    setFolderStatus(status)
    setCheckingFolder(false)
    return status
  }

  async function refreshDocker() {
    setDockerError("")
    try {
      setDocker(await setupApi<DockerStatus>("/api/setup/docker"))
    } catch (error) {
      setDockerError(errorMessage(error))
    }
  }

  async function createDockerDatabase() {
    if (!settings) return
    setDockerBusy(true)
    setDockerError("")
    try {
      const created = await setupApi<DockerDatabase>("/api/setup/docker-database", { dataDir: folderStatus?.path ?? folder })
      setDockerDb(created)
      const next = { ...settings, databaseAddress: created.databaseAddress, databaseName: created.databaseName, username: created.username, password: created.password }
      setSettings(next)
      await testDatabase(next)
    } catch (error) {
      setDockerError(errorMessage(error))
    } finally {
      setDockerBusy(false)
    }
  }

  async function testDatabase(values = settings) {
    if (!values) return false
    setTesting(true)
    let status: DbStatus
    try {
      status = await setupApi<DbStatus>("/api/setup/test-database", {
        databaseAddress: values.databaseAddress,
        databaseName: values.databaseName,
        username: values.username,
        password: values.password,
      })
    } catch (error) {
      status = { ok: false, error: errorMessage(error) }
    }
    setDb(status)
    setTesting(false)
    return status.ok
  }

  async function finish() {
    if (!settings) return
    setFinishing(true)
    setFinishError("")
    try {
      const result = await setupApi<{ nasPort: string }>("/api/setup/complete", {
        settings,
        owner: { username: owner.username, password: owner.password },
        dataDir: folderStatus?.path ?? folder,
      })
      const port = result.nasPort === "80" ? "" : `:${result.nasPort}`
      const url = `${window.location.protocol}//${window.location.hostname}${port}/login`
      setDone({ url, state: "starting" })
      waitForServer(url, (state) => setDone({ url, state }))
    } catch (error) {
      setFinishError(errorMessage(error))
    } finally {
      setFinishing(false)
    }
  }

  if (!token) {
    return (
      <Shell>
        <Notice title="Open the link from the server console" description="This server has no settings yet. When it started, it printed a private link in its console. Open that link to set it up." />
      </Shell>
    )
  }

  if (done) {
    return (
      <Shell>
        {done.state === "ready" ? (
          <Notice title="Your server is ready" description="Sign in with the owner account to open the panel." link={done.url} />
        ) : done.state === "slow" ? (
          <Notice
            title="The website does not answer yet"
            description="Your settings are saved. Look for an error in the server console, such as a port that is already in use. Then open the sign-in page."
            link={done.url}
          />
        ) : (
          <Notice busy title="Starting the server…" description="Your settings are saved. The game services and the website are starting." />
        )}
      </Shell>
    )
  }

  if (loadError) {
    return (
      <Shell>
        <Notice title="The setup could not start" description={loadError} />
      </Shell>
    )
  }

  if (!settings || !meta) {
    return (
      <Shell>
        <div className="grid w-full max-w-4xl gap-8 md:grid-cols-[11rem_1fr]">
          <Skeleton className="h-10 md:h-96" />
          <Skeleton className="h-96" />
        </div>
      </Shell>
    )
  }

  const current: StepId = STEPS[step].id
  const ownerNeeded = !db?.hasOwner
  const ownerValid = !ownerNeeded || (!usernameProblem(owner.username) && !passwordProblem(owner.password) && owner.password === owner.confirm)
  const folderReady = isUsable(folderStatus)
  const checking = checkingFolder || testing || dockerBusy
  const canNext = !checking && (current === "folder" ? !!folder.trim() : current === "owner" ? ownerValid : true)

  // Next runs the check of a step that was not checked yet, and stays on
  // the step when there is something to read or to fix.
  async function goNext() {
    if (current === "folder" && !folderReady) {
      const status = await checkFolder()
      if (!isUsable(status) || status.hasConfig) return
    }
    if (current === "database" && !db?.ok && !(await testDatabase())) return
    goTo(step + 1)
  }

  function goTo(index: number) {
    setStep(index)
    window.scrollTo({ top: 0 })
    // The heading of the new step is read out, and Tab continues from there.
    window.requestAnimationFrame(() => heading.current?.focus())
  }

  const summary: { step: StepId; rows: [string, string][] }[] = [
    { step: "welcome", rows: [["Server name", settings.serverName], ["Public profiles", settings.profilesEnabled ? "On" : "Off"]] },
    { step: "folder", rows: [["Folder", folderStatus?.path ?? folder]] },
    { step: "database", rows: [["Database", `${settings.databaseName} on ${settings.databaseAddress}`], ["User", settings.username]] },
    {
      step: "network",
      rows: [
        ["Website", `${settings.nasAddress}:${settings.nasPort}`],
        ["HTTPS", settings.enableHttps ? `Port ${settings.nasPortHttps}` : "Off"],
        ["Game services", settings.gsAddress],
      ],
    },
    {
      step: "rules",
      rows: [
        ["Lifted bans", settings.keepRevokedBans ? "Kept as revoked" : "Deleted"],
        ["Ban history", `${settings.banHistoryDays} days`],
        ["Updates", settings.updatesEnabled ? "Checked automatically" : "Off"],
      ],
    },
    { step: "owner", rows: [["Owner", ownerNeeded ? owner.username : "Existing account"]] },
  ]

  return (
    <Shell>
      <Stepper
        value={current}
        onValueChange={(value) => goTo(STEPS.findIndex((s) => s.id === value))}
        orientation={mobile ? "horizontal" : "vertical"}
        activationMode="manual"
        className="w-full max-w-4xl gap-6 md:gap-12"
      >
        <StepperList aria-label="Setup steps" className="shrink-0 md:sticky md:top-8 md:w-44 md:self-start">
          {STEPS.map((s, i) => (
            <StepperItem key={s.id} value={s.id} disabled={i > step || finishing} className="md:w-full md:items-start">
              <StepperTrigger aria-label={mobile ? s.label : undefined} className="gap-3 disabled:opacity-100">
                <StepperIndicator />
                <StepperTitle className={cn("max-md:hidden", i > step && "text-muted-foreground")}>{s.label}</StepperTitle>
              </StepperTrigger>
              <StepperSeparator className="max-md:mx-1 md:my-1 md:ml-3.5 md:h-4" />
            </StepperItem>
          ))}
        </StepperList>

        {/* Enter goes on to the next step, like the button does. */}
        <form
          className="grid min-w-0 flex-1 content-start gap-6"
          onSubmit={(event) => {
            event.preventDefault()
            if (current === "finish") void finish()
            else if (canNext) void goNext()
          }}
        >
          <div>
            <p className="mb-1 text-sm text-muted-foreground md:hidden">
              Step {step + 1} of {STEPS.length}
            </p>
            <h1 ref={heading} tabIndex={-1} className="text-lg font-semibold text-balance outline-none">
              {STEPS[step].title}
            </h1>
            <p className="mt-1 max-w-prose text-sm leading-6 text-pretty text-muted-foreground">{STEPS[step].description}</p>
          </div>
          <div>
              <StepperContent value="welcome">
                <FieldGroup>
                  <SettingsFields section="general" value={settings} onChange={setSettings} setup />
                </FieldGroup>
              </StepperContent>

              <StepperContent value="folder">
                <FieldGroup>
                  <Field data-invalid={!!folderStatus && !folderReady}>
                    <FieldLabel htmlFor="data-dir">Folder</FieldLabel>
                    <div className="flex gap-2 max-sm:flex-col">
                      <Input
                        id="data-dir"
                        className="font-mono"
                        value={folder}
                        disabled={meta.dataDirFixed}
                        aria-invalid={!!folderStatus && !folderReady}
                        onChange={(e) => (setFolder(e.target.value), setFolderStatus(null))}
                        placeholder={meta.dataDir}
                      />
                      <Button type="button" variant="outline" onClick={() => void checkFolder()} disabled={checkingFolder || !folder.trim()}>
                        {checkingFolder && <Spinner />} Check folder
                      </Button>
                    </div>
                    <FieldDescription>
                      {meta.dataDirFixed
                        ? "Chosen with --dir or DWC_HOME when the server was started, so it cannot be changed here."
                        : "A full path, or a path that starts from the folder the server was started in. If you pick another folder, the server writes dwc-home.txt next to the program to find it again."}
                    </FieldDescription>
                  </Field>
                  {folderStatus && (
                    <Result ok={folderReady} title={folderReady ? "The folder can be used" : "The folder cannot be used"}>
                      {folderStatus.error ?? (
                        <>
                          <span className="font-mono break-all">{folderStatus.path}</span>
                          {folderStatus.entries > 0 && ` has ${folderStatus.entries} ${folderStatus.entries === 1 ? "item" : "items"} in it already.`}
                        </>
                      )}
                    </Result>
                  )}
                  {folderStatus?.hasConfig && (
                    <Alert>
                      <TriangleAlert />
                      <AlertTitle>This folder already has a config.yml</AlertTitle>
                      <AlertDescription>The setup replaces it with the settings you choose here.</AlertDescription>
                    </Alert>
                  )}
                </FieldGroup>
              </StepperContent>

              <StepperContent value="database">
                <FieldGroup>
                  <Field orientation="horizontal" className="max-sm:flex-col max-sm:items-start">
                    <FieldContent>
                      <FieldTitle>Create it with Docker</FieldTitle>
                      <FieldDescription>
                        {docker?.available
                          ? "Starts PostgreSQL on this machine with a generated password and fills in the fields below. The first start downloads PostgreSQL and can take a few minutes."
                          : (docker?.reason ?? "Checking Docker…")}
                      </FieldDescription>
                    </FieldContent>
                    {docker?.available ? (
                      <Button type="button" variant="outline" onClick={() => void createDockerDatabase()} disabled={dockerBusy}>
                        {dockerBusy && <Spinner />} {dockerBusy ? "Starting PostgreSQL…" : dockerDb ? "Start it again" : "Create database"}
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" onClick={() => void refreshDocker()}>
                        Check again
                      </Button>
                    )}
                  </Field>
                  {dockerError ? (
                    <Result ok={false} title="Docker could not do it">
                      <span className="whitespace-pre-line">{dockerError}</span>
                    </Result>
                  ) : (
                    dockerDb && (
                      <Result ok title={dockerDb.reused ? "The Docker database that was already here is running" : "The Docker database is running"}>
                        <span className="font-mono break-all">{dockerDb.composeFile}</span>
                      </Result>
                    )
                  )}
                  <Separator />
                  <SettingsFields section="database" value={settings} onChange={(s) => (setSettings(s), setDb(null))} setup />
                  <Button type="button" variant="outline" className="w-fit" onClick={() => void testDatabase()} disabled={testing || dockerBusy}>
                    {testing && <Spinner />} Test connection
                  </Button>
                  {db && (
                    <Result ok={db.ok} title={db.ok ? "Connected" : "The connection failed"}>
                      {db.ok ? (db.hasSchema ? (db.hasOwner ? "It already has server data and an owner account. Both are kept." : "It already has server tables. They are kept.") : "It is empty. The tables are created when the server starts.") : db.error}
                    </Result>
                  )}
                </FieldGroup>
              </StepperContent>

              <StepperContent value="network">
                <FieldGroup>
                  <Alert>
                    <Info />
                    <AlertTitle>Addresses of this machine: {meta.addresses.join(", ") || "unknown"}</AlertTitle>
                    <AlertDescription>Consoles find the server when Nintendo&apos;s host names point to one of them. The steps are in docs/HOSTNAMES.md.</AlertDescription>
                  </Alert>
                  <SettingsFields section="network" value={settings} onChange={setSettings} setup />
                  <Separator />
                  <SettingsFields section="https" value={settings} onChange={setSettings} setup />
                </FieldGroup>
              </StepperContent>

              <StepperContent value="rules">
                <FieldGroup>
                  <Alert>
                    <Info />
                    <AlertTitle>Open Host is included</AlertTitle>
                    <AlertDescription>
                      Every player can let others join their matches with just a friend code. They choose who from their account settings, and you can take it away from a single player in the panel.
                    </AlertDescription>
                  </Alert>
                  <SettingsFields section="clients" value={settings} onChange={setSettings} setup />
                  <Separator />
                  <SettingsFields section="moderation" value={settings} onChange={setSettings} setup />
                  <Separator />
                  <SettingsFields section="updates" value={settings} onChange={setSettings} setup />
                </FieldGroup>
              </StepperContent>

              <StepperContent value="owner">
                {ownerNeeded ? (
                  <FieldGroup>
                    <Field data-invalid={!!owner.username && !!usernameProblem(owner.username)}>
                      <FieldLabel htmlFor="owner-user">Username</FieldLabel>
                      <Input
                        id="owner-user"
                        autoComplete="username"
                        aria-invalid={!!owner.username && !!usernameProblem(owner.username)}
                        value={owner.username}
                        onChange={(e) => setOwner({ ...owner, username: e.target.value })}
                      />
                      {owner.username && usernameProblem(owner.username) ? <FieldError>{usernameProblem(owner.username)}</FieldError> : <FieldDescription>{USERNAME_HINT}</FieldDescription>}
                    </Field>
                    <div className="grid gap-5 sm:grid-cols-2">
                      <Field data-invalid={!!owner.password && !!passwordProblem(owner.password)}>
                        <FieldLabel htmlFor="owner-pass">Password</FieldLabel>
                        <Input
                          id="owner-pass"
                          type="password"
                          autoComplete="new-password"
                          aria-invalid={!!owner.password && !!passwordProblem(owner.password)}
                          value={owner.password}
                          onChange={(e) => setOwner({ ...owner, password: e.target.value })}
                        />
                        {owner.password && passwordProblem(owner.password) ? <FieldError>{passwordProblem(owner.password)}</FieldError> : <FieldDescription>{PASSWORD_HINT}</FieldDescription>}
                      </Field>
                      <Field data-invalid={!!owner.confirm && owner.confirm !== owner.password}>
                        <FieldLabel htmlFor="owner-confirm">Repeat password</FieldLabel>
                        <Input
                          id="owner-confirm"
                          type="password"
                          autoComplete="new-password"
                          aria-invalid={!!owner.confirm && owner.confirm !== owner.password}
                          value={owner.confirm}
                          onChange={(e) => setOwner({ ...owner, confirm: e.target.value })}
                        />
                        {owner.confirm && owner.confirm !== owner.password && <FieldError>The passwords are different.</FieldError>}
                      </Field>
                    </div>
                  </FieldGroup>
                ) : (
                  <Alert>
                    <Info />
                    <AlertTitle>This database already has an owner</AlertTitle>
                    <AlertDescription>Sign in with that account when the server is ready.</AlertDescription>
                  </Alert>
                )}
              </StepperContent>

              <StepperContent value="finish" className="grid gap-4">
                <div className="divide-y rounded-lg border text-sm">
                  {summary.map((group) => {
                    const index = STEPS.findIndex((s) => s.id === group.step)
                    return (
                      <div key={group.step} className="flex items-start justify-between gap-4 p-3">
                        <dl className="grid min-w-0 gap-x-4 gap-y-1.5 sm:grid-cols-[9rem_1fr]">
                          {group.rows.map(([label, value]) => (
                            <div key={label} className="contents">
                              <dt className="text-muted-foreground">{label}</dt>
                              <dd className="break-all max-sm:mb-1.5">{value || "Not set"}</dd>
                            </div>
                          ))}
                        </dl>
                        <Button type="button" size="sm" variant="outline" aria-label={`Change ${STEPS[index].label.toLowerCase()}`} disabled={finishing} onClick={() => goTo(index)}>
                          Change
                        </Button>
                      </div>
                    )
                  })}
                </div>
                {finishError && (
                  <Result ok={false} title="The setup could not finish">
                    {finishError}
                  </Result>
                )}
              </StepperContent>
          </div>
          <Separator />
          <div className="flex items-center justify-end gap-2">
            {step > 0 && (
              <Button type="button" variant="outline" disabled={finishing} onClick={() => goTo(step - 1)}>
                Back
              </Button>
            )}
            {current === "finish" ? (
              <Button type="submit" disabled={finishing}>
                {finishing && <Spinner />} Save and start
              </Button>
            ) : (
              <Button type="submit" disabled={!canNext}>
                {checking && <Spinner />} Next
              </Button>
            )}
          </div>
        </form>
      </Stepper>
    </Shell>
  )
}

/** The outcome of a check, with what the server said about it. */
function Result({ ok, title, children }: { ok: boolean; title: string; children?: React.ReactNode }) {
  return (
    <Alert variant={ok ? "default" : "destructive"}>
      {ok ? <CircleCheck /> : <CircleX />}
      <AlertTitle>{title}</AlertTitle>
      {children && <AlertDescription>{children}</AlertDescription>}
    </Alert>
  )
}

/** A page with one message, for before and after the steps. */
function Notice({ busy, title, description, link }: { busy?: boolean; title: string; description: string; link?: string }) {
  return (
    <Card className="my-auto w-full max-w-md shadow-2xs [--card-spacing:--spacing(6)]" role="status">
      <CardHeader className="mt-4 gap-4 text-center">
        <LogoIcon className="mx-auto size-12" />
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold text-balance">{title}</h1>
          <p className="text-sm text-pretty text-muted-foreground">{description}</p>
        </div>
      </CardHeader>
      <CardContent className="mb-2">
        {busy && <Spinner className="mx-auto size-6" />}
        {link && (
          <Button asChild className="w-full">
            <a href={link}>Go to sign in</a>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="flex h-14 items-center gap-3 border-b px-4 sm:px-6">
        <LogoIcon />
        <span className="font-semibold">DWC Server Advanced</span>
        <div className="ml-auto">
          <ModeToggle />
        </div>
      </header>
      <main className="flex flex-1 justify-center px-4 py-8 sm:px-6 md:py-10">{children}</main>
    </div>
  )
}

const isUsable = (status: FolderStatus | null) => !!status?.writable && status.path !== "" && !status.error

// waitForServer polls the new website until it answers, for up to two minutes.
function waitForServer(url: string, onChange: (state: "ready" | "slow") => void) {
  const started = Date.now()
  const tick = () => {
    fetch(url, { mode: "no-cors", cache: "no-store" })
      .then(() => onChange("ready"))
      .catch(() => {
        // It keeps polling after the notice: the server may still come up.
        if (Date.now() - started > 120_000) onChange("slow")
        window.setTimeout(tick, 1500)
      })
  }
  window.setTimeout(tick, 2500)
}
