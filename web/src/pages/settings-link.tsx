import { Check, Gamepad2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { PlayerIdInput, playerIdProblem } from "@/components/player-id-input"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Stepper, StepperContent, StepperDescription, StepperIndicator, StepperItem, StepperList, StepperSeparator, StepperTitle, StepperTrigger } from "@/components/ui/stepper"
import { errorMessage, post, type Account } from "@/lib/api"

const STEPS = [
  { value: "player", title: "Friend code", description: "Say which profile is yours" },
  { value: "code", title: "Code", description: "Read it on your console" },
]

/** Links a console in two steps: name a profile of it, then enter the code the game shows. */
export function ConsoleLinkSteps({ onLinked, onCancel }: { onLinked: (account?: Account) => void; onCancel?: () => void }) {
  const [identifier, setIdentifier] = useState("")
  const [nickname, setNickname] = useState("")
  const [pending, setPending] = useState<{ pid: number; nickname: string } | null>(null)
  const [code, setCode] = useState("")
  const [problem, setProblem] = useState("")
  const [busy, setBusy] = useState(false)
  const step = pending ? "code" : "player"

  async function start(event: React.FormEvent) {
    event.preventDefault()
    const found = playerIdProblem(identifier)
    if (found) return setProblem(found)
    setBusy(true)
    setProblem("")
    try {
      const response = await post<{ pid: number }>("/api/panel/link/start", { identifier, placeholder: nickname })
      setPending({ pid: response.pid, nickname })
      setCode("")
    } catch (error) {
      setProblem(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function complete(event: React.FormEvent) {
    event.preventDefault()
    if (!pending) return
    setBusy(true)
    setProblem("")
    try {
      const response = await post<{ account?: Account }>("/api/panel/link/complete", { pid: pending.pid, code, placeholder: pending.nickname })
      toast.success("Console linked")
      onLinked(response.account)
    } catch (error) {
      setProblem(errorMessage(error))
      setBusy(false)
    }
  }

  function back() {
    setPending(null)
    setProblem("")
  }

  return (
    <Stepper value={step} nonInteractive className="gap-6">
      <StepperList aria-label="Steps to link a console">
        {STEPS.map((item, i) => (
          <StepperItem key={item.value} value={item.value} completed={i === 0 && !!pending}>
            <StepperTrigger>
              <StepperIndicator>{(state) => (state === "completed" ? <Check /> : i + 1)}</StepperIndicator>
              <span className="grid gap-0.5">
                <StepperTitle>{item.title}</StepperTitle>
                <StepperDescription className="max-sm:hidden">{item.description}</StepperDescription>
              </span>
            </StepperTrigger>
            <StepperSeparator className="mx-4" />
          </StepperItem>
        ))}
      </StepperList>
      <StepperContent value="player">
        <form onSubmit={start}>
          <FieldGroup>
            <Field data-invalid={!!problem}>
              <FieldLabel htmlFor="link-identifier">Your friend code</FieldLabel>
              <PlayerIdInput
                id="link-identifier"
                autoFocus
                className="h-10"
                value={identifier}
                aria-invalid={!!problem}
                disabled={busy}
                onChange={(value) => {
                  setIdentifier(value)
                  setProblem("")
                }}
              />
              {problem ? <FieldError className="first-letter:uppercase">{problem}</FieldError> : <FieldDescription>From any online game on the console. One profile is enough to link them all.</FieldDescription>}
            </Field>
            <Field>
              <FieldLabel htmlFor="link-nickname">Console nickname (optional)</FieldLabel>
              <Input id="link-nickname" className="h-10" maxLength={80} placeholder="Living room Wii" value={nickname} onChange={(e) => setNickname(e.target.value)} />
              <FieldDescription>Only you see it.</FieldDescription>
            </Field>
            <div className="flex justify-end gap-2">
              {onCancel && (
                <Button type="button" variant="ghost" onClick={onCancel}>
                  Cancel
                </Button>
              )}
              <Button type="submit" disabled={busy}>
                {busy && <Spinner />} Send me the code
              </Button>
            </div>
          </FieldGroup>
        </form>
      </StepperContent>
      <StepperContent value="code">
        <form onSubmit={complete}>
          <FieldGroup>
            <Alert>
              <Gamepad2 />
              <AlertTitle>Go online with your game</AlertTitle>
              <AlertDescription>The game shows a six-digit code when profile {pending?.pid} logs in. If you are already online, leave and connect again.</AlertDescription>
            </Alert>
            <Field data-invalid={!!problem}>
              <FieldLabel htmlFor="link-code">Code on your console</FieldLabel>
              <Input
                id="link-code"
                autoFocus
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                aria-invalid={!!problem}
                className="h-12 text-center font-mono text-2xl tracking-[0.4em] md:text-2xl"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, ""))
                  setProblem("")
                }}
              />
              {problem && <FieldError className="first-letter:uppercase">{problem}</FieldError>}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={back}>
                Back
              </Button>
              <Button type="submit" disabled={busy || code.length < 6}>
                {busy && <Spinner />} Link console
              </Button>
            </div>
          </FieldGroup>
        </form>
      </StepperContent>
    </Stepper>
  )
}
