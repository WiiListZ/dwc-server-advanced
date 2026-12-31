import { Lock, X } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { CopyButton } from "@/components/copy-button"
import { FormSection } from "@/components/form-section"
import { PlayerIdInput, playerIdProblem } from "@/components/player-id-input"
import { StatusBadge } from "@/components/status-badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { errorMessage, post, type OpenHostMode, type OpenHostProfile } from "@/lib/api"

const displayFor = (pid: number) => `PID ${pid}`

function normalizeDisplays(pids: number[], display?: string[]) {
  return pids.map((pid, i) => (display?.[i] || "").trim() || displayFor(pid))
}

const isFriendCodeLike = (s: string) => /-/.test(s) || /^\d{12}$/.test(s.replace(/\s+/g, ""))

/** Open Host of one game profile: who can join, and the list that goes with it. */
export function OpenHostProfileForm({ profile, modes, console }: { profile: OpenHostProfile; modes: OpenHostMode[]; /** Which console the profile is on. */ console: string }) {
  const locked = profile.right_locked
  const [mode, setMode] = useState(profile.mode)
  const [entries, setEntries] = useState(() => profile.list ?? [])
  const [displays, setDisplays] = useState(() => normalizeDisplays(profile.list ?? [], profile.list_display))
  const [input, setInput] = useState("")
  const [problem, setProblem] = useState("")
  const [busy, setBusy] = useState(false)
  const name = profile.name || displayFor(profile.pid)

  async function save(next: { mode: string; list: number[]; display: string[]; identifiers?: string[] }): Promise<boolean> {
    if (locked || busy) return false
    const previous = { mode, entries, displays }
    setMode(next.mode)
    setEntries(next.list)
    setDisplays(next.display)
    setBusy(true)
    try {
      const response = await post<{ mode: string; list: number[]; list_display: string[] }>("/api/panel/my/open-host", {
        pid: profile.pid,
        mode: next.mode,
        list: next.list,
        list_display: next.display,
        list_identifiers: next.identifiers ?? [],
      })
      const list = Array.isArray(response.list) ? response.list : []
      setMode(response.mode)
      setEntries(list)
      setDisplays(normalizeDisplays(list, response.list_display))
      const label = modes.find((m) => m.value === response.mode)?.label
      toast.success(next.mode === previous.mode ? `List saved for ${name}` : `Open Host for ${name}: ${label}`)
      return true
    } catch (error) {
      setMode(previous.mode)
      setEntries(previous.entries)
      setDisplays(previous.displays)
      toast.error(errorMessage(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function add() {
    const raw = input.trim()
    if (busy || locked) return
    const found = playerIdProblem(raw)
    if (found) return setProblem(found)
    if (isFriendCodeLike(raw)) {
      if (await save({ mode, list: entries, display: displays, identifiers: [raw] })) setInput("")
      return
    }
    const pid = Number(raw)
    if (pid === profile.pid) return setProblem("This is your own profile.")
    if (entries.includes(pid)) return setProblem("This player is already on the list.")
    if (await save({ mode, list: [...entries, pid], display: [...displays, displayFor(pid)] })) setInput("")
  }

  function remove(index: number) {
    void save({ mode, list: entries.filter((_, i) => i !== index), display: displays.filter((_, i) => i !== index) })
  }

  const allowList = mode === "whitelist"
  const inputId = `open-host-add-${profile.pid}`

  return (
    <FormSection
      title={name}
      description={
        <>
          <span className="flex items-center gap-1 font-mono">
            {profile.fc ? (
              <>
                {profile.fc} <CopyButton value={profile.fc} label="Copy friend code" className="-my-1" />
              </>
            ) : (
              displayFor(profile.pid)
            )}
          </span>
          <span className="block">
            {console}
            {profile.primary && ", main profile"}
          </span>
          <StatusBadge tone={profile.online ? "success" : "neutral"}>{profile.online ? "Online" : "Offline"}</StatusBadge>
        </>
      }
    >
      <FieldGroup>
        {locked && (
          <Alert>
            <Lock />
            <AlertTitle>A moderator turned Open Host off for this profile</AlertTitle>
            <AlertDescription>Only friends you added can join you. Ask the staff of this server if you think this is a mistake.</AlertDescription>
          </Alert>
        )}
        <RadioGroup
          value={mode}
          disabled={busy || locked}
          aria-label={`Who can join ${name}`}
          onValueChange={(value) => void save({ mode: value, list: entries, display: displays })}
          className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          {modes.map((m) => {
            const id = `open-host-${profile.pid}-${m.value}`
            return (
              <div key={m.value} className="relative flex flex-col gap-2 rounded-md border border-input p-4 shadow-xs has-data-[state=checked]:border-ring">
                <div className="flex justify-between gap-2">
                  {/* The button covers the whole box, so all of it can be clicked. */}
                  <RadioGroupItem id={id} value={m.value} aria-describedby={`${id}-text`} className="order-1 after:absolute after:inset-0" />
                  <FieldLabel htmlFor={id}>{m.label}</FieldLabel>
                </div>
                <p id={`${id}-text`} className="text-sm text-pretty text-muted-foreground">
                  {m.description}
                </p>
              </div>
            )
          })}
        </RadioGroup>
        {mode !== "disabled" && (
          <Field data-invalid={!!problem}>
            <FieldLabel htmlFor={inputId}>{allowList ? "Players who can join you" : "Players you keep out"}</FieldLabel>
            <div className="flex gap-2">
              <PlayerIdInput
                id={inputId}
                value={input}
                disabled={busy || locked}
                aria-invalid={!!problem}
                onChange={(value) => {
                  setInput(value)
                  setProblem("")
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return
                  e.preventDefault()
                  void add()
                }}
              />
              <Button type="button" variant="outline" disabled={busy || locked} onClick={() => void add()}>
                Add
              </Button>
            </div>
            {problem && <FieldError>{problem}</FieldError>}
            {entries.length ? (
              <ul className="scrollbar-thin max-h-80 divide-y overflow-y-auto rounded-lg border text-sm">
                {entries.map((pid, i) => {
                  const label = displays[i] || displayFor(pid)
                  return (
                    <li key={pid} className="flex min-h-10 items-center justify-between gap-2 py-1 pr-2 pl-3">
                      <span className="font-mono">{label}</span>
                      {!locked && (
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${label}`} disabled={busy} onClick={() => remove(i)}>
                          <X />
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <FieldDescription>{allowList ? "Nobody yet, so only your friends can join." : "Nobody is kept out."}</FieldDescription>
            )}
          </Field>
        )}
      </FieldGroup>
    </FormSection>
  )
}
