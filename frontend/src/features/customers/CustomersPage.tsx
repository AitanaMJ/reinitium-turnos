import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Download, FilterX, Loader2, Search } from 'lucide-react'
import { useCustomers, type CustomerQuick, type CustomerSort } from './api'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { TextInput } from '@/shared/ui/Field'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { PAGE_SIZE, Pagination, useClampPage } from '@/shared/ui/Pagination'
import { EmptyState, ErrorState, LoadingBlock } from '@/shared/ui/States'
import { downloadFile, errorMessage } from '@/shared/api/http'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue'
import { useListParams } from '@/shared/hooks/useListParams'
import { formatDate, formatDateTime, formatPhone } from '@/shared/lib/format'

const QUICK = [
  { value: 'all', label: 'Todos los clientes' },
  { value: 'registered_today', label: 'Registrados hoy' },
  { value: 'booked_today', label: 'Con turnos creados hoy' },
]

const SORTS: { value: CustomerSort; label: string }[] = [
  { value: 'created_desc', label: 'Registrados recientemente' },
  { value: 'created_asc', label: 'Registrados más antiguos' },
  { value: 'last_booking', label: 'Última reserva' },
  { value: 'name_asc', label: 'Nombre de A a Z' },
  { value: 'name_desc', label: 'Nombre de Z a A' },
]

const DEFAULTS = { quick: 'all', q: '', sort: 'created_desc' }

export default function CustomersPage() {
  useDocumentMeta('Clientes', undefined, true)
  const { values: f, page, set, setPage, reset, isFiltered } = useListParams(DEFAULTS)
  const [q, setQ] = useState(f.q)
  const debouncedQ = useDebouncedValue(q)
  useEffect(() => {
    if (debouncedQ.trim() !== f.q) set({ q: debouncedQ.trim() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ])

  const filters = { q: f.q || undefined, quick: f.quick === 'all' ? ('' as const) : (f.quick as CustomerQuick), sort: f.sort as CustomerSort }
  const list = useCustomers({ ...filters, page })
  useClampPage(page, list.data?.total, PAGE_SIZE, setPage)
  const [exportError, setExportError] = useState<string | null>(null)

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Historial, contacto y observaciones administrativas."
        actions={
          <Button
            variant="secondary"
            className="!bg-white !text-carbon"
            icon={<Download className="size-4" aria-hidden />}
            onClick={async () => {
              setExportError(null)
              try {
                await downloadFile('/api/admin/customers/export.csv', { ...filters }, 'clientes.csv')
              } catch (e) {
                setExportError(errorMessage(e))
              }
            }}
          >
            Exportar CSV
          </Button>
        }
      />
      {exportError && <p role="alert" className="mb-3 text-sm text-red-700">{exportError}</p>}
      <Panel className="mb-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl label="Filtro rápido de clientes" value={f.quick} onChange={(v) => set({ quick: v })} segments={QUICK} />
            {isFiltered && (
              <Button size="sm" variant="ghost" icon={<FilterX className="size-4" aria-hidden />} onClick={() => { setQ(''); reset() }}>
                Limpiar filtros
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="relative">
              <TextInput label="Buscar" placeholder="Nombre, apellido o teléfono (sin importar tildes)" value={q} onChange={(e) => setQ(e.target.value)} className="[&_input]:pr-10" />
              {q !== debouncedQ ? (
                <Loader2 className="pointer-events-none absolute right-3 top-[2.45rem] size-4 animate-spin text-neutral-400" aria-hidden />
              ) : (
                <Search className="pointer-events-none absolute right-3 top-[2.45rem] size-4 text-neutral-400" aria-hidden />
              )}
            </div>
            <SelectMenu label="Ordenar por" value={f.sort} onChange={(v) => set({ sort: v })} options={SORTS} />
          </div>
        </div>
      </Panel>
      <Panel>
        {list.isLoading ? (
          <LoadingBlock rows={6} />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data?.items.length ? (
          <EmptyState title={isFiltered ? 'No hay clientes con estos filtros' : 'Todavía no hay clientes'}>
            {isFiltered ? 'Probá con otra búsqueda o limpiá los filtros.' : 'Los clientes se crean automáticamente al reservar.'}
          </EmptyState>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-neutral-200 text-xs uppercase tracking-wider text-ink-soft">
                  <tr>
                    <th scope="col" className="py-2 pr-3">Cliente</th>
                    <th scope="col" className="py-2 pr-3">Teléfono</th>
                    <th scope="col" className="py-2 pr-3 text-right">Sesiones</th>
                    <th scope="col" className="py-2 pr-3">Última reserva</th>
                    <th scope="col" className="py-2 pr-3">Alta</th>
                    <th scope="col" className="py-2"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {list.data.items.map((c) => (
                    <tr key={c.id} className="hover:bg-neutral-50">
                      <td className="py-3 pr-3"><span className="font-semibold">{c.first_name} {c.last_name}</span>{c.email && <><br /><span className="text-xs text-ink-soft">{c.email}</span></>}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{formatPhone(c.phone)}</td>
                      <td className="py-3 pr-3 text-right tabular-nums">{c.completed_sessions} <span className="text-ink-soft">/ {c.total_appointments}</span></td>
                      <td className="py-3 pr-3 whitespace-nowrap">{c.last_booking_at ? formatDateTime(c.last_booking_at) : '—'}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{formatDate(c.created_at)}</td>
                      <td className="py-3 text-right"><Link to={`/admin/clientes/${c.id}`} className="rounded-sm px-2 py-1 font-semibold text-energy-dark hover:bg-orange-50">Ver ficha</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-neutral-200 md:hidden">
              {list.data.items.map((c) => (
                <li key={c.id}>
                  <Link to={`/admin/clientes/${c.id}`} className="flex flex-col gap-0.5 py-3">
                    <span className="font-semibold">{c.first_name} {c.last_name}</span>
                    <span className="text-sm">{formatPhone(c.phone)}</span>
                    <span className="text-xs text-ink-soft">
                      Alta {formatDate(c.created_at)} · Última reserva {c.last_booking_at ? formatDate(c.last_booking_at) : '—'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} noun="clientes" />
          </>
        )}
      </Panel>
    </>
  )
}
