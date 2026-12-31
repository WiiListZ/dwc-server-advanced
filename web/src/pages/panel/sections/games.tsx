import type { ColumnDef } from "@tanstack/react-table"
import { Check, ChevronsUpDown, Plus } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { DataTable } from "@/components/data-table"
import { FormDialog } from "@/components/form-dialog"
import { LoadError } from "@/components/load-error"
import { TimeAgo } from "@/components/time-ago"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { api, errorMessage, list, type DisabledGame } from "@/lib/api"
import { cn } from "@/lib/utils"

type GameEntry = { name: string; description: string }
type FormState = { id: number; gameCodePrefix: string; gameName: string; nasReturnCode: string; errorCode: string; message: string }
const EMPTY: FormState = { id: 0, gameCodePrefix: "", gameName: "", nasReturnCode: "110", errorCode: "", message: "" }

function GamePicker({ games, value, onChange }: { games: GameEntry[]; value: string; onChange: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const selected = games.find((g) => g.name === value)
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    const hits = q ? games.filter((g) => g.name.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)) : games
    return hits.slice(0, 50)
  }, [games, search])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id="g-game" type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
          <span className={cn("truncate", !value && "text-muted-foreground")}>{selected ? `${selected.description} (${selected.name})` : value || "Search by title…"}</span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
        <Command label="Find a game" shouldFilter={false}>
          <CommandInput placeholder="Game title or GameSpy name" value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>No game found.</CommandEmpty>
            <CommandGroup>
              {value && (
                <CommandItem
                  value="__clear"
                  onSelect={() => {
                    onChange("")
                    setOpen(false)
                  }}
                >
                  <span className="text-muted-foreground">No GameSpy name (match by code only)</span>
                </CommandItem>
              )}
              {matches.map((g) => (
                <CommandItem
                  key={g.name}
                  value={`${g.description} ${g.name}`}
                  onSelect={() => {
                    onChange(g.name)
                    setOpen(false)
                  }}
                >
                  <Check className={cn(g.name === value ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0 flex-1 truncate">{g.description}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">{g.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function GameDialog({ form, games, onClose, onSaved }: { form: FormState | null; games: GameEntry[]; onClose: () => void; onSaved: () => void }) {
  const [state, setState] = useState<FormState>(EMPTY)
  const [busy, setBusy] = useState(false)
  // Game codes are 4 characters and the last one is the region (RMCP = PAL).
  // With "all regions" on, a full code is stored as its 3-character prefix.
  const [allRegions, setAllRegions] = useState(true)
  useEffect(() => {
    if (!form) return
    setState(form)
    setAllRegions(form.gameCodePrefix.trim().length !== 4)
  }, [form])
  const code = state.gameCodePrefix.trim().toUpperCase()
  const prefix = allRegions && code.length === 4 ? code.slice(0, 3) : code
  const editing = state.id > 0
  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setState((s) => ({ ...s, [key]: e.target.value }))

  async function submit() {
    if (state.errorCode && !/^\d+$/.test(state.errorCode)) return void toast.error("Error code must be a number")
    setBusy(true)
    try {
      const saved = await api<DisabledGame & { kicked?: { pid: number; name?: string }[] }>("/api/panel/disabled-games", {
        method: editing ? "PATCH" : "POST",
        body: { ...state, gameCodePrefix: prefix, gameName: state.gameName.trim(), nasReturnCode: state.nasReturnCode.trim(), errorCode: Number(state.errorCode || 0) },
      })
      const kicked = saved.kicked?.length ?? 0
      toast.success(`${saved.gameName || saved.gameCodePrefix} ${editing ? "updated" : "blocked"}`, {
        description: kicked ? `${kicked} online player${kicked === 1 ? " was" : "s were"} disconnected.` : "Nobody was playing it.",
      })
      onSaved()
      onClose()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open={!!form}
      onClose={onClose}
      title={editing ? "Edit blocked game" : "Block a game"}
      description="Nobody can log in with this game, and players who are in it now are disconnected right away."
      submitLabel={editing ? "Save changes" : "Block game"}
      destructive={!editing}
      busy={busy}
      disabled={!state.gameCodePrefix.trim() && !state.gameName.trim()}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="g-game">Game</FieldLabel>
          <GamePicker games={games} value={state.gameName} onChange={(gameName) => setState((s) => ({ ...s, gameName }))} />
          <FieldDescription>Leave empty to block by game code only.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="g-prefix">Game code</FieldLabel>
          <Input id="g-prefix" maxLength={4} placeholder="RMCP" className="font-mono uppercase placeholder:normal-case" value={state.gameCodePrefix} onChange={set("gameCodePrefix")} />
        </Field>
        <FieldLabel htmlFor="g-all-regions" className="-mt-3">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle id="g-all-regions-title">All regions</FieldTitle>
              <FieldDescription>
                {!prefix
                  ? "Enter a game code to block it by code, e.g. RMCP or RMC."
                  : prefix.length === 3
                    ? `Blocks every region of ${prefix} (${["E", "P", "J", "K"].map((r) => prefix + r).join(", ")}…).`
                    : prefix.length < 3
                      ? `Blocks every game code starting with ${prefix}.`
                      : `Blocks only ${prefix}. Turn on to block every region of this game.`}
              </FieldDescription>
            </FieldContent>
            <Switch id="g-all-regions" aria-labelledby="g-all-regions-title" checked={code.length < 4 || allRegions} disabled={code.length < 4} onCheckedChange={setAllRegions} />
          </Field>
        </FieldLabel>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="g-nas">NAS code</FieldLabel>
            <Input id="g-nas" maxLength={3} inputMode="numeric" className="font-mono" value={state.nasReturnCode} onChange={set("nasReturnCode")} />
            <FieldDescription>On screen: 20{state.nasReturnCode || "110"}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="g-err">Payload error code</FieldLabel>
            <Input id="g-err" inputMode="numeric" placeholder={`20${state.nasReturnCode || "110"}`} className="font-mono" value={state.errorCode} onChange={set("errorCode")} />
            <FieldDescription>Empty: the same number</FieldDescription>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="g-msg">Message</FieldLabel>
          <Textarea id="g-msg" maxLength={500} placeholder="The Nintendo WFC service for this software has been discontinued." value={state.message} onChange={set("message")} />
          <FieldDescription>Shown in games that run the payload. Line breaks are kept.</FieldDescription>
        </Field>
      </FieldGroup>
    </FormDialog>
  )
}

export function GamesSection() {
  const { confirm } = useConfirm()
  const [disabled, setDisabled] = useState<DisabledGame[] | null>(null)
  const [games, setGames] = useState<GameEntry[]>([])
  const [form, setForm] = useState<FormState | null>(null)
  const [query, setQuery] = useState("")
  const [loadError, setLoadError] = useState("")

  const load = useCallback(async () => {
    try {
      setDisabled(list(await api<DisabledGame[]>("/api/panel/disabled-games")))
      setLoadError("")
    } catch (error) {
      setLoadError(errorMessage(error))
    }
  }, [])
  useEffect(() => {
    void load()
    api<GameEntry[]>("/api/panel/game-list")
      .then((rows) => setGames(list(rows)))
      .catch(() => setGames([]))
  }, [load])

  const titles = useMemo(() => new Map(games.map((g) => [g.name, g.description])), [games])
  async function enable(game: DisabledGame) {
    const label = titles.get(game.gameName) || game.gameName || game.gameCodePrefix
    const ok = await confirm({ title: `Unblock ${label}?`, description: "Players can log in with this game again right away.", confirmLabel: "Unblock" })
    if (!ok) return
    try {
      await api(`/api/panel/disabled-games?id=${encodeURIComponent(game.id)}`, { method: "DELETE" })
      toast.success(`${label} unblocked`)
      void load()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const title = (g: DisabledGame) => titles.get(g.gameName) || g.gameName || `Game code ${g.gameCodePrefix}`
  const code = (g: DisabledGame) => g.gameCodePrefix && `${g.gameCodePrefix}${g.gameCodePrefix.length < 4 ? "*" : ""}`

  const actions = (g: DisabledGame) => (
    <div className="flex gap-1.5 sm:justify-end">
      <Button
        size="sm"
        variant="outline"
        onClick={() => setForm({ id: g.id, gameCodePrefix: g.gameCodePrefix, gameName: g.gameName, nasReturnCode: g.nasReturnCode, errorCode: String(g.errorCode || ""), message: g.message })}
      >
        Edit
      </Button>
      <Button size="sm" variant="outline" onClick={() => void enable(g)}>
        Unblock
      </Button>
    </div>
  )

  const columns: ColumnDef<DisabledGame>[] = [
    {
      id: "game",
      header: "Game",
      accessorFn: title,
      cell: ({ row }) => (
        <>
          <span className="block font-medium">{title(row.original)}</span>
          <span className="font-mono text-xs text-muted-foreground">{[row.original.gameName, code(row.original)].filter(Boolean).join(" · ")}</span>
        </>
      ),
    },
    { id: "nas", header: "On screen", accessorFn: (g) => g.nasReturnCode, cell: ({ row }) => <span className="font-mono">20{row.original.nasReturnCode}</span> },
    { id: "payload", header: "With the payload", accessorFn: (g) => g.errorCode, cell: ({ row }) => <span className="font-mono">{row.original.errorCode}</span> },
    { id: "message", header: "Message", accessorFn: (g) => g.message, cell: ({ row }) => <span className="line-clamp-2 max-w-80 text-muted-foreground">{row.original.message || "-"}</span> },
    {
      id: "updated",
      header: "Changed",
      accessorFn: (g) => g.updated,
      cell: ({ row }) => (
        <span className="text-muted-foreground">
          <TimeAgo value={row.original.updated} />
          {row.original.moderator && <span className="block text-xs">by {row.original.moderator}</span>}
        </span>
      ),
    },
    { id: "actions", header: () => <span className="sr-only">Actions</span>, enableSorting: false, cell: ({ row }) => actions(row.original) },
  ]

  return (
    <div className="grid min-w-0 gap-4">
      {loadError && <LoadError title="The blocked games could not be loaded" message={loadError} onRetry={() => void load()} />}
      <DataTable
        noun="blocked game"
        columns={columns}
        data={disabled ?? []}
        loading={disabled === null && !loadError}
        getRowId={(g) => String(g.id)}
        search={{ value: query, onChange: setQuery, placeholder: "Game or code" }}
        filterFn={(g, q) => [g.gameName, g.gameCodePrefix, titles.get(g.gameName)].some((v) => String(v ?? "").toLowerCase().includes(q))}
        filters={
          <Button className="sm:order-last" onClick={() => setForm(EMPTY)}>
            <Plus data-icon="inline-start" /> Block a game
          </Button>
        }
        emptyTitle="No game is blocked"
        emptyDescription="Block one to reject its logins with an error code of your choice."
        renderCard={(g) => (
          <div className="grid gap-2">
            <div>
              <p className="font-medium">{title(g)}</p>
              <p className="font-mono text-xs text-muted-foreground">
                {[code(g), `20${g.nasReturnCode}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            {g.message && <p className="line-clamp-3 text-sm text-muted-foreground">{g.message}</p>}
            {actions(g)}
          </div>
        )}
      />
      <GameDialog form={form} games={games} onClose={() => setForm(null)} onSaved={() => void load()} />
    </div>
  )
}
