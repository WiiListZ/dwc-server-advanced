import { useGameTitle } from "@/lib/games"

/** Title of a game, with its GameSpy name as a tooltip. */
export function GameName({ name, fallback = "Unknown game", className }: { name?: string; fallback?: string; className?: string }) {
  const title = useGameTitle(name)
  return (
    <span className={className} title={title && title !== name ? name : undefined}>
      {title || fallback}
    </span>
  )
}
