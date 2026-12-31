import { Download, Ellipsis, File, FileText, Folder, Pencil, RefreshCw, Trash2, Upload } from "lucide-react"
import { Fragment, useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/confirm"
import { LoadError } from "@/components/load-error"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FileUpload, FileUploadDropzone, FileUploadTrigger } from "@/components/ui/file-upload"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ApiError, api, errorMessage, list } from "@/lib/api"
import { relativeTime } from "@/lib/format"
import { cn } from "@/lib/utils"
import { FileEditorDialog } from "@/pages/panel/sections/file-editor-dialog"

type Entry = { name: string; dir: boolean; size: number; modified: string; text?: boolean }
type Listing = { root: string; path: string; entries: Entry[]; canOpenLocally: boolean }

const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name)

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB"]
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}

async function uploadFiles(dir: string, files: File[], overwrite: boolean) {
  const form = new FormData()
  for (const file of files) form.append("files", file, file.name)
  const params = new URLSearchParams({ path: dir })
  if (overwrite) params.set("overwrite", "1")
  const response = await fetch(`/api/panel/server-files/upload?${params}`, { method: "POST", credentials: "same-origin", body: form })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(data?.error || `HTTP ${response.status}`, response.status)
  return data as { saved: string[] }
}

/** File manager for the server folder (certificates, payload, game list, …). */
export function ServerFiles() {
  const { confirm, prompt } = useConfirm()
  const [path, setPath] = useState("")
  const [listing, setListing] = useState<Listing | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [uploading, setUploading] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  const request = useRef(0)
  const load = useCallback(async (target: string) => {
    const current = ++request.current
    setLoading(true)
    try {
      const result = await api<Listing>(`/api/panel/server-files?path=${encodeURIComponent(target)}`)
      if (current !== request.current) return
      setError("")
      setListing({ ...result, entries: list(result.entries) })
      setPath(result.path)
    } catch (err) {
      if (current === request.current) setError(errorMessage(err))
    } finally {
      if (current === request.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load("")
  }, [load])

  async function upload(files: File[]) {
    if (!files.length) return
    setUploading(true)
    try {
      let result
      try {
        result = await uploadFiles(path, files, false)
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) throw error
        const ok = await confirm({ title: "Replace existing files?", description: `${error.message}. Uploading replaces the files with the same name in this folder.`, confirmLabel: "Replace", destructive: true })
        if (!ok) return
        result = await uploadFiles(path, files, true)
      }
      toast.success(`Uploaded ${result.saved.length} file${result.saved.length === 1 ? "" : "s"}`)
      void load(path)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  async function createFolder() {
    const name = await prompt({ title: "New folder", label: "Folder name", placeholder: "payload", confirmLabel: "Create", maxLength: 120 })
    if (!name?.trim()) return
    try {
      await api("/api/panel/server-files/mkdir", { method: "POST", body: { path: join(path, name.trim()) } })
      void load(path)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function remove(entry: Entry) {
    const ok = await confirm({
      title: `Delete ${entry.name}?`,
      description: entry.dir ? "Only empty folders can be deleted." : "The file is deleted from the server. This cannot be undone.",
      confirmLabel: "Delete",
      destructive: true,
    })
    if (!ok) return
    try {
      await api(`/api/panel/server-files?path=${encodeURIComponent(join(path, entry.name))}`, { method: "DELETE" })
      toast.success(`${entry.name} deleted`)
      void load(path)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function openLocally() {
    try {
      await api("/api/panel/server-files/open", { method: "POST", body: { path } })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const crumbs = path ? path.split("/") : []

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              {crumbs.length ? (
                <BreadcrumbLink asChild>
                  <button type="button" onClick={() => void load("")}>
                    Server folder
                  </button>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className="font-medium">Server folder</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {crumbs.map((crumb, i) => (
              <Fragment key={i}>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  {i === crumbs.length - 1 ? (
                    <BreadcrumbPage className="font-medium">{crumb}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <button type="button" onClick={() => void load(crumbs.slice(0, i + 1).join("/"))}>
                        {crumb}
                      </button>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Refresh" disabled={loading} onClick={() => void load(path)}>
            {loading ? <Spinner /> : <RefreshCw />}
          </Button>
          {listing?.canOpenLocally && (
            <Button variant="outline" className="max-sm:hidden" onClick={() => void openLocally()}>
              Open in file explorer
            </Button>
          )}
          <Button variant="outline" onClick={() => void createFolder()}>
            New folder
          </Button>
        </div>
      </div>
      {/* Never keeps files: dropped files are sent at once. */}
      <FileUpload aria-label="Upload files" multiple value={[]} disabled={uploading} onAccept={(files) => void upload(files)}>
        <FileUploadDropzone className="flex-row flex-wrap justify-center gap-x-3 gap-y-2 rounded-md border-input px-6 py-8">
          {uploading ? <Spinner className="size-6" /> : <Upload className="size-6 text-muted-foreground" aria-hidden />}
          <p className="text-sm">
            <span className="max-sm:hidden">Drag and drop or </span>
            <FileUploadTrigger className="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              <span className="sm:hidden">Choose files</span>
              <span className="max-sm:hidden">choose files</span>
            </FileUploadTrigger>{" "}
            to upload
          </p>
        </FileUploadDropzone>
      </FileUpload>

        {error && <LoadError title="The folder could not be opened" message={error} onRetry={() => void load(path)} />}
        {!listing ? (
          !error && <Skeleton className="h-48" />
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-3">Name</TableHead>
                  <TableHead className="hidden w-28 text-right sm:table-cell">Size</TableHead>
                  <TableHead className="hidden w-40 md:table-cell">Modified</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!listing.entries.length && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={4} className="h-28 text-center text-muted-foreground">
                      This folder is empty.
                    </TableCell>
                  </TableRow>
                )}
                {listing.entries.map((entry) => {
                  const target = join(path, entry.name)
                  const Icon = entry.dir ? Folder : entry.text ? FileText : File
                  const open = entry.dir ? () => void load(target) : entry.text ? () => setEditing(target) : undefined
                  return (
                    <TableRow key={entry.name}>
                      <TableCell className="relative max-w-0 px-3 py-2.5">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon className="size-4 shrink-0 text-muted-foreground" />
                          {open ? (
                            <button type="button" className={cn("truncate rounded-sm outline-none after:absolute after:inset-0 hover:underline focus-visible:ring-2 focus-visible:ring-ring", entry.dir && "font-medium")} onClick={open}>
                              {entry.name}
                            </button>
                          ) : (
                            <span className="truncate">{entry.name}</span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-right text-muted-foreground tabular-nums sm:table-cell">{entry.dir ? "" : formatSize(entry.size)}</TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{relativeTime(entry.modified)}</TableCell>
                      <TableCell className="py-1 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${entry.name}`}>
                              <Ellipsis />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            {entry.text && (
                              <DropdownMenuItem onSelect={() => setEditing(target)}>
                                <Pencil /> Edit
                              </DropdownMenuItem>
                            )}
                            {!entry.dir && (
                              <DropdownMenuItem asChild>
                                <a href={`/api/panel/server-files/download?path=${encodeURIComponent(target)}`}>
                                  <Download /> Download
                                </a>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem variant="destructive" onSelect={() => void remove(entry)}>
                              <Trash2 /> Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      {listing && <p className="font-mono text-xs break-all text-muted-foreground">{listing.root}</p>}
      <FileEditorDialog path={editing} onClose={() => setEditing(null)} onSaved={() => void load(path)} />
    </div>
  )
}
