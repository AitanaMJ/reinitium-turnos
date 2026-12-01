import { Check } from 'lucide-react'
import { cn } from '@/shared/lib/cn'

export const STEP_LABELS = ['Tratamiento', 'Fecha y horario', 'Tus datos', 'Confirmación'] as const

export function Stepper({ current, onStepClick }: { current: number; onStepClick: (step: number) => void }) {
  return (
    <nav aria-label="Progreso de la reserva">
      <div className="mb-3 h-1 w-full bg-white/10" aria-hidden>
        <div className="h-full bg-energy transition-[width] duration-700 ease-[var(--ease-out-expo)]" style={{ width: `${((current + 1) / STEP_LABELS.length) * 100}%` }} />
      </div>
      <ol className="grid grid-cols-4 gap-2">
        {STEP_LABELS.map((label, i) => {
          const done = i < current
          const active = i === current
          return (
            <li key={label}>
              <button
                type="button"
                disabled={!done}
                onClick={() => onStepClick(i)}
                aria-current={active ? 'step' : undefined}
                className={cn('flex w-full items-center gap-2 text-left text-xs font-semibold uppercase tracking-[0.12em] sm:text-sm', active ? 'text-ice' : done ? 'text-ice/80 hover:text-energy' : 'text-ice/40')}
              >
                <span className={cn('grid size-6 shrink-0 place-items-center font-display text-sm', active || done ? 'bg-energy text-carbon' : 'border border-white/25')}>
                  {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
                </span>
                <span className="hidden sm:inline">{label}</span>
                <span className="sr-only sm:hidden">{label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
