// Same rules as newAccountProblem in api/security.go, checked before sending.
export const USERNAME_HINT = "Letters, digits, spaces, dots, dashes and underscores."
export const PASSWORD_HINT = "From 8 to 72 characters."

const bytes = (value: string) => new TextEncoder().encode(value).length

export function usernameProblem(value: string): string | undefined {
  const username = value.trim()
  if (!username) return "Choose a username."
  if (bytes(username) > 64) return "Use a shorter username, up to 64 characters."
  if (!/^[\p{L}\p{Nd} ._-]+$/u.test(username)) return "Use only letters, digits, spaces, dots, dashes and underscores."
}

export function passwordProblem(password: string): string | undefined {
  const length = bytes(password)
  if (length < 8) return "Use at least 8 characters."
  if (length > 72) return "Use at most 72 characters."
}
