import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react'
import { useAdminSlots, useStartCheck } from '@/features/appointments/api'
import { Checkbox } from '@/shared/ui/Field'
import { DatePicker } from '@/shared/ui/DatePicker'
import { TimePicker } from '@/shared/ui/TimePicker'
import { AvailableTimeSlots } from '@/shared/ui/AvailableTimeSlots'
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue'
import { localToIso, todayKey } from '@/shared/lib/format'
import { cn } from '@/shared/lib/cn'

interface Props {
  serviceId: number | null
  date: string
  onDateChange: (d: string) => void
  /** Inicio elegido (ISO con zona) o null. */
  value: string | null
  onChange: (iso: string | null) => void
  /** Horario excepcional: fuera del horario de atención, descansos o bloqueos (nunca superposiciones). */
  outside: boolean
  onOutsideChange: (v: boolean) => void
  excludeId?: number
  dateError?: string
  timeError?: string
  /** Sesión ya realizada: fechas hasta hoy y sugerencias que ya terminaron. */
  realized?: boolean
}

const timeOf = (iso: string | null) => (iso ? iso.slice(11, 16) : '')

/**
 * Fecha + hora de inicio para el panel. La hora es SIEMPRE editable y admite cualquier minuto
 * (17:05, 17:23…); la grilla calculada por el backend son sólo "Horarios sugeridos" que completan
 * el campo. Un indicador discreto consulta la disponibilidad exacta mientras se escribe; la
 * validación definitiva la hace el servidor al guardar.
 */
export function SlotSelector({ serviceId, date, onDateChange, value, onChange, outside, onOutsideChange, excludeId, dateError, timeError, realized = false }: Props) {
  const slots = useAdminSlots(serviceId, date || null, excludeId, realized)
  // La hora vive aquí para no perderla si todavía falta la fecha (y no se pisa al cambiar la fecha).
  const [time, setTime] = useState(timeOf(value))
  const emitted = useRef(value)
  useEffect(() => {
    if (value === emitted.current) return
    emitted.current = value
    setTime(timeOf(value))
  }, [value])

  const emit = (d: string, t: string) => {
    const iso = d && t ? localToIso(d, t) : null
    emitted.current = iso
    onChange(iso)
  }

  const debounced = useDebouncedValue(value)
  const check = useStartCheck(serviceId, debounced, { excludeId, includePast: realized, outside })
  const pending = Boolean(value) && (value !== debounced || check.isFetching)

  return (
    <div className="space-y-4">
      <DatePicker
        label="Fecha"
        required
        value={date}
        min={realized ? undefined : todayKey()}
        max={realized ? todayKey() : undefined}
        hint={realized ? 'Sesiones ya realizadas: hasta hoy.' : undefined}
        error={dateError}
        onChange={(d) => {
          onDateChange(d)
          emit(d, time)
        }}
      />

      <div>
        <TimePicker
          label="Hora de inicio"
          required
          step={15}
          value={time}
          error={timeError}
          hint="Formato 24 h. Podés escribir cualquier minuto (ej. 17:05) o elegir un horario sugerido."
          onChange={(t) => {
            setTime(t)
            emit(date, t)
          }}
        />
        {/* Altura fija: el indicador nunca desplaza el formulario. */}
        <p role="status" aria-live="polite" className="mt-1.5 flex min-h-5 items-center gap-1.5 text-sm">
          {!serviceId || !value ? null : pending && !check.data ? (
            <span className="flex items-center gap-1.5 text-ink-soft">
              <Loader2 className="size-3.5 animate-spin" aria-hidden /> Verificando disponibilidad…
            </span>
          ) : check.data ? (
            <span className={cn('flex items-center gap-1.5 font-medium', check.data.available ? 'text-emerald-700' : 'text-amber-700', pending && 'opacity-60')}>
              {check.data.available ? <CheckCircle2 className="size-4" aria-hidden /> : <CircleAlert className="size-4" aria-hidden />}
              {check.data.message}
            </span>
          ) : null}
        </p>
      </div>

      {!serviceId || !date ? (
        <div>
          <p className="mb-2 text-sm font-semibold">Horarios sugeridos</p>
          <p className="rounded-sm border border-dashed border-neutral-300 p-3 text-sm text-ink-soft">Elegí servicio y fecha para ver horarios sugeridos.</p>
        </div>
      ) : (
        <AvailableTimeSlots
          slots={slots.data}
          value={value}
          loading={slots.isLoading}
          refreshing={slots.isFetching && !slots.isLoading}
          error={slots.error}
          onRetry={() => slots.refetch()}
          onChange={(s) => {
            const t = s.label
            setTime(t)
            emit(date, t)
          }}
          hidePast={!realized}
          onlyEnded={realized}
          legend="Horarios sugeridos"
          emptyMessage={
            realized
              ? 'No hay horarios sugeridos ya transcurridos ese día. Igual podés escribir la hora exacta.'
              : 'No hay horarios sugeridos ese día. Igual podés escribir una hora exacta: se valida al guardar.'
          }
        />
      )}

      <Checkbox
        label="Horario excepcional: permitir el turno fuera del horario de atención, en un descanso o sobre un bloqueo. Igual se valida que no se superponga con otro turno."
        checked={outside}
        onChange={(e) => onOutsideChange(e.target.checked)}
      />
    </div>
  )
}
