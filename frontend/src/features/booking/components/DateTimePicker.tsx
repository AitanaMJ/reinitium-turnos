import { useEffect, useMemo, useState } from 'react'
import { Calendar, monthRange, shiftMonth } from './Calendar'
import { useAvailableDays, useSlots } from '@/features/booking/api'
import { ErrorState } from '@/shared/ui/States'
import { AvailableTimeSlots } from '@/shared/ui/AvailableTimeSlots'
import { addDays, keyLabel, todayKey } from '@/shared/lib/format'
import type { Slot } from '@/shared/types'

interface Props {
  serviceId: number
  maxDaysAhead: number
  selectedDay: string | null
  selectedSlot: Slot | null
  onDayChange: (day: string) => void
  onSlotChange: (slot: Slot | null) => void
  token?: string
}

export function DateTimePicker({ serviceId, maxDaysAhead, selectedDay, selectedSlot, onDayChange, onSlotChange, token }: Props) {
  const today = todayKey()
  const minMonth = today.slice(0, 7)
  const maxMonth = addDays(today, maxDaysAhead).slice(0, 7)
  const [month, setMonth] = useState(selectedDay?.slice(0, 7) ?? minMonth)
  const { first, last } = monthRange(month)
  const days = useAvailableDays(serviceId, first, last, token)
  const slots = useSlots(serviceId, selectedDay, token)
  const available = useMemo(() => new Set(days.data ?? []), [days.data])

  // Si el mes actual no tiene días, avanzamos automáticamente al siguiente con disponibilidad (una vez).
  const [autoAdvanced, setAutoAdvanced] = useState(false)
  useEffect(() => {
    if (!autoAdvanced && days.isSuccess && days.data.length === 0 && month < maxMonth && !selectedDay) {
      setAutoAdvanced(true)
      setMonth(shiftMonth(month, 1))
    }
  }, [autoAdvanced, days.isSuccess, days.data, month, maxMonth, selectedDay])

  // Si el horario elegido dejó de estar disponible (otra persona lo reservó), lo deseleccionamos.
  useEffect(() => {
    if (selectedSlot && slots.data && !slots.data.some((s) => s.starts_at === selectedSlot.starts_at)) onSlotChange(null)
  }, [slots.data, selectedSlot, onSlotChange])

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
      <div>
        {days.error ? (
          <ErrorState error={days.error} onRetry={() => days.refetch()} />
        ) : (
          <Calendar
            month={month}
            onMonthChange={setMonth}
            minMonth={minMonth}
            maxMonth={maxMonth}
            available={available}
            selected={selectedDay}
            onSelect={(d) => {
              onDayChange(d)
              onSlotChange(null)
            }}
            loading={days.isLoading}
          />
        )}
        {days.isSuccess && days.data.length === 0 && (
          <p className="mt-4 text-sm text-ink-soft">No hay horarios libres este mes. Probá con el mes siguiente.</p>
        )}
      </div>

      <div aria-live="polite">
        {!selectedDay ? (
          <div className="flex h-full min-h-40 items-center justify-center border border-dashed border-carbon/20 p-6 text-center text-ink-soft">
            Elegí un día del calendario para ver los horarios disponibles.
          </div>
        ) : (
          <div>
            <p className="font-display text-xl font-bold uppercase tracking-wide">
              {keyLabel(selectedDay, { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
            <div className="mt-4">
              <AvailableTimeSlots
                variant="public"
                groupByPeriod
                slots={slots.data}
                value={selectedSlot?.starts_at ?? null}
                loading={slots.isLoading}
                error={slots.error}
                onRetry={() => slots.refetch()}
                onChange={onSlotChange}
                emptyMessage="Ya no quedan horarios para este día. Elegí otra fecha."
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
