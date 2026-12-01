import { useId, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Loader2, Search, UserRound, X } from 'lucide-react'
import { http } from '@/shared/api/http'
import { TextInput } from '@/shared/ui/Field'
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue'
import { formatPhone } from '@/shared/lib/format'
import { cn } from '@/shared/lib/cn'
import type { Page } from '@/shared/types'

export interface CustomerHit {
  id: number
  first_name: string
  last_name: string
  phone: string
}

export const MIN_SEARCH_CHARS = 2

interface CustomerSearchProps {
  selected: CustomerHit | null
  onSelect: (customer: CustomerHit | null) => void
  error?: string
}

/**
 * Buscador de clientes existentes.
 *
 * - El texto vive en este componente: escribir no vuelve a renderizar el formulario que lo contiene.
 * - Consulta recién 350 ms después de la última tecla y a partir de 2 caracteres.
 * - Las respuestas de búsquedas anteriores se descartan (cada búsqueda tiene su propia clave de caché).
 * - Mientras busca conserva los resultados previos y muestra un indicador discreto sólo en esta área:
 *   el formulario no se desmonta, no pierde foco ni cambia de altura.
 */
export function CustomerSearch({ selected, onSelect, error }: CustomerSearchProps) {
  const [text, setText] = useState('')
  const term = useDebouncedValue(text.trim())
  const enabled = term.length >= MIN_SEARCH_CHARS
  const resultsId = useId()

  const hits = useQuery({
    queryKey: ['admin', 'customers', 'search', term],
    enabled,
    queryFn: ({ signal }) => http.get<Page<CustomerHit>>('/api/admin/customers', { q: term, page_size: 6, sort: 'name_asc' }, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })

  const pending = text.trim() !== term || (enabled && hits.isFetching)
  const items = enabled ? (hits.data?.items ?? []) : []

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-sm border border-emerald-300 bg-emerald-50 px-3 py-2.5">
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <UserRound className="size-4 shrink-0 text-emerald-800" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate font-semibold">
              {selected.first_name} {selected.last_name}
            </span>
            <span className="block text-xs text-ink-soft">{formatPhone(selected.phone)}</span>
          </span>
        </span>
        <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-1 text-sm font-semibold text-energy-dark hover:bg-orange-50" onClick={() => onSelect(null)}>
          <X className="size-4" aria-hidden /> Cambiar
        </button>
      </div>
    )
  }

  return (
    <div>
      <div className="relative">
        <TextInput
          label="Buscar cliente"
          placeholder="Nombre, apellido o teléfono"
          autoComplete="off"
          value={text}
          error={error}
          aria-controls={resultsId}
          onChange={(e) => setText(e.target.value)}
          className="[&_input]:pr-10"
        />
        <Search className="pointer-events-none absolute right-3 top-[2.45rem] size-4 text-neutral-400" aria-hidden />
      </div>
      <div id={resultsId} className="mt-2 min-h-[9.5rem] rounded-sm border border-neutral-200 bg-neutral-50/60" aria-live="polite" aria-busy={pending || undefined}>
        <div className="flex h-8 items-center justify-between border-b border-neutral-200 px-3 text-xs text-ink-soft">
          <span>{enabled ? `Resultados para “${term}”` : 'Resultados'}</span>
          {pending && enabled && (
            <span className="inline-flex items-center gap-1" data-testid="customer-search-indicator">
              <Loader2 className="size-3.5 animate-spin text-energy" aria-hidden /> Buscando…
            </span>
          )}
        </div>
        {!enabled ? (
          <p className="px-3 py-3 text-sm text-ink-soft">Escribí al menos {MIN_SEARCH_CHARS} letras o números para buscar.</p>
        ) : hits.error ? (
          <p className="px-3 py-3 text-sm text-red-700">No se pudo buscar. Probá de nuevo.</p>
        ) : items.length === 0 && !pending ? (
          <p className="px-3 py-3 text-sm text-ink-soft">Sin resultados. Podés cargarlo como cliente nuevo.</p>
        ) : (
          <ul className={cn('max-h-44 divide-y divide-neutral-200 overflow-y-auto', pending && 'opacity-70')}>
            {items.map((c) => (
              <li key={c.id}>
                <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-orange-50 focus-visible:bg-orange-50" onClick={() => onSelect(c)}>
                  <span className="font-semibold">
                    {c.first_name} {c.last_name}
                  </span>
                  <span className="shrink-0 text-xs text-ink-soft tabular-nums">{formatPhone(c.phone)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
