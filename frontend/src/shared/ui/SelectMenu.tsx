import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { FieldShell, inputBase } from '@/shared/ui/Field'
import { FloatingPanel } from '@/shared/ui/FloatingPanel'
import { cn } from '@/shared/lib/cn'

export interface SelectOption {
  value: string
  label: string
  hint?: string
  disabled?: boolean
}

export interface SelectMenuProps {
  label: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  onBlur?: () => void
  name?: string
  required?: boolean
  disabled?: boolean
  error?: string
  hint?: string
  className?: string
}

/**
 * Select personalizado y accesible (patrón "select-only combobox" de WAI-ARIA): el foco queda en el
 * botón; flechas, Inicio/Fin, Enter/Espacio, Escape y búsqueda por primera letra.
 */
export const SelectMenu = forwardRef<HTMLButtonElement, SelectMenuProps>(function SelectMenu(
  { label, value, onChange, options, placeholder = 'Elegí una opción', onBlur, name, required, disabled, error, hint, className },
  ref,
) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  useImperativeHandle(ref, () => buttonRef.current!)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const typeahead = useRef({ text: '', at: 0 })

  const selectedIndex = options.findIndex((o) => o.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined

  useEffect(() => {
    if (!open || active < 0) return
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" })
  }, [open, active])

  const enabledIndexes = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)
  const move = (from: number, dir: 1 | -1) => {
    const pos = enabledIndexes.indexOf(from)
    if (pos < 0) return enabledIndexes[dir === 1 ? 0 : enabledIndexes.length - 1] ?? -1
    return enabledIndexes[Math.min(enabledIndexes.length - 1, Math.max(0, pos + dir))] ?? from
  }
  const openList = (start = selectedIndex >= 0 ? selectedIndex : (enabledIndexes[0] ?? -1)) => {
    if (disabled) return
    setActive(start)
    setOpen(true)
  }
  const choose = (i: number) => {
    const option = options[i]
    if (!option || option.disabled) return
    if (option.value !== value) onChange(option.value)
    setOpen(false)
    buttonRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault()
        if (!open) return openList()
        setActive((i) => move(i, e.key === 'ArrowDown' ? 1 : -1))
        return
      }
      case 'Home':
      case 'End':
        if (!open) return
        e.preventDefault()
        setActive(e.key === 'Home' ? (enabledIndexes[0] ?? -1) : (enabledIndexes.at(-1) ?? -1))
        return
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (open) choose(active)
        else openList()
        return
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
        }
        return
      case 'Tab':
        if (open) {
          if (active >= 0) choose(active)
          setOpen(false)
        }
        return
      default:
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const now = Date.now()
          const t = typeahead.current
          t.text = now - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase()
          t.at = now
          const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
          const found = options.findIndex((o) => !o.disabled && norm(o.label).startsWith(norm(t.text)))
          if (found >= 0) {
            if (open) setActive(found)
            else if (options[found]!.value !== value) onChange(options[found]!.value)
          }
        }
    }
  }

  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <div ref={anchorRef} className="relative">
          <button
            ref={buttonRef}
            id={id}
            name={name}
            type="button"
            role="combobox"
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            aria-required={required || undefined}
            className={cn(
              inputBase('light', invalid),
              'flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400',
              open && 'border-energy ring-2 ring-energy/30',
            )}
            onClick={() => (open ? setOpen(false) : openList())}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
          >
            <span className={cn('truncate', !selected && 'text-neutral-400')}>{selected?.label ?? placeholder}</span>
            <ChevronDown className={cn('size-4 shrink-0 text-neutral-500 transition-transform', open && 'rotate-180')} aria-hidden />
          </button>
          <FloatingPanel open={open} anchorRef={anchorRef} onClose={() => setOpen(false)} matchWidth className="max-h-72 max-w-[min(24rem,calc(100vw-16px))]">
            <ul ref={listRef} id={listId} role="listbox" aria-label={label} className="py-1">
              {options.map((o, i) => {
                const isSelected = o.value === value
                return (
                  <li
                    key={o.value || '__empty'}
                    id={`${listId}-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={o.disabled || undefined}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                    onMouseEnter={() => !o.disabled && setActive(i)}
                    className={cn(
                      'mx-1 flex cursor-pointer items-center justify-between gap-3 rounded-sm px-3 py-2 text-sm',
                      o.disabled && 'cursor-not-allowed text-neutral-300',
                      !o.disabled && i === active && 'bg-orange-50',
                      isSelected && 'font-bold',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{o.label}</span>
                      {o.hint && <span className="block text-xs font-normal text-ink-soft">{o.hint}</span>}
                    </span>
                    {isSelected && <Check className="size-4 shrink-0 text-energy-dark" aria-hidden />}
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
