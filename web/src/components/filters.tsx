import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { BanFilter } from "@/lib/format"
import { cn } from "@/lib/utils"

export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  className?: string
}) {
  return <Input type="search" className={cn("w-full sm:w-64", className)} value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
}

/** One choice out of a few, which narrows down the list next to it. */
export function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string; hidden?: boolean }[]
  className?: string
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger className={cn("w-full sm:w-40", className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options
          .filter((option) => !option.hidden)
          .map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  )
}

export function BanFilterSelect({ value, onChange, showMine }: { value: BanFilter; onChange: (v: BanFilter) => void; showMine: boolean }) {
  return (
    <FilterSelect
      label="Show"
      value={value}
      onChange={onChange}
      options={[
        { value: "all", label: "All records" },
        { value: "active", label: "Active bans" },
        { value: "expired", label: "Expired" },
        { value: "revoked", label: "Revoked" },
        { value: "kick", label: "Room kicks" },
        { value: "mine", label: "Mine", hidden: !showMine },
      ]}
    />
  )
}

export type RoomFilter = "all" | "public" | "private"

export function RoomFilterSelect({ value, onChange }: { value: RoomFilter; onChange: (v: RoomFilter) => void }) {
  return (
    <FilterSelect
      label="Show"
      value={value}
      onChange={onChange}
      options={[
        { value: "all", label: "All rooms" },
        { value: "public", label: "Public" },
        { value: "private", label: "Private" },
      ]}
    />
  )
}
