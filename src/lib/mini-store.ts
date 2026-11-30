import { useSyncExternalStore } from "react"

export function createStore<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(v: T) {
      value = v
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
  }
}

export function useStore<T>(s: { get: () => T; subscribe: (l: () => void) => () => void }) {
  return useSyncExternalStore(s.subscribe, s.get, s.get)
}
