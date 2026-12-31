import { ThemeProvider } from "next-themes"
import type { CSSProperties, ReactNode } from "react"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import type { ToasterProps } from "sonner"

import { ConfirmProvider } from "@/components/confirm"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"

import "@/index.css"

// Toasts use the font and the surfaces of the site; the icon carries the outcome.
const TOAST: ToasterProps["toastOptions"] = {
  style: {
    fontFamily: "var(--font-sans)",
    "--toast-close-button-start": "auto",
    "--toast-close-button-end": "0",
    "--toast-close-button-transform": "translate(35%, -35%)",
  } as CSSProperties,
  classNames: {
    description: "text-muted-foreground!",
    success: "[&_[data-icon]]:text-success",
    error: "[&_[data-icon]]:text-destructive",
    warning: "[&_[data-icon]]:text-warning",
    info: "[&_[data-icon]]:text-muted-foreground",
  },
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange storageKey="wfc-theme">
      <TooltipProvider delayDuration={200}>
        <ConfirmProvider>
          {children}
          <Toaster closeButton position="bottom-right" toastOptions={TOAST} />
        </ConfirmProvider>
      </TooltipProvider>
    </ThemeProvider>
  )
}

export function mount(node: ReactNode) {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppProviders>{node}</AppProviders>
    </StrictMode>,
  )
}
