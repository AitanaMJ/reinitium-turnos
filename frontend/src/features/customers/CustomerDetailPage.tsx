import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, MessageCircle } from 'lucide-react'
import { useCustomer, useUpdateCustomer } from './api'
import { useAppointments } from '@/features/appointments/api'
import { PAGE_SIZE, Pagination, useClampPage } from '@/shared/ui/Pagination'
import { AppointmentDetailDialog } from '@/features/appointments/components/AppointmentDetailDialog'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { TextArea, TextInput } from '@/shared/ui/Field'
import { EmptyState, ErrorState, LoadingBlock } from '@/shared/ui/States'
import { StatusBadge } from '@/shared/ui/StatusBadge'
import { whatsappHref } from '@/shared/hooks/usePublicSettings'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { formatDate, formatDateTime, formatMoney, formatPhone, formatTime } from '@/shared/lib/format'

export default function CustomerDetailPage() {
  useDocumentMeta('Ficha de cliente', undefined, true)
  const id = Number(useParams().id)
  const q = useCustomer(id)
  const update = useUpdateCustomer(id)
  const [form, setForm] = useState({ first_name: '', last_name: '', phone: '', email: '', admin_notes: '' })
  const [selected, setSelected] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)
  const [historyPage, setHistoryPage] = useState(1)
  // Historial paginado en el servidor (10 por página), del turno más reciente al más antiguo.
  const history = useAppointments({ customer_id: id, sort: 'starts_desc', page: historyPage, page_size: PAGE_SIZE })
  useClampPage(historyPage, history.data?.total, PAGE_SIZE, setHistoryPage)

  useEffect(() => {
    if (q.data) setForm({ first_name: q.data.first_name, last_name: q.data.last_name, phone: q.data.phone, email: q.data.email ?? '', admin_notes: q.data.admin_notes ?? '' })
  }, [q.data])

  if (q.isLoading) return <LoadingBlock rows={6} />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const c = q.data

  return (
    <>
      <Link to="/admin/clientes" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-carbon"><ArrowLeft className="size-4" aria-hidden /> Clientes</Link>
      <PageHeader
        title={`${c.first_name} ${c.last_name}`}
        description={`${formatPhone(c.phone)} · Alta ${formatDate(c.created_at)}${c.last_booking_at ? ` · Última reserva ${formatDateTime(c.last_booking_at)}` : ''}`}
        actions={<a href={whatsappHref(c.phone)} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-sm bg-[#1f8f4e] px-4 font-semibold text-white hover:bg-[#187540]"><MessageCircle className="size-4" aria-hidden /> WhatsApp</a>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {[['Sesiones', c.completed_sessions], ['Turnos', c.total_appointments], ['Última visita', c.last_visit ? formatDate(c.last_visit) : '—']].map(([k, v]) => (
              <div key={k} className="rounded-sm border border-neutral-200 bg-white p-3"><p className="text-[11px] font-bold uppercase text-ink-soft">{k}</p><p className="font-display text-xl font-bold">{v}</p></div>
            ))}
          </div>
          <Panel title="Datos de contacto">
            <form
              noValidate
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                setSaved(false)
                update.mutate({ ...form, email: form.email || null, admin_notes: form.admin_notes || null }, { onSuccess: () => setSaved(true) })
              }}
            >
              <TextInput label="Nombre" required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
              <TextInput label="Apellido" required value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
              <TextInput label="Teléfono" required type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} hint="Se normaliza automáticamente para evitar duplicados." />
              <TextInput label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <TextArea label="Observaciones administrativas" value={form.admin_notes} onChange={(e) => setForm({ ...form, admin_notes: e.target.value })} />
              {update.error && <ErrorState error={update.error} />}
              {saved && <p role="status" className="text-sm font-semibold text-emerald-700">Cambios guardados.</p>}
              <Button type="submit" variant="dark" loading={update.isPending}>Guardar cambios</Button>
            </form>
          </Panel>
        </div>
        <Panel title="Historial de turnos" className="lg:col-span-2">
          {history.isLoading ? (
            <LoadingBlock rows={4} />
          ) : history.error ? (
            <ErrorState error={history.error} onRetry={() => history.refetch()} />
          ) : !history.data?.items.length ? (
            <EmptyState title="Sin turnos" />
          ) : (
            <>
              <ul className="divide-y divide-neutral-100">
                {history.data.items.map((a) => (
                  <li key={a.id}>
                    <button type="button" onClick={() => setSelected(a.id)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:bg-neutral-50">
                      <span><strong>{formatDate(a.starts_at)} {formatTime(a.starts_at)}</strong> · {a.service_name} <span className="text-ink-soft">· {formatMoney(a.price)}</span></span>
                      <StatusBadge status={a.status} />
                    </button>
                  </li>
                ))}
              </ul>
              <Pagination page={historyPage} pageSize={PAGE_SIZE} total={history.data.total} onPageChange={setHistoryPage} noun="turnos" />
            </>
          )}
        </Panel>
      </div>
      <AppointmentDetailDialog id={selected} onClose={() => setSelected(null)} />
    </>
  )
}
