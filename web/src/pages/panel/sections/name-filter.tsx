import { X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { FormSection, FormSections } from "@/components/form-section"
import { GameName } from "@/components/game-name"
import { LoadError } from "@/components/load-error"
import { StatusBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, errorMessage, list, post, type NameFilter, type NameFilterPreview, type NameFilterWord } from "@/lib/api"
import { usePanel } from "@/pages/panel/panel-context"
import { SaveBar } from "@/pages/panel/save-bar"

const DURATIONS = [
  { value: "3m", label: "3 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "1d", label: "1 day" },
  { value: "3d", label: "3 days" },
  { value: "1w", label: "1 week" },
  { value: "4w", label: "4 weeks" },
  { value: "6mo", label: "6 months" },
  { value: "permanent", label: "Permanent" },
]

const durationLabel = (value: string) => DURATIONS.find((d) => d.value === value)?.label ?? value

const normalized = (filter: NameFilter): NameFilter => ({
  enabled: filter.enabled,
  words: list(filter.words),
  allowed_names: list(filter.allowed_names),
  duration: filter.duration,
  reason: filter.reason,
})

const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Splits what was typed or pasted: one entry per line or comma. */
const splitEntries = (text: string) =>
  text
    .split(/[\n,;]+/)
    .map((entry) => entry.trim().replace(/\s+/g, " "))
    .filter(Boolean)

function AddField({ id, label, placeholder, onAdd }: { id: string; label: string; placeholder: string; onAdd: (entries: string[]) => string | undefined }) {
  const [value, setValue] = useState("")
  const [problem, setProblem] = useState<string>()

  function add() {
    const entries = splitEntries(value)
    if (!entries.length) return
    const found = onAdd(entries)
    setProblem(found)
    if (!found) setValue("")
  }

  return (
    <Field data-invalid={!!problem}>
      <FieldLabel htmlFor={id} className="sr-only">
        {label}
      </FieldLabel>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!problem}
          onChange={(e) => {
            setValue(e.target.value)
            setProblem(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            e.preventDefault()
            add()
          }}
        />
        <Button type="button" variant="outline" onClick={add}>
          Add
        </Button>
      </div>
      {problem && <FieldError>{problem}</FieldError>}
    </Field>
  )
}

function WordTable({ words, readOnly, onChange }: { words: NameFilterWord[]; readOnly: boolean; onChange: (words: NameFilterWord[]) => void }) {
  return (
    <div className="scrollbar-thin max-h-96 overflow-y-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-3">Word</TableHead>
            <TableHead className="w-40 px-3">Found</TableHead>
            {!readOnly && (
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {!words.length && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={3} className="h-28 text-center whitespace-normal text-muted-foreground">
                No words yet. Until there is one, no name is banned.
              </TableCell>
            </TableRow>
          )}
          {words.map((entry, i) => (
            <TableRow key={entry.word}>
              <TableCell className="px-3 font-medium break-all whitespace-normal">{entry.word}</TableCell>
              <TableCell className="px-3 py-1.5">
                {readOnly ? (
                  entry.whole_word ? "Whole word" : "Anywhere"
                ) : (
                  <Select value={entry.whole_word ? "whole" : "anywhere"} onValueChange={(value) => onChange(words.map((w, j) => (j === i ? { ...w, whole_word: value === "whole" } : w)))}>
                    <SelectTrigger size="sm" className="w-full" aria-label={`Where to look for ${entry.word}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="anywhere">Anywhere</SelectItem>
                      <SelectItem value="whole">Whole word</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </TableCell>
              {!readOnly && (
                <TableCell className="py-1.5 text-right">
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${entry.word}`} onClick={() => onChange(words.filter((_, j) => j !== i))}>
                    <X />
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/** Answers whether a name would be banned, and who online has such a name. */
function Preview({ filter }: { filter: NameFilter }) {
  const { openPlayer } = usePanel()
  const [name, setName] = useState("")
  const [preview, setPreview] = useState<NameFilterPreview | null>(null)
  const [problem, setProblem] = useState("")

  // The server answers, so the preview always agrees with the real filter.
  useEffect(() => {
    let cancelled = false
    const id = window.setTimeout(() => {
      post<NameFilterPreview>("/api/panel/name-filter", { ...filter, name })
        .then((response) => {
          if (cancelled) return
          setPreview({ word: response.word, online: list(response.online) })
          setProblem("")
        })
        .catch((error) => !cancelled && setProblem(errorMessage(error)))
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(id)
    }
  }, [filter, name])

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="name-filter-try">Mii name</FieldLabel>
        <Input id="name-filter-try" value={name} maxLength={32} placeholder="Type a name" autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} />
        <div aria-live="polite" className="text-sm">
          {problem ? (
            <span className="text-destructive first-letter:uppercase">{problem}</span>
          ) : !name.trim() ? (
            <span className="text-muted-foreground">Capital letters, accents, digits used as letters, and spaces between letters do not hide a word.</span>
          ) : preview?.word ? (
            <StatusBadge tone="danger" className="whitespace-normal">
              <span>
                Banned, because it contains <strong className="font-semibold">{preview.word}</strong>.
              </span>
            </StatusBadge>
          ) : (
            <StatusBadge tone="success">Accepted.</StatusBadge>
          )}
        </div>
      </Field>
      <Field>
        <FieldTitle>Online players it matches</FieldTitle>
        {!preview ? (
          <Skeleton className="h-10" />
        ) : preview.online.length ? (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-3">Player</TableHead>
                  <TableHead className="px-3">Word</TableHead>
                  <TableHead className="px-3 max-sm:hidden">Game</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.online.map((match) => (
                  <TableRow key={match.pid}>
                    <TableCell className="px-3 whitespace-normal">
                      <button type="button" className="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => openPlayer({ pid: match.pid, name: match.name })}>
                        {match.name}
                      </button>
                      {match.staff && <span className="block text-xs text-muted-foreground">Staff, never banned</span>}
                    </TableCell>
                    <TableCell className="px-3 whitespace-normal">{match.word}</TableCell>
                    <TableCell className="px-3 whitespace-normal text-muted-foreground max-sm:hidden">
                      <GameName name={match.game} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nobody online has a matching name.</p>
        )}
      </Field>
    </FieldGroup>
  )
}

export function NameFilterTab() {
  const { isOwner, refreshDashboard } = usePanel()
  const { confirm } = useConfirm()
  const [saved, setSaved] = useState<NameFilter | null>(null)
  const [draft, setDraft] = useState<NameFilter | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError("")
    try {
      const filter = normalized(await api<NameFilter>("/api/panel/name-filter"))
      setSaved(filter)
      setDraft(filter)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  if (error) return <LoadError title="The name filter could not be loaded" message={error} onRetry={() => void load()} />
  if (!saved || !draft) return <Skeleton className="h-96" />

  const readOnly = !isOwner
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const update = (change: Partial<NameFilter>) => setDraft((current) => (current ? { ...current, ...change } : current))

  function addWords(entries: string[]): string | undefined {
    const words = draft!.words
    const fresh = entries.filter((entry, i) => !words.some((w) => sameText(w.word, entry)) && entries.findIndex((e) => sameText(e, entry)) === i)
    if (!fresh.length) return entries.length === 1 ? `“${entries[0]}” is already on the list.` : "These words are already on the list."
    const long = fresh.find((entry) => [...entry].length > 32)
    if (long) return `“${long}” is too long. A word has at most 32 characters.`
    // Two letters inside any name would ban players who did nothing wrong.
    update({ words: [...fresh.map((word) => ({ word, whole_word: [...word].length < 3 })), ...words] })
  }

  function addAllowed(entries: string[]): string | undefined {
    const names = draft!.allowed_names
    const fresh = entries.filter((entry) => !names.some((n) => sameText(n, entry)))
    if (!fresh.length) return "This name is already allowed."
    update({ allowed_names: [...names, ...fresh] })
  }

  async function save() {
    if (!draft || busy) return
    setBusy(true)
    try {
      if (draft.enabled) {
        const preview = await post<NameFilterPreview>("/api/panel/name-filter", { ...draft, name: "" })
        const targets = list(preview.online).filter((match) => !match.staff)
        if (targets.length) {
          const names = targets.slice(0, 5).map((match) => match.name).join(", ") + (targets.length > 5 ? ` and ${targets.length - 5} more` : "")
          const ok = await confirm({
            title: `Ban ${targets.length} online player${targets.length === 1 ? "" : "s"} now?`,
            description: `Saving bans and disconnects ${names}. Length: ${durationLabel(draft.duration).toLowerCase()}.`,
            confirmLabel: "Save and ban",
            destructive: true,
          })
          if (!ok) return
        }
      }
      const response = await api<{ filter: NameFilter; banned: number }>("/api/panel/name-filter", { method: "PUT", body: draft })
      const filter = normalized(response.filter)
      setSaved(filter)
      setDraft(filter)
      toast.success("Name filter saved", { description: response.banned ? `${response.banned} online player${response.banned === 1 ? " was" : "s were"} banned.` : undefined })
      if (response.banned) void refreshDashboard()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6">
      <FormSections>
        <FormSection
          title="Automatic bans"
          description={
            <>
              A player whose Mii name contains one of the words is banned when they connect. Accounts of the staff are never banned this way.
              {readOnly && " Only the owner can change the filter."}
            </>
          }
        >
          {readOnly ? (
            <StatusBadge tone={saved.enabled ? "success" : "neutral"}>Automatic bans are {saved.enabled ? "on" : "off"}</StatusBadge>
          ) : (
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="name-filter-enabled">Ban forbidden Mii names</FieldLabel>
                <FieldDescription>{draft.enabled ? "On" : "Off"}</FieldDescription>
              </FieldContent>
              <Switch id="name-filter-enabled" checked={draft.enabled} onCheckedChange={(enabled) => update({ enabled })} />
            </Field>
          )}
        </FormSection>
        <FormSection title="Forbidden words" description="“Anywhere” also finds a word inside a longer one. “Whole word” does not.">
          <div className="grid gap-4">
            {!readOnly && <AddField id="name-filter-word" label="Add words" placeholder="One word, or several with commas" onAdd={addWords} />}
            <WordTable words={draft.words} readOnly={readOnly} onChange={(words) => update({ words })} />
          </div>
        </FormSection>
        <FormSection title="The ban" description="It works like one from a moderator and appears in the ban list.">
          {readOnly ? (
            <p className="text-sm">
              Banned for {durationLabel(draft.duration).toLowerCase()}, with the reason “{draft.reason}”.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-[11rem_1fr]">
              <Field>
                <FieldLabel htmlFor="name-filter-duration">Length</FieldLabel>
                <Select value={draft.duration} onValueChange={(duration) => update({ duration })}>
                  <SelectTrigger id="name-filter-duration" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DURATIONS.map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="name-filter-reason">Reason</FieldLabel>
                <Input id="name-filter-reason" value={draft.reason} maxLength={200} onChange={(e) => update({ reason: e.target.value })} />
                <FieldDescription>Shown to the player and in the ban list.</FieldDescription>
              </Field>
            </div>
          )}
        </FormSection>
        {(!readOnly || draft.allowed_names.length > 0) && (
          <FormSection title="Names always allowed" description="For harmless names that contain a forbidden word.">
            <div className="grid gap-4">
              {!readOnly && <AddField id="name-filter-allowed" label="Add a name" placeholder="The complete name" onAdd={addAllowed} />}
              {draft.allowed_names.length > 0 && (
                <ul className="divide-y rounded-lg border text-sm">
                  {draft.allowed_names.map((name) => (
                    <li key={name} className="flex min-h-10 items-center justify-between gap-2 py-1 pr-2 pl-3">
                      <span className="break-all">{name}</span>
                      {!readOnly && (
                        <Button size="icon-sm" variant="ghost" aria-label={`Remove ${name}`} onClick={() => update({ allowed_names: draft.allowed_names.filter((n) => n !== name) })}>
                          <X />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </FormSection>
        )}
        {!readOnly && (
          <FormSection title="Try it out" description="Uses the words on this page, saved or not.">
            <Preview filter={draft} />
          </FormSection>
        )}
      </FormSections>
      {!readOnly && <SaveBar dirty={dirty} what="the name filter" busy={busy} onSave={() => void save()} onReset={() => setDraft(saved)} />}
    </div>
  )
}
