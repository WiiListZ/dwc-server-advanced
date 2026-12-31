import { useEffect, useSyncExternalStore } from "react"

import { api } from "@/lib/api"

// The server talks about games by their GameSpy name ("mariokartwii"). Titles
// are looked up once per name and shared by every component.
const titles = new Map<string, string>()
const requested = new Set<string>()
const listeners = new Set<() => void>()
let queue: string[] = []
let version = 0

const BATCH = 50

function flush() {
  const names = queue
  queue = []
  for (let i = 0; i < names.length; i += BATCH) {
    const batch = names.slice(i, i + BATCH)
    api<Record<string, string>>(`/api/public/game-names?${batch.map((name) => `name=${encodeURIComponent(name)}`).join("&")}`)
      .then((found) => {
        for (const [name, title] of Object.entries(found)) titles.set(name, title)
        version += 1
        listeners.forEach((notify) => notify())
      })
      // The GameSpy name stays on screen; a later render asks again.
      .catch(() => batch.forEach((name) => requested.delete(name)))
  }
}

function request(names: string[]) {
  const missing = names.filter((name) => name && !requested.has(name))
  if (!missing.length) return
  if (!queue.length) queueMicrotask(flush)
  for (const name of missing) {
    requested.add(name)
    queue.push(name)
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const titleOf = (name?: string) => (name && titles.get(name)) || name || ""

/** Returns a lookup from GameSpy name to title, for the given names. */
export function useGameTitles(names: (string | undefined)[]): (name?: string) => string {
  useSyncExternalStore(subscribe, () => version)
  const key = [...new Set(names.filter((name): name is string => !!name))].sort().join("\n")
  useEffect(() => {
    if (key) request(key.split("\n"))
  }, [key])
  return titleOf
}

export function useGameTitle(name?: string): string {
  return useGameTitles([name])(name)
}
