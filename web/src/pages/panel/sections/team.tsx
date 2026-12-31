import type { ColumnDef } from "@tanstack/react-table"
import { ArrowLeft, UserPlus } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { DataTable } from "@/components/data-table"
import { FilterSelect } from "@/components/filters"
import { FormDialog } from "@/components/form-dialog"
import { FormSection, FormSections } from "@/components/form-section"
import { LoadError } from "@/components/load-error"
import { PlayerCodeText, PlayerCodes } from "@/components/player-code"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UserAvatar } from "@/components/user-avatar"
import { api, errorMessage, list, type Account, type Rights } from "@/lib/api"
import { PASSWORD_HINT, passwordProblem, USERNAME_HINT, usernameProblem } from "@/lib/credentials"
import { fmtDate, roleLabel } from "@/lib/format"
import { EMPTY_RIGHTS, LOG_TYPES, RIGHT_GROUPS, rightsCount, type RightItem } from "@/lib/rights"
import { useLeave, useLiveArea } from "@/pages/panel/panel-context"
import { SaveBar } from "@/pages/panel/save-bar"

const ITEMS = RIGHT_GROUPS.flatMap((g) => g.items)
type Draft = { items: Record<string, boolean>; logs: string[] }

function draftFrom(account: Account): Draft {
  const rights = account.rights ?? EMPTY_RIGHTS
  return { items: Object.fromEntries(ITEMS.map((item) => [item.id, item.keys.some((k) => rights[k])])), logs: [...(rights.log_types ?? [])] }
}

// Rights this page does not show keep their value.
function rightsFrom(draft: Draft, account: Account): Rights {
  const rights: Rights = { ...EMPTY_RIGHTS, ...account.rights, log_types: [] }
  for (const item of ITEMS) for (const key of item.keys) rights[key] = false
  for (const item of ITEMS) if (draft.items[item.id]) for (const key of item.keys) rights[key] = true
  if (rights.view_logs) rights.log_types = LOG_TYPES.map((t) => t.key).filter((k) => draft.logs.includes(k))
  return rights
}

function NewModeratorDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [problems, setProblems] = useState<{ username?: string; password?: string }>({})
  const [busy, setBusy] = useState(false)
  async function submit() {
    const found = { username: usernameProblem(username), password: passwordProblem(password) }
    setProblems(found)
    if (found.username || found.password) return
    setBusy(true)
    try {
      await api("/api/panel/accounts", { method: "POST", body: { username: username.trim(), password } })
      toast.success(`Moderator ${username.trim()} created`)
      setUsername("")
      setPassword("")
      onCreated()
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
      title="New moderator"
      description="Starts with the default moderator rights. You can change them right after."
      submitLabel="Create"
      busy={busy}
      disabled={!username.trim() || !password}
      onSubmit={() => void submit()}
      className="sm:max-w-md"
    >
      <FieldGroup>
        <Field data-invalid={!!problems.username}>
          <FieldLabel htmlFor="nm-user">Username</FieldLabel>
          <Input id="nm-user" autoFocus autoComplete="off" required aria-invalid={!!problems.username} value={username} onChange={(e) => setUsername(e.target.value)} />
          {problems.username ? <FieldError>{problems.username}</FieldError> : <FieldDescription>{USERNAME_HINT}</FieldDescription>}
        </Field>
        <Field data-invalid={!!problems.password}>
          <FieldLabel htmlFor="nm-pass">Password</FieldLabel>
          <Input id="nm-pass" type="password" autoComplete="new-password" required aria-invalid={!!problems.password} value={password} onChange={(e) => setPassword(e.target.value)} />
          {problems.password ? <FieldError>{problems.password}</FieldError> : <FieldDescription>{PASSWORD_HINT}</FieldDescription>}
        </Field>
      </FieldGroup>
    </FormDialog>
  )
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`

/** What one account may do, with the buttons to change it. */
function AccountPage({ account, onBack, onChanged }: { account: Account; onBack: () => void; onChanged: () => void }) {
  const { confirm } = useConfirm()
  const [draft, setDraft] = useState<Draft>(() => draftFrom(account))
  const [busy, setBusy] = useState(false)
  const original = useMemo(() => JSON.stringify(rightsFrom(draftFrom(account), account)), [account])
  // The list reloads whenever any account changes: only a change to the rights
  // of this one may replace what the owner is editing.
  useEffect(() => setDraft(draftFrom(account)), [account.id, original])
  const dirty = JSON.stringify(rightsFrom(draft, account)) !== original
  const owner = account.role === "owner"

  function toggle(item: RightItem, on: boolean) {
    setDraft((d) => {
      const logs = !item.logsToggle ? d.logs : !on ? [] : d.logs.length ? d.logs : LOG_TYPES.map((t) => t.key)
      return { items: { ...d.items, [item.id]: on }, logs }
    })
  }

  async function save() {
    setBusy(true)
    try {
      await api("/api/panel/accounts", { method: "PATCH", body: { id: account.id, rights: rightsFrom(draft, account) } })
      toast.success(`Rights saved for ${account.username}`)
      onChanged()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    const ok = await confirm({ title: `Clear rights for ${account.username}?`, description: "The account becomes a regular user account.", confirmLabel: "Clear rights", destructive: true })
    if (!ok) return
    try {
      await api("/api/panel/accounts", { method: "PATCH", body: { id: account.id, role: "player" } })
      toast.success("Rights cleared")
      onChanged()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function remove() {
    const ok = await confirm({ title: `Delete ${account.username}?`, description: "Removes the site login only. Game profiles and bans are kept.", confirmLabel: "Delete account", destructive: true })
    if (!ok) return
    try {
      await api("/api/panel/accounts", { method: "DELETE", body: { id: account.id } })
      toast.success("Account deleted")
      onBack()
      onChanged()
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" /> All accounts
        </Button>
        {!owner && (
          <div className="ml-auto flex flex-wrap gap-2">
            {account.role === "moderator" && (
              <Button variant="outline" onClick={() => void clear()}>
                Clear all rights
              </Button>
            )}
            <Button variant="destructive" onClick={() => void remove()}>
              Delete account
            </Button>
          </div>
        )}
      </div>
      <FormSections>
        <FormSection title={account.username} description={roleLabel(account.role)}>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Joined</dt>
              <dd className="mt-1">{fmtDate(account.created)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Game profile</dt>
              <dd className="mt-1">
                {account.pid || account.fc ? (
                  <>
                    {account.name && <span className="mb-1 block">{account.name}</span>}
                    <PlayerCodes fc={account.fc} pid={account.pid} />
                  </>
                ) : (
                  "No console linked"
                )}
              </dd>
            </div>
          </dl>
        </FormSection>
        {owner ? (
          <FormSection title="Rights">
            <p className="text-sm">The owner can do everything. This cannot be changed.</p>
          </FormSection>
        ) : (
          RIGHT_GROUPS.map((group) => (
            <FormSection key={group.title} title={group.title} description={group.description}>
              <FieldGroup className="gap-4">
                {group.items.map((item) => (
                  <div key={item.id} className="grid gap-3">
                    <Field orientation="horizontal">
                      <Checkbox id={`right-${item.id}`} checked={!!draft.items[item.id]} onCheckedChange={(on) => toggle(item, on === true)} />
                      <FieldContent>
                        <FieldLabel htmlFor={`right-${item.id}`}>{item.label}</FieldLabel>
                        {item.hint && <FieldDescription>{item.hint}</FieldDescription>}
                      </FieldContent>
                    </Field>
                    {item.logsToggle && draft.items[item.id] && (
                      <fieldset className="grid gap-x-4 gap-y-2 pl-7 sm:grid-cols-2 lg:grid-cols-3">
                        <legend className="sr-only">Log categories</legend>
                        {LOG_TYPES.map((t) => (
                          <Label key={t.key} className="font-normal">
                            <Checkbox checked={draft.logs.includes(t.key)} onCheckedChange={(on) => setDraft((d) => ({ ...d, logs: on === true ? [...d.logs, t.key] : d.logs.filter((key) => key !== t.key) }))} />
                            {t.label}
                          </Label>
                        ))}
                      </fieldset>
                    )}
                  </div>
                ))}
              </FieldGroup>
            </FormSection>
          ))
        )}
      </FormSections>
      {!owner && <SaveBar dirty={dirty} what={`the rights of ${account.username}`} busy={busy} onSave={() => void save()} onReset={() => setDraft(draftFrom(account))} />}
    </div>
  )
}

const rightsText = (account: Account) => (account.role === "owner" ? "Everything" : count(rightsCount(account), "right"))

export function TeamSection() {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [error, setError] = useState("")
  const [selected, setSelected] = useState<number | null>(null)
  const leave = useLeave()
  const [query, setQuery] = useState("")
  const [role, setRole] = useState<Account["role"] | "all">("all")
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try {
      const rows = list(await api<Account[]>("/api/panel/accounts"))
      const order = { owner: 0, moderator: 1, player: 2 }
      rows.sort((a, b) => order[a.role] - order[b.role] || a.username.localeCompare(b.username))
      setAccounts(rows)
      setError("")
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  useLiveArea("accounts", () => void load())

  const visible = useMemo(() => (accounts ?? []).filter((a) => role === "all" || a.role === role), [accounts, role])
  const columns = useMemo<ColumnDef<Account>[]>(
    () => [
      {
        accessorKey: "username",
        header: "Account",
        cell: ({ row }) => (
          <span className="flex items-center gap-3 font-medium">
            <UserAvatar name={row.original.username} className="size-8" /> {row.original.username}
          </span>
        ),
      },
      { accessorKey: "role", header: "Role", cell: ({ row }) => roleLabel(row.original.role) },
      { id: "rights", header: "Rights", accessorFn: (a) => (a.role === "owner" ? 99 : rightsCount(a)), cell: ({ row }) => <span className="text-muted-foreground">{rightsText(row.original)}</span> },
      {
        id: "profile",
        header: "Game profile",
        accessorFn: (a) => a.name || a.fc || "",
        cell: ({ row: { original: a } }) =>
          a.pid || a.fc ? (
            <>
              {a.name && <span className="block">{a.name}</span>}
              <PlayerCodeText fc={a.fc} pid={a.pid} />
            </>
          ) : (
            <span className="text-muted-foreground">None</span>
          ),
      },
      { accessorKey: "created", header: "Joined", cell: ({ row }) => <span className="text-muted-foreground">{fmtDate(row.original.created)}</span> },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-right">
            <Button size="sm" variant="outline" aria-label={`Edit ${row.original.username}`} onClick={() => setSelected(row.original.id)}>
              Edit
            </Button>
          </div>
        ),
      },
    ],
    [],
  )

  if (error && !accounts) return <LoadError title="The accounts could not be loaded" message={error} onRetry={() => void load()} />

  const current = accounts?.find((a) => a.id === selected)
  // The list only comes back once the changes are saved or given up.
  if (current) return <AccountPage key={current.id} account={current} onBack={() => void leave().then((ok) => ok && setSelected(null))} onChanged={() => void load()} />

  return (
    <>
      <DataTable
        noun="account"
        columns={columns}
        data={visible}
        loading={!accounts}
        getRowId={(a) => String(a.id)}
        filterFn={(a, text) => [a.username, a.name, a.fc, a.pid].some((value) => String(value ?? "").toLowerCase().includes(text))}
        emptyTitle="No accounts"
        search={{ value: query, onChange: setQuery, placeholder: "Find account" }}
        onRowClick={(a) => setSelected(a.id)}
        renderCard={(a) => (
          <span className="flex items-center gap-3">
            <UserAvatar name={a.username} className="size-9" />
            <span className="grid min-w-0 text-sm">
              <span className="truncate font-medium">{a.username}</span>
              <span className="text-muted-foreground">
                {roleLabel(a.role)} · {rightsText(a)}
              </span>
            </span>
          </span>
        )}
        filters={
          <>
            <Button className="sm:order-last" onClick={() => setCreating(true)}>
              <UserPlus data-icon="inline-start" /> New moderator
            </Button>
            <FilterSelect
              label="Role"
              value={role}
              onChange={setRole}
              options={[
                { value: "all", label: "All roles" },
                { value: "owner", label: roleLabel("owner") },
                { value: "moderator", label: roleLabel("moderator") },
                { value: "player", label: roleLabel("player") },
              ]}
            />
          </>
        }
      />
      <NewModeratorDialog open={creating} onClose={() => setCreating(false)} onCreated={() => void load()} />
    </>
  )
}
