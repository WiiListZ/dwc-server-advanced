import { isValidElement, useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import type { Components } from "react-markdown"
import { toast } from "sonner"

import { FilterSelect } from "@/components/filters"
import { LoadError } from "@/components/load-error"
import Markdown, { ExternalTextLink, ImageLink } from "@/components/markdown"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, errorMessage, list } from "@/lib/api"
import { cn } from "@/lib/utils"

type DocInfo = { id: string; title: string; path: string }
type Doc = DocInfo & { markdown: string }

const REPOSITORY = "https://github.com/WiiListZ/dwc-server-advanced/blob/main/"

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

// slug matches GitHub's heading anchors, which the documents link to.
function slug(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-")
}

function resolvePath(base: string, target: string) {
  const parts = base.split("/").slice(0, -1)
  for (const part of target.split("/")) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  }
  return parts.join("/")
}

/** The README and docs/ of the server, readable in the panel. */
export function ServerDocs() {
  const [docs, setDocs] = useState<DocInfo[] | null>(null)
  const [doc, setDoc] = useState<Doc | null>(null)
  const [pendingAnchor, setPendingAnchor] = useState("")
  const [error, setError] = useState("")
  const content = useRef<HTMLElement>(null)
  const request = useRef(0)

  const open = useCallback(async (id: string, anchor = "") => {
    const current = ++request.current
    try {
      const loaded = await api<Doc>(`/api/panel/docs?id=${encodeURIComponent(id)}`)
      // Only the last document asked for is shown.
      if (current !== request.current) return
      setDoc(loaded)
      setPendingAnchor(anchor)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }, [])

  const loadIndex = useCallback(async () => {
    setError("")
    try {
      const all = list(await api<DocInfo[]>("/api/panel/docs"))
      setDocs(all)
      if (all.length) void open(all[0].id)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [open])
  useEffect(() => {
    void loadIndex()
  }, [loadIndex])

  useEffect(() => {
    if (!doc || !content.current) return
    if (pendingAnchor) content.current.querySelector(`#${CSS.escape(pendingAnchor)}`)?.scrollIntoView()
    else window.scrollTo({ top: 0 })
  }, [doc, pendingAnchor])

  function followLink(href: string) {
    if (!doc) return
    if (href.startsWith("#")) {
      setPendingAnchor("")
      window.requestAnimationFrame(() => setPendingAnchor(decodeURIComponent(href.slice(1))))
      return
    }
    const [target, anchor = ""] = href.split("#")
    const path = resolvePath(doc.path, target)
    const linked = docs?.find((d) => d.path === path)
    if (linked) {
      void open(linked.id, decodeURIComponent(anchor))
      return
    }
    window.open(REPOSITORY + path + (anchor ? `#${anchor}` : ""), "_blank", "noopener")
  }

  const heading =
    (Tag: "h1" | "h2" | "h3" | "h4", className: string) =>
    ({ children }: { children?: ReactNode }) => (
      <Tag id={slug(textOf(children))} className={cn("scroll-mt-20", className)}>
        {children}
      </Tag>
    )

  const components: Components = {
    h1: heading("h1", "mt-2 mb-4 text-2xl font-semibold tracking-tight"),
    h2: heading("h2", "mt-8 mb-3 border-b pb-2 text-xl font-semibold tracking-tight"),
    h3: heading("h3", "mt-6 mb-2 text-lg font-semibold"),
    h4: heading("h4", "mt-4 mb-2 font-semibold"),
    a: ({ href = "", children }) =>
      /^[a-z]+:/i.test(href) ? (
        <ExternalTextLink href={href}>{children}</ExternalTextLink>
      ) : (
        <a
          href={`#${href.replace(/^#/, "")}`}
          className="font-medium underline underline-offset-4"
          onClick={(e) => {
            e.preventDefault()
            followLink(href)
          }}
        >
          {children}
        </a>
      ),
    // Screenshots are not built into the server; link to them on GitHub.
    img: ({ src = "", alt = "" }) => <ImageLink href={typeof src === "string" && /^[a-z]+:/i.test(src) ? src : REPOSITORY + resolvePath(doc?.path ?? "", String(src))} alt={alt} />,
  }

  if (error) return <LoadError title="The documentation could not be loaded" message={error} onRetry={() => void loadIndex()} />

  if (!docs) return <Skeleton className="h-96" />

  return (
    <Tabs value={doc?.id ?? ""} onValueChange={(id) => void open(id)} orientation="vertical" className="grid items-start gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <FilterSelect className="w-full lg:hidden" label="Guide" value={doc?.id ?? ""} onChange={(id) => void open(id)} options={docs.map((d) => ({ value: d.id, label: d.title }))} />
      <TabsList variant="line" className="sticky top-20 w-full items-stretch max-lg:hidden" aria-label="Guides">
        {docs.map((d) => (
          <TabsTrigger key={d.id} value={d.id} className="h-auto min-h-9 flex-none px-3 py-1.5 text-left whitespace-normal">
            {d.title}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={doc?.id ?? ""} className="min-w-0">
        {!doc ? (
          <Skeleton className="h-96" />
        ) : (
          <article ref={content} className="max-w-3xl">
            <Markdown text={doc.markdown} components={components} />
          </article>
        )}
      </TabsContent>
    </Tabs>
  )
}
