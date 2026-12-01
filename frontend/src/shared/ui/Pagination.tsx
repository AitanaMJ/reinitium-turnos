import { useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/shared/lib/cn'

export const PAGE_SIZE = 10

/** Números de página a mostrar, con elipsis: 1 … 4 5 6 … 12. */
export function pageItems(page: number, pages: number): (number | 'gap')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const set = new Set([1, pages, page - 1, page, page + 1])
  if (page <= 3) [2, 3, 4].forEach((p) => set.add(p))
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((p) => set.add(p))
  const sorted = [...set].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b)
  const out: (number | 'gap')[] = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1]! > 1) out.push('gap')
    out.push(p)
  })
  return out
}

/** Si la página actual quedó vacía (p. ej. se eliminó el último registro), vuelve a la última válida. */
export function useClampPage(page: number, total: number | undefined, pageSize: number, setPage: (p: number) => void) {
  useEffect(() => {
    if (total === undefined) return
    const last = Math.max(1, Math.ceil(total / pageSize))
    if (page > last) setPage(last)
  }, [page, total, pageSize, setPage])
}

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  /** Sustantivo plural de los registros (ej. "turnos"). */
  noun?: string
  className?: string
}

export function Pagination({ page, pageSize, total, onPageChange, noun = 'registros', className }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const btn =
    'inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-sm border px-2 text-sm font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40'

  return (
    <div className={cn('mt-4 flex flex-col gap-3 border-t border-neutral-100 pt-4 sm:flex-row sm:items-center sm:justify-between', className)}>
      <p className="text-sm text-ink-soft" aria-live="polite">
        Mostrando <strong className="text-carbon tabular-nums">{from}–{to}</strong> de{' '}
        <strong className="text-carbon tabular-nums">{total}</strong> {noun}
      </p>
      {pages > 1 && (
        <nav aria-label="Paginación" className="flex flex-wrap items-center gap-1">
          <button type="button" className={cn(btn, 'border-neutral-300 bg-white hover:border-carbon')} disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
            <ChevronLeft className="size-4" aria-hidden /> <span className="max-[380px]:sr-only">Anterior</span>
          </button>
          {pageItems(page, pages).map((p, i) =>
            p === 'gap' ? (
              <span key={`gap${i}`} className="px-1 text-ink-soft" aria-hidden>
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                aria-label={`Página ${p}`}
                aria-current={p === page ? 'page' : undefined}
                className={cn(btn, p === page ? 'border-energy bg-energy text-carbon' : 'border-neutral-300 bg-white hover:border-carbon')}
                onClick={() => p !== page && onPageChange(p)}
              >
                {p}
              </button>
            ),
          )}
          <button type="button" className={cn(btn, 'border-neutral-300 bg-white hover:border-carbon')} disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
            <span className="max-[380px]:sr-only">Siguiente</span> <ChevronRight className="size-4" aria-hidden />
          </button>
        </nav>
      )}
    </div>
  )
}
