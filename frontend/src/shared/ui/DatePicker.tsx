import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { DayPicker } from 'react-day-picker'
import { es } from 'react-day-picker/locale'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { FieldShell, inputBase } from '@/shared/ui/Field'
import { FloatingPanel } from '@/shared/ui/FloatingPanel'
import { cn } from '@/shared/lib/cn'
import { todayKey } from '@/shared/lib/format'
import {
  formatDisplayDate,
  keyToLocalDate,
  localDateToKey,
  maskDateInput,
  parseDisplayDate,
} from '@/shared/lib/dates'

const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth()
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export interface DatePickerProps {
  label: string
  /** Fecha en formato de la API (`YYYY-MM-DD`) o '' si está vacía. */
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  name?: string
  /** Límites inclusivos (`YYYY-MM-DD`). */
  min?: string
  max?: string
  /** Fechas puntuales no seleccionables (además de min/max). */
  isDateDisabled?: (key: string) => boolean
  /** Muestra "Limpiar". Por defecto, cuando el campo no es obligatorio. */
  clearable?: boolean
  required?: boolean
  disabled?: boolean
  error?: string
  hint?: string
  className?: string
}

type View = 'days' | 'months'

/**
 * Selector de fecha de REINITIUM: campo DD/MM/AAAA editable + calendario desplegable.
 * Semana desde el lunes, español, teclado completo (flechas, PageUp/PageDown, Inicio/Fin, Escape).
 */
export const DatePicker = forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
  { label, value, onChange, onBlur, name, min, max, isDateDisabled, clearable, required, disabled, error, hint, className },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  useImperativeHandle(ref, () => inputRef.current!)
  const panelId = useId()

  const [text, setText] = useState(formatDisplayDate(value))
  const [localError, setLocalError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>('days')
  const [month, setMonth] = useState<Date>(() => keyToLocalDate(value || todayKey()))

  // Sincroniza el texto cuando el valor cambia desde afuera (filtros, reset del formulario…).
  useEffect(() => {
    if (parseDisplayDate(text) !== (value || null)) {
      setText(formatDisplayDate(value))
      setLocalError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const today = todayKey()
  const outOfRange = useCallback(
    (key: string) => (min ? key < min : false) || (max ? key > max : false) || Boolean(isDateDisabled?.(key)),
    [min, max, isDateDisabled],
  )
  const canClear = (clearable ?? !required) && Boolean(value || text)

  const commit = (raw: string): boolean => {
    const t = raw.trim()
    if (!t) {
      setLocalError(null)
      if (value) onChange('')
      return true
    }
    const key = parseDisplayDate(t)
    if (!key) {
      setLocalError('Fecha inválida. Usá el formato DD/MM/AAAA.')
      return false
    }
    if (outOfRange(key)) {
      setLocalError('Esa fecha no está disponible.')
      return false
    }
    setLocalError(null)
    setText(formatDisplayDate(key))
    if (key !== value) onChange(key)
    return true
  }

  const openCalendar = () => {
    if (disabled) return
    const k = parseDisplayDate(text) ?? (value || today)
    setMonth(keyToLocalDate(k))
    setView('days')
    setOpen(true)
  }
  const close = (focus: 'input' | 'toggle' | 'none' = 'toggle') => {
    setOpen(false)
    if (focus === 'input') inputRef.current?.focus()
    if (focus === 'toggle') toggleRef.current?.focus()
  }
  const select = (key: string) => {
    setLocalError(null)
    setText(formatDisplayDate(key))
    if (key !== value) onChange(key)
    close('input')
  }

  const startMonth = min ? keyToLocalDate(min) : new Date(1990, 0, 1)
  const endMonth = max ? keyToLocalDate(max) : new Date(new Date().getFullYear() + 10, 11, 31)
  const shownError = error ?? localError ?? undefined

  const disabledMatcher = useMemo(() => (date: Date) => outOfRange(localDateToKey(date)), [outOfRange])

  return (
    <FieldShell label={label} error={shownError} hint={hint} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <div ref={anchorRef} className="relative">
          <input
            ref={inputRef}
            id={id}
            name={name}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="DD/MM/AAAA"
            maxLength={10}
            disabled={disabled}
            value={text}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            aria-required={required || undefined}
            className={cn(inputBase('light', invalid), 'pr-[4.75rem] tabular-nums')}
            onChange={(e) => {
              const masked = maskDateInput(e.target.value)
              setText(masked)
              if (localError) setLocalError(null)
              if (masked.length === 10) commit(masked)
              else if (!masked && value && (clearable ?? !required)) onChange('')
            }}
            onBlur={() => {
              commit(text)
              onBlur?.()
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && (e.altKey || !open)) {
                e.preventDefault()
                openCalendar()
              } else if (e.key === 'Enter') {
                e.preventDefault()
                commit(text)
              } else if (e.key === 'Escape' && open) {
                e.preventDefault()
                e.stopPropagation()
                close('input')
              }
            }}
          />
          <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
            {canClear && !disabled && (
              <button
                type="button"
                className="grid size-8 place-items-center rounded-sm text-neutral-400 hover:bg-neutral-100 hover:text-carbon"
                aria-label={`Limpiar ${label.toLowerCase()}`}
                onClick={() => {
                  setText('')
                  setLocalError(null)
                  onChange('')
                  inputRef.current?.focus()
                }}
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
            <button
              ref={toggleRef}
              type="button"
              disabled={disabled}
              className={cn(
                'grid size-8 place-items-center rounded-sm text-neutral-500 hover:bg-orange-50 hover:text-energy-dark disabled:opacity-40',
                open && 'bg-orange-50 text-energy-dark',
              )}
              aria-label={`Abrir calendario: ${label}`}
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls={open ? panelId : undefined}
              onClick={() => (open ? close('none') : openCalendar())}
            >
              <CalendarDays className="size-[1.15rem]" aria-hidden />
            </button>
          </div>

          <FloatingPanel
            open={open}
            anchorRef={anchorRef}
            onClose={() => setOpen(false)}
            id={panelId}
            role="dialog"
            aria-label={`Calendario: ${label}`}
            className="w-[19rem] max-w-[calc(100vw-16px)]"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                close('toggle')
              }
            }}
          >
            <div
              className="rn-cal p-3"
              onBlur={(e) => {
                // Al salir del panel con Tab, se cierra.
                const next = e.relatedTarget as Node | null
                if (next && !e.currentTarget.parentElement?.contains(next) && !anchorRef.current?.contains(next)) setOpen(false)
              }}
            >
              <div className="mb-2 flex items-center justify-between gap-1">
                <button
                  type="button"
                  className="rn-cal-nav"
                  aria-label={view === 'days' ? 'Mes anterior' : 'Año anterior'}
                  disabled={view === 'days' ? monthIndex(month) <= monthIndex(startMonth) : month.getFullYear() <= startMonth.getFullYear()}
                  onClick={() =>
                    setMonth((m) => (view === 'days' ? new Date(m.getFullYear(), m.getMonth() - 1, 1) : new Date(m.getFullYear() - 1, m.getMonth(), 1)))
                  }
                >
                  <ChevronLeft className="size-4" aria-hidden />
                </button>
                <button
                  type="button"
                  className="rounded-sm px-2 py-1 font-display text-lg font-bold uppercase tracking-wide hover:bg-neutral-100"
                  aria-label={view === 'days' ? `${MONTHS_LONG[month.getMonth()]} de ${month.getFullYear()}. Elegir mes y año` : 'Volver a los días'}
                  onClick={() => setView(view === 'days' ? 'months' : 'days')}
                >
                  {view === 'days' ? `${MONTHS_LONG[month.getMonth()]} ${month.getFullYear()}` : month.getFullYear()}
                </button>
                <button
                  type="button"
                  className="rn-cal-nav"
                  aria-label={view === 'days' ? 'Mes siguiente' : 'Año siguiente'}
                  disabled={
                    view === 'days' ? monthIndex(month) >= monthIndex(endMonth) : month.getFullYear() >= endMonth.getFullYear()
                  }
                  onClick={() =>
                    setMonth((m) => (view === 'days' ? new Date(m.getFullYear(), m.getMonth() + 1, 1) : new Date(m.getFullYear() + 1, m.getMonth(), 1)))
                  }
                >
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              </div>

              {view === 'days' ? (
                <DayPicker
                  mode="single"
                  locale={es}
                  weekStartsOn={1}
                  autoFocus
                  hideNavigation
                  showOutsideDays
                  fixedWeeks
                  month={month}
                  onMonthChange={setMonth}
                  startMonth={startMonth}
                  endMonth={endMonth}
                  today={keyToLocalDate(today)}
                  selected={value ? keyToLocalDate(value) : undefined}
                  disabled={disabledMatcher}
                  onSelect={(d) => d && select(localDateToKey(d))}
                  classNames={{
                    root: 'rn-dp',
                    months: 'rn-dp-months',
                    month: 'rn-dp-month',
                    month_caption: 'sr-only',
                    month_grid: 'rn-dp-grid',
                    weekdays: 'rn-dp-weekdays',
                    weekday: 'rn-dp-weekday',
                    week: 'rn-dp-week',
                    day: 'rn-dp-day',
                    day_button: 'rn-dp-day-button',
                    selected: 'rn-dp-selected',
                    today: 'rn-dp-today',
                    outside: 'rn-dp-outside',
                    disabled: 'rn-dp-disabled',
                    focused: 'rn-dp-focused',
                  }}
                />
              ) : (
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={`Meses de ${month.getFullYear()}`}>
                  {MONTHS.map((m, i) => {
                    const first = new Date(month.getFullYear(), i, 1)
                    const last = new Date(month.getFullYear(), i + 1, 0)
                    const off = last < startMonth || first > endMonth
                    const current = i === month.getMonth()
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={off}
                        aria-pressed={current}
                        className={cn(
                          'h-10 rounded-sm text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:text-neutral-300',
                          current ? 'bg-energy text-carbon' : 'hover:bg-orange-50',
                        )}
                        onClick={() => {
                          setMonth(first)
                          setView('days')
                        }}
                      >
                        {m}
                      </button>
                    )
                  })}
                </div>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-neutral-100 pt-2.5">
                <button
                  type="button"
                  className="rounded-sm px-2 py-1 text-sm font-semibold text-energy-dark hover:bg-orange-50 disabled:text-neutral-300"
                  disabled={outOfRange(today)}
                  onClick={() => select(today)}
                >
                  Hoy
                </button>
                {(clearable ?? !required) && value ? (
                  <button
                    type="button"
                    className="rounded-sm px-2 py-1 text-sm font-semibold text-ink-soft hover:bg-neutral-100 hover:text-carbon"
                    onClick={() => {
                      setText('')
                      onChange('')
                      close('input')
                    }}
                  >
                    Limpiar
                  </button>
                ) : (
                  <span />
                )}
              </div>
            </div>
          </FloatingPanel>
        </div>
      )}
    </FieldShell>
  )
})
