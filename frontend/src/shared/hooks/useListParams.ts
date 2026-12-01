import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'

/**
 * Estado de un listado (filtros, orden y página) guardado en la URL: sobrevive a recargas, a ir y
 * volver desde una ficha, y se puede compartir. Cambiar un filtro u orden vuelve a la página 1;
 * cambiar de página conserva filtros y orden.
 */
export function useListParams<T extends Record<string, string>>(defaults: T) {
  const [params, setParams] = useSearchParams()
  const serialized = params.toString()

  const values = useMemo(() => {
    const current = new URLSearchParams(serialized)
    const out = { ...defaults }
    for (const key of Object.keys(defaults) as (keyof T)[]) {
      const v = current.get(key as string)
      if (v !== null) out[key] = v as T[keyof T]
    }
    return out
    // `defaults` es un objeto literal estable por pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized])

  const page = Math.max(1, Number(new URLSearchParams(serialized).get('page')) || 1)

  const set = useCallback(
    (patch: Partial<T>) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === '' || v === defaults[k]) next.delete(k)
            else next.set(k, String(v))
          }
          next.delete('page')
          return next
        },
        { replace: true },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setParams],
  )

  const setPage = useCallback(
    (p: number) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (p <= 1) next.delete('page')
          else next.set('page', String(p))
          return next
        },
        { replace: true },
      ),
    [setParams],
  )

  const reset = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams])
  const isFiltered = (Object.keys(defaults) as (keyof T)[]).some((k) => values[k] !== defaults[k])

  return { values, page, set, setPage, reset, isFiltered }
}
