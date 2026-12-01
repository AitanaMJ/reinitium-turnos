import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { http } from '@/shared/api/http'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { EmptyState, ErrorState, Skeleton } from '@/shared/ui/States'
import { StatusBadge } from '@/shared/ui/StatusBadge'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { formatDate, formatMoney, formatTime, keyLabel } from '@/shared/lib/format'
import type { AppointmentRow } from '@/features/appointments/api'
import { AppointmentDetailDialog } from '@/features/appointments/components/AppointmentDetailDialog'

interface Dashboard {
  period_days: number
  today: number
  pending: number
  confirmed_upcoming: number
  completed: number
  cancelled: number
  no_show: number
  customers: number
  top_services: { name: string; count: number }[]
  series: { date: string; count: number }[]
  revenue_paid: string
  revenue_pending: string
  upcoming: AppointmentRow[]
}

function Stat({ label, value, hint, accent }: { label: string; value: string | number; hint?: string; accent?: boolean }) {
  return (
    <div className={`rounded-sm border p-4 ${accent ? 'border-energy bg-orange-50' : 'border-neutral-200 bg-white'}`}>
      <p className="text-xs font-bold uppercase tracking-wider text-ink-soft">{label}</p>
      <p className="mt-1 font-display text-4xl font-extrabold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-ink-soft">{hint}</p>}
    </div>
  )
}

/** Barras por día. Accesible: la tabla de datos equivalente queda disponible para lectores de pantalla. */
function BookingsChart({ series }: { series: Dashboard['series'] }) {
  const max = Math.max(1, ...series.map((s) => s.count))
  const width = 100 / series.length
  const ticks = Array.from(new Set([0, Math.ceil(max / 2), max]))
  return (
    <figure>
      <div className="relative h-52 pl-8">
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-8 border-t border-dashed border-neutral-200" style={{ bottom: `${(t / max) * 100}%` }} aria-hidden>
            <span className="absolute -left-8 -translate-y-1/2 text-[11px] tabular-nums text-ink-soft">{t}</span>
          </div>
        ))}
        <svg className="relative size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {series.map((s, i) => {
            const h = (s.count / max) * 100
            return (
              <rect key={s.date} x={i * width + width * 0.15} y={100 - h} width={width * 0.7} height={h} className="fill-energy">
                <title>{`${keyLabel(s.date, { day: 'numeric', month: 'short' })}: ${s.count}`}</title>
              </rect>
            )
          })}
        </svg>
      </div>
      <div className="mt-1 flex justify-between pl-8 text-[11px] text-ink-soft" aria-hidden>
        <span>{series[0] && keyLabel(series[0].date, { day: 'numeric', month: 'short' })}</span>
        <span>{series.at(-1) && keyLabel(series.at(-1)!.date, { day: 'numeric', month: 'short' })}</span>
      </div>
      <table className="sr-only">
        <caption>Reservas por día</caption>
        <tbody>
          {series.map((s) => (
            <tr key={s.date}><th scope="row">{s.date}</th><td>{s.count}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

export default function DashboardPage() {
  useDocumentMeta('Dashboard', undefined, true)
  const [period, setPeriod] = useState(30)
  const [selected, setSelected] = useState<number | null>(null)
  const q = useQuery({
    queryKey: ['admin', 'dashboard', period],
    queryFn: ({ signal }) => http.get<Dashboard>('/api/admin/dashboard', { period_days: period }, signal),
    refetchInterval: 60_000,
  })
  const d = q.data
  const topMax = Math.max(1, ...(d?.top_services ?? []).map((t) => t.count))

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Datos reales de la agenda y los cobros registrados."
        actions={
          <SelectMenu
            label="Período"
            value={String(period)}
            onChange={(v) => setPeriod(Number(v))}
            className="w-48"
            options={[
              { value: '7', label: 'Últimos 7 días' },
              { value: '30', label: 'Últimos 30 días' },
              { value: '90', label: 'Últimos 90 días' },
              { value: '365', label: 'Último año' },
            ]}
          />
        }
      />
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Turnos de hoy" value={d.today} accent />
            <Stat label="Pendientes de confirmar" value={d.pending} hint="Próximos" />
            <Stat label="Confirmados próximos" value={d.confirmed_upcoming} />
            <Stat label="Clientes registrados" value={d.customers} />
            <Stat label="Sesiones realizadas" value={d.completed} hint={`Últimos ${d.period_days} días`} />
            <Stat label="Cancelaciones" value={d.cancelled} hint={`No asistió: ${d.no_show}`} />
            <Stat label="Cobrado" value={formatMoney(d.revenue_paid)} hint={`Últimos ${d.period_days} días`} />
            <Stat label="Pendiente de cobro" value={formatMoney(d.revenue_pending)} hint="Cobros registrados como pendientes" />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Reservas registradas por día" className="lg:col-span-2">
              <BookingsChart series={d.series} />
            </Panel>
            <Panel title="Servicios más reservados">
              {d.top_services.length === 0 ? (
                <p className="text-sm text-ink-soft">Todavía no hay reservas en el período.</p>
              ) : (
                <ul className="space-y-3">
                  {d.top_services.map((t) => (
                    <li key={t.name}>
                      <div className="flex justify-between text-sm"><span className="font-semibold">{t.name}</span><span className="tabular-nums">{t.count}</span></div>
                      <div className="mt-1 h-2 bg-neutral-100"><div className="h-full bg-carbon" style={{ width: `${(t.count / topMax) * 100}%` }} /></div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <Panel title="Próximos turnos" actions={<Link to="/admin/agenda" className="inline-flex items-center gap-1 text-sm font-semibold text-energy-dark hover:underline">Ver agenda <ArrowRight className="size-4" aria-hidden /></Link>}>
            {d.upcoming.length === 0 ? (
              <EmptyState title="No hay turnos próximos" />
            ) : (
              <ul className="divide-y divide-neutral-100">
                {d.upcoming.map((a) => (
                  <li key={a.id}>
                    <button type="button" onClick={() => setSelected(a.id)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:bg-neutral-50">
                      <span><strong>{formatDate(a.starts_at)} {formatTime(a.starts_at)}</strong> · {a.service_name} — {a.customer_name}</span>
                      <StatusBadge status={a.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
      <AppointmentDetailDialog id={selected} onClose={() => setSelected(null)} />
    </>
  )
}
