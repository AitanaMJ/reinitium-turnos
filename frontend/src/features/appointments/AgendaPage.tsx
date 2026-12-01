import { useEffect, useMemo, useState } from 'react'
import { Ban, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useAppointments, useBlockActions, useBlocks, type AppointmentRow, type BlockedSlot } from './api'
import { AppointmentDetailDialog } from './components/AppointmentDetailDialog'
import { NewAppointmentDialog } from './components/NewAppointmentDialog'
import { useAdminServices, useResources } from '@/features/services/adminApi'
import { monthRange, shiftMonth } from '@/features/booking/components/Calendar'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { Dialog } from '@/shared/ui/Dialog'
import { TextInput } from '@/shared/ui/Field'
import { DatePicker } from '@/shared/ui/DatePicker'
import { TimePicker } from '@/shared/ui/TimePicker'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { useFeatures } from '@/features/authentication/api'
import { timeToMinutes } from '@/shared/lib/dates'
import { ErrorState, LoadingBlock } from '@/shared/ui/States'
import { STATUS_STYLES } from '@/shared/ui/StatusBadge'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { addDays, dateKey, formatTime, keyLabel, localToIso, todayKey, weekdayOf } from '@/shared/lib/format'
import { cn } from '@/shared/lib/cn'
import { STATUS_LABELS, type AppointmentStatus } from '@/shared/types'

type View = 'day' | 'week' | 'month'
const START_HOUR = 7
const END_HOUR = 22
const HOUR_PX = 56

function minutesOfDay(iso: string): number {
  const [h, m] = formatTime(iso).split(':').map(Number) as [number, number]
  return h * 60 + m
}

function TimelineColumn({ day, items, blocks, onOpen }: { day: string; items: AppointmentRow[]; blocks: BlockedSlot[]; onOpen: (id: number) => void }) {
  const top = (iso: string) => ((minutesOfDay(iso) - START_HOUR * 60) / 60) * HOUR_PX
  return (
    <div className="relative border-l border-neutral-200" style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}>
      {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
        <div key={i} className="absolute inset-x-0 border-t border-neutral-100" style={{ top: i * HOUR_PX }} aria-hidden />
      ))}
      {blocks.filter((b) => dateKey(b.starts_at) === day || dateKey(b.ends_at) === day).map((b) => {
        const start = dateKey(b.starts_at) === day ? top(b.starts_at) : 0
        const end = dateKey(b.ends_at) === day ? top(b.ends_at) : (END_HOUR - START_HOUR) * HOUR_PX
        return (
          <div key={`b${b.id}`} className="track-lines absolute inset-x-1 rounded-sm bg-neutral-200/70 px-2 py-1 text-[11px] font-semibold text-neutral-700" style={{ top: Math.max(0, start), height: Math.max(18, end - start) }}>
            Bloqueado{b.reason ? `: ${b.reason}` : ''}
          </div>
        )
      })}
      {items.map((a) => {
        const height = Math.max(26, (a.duration_minutes / 60) * HOUR_PX - 2)
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => onOpen(a.id)}
            className={cn('absolute inset-x-1 overflow-hidden rounded-sm border-l-4 px-2 py-1 text-left text-xs shadow-sm transition hover:z-10 hover:shadow-md', STATUS_STYLES[a.status].block)}
            style={{ top: top(a.starts_at), height }}
            aria-label={`${formatTime(a.starts_at)} ${a.service_name}, ${a.customer_name}, ${STATUS_LABELS[a.status]}`}
          >
            <span className="block font-bold">{formatTime(a.starts_at)} · {a.service_name}</span>
            <span className="block truncate">{a.customer_name}</span>
          </button>
        )
      })}
    </div>
  )
}

function HourGutter() {
  return (
    <div className="relative" style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }} aria-hidden>
      {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
        <span key={i} className="absolute right-2 -translate-y-1/2 text-[11px] text-ink-soft tabular-nums" style={{ top: i * HOUR_PX }}>
          {String(START_HOUR + i).padStart(2, '0')}:00
        </span>
      ))}
    </div>
  )
}

export default function AgendaPage() {
  useDocumentMeta('Agenda', undefined, true)
  const [view, setView] = useState<View>('day')
  const [anchor, setAnchor] = useState(todayKey())
  const [serviceId, setServiceId] = useState<number | ''>('')
  const [status, setStatus] = useState<AppointmentStatus | ''>('')
  const [resourceId, setResourceId] = useState<number | ''>('')
  const features = useFeatures()
  const [selected, setSelected] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [blocking, setBlocking] = useState(false)

  const range = useMemo(() => {
    if (view === 'day') return { from: anchor, to: anchor }
    if (view === 'week') {
      const from = addDays(anchor, -weekdayOf(anchor))
      return { from, to: addDays(from, 6) }
    }
    const { first, last } = monthRange(anchor.slice(0, 7))
    return { from: first, to: last }
  }, [view, anchor])

  // Vista de calendario: no se pagina (trae todos los turnos del día/semana/mes visible).
  const list = useAppointments({
    date_from: range.from,
    date_to: range.to,
    service_id: serviceId,
    status,
    resource_id: features.advanced_resources ? resourceId : '',
    sort: 'starts_asc',
    page_size: 500,
  })
  const blocks = useBlocks(localToIso(range.from, '00:00'), localToIso(addDays(range.to, 1), '00:00'))
  const services = useAdminServices()
  const resources = useResources(features.advanced_resources)
  const blockActions = useBlockActions()

  const byDay = useMemo(() => {
    const map = new Map<string, AppointmentRow[]>()
    for (const a of list.data?.items ?? []) map.set(dateKey(a.starts_at), [...(map.get(dateKey(a.starts_at)) ?? []), a])
    return map
  }, [list.data])

  const move = (dir: -1 | 1) => {
    if (view === 'day') setAnchor(addDays(anchor, dir))
    else if (view === 'week') setAnchor(addDays(anchor, dir * 7))
    else setAnchor(`${shiftMonth(anchor.slice(0, 7), dir)}-01`)
  }

  const title =
    view === 'day'
      ? keyLabel(anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : view === 'week'
        ? `${keyLabel(range.from, { day: 'numeric', month: 'short' })} – ${keyLabel(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}`
        : keyLabel(range.from, { month: 'long', year: 'numeric' })

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(range.from, i))
  const dayBlocks = blocks.data ?? []

  return (
    <>
      <PageHeader
        title="Agenda"
        actions={
          <>
            <Button variant="secondary" className="!bg-white !text-carbon" icon={<Ban className="size-4" aria-hidden />} onClick={() => setBlocking(true)}>
              Bloquear horario
            </Button>
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              Nuevo turno
            </Button>
          </>
        }
      />

      <Panel className="mb-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="Vista" className="flex rounded-sm border border-neutral-300 p-0.5">
              {(['day', 'week', 'month'] as const).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} type="button" onClick={() => setView(v)} className={cn('rounded-sm px-3 py-1.5 text-sm font-semibold', view === v ? 'bg-carbon text-ice' : 'hover:bg-neutral-100')}>
                  {v === 'day' ? 'Día' : v === 'week' ? 'Semana' : 'Mes'}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => move(-1)} className="grid size-9 place-items-center rounded-sm border border-neutral-300 hover:bg-neutral-100" aria-label="Anterior"><ChevronLeft className="size-4" aria-hidden /></button>
            <button type="button" onClick={() => setAnchor(todayKey())} className="rounded-sm border border-neutral-300 px-3 py-1.5 text-sm font-semibold hover:bg-neutral-100">Hoy</button>
            <button type="button" onClick={() => move(1)} className="grid size-9 place-items-center rounded-sm border border-neutral-300 hover:bg-neutral-100" aria-label="Siguiente"><ChevronRight className="size-4" aria-hidden /></button>
            <p className="ml-1 font-display text-xl font-bold uppercase" aria-live="polite">{title}</p>
          </div>
          <div className={cn('grid gap-2 sm:grid-cols-3', features.advanced_resources && 'xl:grid-cols-4')}>
            <DatePicker label="Ir a fecha" value={anchor} clearable={false} onChange={(v) => v && setAnchor(v)} className="sm:w-48" />
            <SelectMenu
              label="Servicio"
              value={String(serviceId)}
              onChange={(v) => setServiceId(v ? Number(v) : '')}
              options={[{ value: '', label: 'Todos' }, ...(services.data ?? []).map((s) => ({ value: String(s.id), label: s.name }))]}
              className="sm:w-52"
            />
            <SelectMenu
              label="Estado"
              value={status}
              onChange={(v) => setStatus(v as AppointmentStatus | '')}
              options={[{ value: '', label: 'Todos' }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))]}
              className="sm:w-44"
            />
            {features.advanced_resources && (
              <SelectMenu
                label="Profesional / recurso"
                value={String(resourceId)}
                onChange={(v) => setResourceId(v ? Number(v) : '')}
                options={[{ value: '', label: 'Todos' }, ...(resources.data ?? []).map((r) => ({ value: String(r.id), label: r.name }))]}
              />
            )}
          </div>
        </div>
        <ul className="mt-4 flex flex-wrap gap-3 text-xs" aria-label="Referencias de estados">
          {(Object.keys(STATUS_LABELS) as AppointmentStatus[]).map((s) => (
            <li key={s} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-full', STATUS_STYLES[s].dot)} aria-hidden />{STATUS_LABELS[s]}</li>
          ))}
        </ul>
      </Panel>

      <Panel>
        {list.isLoading ? (
          <LoadingBlock rows={8} />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : view === 'day' ? (
          <div className="grid grid-cols-[3.5rem_1fr]">
            <HourGutter />
            <TimelineColumn day={anchor} items={byDay.get(anchor) ?? []} blocks={dayBlocks} onOpen={setSelected} />
          </div>
        ) : view === 'week' ? (
          <>
            <div className="hidden overflow-x-auto md:block">
              <div className="min-w-[860px]">
                <div className="grid grid-cols-[3.5rem_repeat(7,1fr)] border-b border-neutral-200 pb-2">
                  <span />
                  {weekDays.map((d) => (
                    <button key={d} type="button" onClick={() => { setAnchor(d); setView('day') }} className={cn('text-center text-sm font-semibold hover:text-energy-dark', d === todayKey() && 'text-energy-dark')}>
                      {keyLabel(d, { weekday: 'short', day: 'numeric' })}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-[3.5rem_repeat(7,1fr)] pt-2">
                  <HourGutter />
                  {weekDays.map((d) => <TimelineColumn key={d} day={d} items={byDay.get(d) ?? []} blocks={dayBlocks} onOpen={setSelected} />)}
                </div>
              </div>
            </div>
            <ul className="space-y-4 md:hidden">
              {weekDays.map((d) => (
                <li key={d}>
                  <p className="font-semibold">{keyLabel(d, { weekday: 'long', day: 'numeric', month: 'short' })}</p>
                  <ul className="mt-1 space-y-1">
                    {(byDay.get(d) ?? []).map((a) => (
                      <li key={a.id}>
                        <button type="button" onClick={() => setSelected(a.id)} className={cn('w-full rounded-sm border-l-4 px-3 py-2 text-left text-sm', STATUS_STYLES[a.status].block)}>
                          <strong>{formatTime(a.starts_at)}</strong> · {a.service_name} — {a.customer_name}
                        </button>
                      </li>
                    ))}
                    {!(byDay.get(d) ?? []).length && <li className="text-sm text-ink-soft">Sin turnos</li>}
                  </ul>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div>
            <div className="grid grid-cols-7 gap-1 pb-1 text-center text-xs font-bold uppercase text-ink-soft">
              {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: weekdayOf(range.from) }, (_, i) => <span key={`e${i}`} />)}
              {Array.from({ length: Number(range.to.slice(8)) }, (_, i) => {
                const d = addDays(range.from, i)
                const items = byDay.get(d) ?? []
                return (
                  <button key={d} type="button" onClick={() => { setAnchor(d); setView('day') }} className={cn('flex min-h-20 flex-col items-start gap-1 rounded-sm border p-1.5 text-left hover:border-carbon sm:min-h-28', d === todayKey() ? 'border-energy' : 'border-neutral-200')} aria-label={`${keyLabel(d, { day: 'numeric', month: 'long' })}: ${items.length} turnos`}>
                    <span className="text-sm font-bold tabular-nums">{Number(d.slice(8))}</span>
                    <span className="hidden w-full space-y-0.5 sm:block">
                      {items.slice(0, 3).map((a) => (
                        <span key={a.id} className={cn('block truncate rounded-sm border-l-2 px-1 text-[11px]', STATUS_STYLES[a.status].block)}>
                          {formatTime(a.starts_at)} {a.customer_name}
                        </span>
                      ))}
                      {items.length > 3 && <span className="block text-[11px] text-ink-soft">+{items.length - 3} más</span>}
                    </span>
                    {items.length > 0 && <span className="rounded-sm bg-carbon px-1.5 text-[11px] font-bold text-ice sm:hidden">{items.length}</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {dayBlocks.length > 0 && (
          <div className="mt-6 border-t border-neutral-200 pt-4">
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-ink-soft">Bloqueos en el período</h2>
            <ul className="space-y-1 text-sm">
              {dayBlocks.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2">
                  <span>
                    {keyLabel(dateKey(b.starts_at), { day: 'numeric', month: 'short' })} {formatTime(b.starts_at)} – {formatTime(b.ends_at)}
                    {b.resource_id
                      ? features.advanced_resources
                        ? ` · ${(resources.data ?? []).find((r) => r.id === b.resource_id)?.name ?? 'Recurso'}`
                        : ''
                      : ' · Todo el local'}
                    {b.reason ? ` · ${b.reason}` : ''}
                  </span>
                  <button type="button" onClick={() => blockActions.remove.mutate(b.id)} className="grid size-8 place-items-center rounded-sm text-red-700 hover:bg-red-50" aria-label="Eliminar bloqueo">
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <AppointmentDetailDialog id={selected} onClose={() => setSelected(null)} />
      <NewAppointmentDialog open={creating} onClose={() => setCreating(false)} initialDate={anchor} onCreated={setSelected} />
      <BlockDialog open={blocking} onClose={() => setBlocking(false)} day={anchor} />
    </>
  )
}

function BlockDialog({ open, onClose, day }: { open: boolean; onClose: () => void; day: string }) {
  const features = useFeatures()
  const resources = useResources(features.advanced_resources)
  const { create } = useBlockActions()
  const [date, setDate] = useState(day)
  const [from, setFrom] = useState('09:00')
  const [to, setTo] = useState('10:00')
  const [resourceId, setResourceId] = useState<number | ''>('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setDate(day)
      setErr(null)
      create.reset()
    }
  }, [open, day]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => {
    setErr(null)
    if (!date) return setErr('Elegí la fecha del bloqueo.')
    if (!from || !to) return setErr('Completá el horario de inicio y de fin (HH:mm).')
    if (timeToMinutes(to) <= timeToMinutes(from)) return setErr('La hora de fin tiene que ser posterior a la de inicio.')
    create.mutate(
      {
        starts_at: localToIso(date, from),
        ends_at: localToIso(date, to),
        resource_id: features.advanced_resources ? resourceId || null : null,
        reason: reason || null,
      },
      { onSuccess: onClose },
    )
  }

  return (
    <Dialog open={open} onClose={onClose} title="Bloquear horario" description="Los horarios bloqueados no se ofrecen para reservar." mobileFullScreen footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={create.isPending} onClick={submit}>Bloquear</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <DatePicker className="sm:col-span-2" label="Fecha" required value={date} min={todayKey()} onChange={setDate} />
        <TimePicker label="Desde" required step={30} min="06:00" max="23:30" value={from} onChange={setFrom} />
        <TimePicker label="Hasta" required step={30} min="06:00" max="23:59" value={to} onChange={setTo} />
        {features.advanced_resources && (
          <SelectMenu
            className="sm:col-span-2"
            label="Afecta a"
            value={String(resourceId)}
            onChange={(v) => setResourceId(v ? Number(v) : '')}
            options={[{ value: '', label: 'Todo el local' }, ...(resources.data ?? []).map((r) => ({ value: String(r.id), label: r.name }))]}
          />
        )}
        <TextInput className="sm:col-span-2" label="Motivo (opcional)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {err && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{err}</p>}
      {create.error && <ErrorState className="mt-3" error={create.error} />}
    </Dialog>
  )
}
