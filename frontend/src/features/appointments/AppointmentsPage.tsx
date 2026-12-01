import { useEffect, useState } from 'react'
import { Download, FilterX, Loader2, Plus, Search } from 'lucide-react'
import { useAppointments, type AppointmentFilters, type AppointmentQuick, type AppointmentSort } from './api'
import { AppointmentDetailDialog } from './components/AppointmentDetailDialog'
import { NewAppointmentDialog } from './components/NewAppointmentDialog'
import { useAdminServices } from '@/features/services/adminApi'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { TextInput } from '@/shared/ui/Field'
import { DatePicker } from '@/shared/ui/DatePicker'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { PAGE_SIZE, Pagination, useClampPage } from '@/shared/ui/Pagination'
import { EmptyState, ErrorState, LoadingBlock } from '@/shared/ui/States'
import { StatusBadge } from '@/shared/ui/StatusBadge'
import { downloadFile, errorMessage } from '@/shared/api/http'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue'
import { useListParams } from '@/shared/hooks/useListParams'
import { formatDate, formatDateTime, formatMoney, formatPhone, formatTime } from '@/shared/lib/format'
import { STATUS_LABELS, type AppointmentStatus } from '@/shared/types'

const QUICK = [
  { value: 'all', label: 'Todos' },
  { value: 'created_today', label: 'Creados hoy' },
  { value: 'today', label: 'Turnos de hoy' },
  { value: 'upcoming', label: 'Próximos' },
  { value: 'pending', label: 'Pendientes' },
]

const SORTS: { value: AppointmentSort; label: string }[] = [
  { value: 'created_desc', label: 'Más recientes primero' },
  { value: 'created_asc', label: 'Más antiguos primero' },
  { value: 'starts_asc', label: 'Fecha del turno ascendente' },
  { value: 'starts_desc', label: 'Fecha del turno descendente' },
]

const DEFAULTS = { quick: 'all', q: '', date_from: '', date_to: '', service_id: '', status: '', sort: 'created_desc' }

export default function AppointmentsPage() {
  useDocumentMeta('Turnos', undefined, true)
  const { values: f, page, set, setPage, reset, isFiltered } = useListParams(DEFAULTS)
  // El texto se escribe libremente; el filtro (y la consulta) se aplica 350 ms después de la última tecla.
  const [q, setQ] = useState(f.q)
  const debouncedQ = useDebouncedValue(q)
  useEffect(() => {
    if (debouncedQ.trim() !== f.q) set({ q: debouncedQ.trim() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ])

  const filters: AppointmentFilters = {
    quick: f.quick === 'all' ? '' : (f.quick as AppointmentQuick),
    q: f.q || undefined,
    date_from: f.date_from,
    date_to: f.date_to,
    service_id: f.service_id,
    status: f.status as AppointmentStatus | '',
    sort: f.sort as AppointmentSort,
  }
  const list = useAppointments({ ...filters, page, page_size: PAGE_SIZE })
  useClampPage(page, list.data?.total, PAGE_SIZE, setPage)
  const services = useAdminServices()
  const [selected, setSelected] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const exportCsv = async () => {
    setExportError(null)
    setExporting(true)
    try {
      // Sin page/page_size: el CSV incluye todos los registros que coinciden con los filtros.
      await downloadFile('/api/admin/appointments/export.csv', { ...filters }, 'turnos.csv')
    } catch (e) {
      setExportError(errorMessage(e))
    } finally {
      setExporting(false)
    }
  }

  const clearAll = () => {
    setQ('')
    reset()
  }

  return (
    <>
      <PageHeader
        title="Turnos"
        description="Buscá, filtrá y gestioná todas las reservas."
        actions={
          <>
            <Button variant="secondary" className="!bg-white !text-carbon" loading={exporting} icon={<Download className="size-4" aria-hidden />} onClick={exportCsv}>
              Exportar CSV
            </Button>
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              Nuevo turno
            </Button>
          </>
        }
      />
      {exportError && <ErrorState className="mb-4" error={new Error(exportError)} />}

      <Panel className="mb-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl label="Filtro rápido" value={f.quick} onChange={(v) => set({ quick: v })} segments={QUICK} />
            {isFiltered && (
              <Button size="sm" variant="ghost" icon={<FilterX className="size-4" aria-hidden />} onClick={clearAll}>
                Limpiar filtros
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <div className="relative sm:col-span-2 lg:col-span-1 xl:col-span-2">
              <TextInput label="Buscar" placeholder="Nombre, teléfono o código" value={q} onChange={(e) => setQ(e.target.value)} className="[&_input]:pr-10" />
              {q !== debouncedQ ? (
                <Loader2 className="pointer-events-none absolute right-3 top-[2.45rem] size-4 animate-spin text-neutral-400" aria-hidden />
              ) : (
                <Search className="pointer-events-none absolute right-3 top-[2.45rem] size-4 text-neutral-400" aria-hidden />
              )}
            </div>
            <DatePicker label="Desde" value={f.date_from} max={f.date_to || undefined} onChange={(v) => set({ date_from: v })} />
            <DatePicker label="Hasta" value={f.date_to} min={f.date_from || undefined} onChange={(v) => set({ date_to: v })} />
            <SelectMenu
              label="Servicio"
              value={f.service_id}
              onChange={(v) => set({ service_id: v })}
              options={[{ value: '', label: 'Todos' }, ...(services.data ?? []).map((s) => ({ value: String(s.id), label: s.name }))]}
            />
            <SelectMenu
              label="Estado"
              value={f.status}
              onChange={(v) => set({ status: v })}
              options={[{ value: '', label: 'Todos' }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))]}
            />
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-neutral-100 pt-3">
            <p className="text-sm text-ink-soft" aria-live="polite">
              {list.data && (
                <>
                  <strong className="text-carbon tabular-nums">{list.data.total}</strong> turno{list.data.total === 1 ? '' : 's'} encontrado{list.data.total === 1 ? '' : 's'}
                </>
              )}
              {list.isFetching && !list.isLoading && <Loader2 className="ml-2 inline size-3.5 animate-spin text-energy" aria-label="Actualizando" />}
            </p>
            <SelectMenu label="Ordenar por" value={f.sort} onChange={(v) => set({ sort: v })} options={SORTS} className="w-full sm:w-64" />
          </div>
        </div>
      </Panel>

      <Panel>
        {list.isLoading ? (
          <LoadingBlock rows={6} />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data || list.data.items.length === 0 ? (
          <EmptyState title="No hay turnos con estos filtros">
            {isFiltered ? (
              <button type="button" className="font-semibold text-energy-dark underline" onClick={clearAll}>
                Limpiar filtros
              </button>
            ) : (
              'Todavía no se registraron turnos.'
            )}
          </EmptyState>
        ) : (
          <>
            {/* Tabla en escritorio */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-neutral-200 text-xs uppercase tracking-wider text-ink-soft">
                  <tr>
                    <th scope="col" className="py-2 pr-3">Turno</th>
                    <th scope="col" className="py-2 pr-3">Cliente</th>
                    <th scope="col" className="py-2 pr-3">Servicio</th>
                    <th scope="col" className="py-2 pr-3">Estado</th>
                    <th scope="col" className="py-2 pr-3">Código · registro</th>
                    <th scope="col" className="py-2 pr-3 text-right">Precio</th>
                    <th scope="col" className="py-2"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {list.data.items.map((a) => (
                    <tr key={a.id} className="hover:bg-neutral-50">
                      <td className="py-3 pr-3 whitespace-nowrap"><span className="font-semibold">{formatDate(a.starts_at)}</span> {formatTime(a.starts_at)}</td>
                      <td className="py-3 pr-3"><span className="font-semibold">{a.customer_name}</span><br /><span className="text-xs text-ink-soft">{formatPhone(a.customer_phone)}</span></td>
                      <td className="py-3 pr-3">{a.service_name}</td>
                      <td className="py-3 pr-3"><StatusBadge status={a.status} /></td>
                      <td className="py-3 pr-3">
                        <span className="font-mono text-xs">{a.code}</span>
                        <br />
                        <span className="text-xs text-ink-soft" title="Fecha en que se registró la reserva">{formatDateTime(a.created_at)}</span>
                      </td>
                      <td className="py-3 pr-3 text-right">{formatMoney(a.price)}</td>
                      <td className="py-3 text-right">
                        <button type="button" onClick={() => setSelected(a.id)} className="rounded-sm px-2 py-1 font-semibold text-energy-dark hover:bg-orange-50">
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Tarjetas en móvil */}
            <ul className="divide-y divide-neutral-200 md:hidden">
              {list.data.items.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => setSelected(a.id)} className="flex w-full flex-col gap-1 py-3 text-left">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{formatDate(a.starts_at)} · {formatTime(a.starts_at)}</span>
                      <StatusBadge status={a.status} />
                    </span>
                    <span>{a.customer_name} — {a.service_name}</span>
                    <span className="text-xs text-ink-soft"><span className="font-mono">{a.code}</span> · registrado {formatDateTime(a.created_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} noun="turnos" />
          </>
        )}
      </Panel>

      <AppointmentDetailDialog id={selected} onClose={() => setSelected(null)} />
      <NewAppointmentDialog open={creating} onClose={() => setCreating(false)} onCreated={setSelected} />
    </>
  )
}
