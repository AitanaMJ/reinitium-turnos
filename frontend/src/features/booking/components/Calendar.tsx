import { useMemo, useRef, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, keyLabel, weekdayOf } from '@/shared/lib/format'
import { cn } from '@/shared/lib/cn'

interface CalendarProps {
  month: string // YYYY-MM
  onMonthChange: (month: string) => void
  minMonth: string
  maxMonth: string
  available: Set<string>
  selected: string | null
  onSelect: (day: string) => void
  loading?: boolean
}

const HEAD = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const HEAD_FULL = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return d.toISOString().slice(0, 7)
}

export function monthRange(month: string): { first: string; last: string } {
  const first = `${month}-01`
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1)
  return { first, last }
}

/** Calendario mensual accesible (grid ARIA, navegación con flechas, Home/End, PageUp/PageDown). */
export function Calendar({ month, onMonthChange, minMonth, maxMonth, available, selected, onSelect, loading }: CalendarProps) {
  const gridRef = useRef<HTMLDivElement>(null)
  const { first, last } = monthRange(month)

  const cells = useMemo(() => {
    const lead = weekdayOf(first)
    const days: (string | null)[] = Array.from({ length: lead }, () => null)
    for (let d = first; d <= last; d = addDays(d, 1)) days.push(d)
    while (days.length % 7) days.push(null)
    return days
  }, [first, last])

  const focusable = selected && selected.startsWith(month) && available.has(selected)
    ? selected
    : cells.find((d) => d && available.has(d)) ?? null

  const focusDay = (day: string) => {
    if (!day.startsWith(month)) {
      const target = day.slice(0, 7)
      if (target < minMonth || target > maxMonth) return
      onMonthChange(target)
      return
    }
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, day: string) => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (e.key in moves) {
      e.preventDefault()
      focusDay(addDays(day, moves[e.key]!))
    } else if (e.key === 'Home') {
      e.preventDefault()
      focusDay(addDays(day, -weekdayOf(day)))
    } else if (e.key === 'End') {
      e.preventDefault()
      focusDay(addDays(day, 6 - weekdayOf(day)))
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault()
      const next = shiftMonth(month, e.key === 'PageUp' ? -1 : 1)
      if (next >= minMonth && next <= maxMonth) onMonthChange(next)
    }
  }

  const title = keyLabel(first, { month: 'long', year: 'numeric' })

  return (
    <div className="select-none">
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onMonthChange(shiftMonth(month, -1))}
          disabled={month <= minMonth}
          className="grid size-10 place-items-center border border-carbon/15 hover:border-carbon disabled:opacity-30"
          aria-label="Mes anterior"
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <p className="font-display text-xl font-bold uppercase tracking-wide" aria-live="polite">
          {title}
        </p>
        <button
          type="button"
          onClick={() => onMonthChange(shiftMonth(month, 1))}
          disabled={month >= maxMonth}
          className="grid size-10 place-items-center border border-carbon/15 hover:border-carbon disabled:opacity-30"
          aria-label="Mes siguiente"
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>
      <div ref={gridRef} role="grid" aria-label={`Calendario de ${title}`} aria-busy={loading || undefined}>
        <div role="row" className="grid grid-cols-7 gap-1 pb-2">
          {HEAD.map((h, i) => (
            <span key={i} role="columnheader" aria-label={HEAD_FULL[i]} className="text-center text-xs font-bold uppercase text-ink-soft">
              {h}
            </span>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, row) => (
          <div role="row" key={row} className="grid grid-cols-7 gap-1">
            {cells.slice(row * 7, row * 7 + 7).map((day, i) => {
              if (!day) return <span key={i} role="gridcell" />
              const isAvailable = available.has(day)
              const isSelected = day === selected
              return (
                <span role="gridcell" key={day} aria-selected={isSelected || undefined}>
                  <button
                    type="button"
                    data-day={day}
                    disabled={!isAvailable}
                    tabIndex={day === focusable ? 0 : -1}
                    onClick={() => onSelect(day)}
                    onKeyDown={(e) => onKeyDown(e, day)}
                    aria-label={`${keyLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })}${isAvailable ? ', con horarios disponibles' : ', sin disponibilidad'}`}
                    aria-pressed={isSelected}
                    className={cn(
                      'relative grid aspect-square w-full place-items-center text-[0.95rem] font-semibold tabular-nums transition-colors',
                      isSelected
                        ? 'bg-energy text-carbon'
                        : isAvailable
                          ? 'bg-white text-carbon hover:bg-carbon hover:text-ice'
                          : 'cursor-not-allowed text-neutral-300',
                      loading && 'animate-pulse',
                    )}
                  >
                    {Number(day.slice(8))}
                    {isAvailable && !isSelected && <span className="absolute bottom-1.5 size-1 rounded-full bg-energy" aria-hidden />}
                  </button>
                </span>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
