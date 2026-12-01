import { cn } from '@/shared/lib/cn'
import { STATUS_LABELS, type AppointmentStatus } from '@/shared/types'

export const STATUS_STYLES: Record<AppointmentStatus, { badge: string; block: string; dot: string }> = {
  pending: { badge: 'bg-amber-100 text-amber-900 ring-amber-300', block: 'border-l-amber-500 bg-amber-50', dot: 'bg-amber-500' },
  confirmed: { badge: 'bg-emerald-100 text-emerald-900 ring-emerald-300', block: 'border-l-emerald-600 bg-emerald-50', dot: 'bg-emerald-600' },
  in_progress: { badge: 'bg-orange-100 text-orange-900 ring-orange-300', block: 'border-l-energy bg-orange-50', dot: 'bg-energy' },
  completed: { badge: 'bg-sky-100 text-sky-900 ring-sky-300', block: 'border-l-sky-600 bg-sky-50', dot: 'bg-sky-600' },
  cancelled: { badge: 'bg-neutral-100 text-neutral-600 ring-neutral-300 line-through', block: 'border-l-neutral-400 bg-neutral-100 opacity-70', dot: 'bg-neutral-400' },
  no_show: { badge: 'bg-red-100 text-red-900 ring-red-300', block: 'border-l-red-600 bg-red-50', dot: 'bg-red-600' },
}

export function StatusBadge({ status, className }: { status: AppointmentStatus; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs font-bold ring-1 ring-inset', STATUS_STYLES[status].badge, className)}>
      <span className={cn('size-1.5 rounded-full', STATUS_STYLES[status].dot)} aria-hidden />
      {STATUS_LABELS[status]}
    </span>
  )
}
