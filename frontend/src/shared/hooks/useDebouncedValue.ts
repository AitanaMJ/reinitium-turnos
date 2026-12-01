import { useEffect, useState } from 'react'

export const SEARCH_DEBOUNCE_MS = 350

/** Devuelve `value` recién cuando dejó de cambiar durante `ms` milisegundos. */
export function useDebouncedValue<T>(value: T, ms = SEARCH_DEBOUNCE_MS): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}
