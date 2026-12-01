import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useResourceMutations, useResources, type Resource } from '@/features/services/adminApi'
import { useIsAdmin } from '@/features/authentication/RequireAuth'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { Checkbox, TextInput } from '@/shared/ui/Field'
import { DatePicker } from '@/shared/ui/DatePicker'
import { TimePicker } from '@/shared/ui/TimePicker'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { useFeatures } from '@/features/authentication/api'
import { SLOT_INTERVAL_OPTIONS, useSaveSettings, useSettings } from '@/features/settings/api'
import { isValidTime, timeToMinutes } from '@/shared/lib/dates'
import { ErrorState, LoadingBlock } from '@/shared/ui/States'
import { PAGE_SIZE, Pagination, useClampPage } from '@/shared/ui/Pagination'
import { http } from '@/shared/api/http'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { WEEKDAYS, keyLabel, todayKey } from '@/shared/lib/format'
import type { Page } from '@/shared/types'
import { RESOURCE_KIND_LABELS, type ResourceKind } from '@/shared/types'

interface Window {
  weekday: number
  opens_at: string
  closes_at: string
}
interface ScheduleException {
  id: number
  day: string
  closed: boolean
  opens_at: string | null
  closes_at: string | null
  reason: string | null
}

function HoursEditor({ readOnly }: { readOnly: boolean }) {
  const qc = useQueryClient()
  const hours = useQuery({ queryKey: ['admin', 'hours'], queryFn: ({ signal }) => http.get<Window[]>('/api/admin/schedule/hours', undefined, signal) })
  const [draft, setDraft] = useState<Window[]>([])
  const [saved, setSaved] = useState(false)
  useEffect(() => { if (hours.data) setDraft(hours.data.map(({ weekday, opens_at, closes_at }) => ({ weekday, opens_at, closes_at }))) }, [hours.data])
  const save = useMutation({
    mutationFn: () => http.put<Window[]>('/api/admin/schedule/hours', { windows: draft }),
    onSuccess: (data) => { qc.setQueryData(['admin', 'hours'], data); qc.invalidateQueries({ queryKey: ['public', 'settings'] }); setSaved(true) },
  })
  const update = (index: number, patch: Partial<Window>) => { setSaved(false); setDraft(draft.map((w, i) => (i === index ? { ...w, ...patch } : w))) }
  const invalid = draft.find((w) => !isValidTime(w.opens_at) || !isValidTime(w.closes_at) || timeToMinutes(w.closes_at) <= timeToMinutes(w.opens_at))

  if (hours.isLoading) return <LoadingBlock rows={4} />
  if (hours.error) return <ErrorState error={hours.error} onRetry={() => hours.refetch()} />

  return (
    <Panel title="Horarios de atención semanales">
      <p className="mb-4 text-sm text-ink-soft">Cargá una o más franjas por día. El tiempo entre franjas funciona como descanso (por ejemplo 09:00–13:00 y 16:00–20:00).</p>
      <div className="space-y-4">
        {WEEKDAYS.map((label, weekday) => {
          const items = draft.map((w, i) => ({ w, i })).filter(({ w }) => w.weekday === weekday)
          return (
            <div key={label} className="grid gap-2 border-b border-neutral-100 pb-4 sm:grid-cols-[8rem_1fr]">
              <p className="pt-2 font-semibold">{label}</p>
              <div className="space-y-2">
                {items.length === 0 && <p className="pt-2 text-sm text-ink-soft">Cerrado</p>}
                {items.map(({ w, i }) => (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    <TimePicker label="Apertura" value={w.opens_at} disabled={readOnly} step={30} onChange={(v) => update(i, { opens_at: v })} className="w-36" />
                    <TimePicker label="Cierre" value={w.closes_at} disabled={readOnly} step={30} onChange={(v) => update(i, { closes_at: v })} className="w-36" />
                    {!readOnly && (
                      <button type="button" className="mb-1 grid size-10 place-items-center rounded-sm text-red-700 hover:bg-red-50" aria-label={`Quitar franja de ${label}`} onClick={() => { setSaved(false); setDraft(draft.filter((_, j) => j !== i)) }}>
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
                {!readOnly && (
                  <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-energy-dark hover:underline" onClick={() => { setSaved(false); setDraft([...draft, { weekday, opens_at: '09:00', closes_at: '13:00' }]) }}>
                    <Plus className="size-4" aria-hidden /> Agregar franja
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {save.error && <ErrorState className="mt-4" error={save.error} />}
      {saved && <p role="status" className="mt-4 text-sm font-semibold text-emerald-700">Horarios guardados.</p>}
      {invalid && !readOnly && (
        <p role="alert" className="mt-4 text-sm font-semibold text-red-700">
          Revisá la franja del {WEEKDAYS[invalid.weekday]}: completá apertura y cierre (HH:mm) y que el cierre sea posterior.
        </p>
      )}
      {!readOnly && <Button className="mt-4" variant="dark" disabled={Boolean(invalid)} loading={save.isPending} onClick={() => save.mutate()}>Guardar horarios</Button>}
    </Panel>
  )
}

function OnlineBookingPanel({ readOnly }: { readOnly: boolean }) {
  const settings = useSettings()
  const save = useSaveSettings()
  const [chosen, setChosen] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)
  const current = chosen ?? settings.data?.slot_interval_minutes ?? null
  // Si hay un valor heredado fuera de la lista (p. ej. 45) se muestra igual, sin cambiarlo.
  const choices = [...new Set([...SLOT_INTERVAL_OPTIONS, ...(current ? [current] : [])])].sort((a, b) => a - b)

  return (
    <Panel title="Configuración de reservas online">
      {settings.isLoading ? <LoadingBlock rows={1} /> : settings.error ? <ErrorState error={settings.error} /> : (
        <form
          className="flex flex-wrap items-end gap-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (current) save.mutate({ slot_interval_minutes: current }, { onSuccess: () => { setSaved(true); setChosen(null) } })
          }}
        >
          <SelectMenu
            label="Intervalo entre horarios ofrecidos"
            className="w-full sm:w-72"
            disabled={readOnly}
            value={current ? String(current) : ''}
            onChange={(v) => { setSaved(false); setChosen(Number(v)) }}
            hint="Definí cada cuántos minutos se ofrecen horarios en la página de reservas. Desde el panel administrativo siempre podés asignar cualquier horario exacto."
            options={choices.map((m) => ({ value: String(m), label: `Cada ${m} minutos` }))}
          />
          {!readOnly && (
            <Button type="submit" variant="dark" loading={save.isPending} disabled={chosen === null || chosen === settings.data?.slot_interval_minutes}>
              Guardar intervalo
            </Button>
          )}
          <p role="status" className="min-h-5 basis-full text-sm text-emerald-700">{saved ? 'Intervalo guardado. Ya se aplica a la página de reservas.' : ''}</p>
          {save.error && <ErrorState className="basis-full" error={save.error} />}
        </form>
      )}
      <p className="text-xs text-ink-soft">El intervalo no cambia la duración de los servicios: cada turno ocupa su duración más el tiempo de preparación.</p>
    </Panel>
  )
}

function ExceptionsPanel({ readOnly }: { readOnly: boolean }) {
  const qc = useQueryClient()
  const from = todayKey()
  const [page, setPage] = useState(1)
  // Próximos feriados y días especiales, 10 por página (paginado en el servidor).
  const list = useQuery({
    queryKey: ['admin', 'exceptions', from, page],
    queryFn: ({ signal }) =>
      http.get<Page<ScheduleException>>('/api/admin/schedule/exceptions/page', { from, page, page_size: PAGE_SIZE }, signal),
    placeholderData: keepPreviousData,
  })
  useClampPage(page, list.data?.total, PAGE_SIZE, setPage)
  const [form, setForm] = useState({ day: '', closed: true, opens_at: '10:00', closes_at: '13:00', reason: '' })
  const [formError, setFormError] = useState<string | null>(null)
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['admin', 'exceptions'] }); qc.invalidateQueries({ queryKey: ['admin', 'slots'] }) }
  const add = useMutation({
    mutationFn: () => http.post('/api/admin/schedule/exceptions', { day: form.day, closed: form.closed, opens_at: form.closed ? null : form.opens_at, closes_at: form.closed ? null : form.closes_at, reason: form.reason || null }),
    onSuccess: () => { invalidate(); setForm({ ...form, day: '', reason: '' }) },
  })
  const remove = useMutation({ mutationFn: (id: number) => http.delete(`/api/admin/schedule/exceptions/${id}`), onSuccess: invalidate })

  return (
    <Panel title="Feriados y días especiales">
      {list.isLoading ? <LoadingBlock rows={2} /> : list.error ? <ErrorState error={list.error} /> : (
        <div className="mb-4">
        <ul className="divide-y divide-neutral-100 text-sm">
          {(list.data?.items ?? []).length === 0 && <li className="py-2 text-ink-soft">No hay excepciones próximas cargadas.</li>}
          {(list.data?.items ?? []).map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-2 py-2">
              <span><strong>{keyLabel(e.day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</strong> · {e.closed ? 'Cerrado' : `${e.opens_at}–${e.closes_at}`}{e.reason ? ` · ${e.reason}` : ''}</span>
              {!readOnly && <button type="button" className="grid size-8 place-items-center rounded-sm text-red-700 hover:bg-red-50" aria-label="Eliminar excepción" onClick={() => remove.mutate(e.id)}><Trash2 className="size-4" aria-hidden /></button>}
            </li>
          ))}
        </ul>
        {list.data && <Pagination className="mt-3" page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} noun="días especiales" />}
        </div>
      )}
      {!readOnly && (
        <form
          className="grid gap-3 sm:grid-cols-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            setFormError(null)
            if (!form.day) return setFormError('Elegí la fecha.')
            if (!form.closed && (!isValidTime(form.opens_at) || !isValidTime(form.closes_at) || timeToMinutes(form.closes_at) <= timeToMinutes(form.opens_at)))
              return setFormError('Revisá el horario especial: el cierre tiene que ser posterior a la apertura.')
            add.mutate()
          }}
        >
          <DatePicker label="Fecha" required value={form.day} min={from} onChange={(v) => setForm({ ...form, day: v })} />
          <TextInput label="Motivo" placeholder="Feriado, vacaciones…" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <Checkbox className="sm:col-span-2" label="Cerrado todo el día" checked={form.closed} onChange={(e) => setForm({ ...form, closed: e.target.checked })} />
          {!form.closed && (
            <>
              <TimePicker label="Apertura especial" value={form.opens_at} onChange={(v) => setForm({ ...form, opens_at: v })} />
              <TimePicker label="Cierre especial" value={form.closes_at} onChange={(v) => setForm({ ...form, closes_at: v })} />
            </>
          )}
          {formError && <p role="alert" className="text-sm font-semibold text-red-700 sm:col-span-2">{formError}</p>}
          <div className="sm:col-span-2"><Button type="submit" variant="dark" loading={add.isPending}>Agregar excepción</Button></div>
          {(add.error || remove.error) && <ErrorState className="sm:col-span-2" error={add.error ?? remove.error} />}
        </form>
      )}
    </Panel>
  )
}

function ResourcesPanel({ readOnly }: { readOnly: boolean }) {
  const resources = useResources()
  const { save } = useResourceMutations()
  const [form, setForm] = useState<{ name: string; kind: ResourceKind }>({ name: '', kind: 'professional' })
  const toggle = (r: Resource) => save.mutate({ id: r.id, body: { name: r.name, kind: r.kind, active: !r.active, notes: r.notes } })
  const rename = (r: Resource) => {
    const name = window.prompt('Nuevo nombre', r.name)
    if (name && name.trim()) save.mutate({ id: r.id, body: { name: name.trim(), kind: r.kind, active: r.active, notes: r.notes } })
  }

  return (
    <Panel title="Profesionales y recursos">
      <p className="mb-3 text-sm text-ink-soft">
        La capacidad simultánea depende de los recursos reales: cada profesional atiende un turno a la vez y cada equipo o sala se carga como una unidad.
      </p>
      {resources.isLoading ? <LoadingBlock rows={3} /> : resources.error ? <ErrorState error={resources.error} /> : (
        <ul className="mb-4 divide-y divide-neutral-100 text-sm">
          {(resources.data ?? []).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><strong>{r.name}</strong> · {RESOURCE_KIND_LABELS[r.kind]}{!r.active && <span className="ml-2 rounded-sm bg-neutral-200 px-1.5 text-xs font-bold">Inactivo</span>}</span>
              {!readOnly && (
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => rename(r)}>Renombrar</Button>
                  <Button size="sm" variant="ghost" onClick={() => toggle(r)}>{r.active ? 'Desactivar' : 'Activar'}</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (form.name.trim()) save.mutate({ id: null, body: { ...form, active: true, notes: null } }, { onSuccess: () => setForm({ ...form, name: '' }) }) }}>
          <TextInput label="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="min-w-48 flex-1" />
          <SelectMenu
            label="Tipo"
            value={form.kind}
            onChange={(v) => setForm({ ...form, kind: v as ResourceKind })}
            options={Object.entries(RESOURCE_KIND_LABELS).map(([value, label]) => ({ value, label }))}
            className="w-40"
          />
          <Button type="submit" variant="dark" loading={save.isPending}>Agregar</Button>
        </form>
      )}
      {save.error && <ErrorState className="mt-3" error={save.error} />}
    </Panel>
  )
}

export default function AvailabilityPage() {
  useDocumentMeta('Horarios de atención', undefined, true)
  const readOnly = !useIsAdmin()
  // Gestión de profesionales/recursos: oculta salvo que se habilite ADVANCED_RESOURCES en el backend.
  const { advanced_resources: advanced } = useFeatures()
  return (
    <>
      <PageHeader title="Horarios de atención" description={readOnly ? 'Sólo lectura: la edición requiere rol administrador.' : 'Los cambios impactan de inmediato en la disponibilidad online.'} />
      <div className="grid gap-4 xl:grid-cols-2">
        <HoursEditor readOnly={readOnly} />
        <div className="space-y-4">
          <OnlineBookingPanel readOnly={readOnly} />
          <ExceptionsPanel readOnly={readOnly} />
          {advanced && <ResourcesPanel readOnly={readOnly} />}
        </div>
      </div>
    </>
  )
}
