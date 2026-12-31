import { ChevronDown } from "lucide-react"
import { useState, type ComponentProps, type ReactNode } from "react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { MaskInput, type MaskPattern } from "@/components/ui/mask-input"

type Kind = "fc" | "pid"

const FRIEND_CODE: MaskPattern = {
  pattern: "####-####-####",
  transform: (value) => value.replace(/\D/g, ""),
  validate: (value) => value.replace(/\D/g, "").length === 12,
}

const KINDS: Record<Kind, { label: string; placeholder: string }> = {
  fc: { label: "Friend code", placeholder: "1234-5678-9012" },
  pid: { label: "Profile ID", placeholder: "1000000001" },
}

/** What is wrong with the text of a PlayerIdInput, or an empty string. */
export function playerIdProblem(value: string): string {
  if (/^\d{1,10}$/.test(value) || /^\d{4}-\d{4}-\d{4}$/.test(value)) return ""
  return value.includes("-") || value.length > 10 ? "A friend code has 12 digits." : "Enter a friend code or a profile ID."
}

/** Takes the friend code of a player, with its dashes added while typing, or the profile ID for those who know it. */
export function PlayerIdInput({
  value,
  onChange,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof InputGroupInput>, "value" | "onChange"> & { value: string; onChange: (value: string) => void; children?: ReactNode }) {
  const [kind, setKind] = useState<Kind>("fc")
  const input = { ...props, inputMode: "numeric" as const, autoComplete: "off", spellCheck: false, placeholder: KINDS[kind].placeholder, className: "px-1.5 font-mono" }
  return (
    <InputGroup className={className}>
      <InputGroupAddon>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <InputGroupButton disabled={props.disabled} aria-label={`Type of code: ${KINDS[kind].label}`}>
              {KINDS[kind].label} <ChevronDown />
            </InputGroupButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={kind}
              onValueChange={(next) => {
                setKind(next as Kind)
                onChange("")
              }}
            >
              {(Object.keys(KINDS) as Kind[]).map((id) => (
                <DropdownMenuRadioItem key={id} value={id}>
                  {KINDS[id].label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </InputGroupAddon>
      {kind === "fc" ? (
        // The group draws the frame of the field, so the mask must not bring its own.
        <MaskInput
          asChild
          mask={FRIEND_CODE}
          value={value}
          onValueChange={(masked) => onChange(masked)}
          className="rounded-none border-0 bg-transparent ring-0 focus-visible:ring-0 dark:bg-transparent"
        >
          <InputGroupInput {...input} data-slot="input-group-control" />
        </MaskInput>
      ) : (
        <InputGroupInput {...input} maxLength={10} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} />
      )}
      {children}
    </InputGroup>
  )
}
