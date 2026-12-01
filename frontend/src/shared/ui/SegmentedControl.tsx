import { useRef } from 'react'
import { cn } from '@/shared/lib/cn'

export interface Segment<T extends string> {
  value: T
  label: string
}

interface SegmentedControlProps<T extends string> {
  label: string
  value: T
  onChange: (value: T) => void
  segments: Segment<T>[]
  className?: string
}

/** Filtros rápidos excluyentes (radiogroup): clic o flechas izquierda/derecha. */
export function SegmentedControl<T extends string>({ label, value, onChange, segments, className }: SegmentedControlProps<T>) {
  const ref = useRef<HTMLDivElement>(null)
  const focusAt = (i: number) => {
    const next = segments[(i + segments.length) % segments.length]!
    onChange(next.value)
    ref.current?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus()
  }
  return (
    <div className={cn('-mx-1 overflow-x-auto px-1 pb-1', className)}>
      <div ref={ref} role="radiogroup" aria-label={label} className="inline-flex min-w-max rounded-sm border border-neutral-300 bg-white p-0.5">
        {segments.map((s, i) => {
          const checked = s.value === value
          return (
            <button
              key={s.value}
              type="button"
              role="radio"
              data-value={s.value}
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => onChange(s.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  focusAt(i + 1)
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  focusAt(i - 1)
                }
              }}
              className={cn(
                'whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-semibold transition-colors',
                checked ? 'bg-carbon text-ice' : 'text-ink-soft hover:bg-neutral-100 hover:text-carbon',
              )}
            >
              {s.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
