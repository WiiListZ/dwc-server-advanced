import { CircleAlert, Eye, EyeOff } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { LogoIcon } from "@/components/brand"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage, post, type Account } from "@/lib/api"
import { passwordProblem, PASSWORD_HINT, usernameProblem, USERNAME_HINT } from "@/lib/credentials"
import { serverName, useSession } from "@/lib/hooks"

type Mode = "login" | "register" | "setup"

const COPY: Record<Mode, { title: string; description: string; submit: string }> = {
  login: { title: `Sign in to ${serverName()}`, description: "Enter your username and password.", submit: "Sign in" },
  register: { title: "Create an account", description: "With an account you can use Open Host and report players.", submit: "Create account" },
  setup: { title: "Create the owner account", description: "This first account runs the server and always has every right.", submit: "Create owner account" },
}

/** Where to go after signing in: only pages of this site are accepted. */
function nextPage(account?: Account): string {
  const fallback = account && account.role !== "player" ? "/panel" : "/"
  const next = new URLSearchParams(window.location.search).get("next")
  if (!next) return fallback
  try {
    const url = new URL(next, window.location.origin)
    if (url.origin !== window.location.origin || url.pathname.startsWith("/login")) return fallback
    return url.pathname + url.search + url.hash
  } catch {
    return fallback
  }
}

export function LoginPage() {
  const { session } = useSession()
  const [mode, setMode] = useState<Mode>(() => (new URLSearchParams(window.location.search).get("mode") === "register" ? "register" : "login"))
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [setupCode, setSetupCode] = useState("")
  const [problems, setProblems] = useState<{ username?: string; password?: string }>({})
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const usernameInput = useRef<HTMLInputElement>(null)
  const passwordInput = useRef<HTMLInputElement>(null)
  const creating = mode !== "login"
  const needsCode = mode === "setup" && !!session?.setup_code_required

  useEffect(() => {
    if (!session) return
    if (session.authenticated) window.location.replace(nextPage(session.account))
    else if (session.setup_required) setMode("setup")
  }, [session])

  const text = COPY[mode]
  useEffect(() => {
    document.title = `${text.submit} · ${serverName()}`
  }, [text])

  function switchMode(next: Mode) {
    setMode(next)
    setError("")
    setProblems({})
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (creating) {
      const found = { username: usernameProblem(username), password: passwordProblem(password) }
      setProblems(found)
      if (found.username) return usernameInput.current?.focus()
      if (found.password) return passwordInput.current?.focus()
    }
    setBusy(true)
    setError("")
    const endpoint = mode === "setup" ? "/api/panel/setup" : mode === "register" ? "/api/panel/register" : "/api/panel/login"
    try {
      const response = await post<{ account?: Account }>(endpoint, { username: username.trim(), password, ...(needsCode && { setup_code: setupCode.trim() }) })
      window.location.replace(nextPage(response.account))
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center py-10">
      <Card className="mx-4 w-full max-w-md shadow-2xs [--card-spacing:--spacing(6)]">
        <CardHeader className="mt-4 gap-4 text-center">
          <a href="/" className="mx-auto rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label="Home">
            <LogoIcon className="size-12" />
          </a>
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold text-balance">{text.title}</h1>
            <p className="text-sm text-pretty text-muted-foreground">{text.description}</p>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} noValidate={creating}>
            <FieldGroup>
              {error && (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertTitle>{mode === "login" ? "Sign in failed" : "The account was not created"}</AlertTitle>
                  <AlertDescription className="first-letter:uppercase">{error}</AlertDescription>
                </Alert>
              )}
              {needsCode && (
                <Field>
                  <FieldLabel htmlFor="setup-code">Setup code</FieldLabel>
                  <Input id="setup-code" required autoFocus autoComplete="off" spellCheck={false} className="font-mono uppercase" value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />
                  <FieldDescription>The server prints it in its console and log when it starts.</FieldDescription>
                </Field>
              )}
              <Field data-invalid={!!problems.username}>
                <FieldLabel htmlFor="username">Username</FieldLabel>
                <Input
                  ref={usernameInput}
                  id="username"
                  autoComplete="username"
                  required
                  autoFocus={!needsCode}
                  aria-invalid={!!problems.username}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value)
                    setProblems((p) => ({ ...p, username: undefined }))
                  }}
                />
                {problems.username ? <FieldError>{problems.username}</FieldError> : creating && <FieldDescription>{USERNAME_HINT}</FieldDescription>}
              </Field>
              <Field data-invalid={!!problems.password}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <InputGroup>
                  <InputGroupInput
                    ref={passwordInput}
                    id="password"
                    type={visible ? "text" : "password"}
                    required
                    autoComplete={creating ? "new-password" : "current-password"}
                    aria-invalid={!!problems.password}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      setProblems((p) => ({ ...p, password: undefined }))
                    }}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton size="icon-xs" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={() => setVisible((v) => !v)}>
                      {visible ? <EyeOff /> : <Eye />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
                {problems.password ? <FieldError>{problems.password}</FieldError> : creating && <FieldDescription>{PASSWORD_HINT}</FieldDescription>}
              </Field>
              <Button type="submit" className="w-full" disabled={busy || !session}>
                {busy && <Spinner />} {text.submit}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
        {mode !== "setup" && (
          <CardFooter className="justify-center gap-1 py-4 text-muted-foreground">
            {mode === "login" ? "No account yet?" : "Already have an account?"}
            <button type="button" className="rounded-sm font-medium text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => switchMode(mode === "login" ? "register" : "login")}>
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </CardFooter>
        )}
      </Card>
    </main>
  )
}
