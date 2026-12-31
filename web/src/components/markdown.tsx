import { ExternalLink, Image as ImageIcon } from "lucide-react"
import { Children, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"

import { cn } from "@/lib/utils"

const LINK = "font-medium underline underline-offset-4"

export function ExternalTextLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className ?? LINK}>
      {children}
      <ExternalLink className="ml-0.5 inline size-3" />
    </a>
  )
}

/** A link to a picture: pictures of other sites are never loaded. */
export function ImageLink({ href, alt }: { href: string; alt?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-4">
      <ImageIcon className="size-3" /> {alt || "Image"}
    </a>
  )
}

const heading =
  (Tag: "h1" | "h2" | "h3" | "h4", className: string) =>
  ({ children }: { children?: ReactNode }) => <Tag className={className}>{children}</Tag>

const COMPONENTS: Components = {
  h1: heading("h1", "mt-2 mb-4 text-2xl font-semibold tracking-tight"),
  h2: heading("h2", "mt-8 mb-3 border-b pb-2 text-xl font-semibold tracking-tight"),
  h3: heading("h3", "mt-6 mb-2 text-lg font-semibold"),
  h4: heading("h4", "mt-4 mb-2 font-semibold"),
  p: ({ children }) => <p className="my-3 leading-7">{children}</p>,
  ul: ({ children }) => <ul className="my-3 ml-6 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 ml-6 list-decimal space-y-1">{children}</ol>,
  li: ({ children }) => <li className="leading-7">{children}</li>,
  blockquote: ({ children }) => <blockquote className="my-4 border-l-2 pl-4 text-muted-foreground">{children}</blockquote>,
  hr: () => <hr className="my-6" />,
  table: ({ children }) => (
    <div tabIndex={0} className="my-4 overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b bg-muted/40 px-3 py-2 text-left font-medium">{children}</th>,
  td: ({ children }) => <td className="border-b px-3 py-2 align-top">{children}</td>,
  pre: ({ children }) => (
    <pre tabIndex={0} className="my-4 overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
      {children}
    </pre>
  ),
  code: ({ className, children }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : Children.toArray(children).some((c) => typeof c === "string" && c.includes("\n")) ? (
      <code>{children}</code>
    ) : (
      <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
    ),
  a: ({ href = "", children }) => (/^https?:/i.test(href) ? <ExternalTextLink href={href}>{children}</ExternalTextLink> : <>{children}</>),
  img: ({ src = "", alt = "" }) => (typeof src === "string" && /^https?:/i.test(src) ? <ImageLink href={src} alt={alt} /> : <>{alt}</>),
}

// Smaller headings and tighter lines, for text inside a box.
const COMPACT: Components = {
  h1: heading("h3", "mt-4 mb-1.5 text-base font-semibold"),
  h2: heading("h3", "mt-4 mb-1.5 text-base font-semibold"),
  h3: heading("h4", "mt-3 mb-1 font-semibold"),
  h4: heading("h4", "mt-3 mb-1 font-medium"),
  p: ({ children }) => <p className="my-2 leading-6">{children}</p>,
  ul: ({ children }) => <ul className="my-2 ml-5 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 ml-5 list-decimal space-y-1">{children}</ol>,
  li: ({ children }) => <li className="leading-6">{children}</li>,
  hr: () => <hr className="my-4" />,
}

/** Markdown as GitHub shows it. HTML inside the text is left out. */
export default function Markdown({ text, compact, components, className }: { text: string; compact?: boolean; components?: Components; className?: string }) {
  return (
    <div className={cn("*:first:mt-0 *:last:mb-0", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{ ...COMPONENTS, ...(compact && COMPACT), ...components }}>
        {/* GitHub callouts, as text that Markdown knows. */}
        {text.replace(/^> \[!(\w)(\w+)\]\r?\n> /gm, (_, first: string, rest: string) => `> **${first}${rest.toLowerCase()}:** `)}
      </ReactMarkdown>
    </div>
  )
}
