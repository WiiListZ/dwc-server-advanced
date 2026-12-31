import { X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { FormDialog } from "@/components/form-dialog"
import { PlayerCodeText } from "@/components/player-code"
import { Button } from "@/components/ui/button"
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { UserAvatar } from "@/components/user-avatar"
import { errorMessage, post } from "@/lib/api"
import { cn } from "@/lib/utils"
import { playerKey, playerLabel, usePanel, type ActionKind, type PlayerRef } from "@/pages/panel/panel-context"

const DURATIONS = [
  { value: "3m", label: "3 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "1d", label: "1 day" },
  { value: "3d", label: "3 days" },
  { value: "1w", label: "1 week" },
  { value: "4w", label: "4 weeks" },
  { value: "6mo", label: "6 months" },
  { value: "permanent", label: "Forever" },
]

const REASONS: Record<ActionKind, string[]> = {
  ban: ["Cheating", "Invalid ghost upload", "Offensive name", "Disconnecting rooms on purpose", "Harassment"],
  kick: ["Disrupting the room", "AFK in a race", "Offensive name", "Requested by the room host"],
  message: [],
}

const META: Record<ActionKind, { title: string; description: string; submit: string; destructive: boolean }> = {
  ban: { title: "Ban player", description: "Bans the whole console: every profile on it is blocked.", submit: "Ban", destructive: true },
  kick: { title: "Kick player", description: "Disconnects the player from the service right away. They can come back.", submit: "Kick", destructive: true },
  message: { title: "Send login message", description: "Shown the next time the player logs in. The game needs the payload for it.", submit: "Send at next login", destructive: false },
}

/** Takes a friend code or profile ID, or finds an online player by name. */
export function PlayerField({ value, onChange, autoFocus }: { value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
  const { dashboard } = usePanel()
  const query = value.trim().toLowerCase()
  const picked = dashboard.users.find((u) => query && (String(u.pid ?? "") === query || u.fc === query))
  const suggestions = useMemo(
    () => (query && !picked ? dashboard.users.filter((u) => (u.pid || u.fc) && [u.name, u.fc, u.pid].some((v) => String(v ?? "").toLowerCase().includes(query))).slice(0, 5) : []),
    [dashboard.users, query, picked],
  )

  if (picked) {
    return (
      <Field>
        <FieldLabel>Player</FieldLabel>
        <PlayerChip player={picked} onClear={() => onChange("")} />
      </Field>
    )
  }
  return (
    <Field>
      {/* Command names its own input, so this title is only for the eye. */}
      <FieldTitle aria-hidden>Player</FieldTitle>
      <Command label="Player" shouldFilter={false} className="h-auto overflow-visible rounded-none! bg-transparent p-0 **:data-[slot=command-input-wrapper]:p-0 **:data-[slot=input-group]:border-input!">
        <CommandInput autoFocus={autoFocus} autoComplete="off" placeholder="Friend code, profile ID or online name" value={value} onValueChange={onChange} />
        {/* Always there, because the input points to it. */}
        <CommandList className={cn("mt-1.5 rounded-xl border", !suggestions.length && "hidden")}>
          {suggestions.length > 0 && (
            <CommandGroup heading="Online now">
              {suggestions.map((u) => (
                <CommandItem key={`${u.pid}-${u.fc}`} value={`${u.pid}-${u.fc}`} onSelect={() => onChange(String(u.pid || u.fc))}>
                  <UserAvatar name={u.name || "?"} className="size-6" fallbackClassName="text-[10px]" />
                  <span className="font-medium">{u.name || u.fc}</span>
                  <CommandShortcut className="font-mono tracking-normal">{u.fc || u.pid}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
      <FieldDescription>Online players are suggested as you type.</FieldDescription>
    </Field>
  )
}

function PlayerChip({ player, onClear }: { player: PlayerRef; onClear?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border p-3 text-sm">
      <UserAvatar name={playerLabel(player)} className="size-9" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{playerLabel(player)}</p>
        <PlayerCodeText fc={player.fc} pid={player.pid} />
      </div>
      {onClear && (
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Pick another player" onClick={onClear}>
          <X />
        </Button>
      )}
    </div>
  )
}

export function ActionDialog() {
  const { action, closeAction, refreshDashboard, can } = usePanel()
  const kind = action?.kind ?? "ban"
  const preset = action?.player
  const [identifier, setIdentifier] = useState("")
  const [duration, setDuration] = useState("1d")
  const [reason, setReason] = useState("")
  const [notes, setNotes] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!action) return
    setIdentifier(action.player ? playerKey(action.player) : "")
    setDuration("1d")
    setReason("")
    setNotes("")
  }, [action])

  const meta = META[kind]
  const allowed = kind === "ban" ? can("ban") : kind === "kick" ? can("kick") : can("message")
  const maxLength = kind === "message" ? 500 : 200
  const target = identifier.trim()

  async function submit() {
    if (!target || !reason.trim()) return
    setBusy(true)
    try {
      if (kind === "ban") {
        await post("/api/panel/ban", { identifier: target, duration, reason: reason.trim(), reason_hidden: notes.trim(), tos: true })
        toast.success(`Ban applied to ${preset ? playerLabel(preset) : target}`, { description: DURATIONS.find((d) => d.value === duration)?.label })
      } else if (kind === "kick") {
        await post("/api/panel/kick", { identifier: target, reason: reason.trim() })
        toast.success(`Kick sent to ${preset ? playerLabel(preset) : target}`)
      } else {
        const response = await post<{ notice?: string }>("/api/panel/login-message", { identifier: target, message: reason.trim() })
        toast.success(response.notice || "Login message queued for the next login")
      }
      closeAction()
      void refreshDashboard()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open={!!action}
      onClose={closeAction}
      title={meta.title}
      description={meta.description}
      submitLabel={meta.submit}
      destructive={meta.destructive}
      busy={busy}
      disabled={!allowed || !target || !reason.trim()}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        {!allowed && <FieldError>Your account does not have this right.</FieldError>}
        {preset && playerKey(preset) === target ? <PlayerChip player={preset} /> : <PlayerField value={identifier} onChange={setIdentifier} autoFocus={!preset} />}
        {kind === "ban" && (
          <Field>
            <FieldLabel htmlFor="action-duration">Duration</FieldLabel>
            <Select value={duration} onValueChange={setDuration}>
              <SelectTrigger id="action-duration" className="w-full">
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
        )}
        <Field>
          <FieldLabel htmlFor="action-reason">{kind === "message" ? "Message" : kind === "ban" ? "Public reason" : "Reason"}</FieldLabel>
          {REASONS[kind].length > 0 && (
            <ToggleGroup type="single" variant="outline" size="sm" value={REASONS[kind].includes(reason) ? reason : ""} onValueChange={(text) => setReason(text)} className="flex-wrap justify-start" aria-label="Common reasons">
              {REASONS[kind].map((text) => (
                <ToggleGroupItem key={text} value={text} className="px-2.5 font-normal">
                  {text}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          <Textarea id="action-reason" autoFocus={!!preset} required maxLength={maxLength} placeholder={REASONS[kind].length ? "Pick one above or write your own" : undefined} value={reason} onChange={(e) => setReason(e.target.value)} />
          <FieldDescription className="flex justify-between gap-3">
            <span>{kind === "ban" ? "Shown in the game and on the public ban list." : ""}</span>
            <span className="tabular-nums">
              {reason.length}/{maxLength}
            </span>
          </FieldDescription>
        </Field>
        {kind === "ban" && (
          <Field>
            <FieldLabel htmlFor="action-notes">Private notes</FieldLabel>
            <Textarea id="action-notes" className="min-h-16" placeholder="Only moderators see this" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        )}
      </FieldGroup>
    </FormDialog>
  )
}

export function CreateRoomDialog() {
  const { createRoomHost, closeCreateRoom, refreshDashboard } = usePanel()
  const [identifier, setIdentifier] = useState("")
  const [type, setType] = useState("public")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (createRoomHost !== null) {
      setIdentifier(createRoomHost)
      setType("public")
    }
  }, [createRoomHost])

  async function submit() {
    setBusy(true)
    try {
      const response = await post<{ room?: { id?: string; status?: string } }>("/api/panel/create-room", { identifier: identifier.trim(), type })
      const room = response.room || {}
      toast.success(room.status === "existing" ? `Host is already in room ${room.id}` : `Created room ${room.id ?? ""}`)
      closeCreateRoom()
      void refreshDashboard()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open={createRoomHost !== null}
      onClose={closeCreateRoom}
      title="Create room"
      description="Opens a matchmaking room hosted by an online profile."
      submitLabel="Create room"
      busy={busy}
      disabled={!identifier.trim()}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        <PlayerField value={identifier} onChange={setIdentifier} autoFocus />
        <Field>
          <FieldLabel htmlFor="room-type">Room type</FieldLabel>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger id="room-type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="public">Public</SelectItem>
              <SelectItem value="private">Private</SelectItem>
            </SelectContent>
          </Select>
          <FieldDescription>{type === "public" ? "Anyone who searches for a match can end up in it." : "It does not show up when players search for a match."}</FieldDescription>
        </Field>
      </FieldGroup>
    </FormDialog>
  )
}
