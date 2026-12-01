import { Loader2 } from 'lucide-react'
import { ErrorState } from '@/shared/ui/States'
import { cn } from '@/shared/lib/cn'
import type { Slot } from '@/shared/types'

const DENSE_THRESHOLD = 16

export interface TimeSlot extends Slot {
  /** false = se muestra deshabilitado (ocupado). Por defecto los horarios recibidos están libres. */
  available?: boolean
}

interface AvailableTimeSlotsProps {
  slots: TimeSlot[] | undefined
  /** `starts_at` del horario elegido. */
  value: string | null
  onChange: (slot: TimeSlot) => void
  loading?: boolean
  /** Refresco en segundo plano: indicador discreto sin ocultar la grilla. */
  refreshing?: boolean
  error?: unknown
  onRetry?: () => void
  legend?: string
  emptyMessage?: string
  /** Agrupa en Mañana / Tarde (sitio público). */
  groupByPeriod?: boolean
  /** Oculta horarios que ya pasaron (por defecto sí). */
  hidePast?: boolean
  /** Muestra sólo horarios que ya terminaron (carga de sesiones realizadas). */
  onlyEnded?: boolean
  variant?: 'admin' | 'public'
  now?: Date
}

/**
 * Grilla de horarios disponibles obtenidos del backend. La disponibilidad (duración, descansos,
 * tiempos de preparación y recursos libres) la calcula el servidor; este componente sólo la muestra.
 */
export function AvailableTimeSlots({
  slots,
  value,
  onChange,
  loading,
  refreshing,
  error,
  onRetry,
  legend = 'Horarios disponibles',
  emptyMessage = 'No hay horarios disponibles para esta fecha.',
  groupByPeriod = false,
  hidePast = true,
  onlyEnded = false,
  variant = 'admin',
  now = new Date(),
}: AvailableTimeSlotsProps) {
  const isPublic = variant === 'public'
  const baseCols = isPublic ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))]'

  if (loading) {
    return (
      <div role="status" aria-label="Cargando horarios" className={cn('grid gap-2', baseCols)}>
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className={cn('animate-pulse rounded-sm bg-neutral-200/70', isPublic ? 'h-12' : 'h-10')} />
        ))}
      </div>
    )
  }
  if (error) return <ErrorState error={error} onRetry={onRetry} />

  const visible = (slots ?? []).filter((s) =>
    onlyEnded ? new Date(s.ends_at) <= now : !hidePast || new Date(s.starts_at) >= now,
  )
  if (visible.length === 0) {
    return <p className={cn('text-sm', isPublic ? 'text-ink-soft' : 'rounded-sm border border-dashed border-neutral-300 p-3 text-ink-soft')}>{emptyMessage}</p>
  }

  // Con intervalos cortos (p. ej. cada 5 min) hay muchos horarios: se agrupan por franja y la
  // grilla se compacta para no saturar la pantalla.
  const dense = visible.length > DENSE_THRESHOLD
  const cols = dense
    ? isPublic
      ? 'grid-cols-4 sm:grid-cols-6'
      : 'grid-cols-[repeat(auto-fill,minmax(4rem,1fr))]'
    : baseCols
  const groups = groupByPeriod || dense
    ? [
        { label: 'Mañana', items: visible.filter((s) => Number(s.label.slice(0, 2)) < 13) },
        { label: 'Tarde', items: visible.filter((s) => Number(s.label.slice(0, 2)) >= 13) },
      ].filter((g) => g.items.length)
    : [{ label: legend, items: visible }]

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <fieldset key={group.label}>
          <legend
            className={cn(
              'mb-2 flex items-center gap-2',
              isPublic ? 'text-xs font-bold uppercase tracking-[0.2em] text-ink-soft' : 'text-sm font-semibold',
            )}
          >
            {group.label}
            {refreshing && <Loader2 className="size-3.5 animate-spin text-energy" aria-label="Actualizando horarios" />}
          </legend>
          <div className={cn('grid gap-2', cols)}>
            {group.items.map((slot) => {
              const selected = value === slot.starts_at
              const unavailable = slot.available === false
              return (
                <button
                  key={slot.starts_at}
                  type="button"
                  disabled={unavailable}
                  aria-pressed={selected}
                  aria-label={unavailable ? `${slot.label} (no disponible)` : slot.label}
                  onClick={() => onChange(slot)}
                  className={cn(
                    'rounded-sm border font-bold tabular-nums transition-colors focus-visible:outline-offset-2',
                    isPublic ? (dense ? 'h-10 font-display text-base' : 'h-12 font-display text-lg') : dense ? 'h-9 text-sm' : 'h-10 text-sm',
                    selected
                      ? 'border-energy bg-energy text-carbon'
                      : unavailable
                        ? 'cursor-not-allowed border-neutral-200 bg-neutral-100 text-neutral-400 line-through'
                        : isPublic
                          ? 'border-carbon/15 bg-white text-carbon hover:border-carbon'
                          : 'border-neutral-300 bg-white text-carbon hover:border-energy hover:bg-orange-50',
                  )}
                >
                  {slot.label}
                </button>
              )
            })}
          </div>
        </fieldset>
      ))}
    </div>
  )
}
