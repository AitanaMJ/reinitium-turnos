import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Clock3 } from 'lucide-react'
import { FieldShell, inputBase } from '@/shared/ui/Field'
import { FloatingPanel } from '@/shared/ui/FloatingPanel'
import { cn } from '@/shared/lib/cn'
import { closestOptionIndex, maskTimeInput, parseTime, timeOptions, timeToMinutes } from '@/shared/lib/dates'

export interface TimePickerProps {
  label: string
  /** Hora `HH:mm` (24 h) o '' si está vacía. */
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  name?: string
  /** Intervalo de los horarios sugeridos, en minutos. Se puede escribir cualquier minuto exacto. */
  step?: number
  /** Rango de los horarios sugeridos y válidos (inclusive). */
  min?: string
  max?: string
  required?: boolean
  disabled?: boolean
  error?: string
  hint?: string
  className?: string
  placeholder?: string
}

/**
 * Selector de hora en formato 24 h (sin AM/PM). Patrón combobox accesible: el foco queda siempre en
 * el campo; las flechas recorren la lista, Enter elige, Escape cierra. Compatible con React Hook Form
 * (`Controller` → value/onChange/onBlur/ref).
 */
export const TimePicker = forwardRef<HTMLInputElement, TimePickerProps>(function TimePicker(
  {
    label,
    value,
    onChange,
    onBlur,
    name,
    step = 30,
    min = '00:00',
    max = '23:59',
    required,
    disabled,
    error,
    hint,
    className,
    placeholder = 'HH:mm',
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  useImperativeHandle(ref, () => inputRef.current!)
  const listId = useId()
  // Sugerencias del intervalo + el horario exacto actual (p. ej. 13:05), para que siempre se vea resaltado.
  const options = useMemo(() => {
    const base = timeOptions(step, min, max)
    const exact = parseTime(value)
    if (!exact || base.includes(exact)) return base
    return [...base, exact].sort((a, b) => timeToMinutes(a) - timeToMinutes(b))
  }, [step, min, max, value])

  const [text, setText] = useState(value)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    if (parseTime(text) !== (value || null)) {
      setText(value)
      setLocalError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  /** Desplaza SÓLO la lista (nunca la página ni el modal): centrado al abrir, lo justo al navegar. */
  const reveal = (index: number, mode: 'center' | 'nearest') => {
    const list = listRef.current
    const panel = list?.parentElement
    const item = list?.querySelector<HTMLElement>(`[data-index="${index}"]`)
    if (!panel || !item) return
    const top = item.offsetTop
    const bottom = top + item.offsetHeight
    if (mode === 'center') panel.scrollTop = Math.max(0, top - (panel.clientHeight - item.offsetHeight) / 2)
    else if (top < panel.scrollTop) panel.scrollTop = top
    else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight
  }
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    if (open && active >= 0) reveal(active, 'nearest')
  }, [open, active])

  const inRange = (t: string) => timeToMinutes(t) >= timeToMinutes(min) && timeToMinutes(t) <= timeToMinutes(max)

  const commit = (raw: string) => {
    if (!raw.trim()) {
      setLocalError(null)
      if (value) onChange('')
      return
    }
    const parsed = parseTime(raw)
    if (!parsed) {
      setLocalError('Horario inválido. Usá HH:mm en formato de 24 horas (ej. 09:00 o 21:30).')
      if (value) onChange('')
      return
    }
    if (!inRange(parsed)) {
      setLocalError(`Elegí un horario entre ${min} y ${max}.`)
      if (value) onChange('')
      return
    }
    setLocalError(null)
    setText(parsed)
    if (parsed !== value) onChange(parsed)
  }

  /** Índice del horario exacto del campo o, si no está en la lista, el más cercano. */
  const indexFor = (t: string | null) => {
    if (!t) return closestOptionIndex(options, value)
    const exact = options.indexOf(t)
    return exact >= 0 ? exact : closestOptionIndex(options, t)
  }
  const openList = () => {
    if (disabled) return
    setActive(indexFor(parseTime(text) ?? (value || null)))
    setOpen(true)
  }
  const choose = (t: string) => {
    setLocalError(null)
    setText(t)
    if (t !== value) onChange(t)
    setOpen(false)
    inputRef.current?.focus()
  }

  return (
    <FieldShell label={label} error={error ?? localError ?? undefined} hint={hint} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <div ref={anchorRef} className="relative">
          <input
            ref={inputRef}
            id={id}
            name={name}
            type="text"
            role="combobox"
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            placeholder={placeholder}
            disabled={disabled}
            value={text}
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            aria-required={required || undefined}
            className={cn(inputBase('light', invalid), 'pr-10 tabular-nums')}
            onChange={(e) => {
              const masked = maskTimeInput(e.target.value)
              setText(masked)
              if (localError) setLocalError(null)
              const parsed = masked.length === 5 ? parseTime(masked) : null
              if (parsed && inRange(parsed)) {
                if (parsed !== value) onChange(parsed)
                if (open) setActive(indexFor(parsed))
              }
            }}
            onBlur={() => {
              commit(text)
              onBlur?.()
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                if (!open) return openList()
                setActive((i) => Math.min(options.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1))))
              } else if (open && (e.key === 'Home' || e.key === 'End')) {
                e.preventDefault()
                setActive(e.key === 'Home' ? 0 : options.length - 1)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (open && active >= 0) choose(options[active]!)
                else commit(text)
              } else if (e.key === 'Escape' && open) {
                e.preventDefault()
                e.stopPropagation()
                setOpen(false)
              } else if (e.key === 'Tab') {
                setOpen(false)
              }
            }}
          />
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            className={cn(
              'absolute inset-y-0 right-1 my-auto grid size-8 place-items-center rounded-sm text-neutral-500 hover:bg-orange-50 hover:text-energy-dark disabled:opacity-40',
              open && 'bg-orange-50 text-energy-dark',
            )}
            aria-label={`Ver horarios sugeridos: ${label}`}
            onClick={() => {
              if (open) setOpen(false)
              else openList()
              inputRef.current?.focus()
            }}
          >
            <Clock3 className="size-[1.1rem]" aria-hidden />
          </button>

          <FloatingPanel
            open={open}
            anchorRef={anchorRef}
            onClose={() => setOpen(false)}
            matchWidth
            maxHeight={256}
            className="w-40"
            onPlaced={() => reveal(activeRef.current, 'center')}
          >
            <ul ref={listRef} id={listId} role="listbox" aria-label={`Horarios: ${label}`} className="py-1">
              {options.map((t, i) => {
                const selected = t === (parseTime(text) ?? value)
                return (
                  <li
                    key={t}
                    id={`${listId}-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={selected}
                    className={cn(
                      'mx-1 cursor-pointer rounded-sm px-3 py-1.5 text-sm font-semibold tabular-nums',
                      selected ? 'bg-energy text-carbon' : i === active ? 'bg-orange-50 text-carbon' : 'text-carbon hover:bg-neutral-100',
                    )}
                    // mousedown: evita que el campo pierda el foco antes de elegir.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(t)}
                    onMouseEnter={() => setActive(i)}
                  >
                    {t}
                  </li>
                )
              })}
            </ul>
          </FloatingPanel>
        </div>
      )}
    </FieldShell>
  )
})
