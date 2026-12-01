import type { ReactNode } from 'react'
import { AlertTriangle, Inbox, RotateCcw } from 'lucide-react'
import { cn } from '@/shared/lib/cn'
import { errorMessage } from '@/shared/api/http'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden />
}

export function LoadingBlock({ label = 'Cargando…', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('flex flex-col items-start gap-3 rounded-sm border border-red-300 bg-red-50 p-4 text-red-900', className)}>
      <div className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-5" aria-hidden />
        {errorMessage(error)}
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 text-sm font-semibold underline underline-offset-4">
          <RotateCcw className="size-4" aria-hidden /> Reintentar
        </button>
      )}
    </div>
  )
}

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-sm border border-dashed border-neutral-300 px-6 py-10 text-center">
      <span className="text-neutral-400">{icon ?? <Inbox className="size-8" aria-hidden />}</span>
      <p className="font-semibold text-carbon">{title}</p>
      {children && <div className="max-w-md text-sm text-ink-soft">{children}</div>}
    </div>
  )
}
