import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/shared/lib/cn'

interface FieldShellProps {
  label: string
  error?: string
  hint?: string
  tone?: 'light' | 'dark'
  required?: boolean
  children: (props: { id: string; describedBy?: string; invalid: boolean }) => ReactNode
  className?: string
}

export function FieldShell({ label, error, hint, tone = 'light', required, children, className }: FieldShellProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={cn('text-sm font-semibold', tone === 'dark' ? 'text-ice' : 'text-carbon')}>
        {label}
        {required && (
          <span className="text-energy" aria-hidden>
            {' '}
            *
          </span>
        )}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {hint && !error && (
        <p id={hintId} className={cn('text-xs', tone === 'dark' ? 'text-muted' : 'text-ink-soft')}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}

export const inputBase = (tone: 'light' | 'dark', invalid: boolean) =>
  cn(
    'w-full rounded-sm border px-3.5 py-2.5 text-base transition-colors outline-none focus:border-energy focus:ring-2 focus:ring-energy/30',
    tone === 'dark'
      ? 'border-line bg-graphite text-ice placeholder:text-muted/70'
      : 'border-neutral-300 bg-white text-carbon placeholder:text-neutral-400',
    invalid && 'border-red-500',
  )

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  error?: string
  hint?: string
  tone?: 'light' | 'dark'
}

export const TextInput = forwardRef<HTMLInputElement, InputProps>(function TextInput(
  { label, error, hint, tone = 'light', className, required, ...rest },
  ref,
) {
  return (
    <FieldShell label={label} error={error} hint={hint} tone={tone} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <input
          ref={ref}
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          aria-required={required || undefined}
          className={inputBase(tone, invalid)}
          {...rest}
        />
      )}
    </FieldShell>
  )
})

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string
  error?: string
  hint?: string
  tone?: 'light' | 'dark'
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaProps>(function TextArea(
  { label, error, hint, tone = 'light', className, required, rows = 3, ...rest },
  ref,
) {
  return (
    <FieldShell label={label} error={error} hint={hint} tone={tone} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <textarea
          ref={ref}
          id={id}
          rows={rows}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          className={cn(inputBase(tone, invalid), 'resize-y')}
          {...rest}
        />
      )}
    </FieldShell>
  )
})

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  error?: string
  hint?: string
  tone?: 'light' | 'dark'
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, tone = 'light', className, children, required, ...rest },
  ref,
) {
  return (
    <FieldShell label={label} error={error} hint={hint} tone={tone} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <select
            ref={ref}
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            className={cn(inputBase(tone, invalid), 'cursor-pointer appearance-none pr-10')}
            {...rest}
          >
            {children}
          </select>
          <ChevronDown className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-neutral-500" aria-hidden />
        </div>
      )}
    </FieldShell>
  )
})

type CheckboxProps = InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; error?: string }

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, error, className, ...rest },
  ref,
) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm leading-snug">
        <input
          ref={ref}
          id={id}
          type="checkbox"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-5 shrink-0 cursor-pointer accent-[var(--color-energy)]"
          {...rest}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  )
})
