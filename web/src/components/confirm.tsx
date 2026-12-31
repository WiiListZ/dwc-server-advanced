import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react"

import { FormDialog } from "@/components/form-dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"

type ConfirmOptions = {
  title: string
  description?: ReactNode
  confirmLabel?: string
  destructive?: boolean
}

type PromptOptions = {
  title: string
  description?: ReactNode
  label: string
  placeholder?: string
  confirmLabel?: string
  maxLength?: number
}

type ConfirmContextValue = {
  confirm: (options: ConfirmOptions) => Promise<boolean>
  prompt: (options: PromptOptions) => Promise<string | null>
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null)

// ConfirmProvider replaces window.confirm/window.prompt with shadcn dialogs.
export function ConfirmProvider({ children }: { children: ReactNode }) {
  // The options outlive the open state, so the text stays while a dialog closes.
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [promptState, setPromptState] = useState<PromptOptions | null>(null)
  const [promptOpen, setPromptOpen] = useState(false)
  const [promptValue, setPromptValue] = useState("")
  const resolver = useRef<((value: boolean) => void) | null>(null)
  const promptResolver = useRef<((value: string | null) => void) | null>(null)

  const confirm = useCallback((options: ConfirmOptions) => {
    resolver.current?.(false)
    setConfirmState(options)
    setConfirmOpen(true)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const prompt = useCallback((options: PromptOptions) => {
    setPromptValue("")
    promptResolver.current?.(null)
    setPromptState(options)
    setPromptOpen(true)
    return new Promise<string | null>((resolve) => {
      promptResolver.current = resolve
    })
  }, [])

  const closeConfirm = (value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
    setConfirmOpen(false)
  }

  const closePrompt = (value: string | null) => {
    promptResolver.current?.(value)
    promptResolver.current = null
    setPromptOpen(false)
  }

  return (
    <ConfirmContext.Provider value={{ confirm, prompt }}>
      {children}
      <AlertDialog open={confirmOpen} onOpenChange={(open) => !open && closeConfirm(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmState?.title}</AlertDialogTitle>
            {confirmState?.description && <AlertDialogDescription>{confirmState.description}</AlertDialogDescription>}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => closeConfirm(false)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={confirmState?.destructive ? "destructive" : "default"}
              onClick={() => closeConfirm(true)}
            >
              {confirmState?.confirmLabel ?? "Continue"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <FormDialog
        open={promptOpen}
        onClose={() => closePrompt(null)}
        title={promptState?.title ?? ""}
        description={promptState?.description}
        submitLabel={promptState?.confirmLabel ?? "Submit"}
        disabled={!promptValue.trim()}
        onSubmit={() => closePrompt(promptValue.trim())}
      >
        <Field>
          <FieldLabel htmlFor="prompt-value">{promptState?.label}</FieldLabel>
          <Textarea id="prompt-value" autoFocus value={promptValue} maxLength={promptState?.maxLength} placeholder={promptState?.placeholder} onChange={(event) => setPromptValue(event.target.value)} />
          {promptState?.maxLength && (
            <FieldDescription>
              {promptValue.length}/{promptState.maxLength}
            </FieldDescription>
          )}
        </Field>
      </FormDialog>
    </ConfirmContext.Provider>
  )
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext)
  if (!ctx) throw new Error("useConfirm must be used inside ConfirmProvider")
  return ctx
}
