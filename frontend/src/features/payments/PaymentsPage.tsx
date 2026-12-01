import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Download, FilterX } from 'lucide-react'
import { AppointmentDetailDialog } from '@/features/appointments/components/AppointmentDetailDialog'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { TextInput } from '@/shared/ui/Field'
import { DatePicker } from '@/shared/ui/DatePicker'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { PAGE_SIZE, Pagination, useClampPage } from '@/shared/ui/Pagination'
import { EmptyState, ErrorState, LoadingBlock } from '@/shared/ui/States'
import { downloadFile, errorMessage, http } from '@/shared/api/http'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue'
import { useListParams } from '@/shared/hooks/useListParams'
import { formatDateTime, formatMoney } from '@/shared/lib/format'
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, type Page, type PaymentMethod, type PaymentStatus } from '@/shared/types'

interface PaymentRow {
  id: number
  appointment_id: number
  appointment_code: string
  service_name: string
  customer_name: string
  amount: string
  method: PaymentMethod
  status: PaymentStatus
  paid_at: string | null
  reference: string | null
  created_at: string
}

const DEFAULTS = { date_from: '', date_to: '', method: '', status: '', q: '' }

export default function PaymentsPage() {
  useDocumentMeta('Cobros', undefined, true)
  const { values: f, page, set, setPage, reset, isFiltered } = useListParams(DEFAULTS)
  const [q, setQ] = useState(f.q)
  const debouncedQ = useDebouncedValue(q)
  useEffect(() => {
    if (debouncedQ.trim() !== f.q) set({ q: debouncedQ.trim() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ])
  const [selected, setSelected] = useState<number | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const list = useQuery({
    queryKey: ['admin', 'payments', f, page],
    queryFn: ({ signal }) => http.get<Page<PaymentRow>>('/api/admin/payments', { ...f, page, page_size: PAGE_SIZE }, signal),
    placeholderData: keepPreviousData,
  })
  useClampPage(page, list.data?.total, PAGE_SIZE, setPage)

  return (
    <>
      <PageHeader
        title="Cobros"
        description="Registro administrativo de pagos. No incluye pasarelas de pago."
        actions={
          <Button variant="secondary" className="!bg-white !text-carbon" icon={<Download className="size-4" aria-hidden />} onClick={async () => {
            setExportError(null)
            try { await downloadFile('/api/admin/payments/export.csv', { ...f }, 'cobros.csv') } catch (e) { setExportError(errorMessage(e)) }
          }}>
            Exportar CSV
          </Button>
        }
      />
      {exportError && <p role="alert" className="mb-3 text-sm text-red-700">{exportError}</p>}
      <Panel className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <TextInput label="Buscar" placeholder="Código, cliente o referencia" value={q} onChange={(e) => setQ(e.target.value)} />
          <DatePicker label="Desde" value={f.date_from} max={f.date_to || undefined} onChange={(v) => set({ date_from: v })} />
          <DatePicker label="Hasta" value={f.date_to} min={f.date_from || undefined} onChange={(v) => set({ date_to: v })} />
          <SelectMenu label="Medio" value={f.method} onChange={(v) => set({ method: v })} options={[{ value: '', label: 'Todos' }, ...Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label }))]} />
          <SelectMenu label="Estado" value={f.status} onChange={(v) => set({ status: v })} options={[{ value: '', label: 'Todos' }, ...Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))]} />
        </div>
        {isFiltered && (
          <div className="mt-3 flex justify-end">
            <Button size="sm" variant="ghost" icon={<FilterX className="size-4" aria-hidden />} onClick={() => { setQ(''); reset() }}>
              Limpiar filtros
            </Button>
          </div>
        )}
      </Panel>
      {list.data?.totals && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-sm border border-emerald-300 bg-emerald-50 p-4"><p className="text-xs font-bold uppercase text-emerald-900">Cobrado (filtro actual)</p><p className="font-display text-3xl font-extrabold">{formatMoney(list.data.totals.paid)}</p></div>
          <div className="rounded-sm border border-amber-300 bg-amber-50 p-4"><p className="text-xs font-bold uppercase text-amber-900">Pendiente (filtro actual)</p><p className="font-display text-3xl font-extrabold">{formatMoney(list.data.totals.pending)}</p></div>
        </div>
      )}
      <Panel>
        {list.isLoading ? (
          <LoadingBlock rows={5} />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data?.items.length ? (
          <EmptyState title={isFiltered ? 'No hay cobros con estos filtros' : 'No hay cobros registrados'}>Registrá cobros desde el detalle de cada turno.</EmptyState>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-neutral-200 text-xs uppercase tracking-wider text-ink-soft">
                  <tr>
                    <th scope="col" className="py-2 pr-3">Fecha</th>
                    <th scope="col" className="py-2 pr-3">Cliente / servicio</th>
                    <th scope="col" className="py-2 pr-3">Medio</th>
                    <th scope="col" className="py-2 pr-3">Estado</th>
                    <th scope="col" className="py-2 pr-3 text-right">Importe</th>
                    <th scope="col" className="py-2"><span className="sr-only">Turno</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {list.data.items.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 pr-3 whitespace-nowrap">{formatDateTime(p.paid_at ?? p.created_at)}</td>
                      <td className="py-3 pr-3"><span className="font-semibold">{p.customer_name}</span><br /><span className="text-xs text-ink-soft">{p.service_name}{p.reference ? ` · Ref: ${p.reference}` : ''}</span></td>
                      <td className="py-3 pr-3">{PAYMENT_METHOD_LABELS[p.method]}</td>
                      <td className="py-3 pr-3">{PAYMENT_STATUS_LABELS[p.status]}</td>
                      <td className="py-3 pr-3 text-right font-semibold tabular-nums">{formatMoney(p.amount)}</td>
                      <td className="py-3 text-right"><button type="button" onClick={() => setSelected(p.appointment_id)} className="rounded-sm px-2 py-1 font-mono text-xs font-semibold text-energy-dark hover:bg-orange-50">{p.appointment_code}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-neutral-200 md:hidden">
              {list.data.items.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setSelected(p.appointment_id)} className="flex w-full flex-col gap-0.5 py-3 text-left">
                    <span className="flex justify-between gap-2"><span className="font-semibold">{p.customer_name}</span><span className="font-semibold tabular-nums">{formatMoney(p.amount)}</span></span>
                    <span className="text-sm">{p.service_name} · {PAYMENT_METHOD_LABELS[p.method]} · {PAYMENT_STATUS_LABELS[p.status]}</span>
                    <span className="text-xs text-ink-soft">{formatDateTime(p.paid_at ?? p.created_at)} · <span className="font-mono">{p.appointment_code}</span></span>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} noun="cobros" />
          </>
        )}
      </Panel>
      <AppointmentDetailDialog id={selected} onClose={() => setSelected(null)} />
    </>
  )
}
