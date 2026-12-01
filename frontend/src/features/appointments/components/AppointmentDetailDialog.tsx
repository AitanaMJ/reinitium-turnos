import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { CalendarClock, Link2, MessageCircle, Plus } from 'lucide-react'
import { useAppointment, useAppointmentActions } from '@/features/appointments/api'
import { useFeatures } from '@/features/authentication/api'
import { SlotSelector } from './SlotSelector'
import { Dialog } from '@/shared/ui/Dialog'
import { Button } from '@/shared/ui/Button'
import { TextArea, TextInput } from '@/shared/ui/Field'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { ErrorState, LoadingBlock } from '@/shared/ui/States'
import { StatusBadge } from '@/shared/ui/StatusBadge'
import { errorMessage } from '@/shared/api/http'
import { dateKey, formatDateTime, formatDuration, formatLongDate, formatMoney, formatPhone, formatTime } from '@/shared/lib/format'
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, STATUS_LABELS, type AppointmentStatus, type PaymentMethod, type PaymentStatus } from '@/shared/types'

const ACTION_LABELS: Partial<Record<AppointmentStatus, string>> = {
  confirmed: 'Confirmar',
  in_progress: 'Iniciar sesión',
  completed: 'Marcar completado',
  no_show: 'No asistió',
  cancelled: 'Cancelar turno',
}

const paymentSchema = z.object({
  amount: z.string().trim().regex(/^\d+([.,]\d{1,2})?$/, 'Ingresá un importe válido (ej. 15000 o 15000,50).'),
  method: z.enum(['cash', 'transfer', 'other']),
  status: z.enum(['paid', 'pending', 'voided']),
  reference: z.string().trim().max(120),
})
type PaymentForm = z.infer<typeof paymentSchema>

const WA_LABELS = { confirmation: 'Confirmación', reminder: 'Recordatorio', reschedule: 'Reprogramación', cancellation: 'Cancelación' } as const

export function AppointmentDetailDialog({ id, onClose }: { id: number | null; onClose: () => void }) {
  const features = useFeatures()
  const { data: a, isLoading, error, refetch } = useAppointment(id)
  const actions = useAppointmentActions(id ?? 0)
  const [notes, setNotes] = useState('')
  const [rescheduling, setRescheduling] = useState(false)
  const [newDate, setNewDate] = useState('')
  const [newStart, setNewStart] = useState<string | null>(null)
  const [outside, setOutside] = useState(false)
  const [statusNote, setStatusNote] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const [showPayment, setShowPayment] = useState(false)

  useEffect(() => {
    setNotes(a?.internal_notes ?? '')
  }, [a?.internal_notes])
  useEffect(() => {
    setRescheduling(false)
    setLink(null)
    setShowPayment(false)
    setStatusNote('')
  }, [id])

  const paymentForm = useForm<PaymentForm>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { amount: '', method: 'cash', status: 'paid', reference: '' },
  })
  useEffect(() => {
    if (a) paymentForm.reset({ amount: a.price ?? '', method: 'cash', status: 'paid', reference: '' })
  }, [a?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const anyError = actions.status.error ?? actions.reschedule.error ?? actions.notes.error ?? actions.payment.error ?? actions.updatePayment.error

  return (
    <Dialog open={id !== null} onClose={onClose} title={a ? `Turno ${a.code}` : 'Turno'} side>
      {isLoading ? (
        <LoadingBlock rows={6} />
      ) : error || !a ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-7">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={a.status} />
            <span className="text-xs uppercase tracking-wider text-ink-soft">{a.source === 'online' ? 'Reserva online' : 'Cargado en el panel'}</span>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div className="col-span-2">
              <dt className="text-ink-soft">Servicio</dt>
              <dd className="font-display text-2xl font-bold uppercase">{a.service_name}</dd>
            </div>
            <div><dt className="text-ink-soft">Fecha</dt><dd className="font-semibold">{formatLongDate(a.starts_at)}</dd></div>
            <div><dt className="text-ink-soft">Horario</dt><dd className="font-semibold">{formatTime(a.starts_at)}–{formatTime(a.ends_at)} h</dd></div>
            <div><dt className="text-ink-soft">Duración</dt><dd className="font-semibold">{formatDuration(a.duration_minutes)}{a.buffer_minutes ? ` + ${a.buffer_minutes} min prep.` : ''}</dd></div>
            <div><dt className="text-ink-soft">Precio (al reservar)</dt><dd className="font-semibold">{formatMoney(a.price)}</dd></div>
            {features.advanced_resources && <div><dt className="text-ink-soft">Asignado a</dt><dd className="font-semibold">{a.resources.join(', ') || '—'}</dd></div>}
            <div><dt className="text-ink-soft">Registrado</dt><dd className="font-semibold">{formatDateTime(a.created_at)} · {a.source === 'online' ? 'online' : 'panel'}</dd></div>
            <div><dt className="text-ink-soft">Cobrado</dt><dd className="font-semibold">{formatMoney(a.paid_total)}</dd></div>
          </dl>

          <div className="rounded-sm border border-neutral-200 p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-ink-soft">Cliente</p>
            <Link to={`/admin/clientes/${a.customer_id}`} className="mt-1 block text-lg font-bold hover:text-energy-dark" onClick={onClose}>
              {a.customer_name}
            </Link>
            <p className="text-sm">{formatPhone(a.customer_phone)}{a.customer_email ? ` · ${a.customer_email}` : ''}</p>
            {a.customer_notes && <p className="mt-2 rounded-sm bg-neutral-50 p-2 text-sm"><span className="font-semibold">Observaciones del cliente:</span> {a.customer_notes}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {(Object.keys(WA_LABELS) as (keyof typeof WA_LABELS)[]).map((k) => (
                <a key={k} href={a.whatsapp_links[k]} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-sm border border-emerald-600/40 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50">
                  <MessageCircle className="size-3.5" aria-hidden /> {WA_LABELS[k]}
                </a>
              ))}
            </div>
          </div>

          {anyError && <ErrorState error={anyError} />}

          {a.allowed_transitions.length > 0 && (
            <section>
              <h3 className="mb-2 font-display text-lg font-bold uppercase">Cambiar estado</h3>
              <TextInput label="Nota (opcional)" value={statusNote} maxLength={500} onChange={(e) => setStatusNote(e.target.value)} />
              <div className="mt-3 flex flex-wrap gap-2">
                {a.allowed_transitions.map((s) => (
                  <Button
                    key={s}
                    size="sm"
                    variant={s === 'cancelled' || s === 'no_show' ? 'secondary' : 'dark'}
                    className={s === 'cancelled' || s === 'no_show' ? '!bg-white !text-carbon' : ''}
                    loading={actions.status.isPending && actions.status.variables?.status === s}
                    onClick={() => {
                      if (s === 'cancelled' && !window.confirm('¿Cancelar este turno? El horario quedará libre.')) return
                      actions.status.mutate({ status: s, note: statusNote || undefined }, { onSuccess: () => setStatusNote('') })
                    }}
                  >
                    {ACTION_LABELS[s] ?? STATUS_LABELS[s]}
                  </Button>
                ))}
              </div>
            </section>
          )}

          {(a.status === 'pending' || a.status === 'confirmed') && (
            <section>
              {!rescheduling ? (
                <Button size="sm" variant="secondary" className="!bg-white !text-carbon" icon={<CalendarClock className="size-4" aria-hidden />} onClick={() => { setRescheduling(true); setNewDate(dateKey(a.starts_at)); setNewStart(null) }}>
                  Reprogramar
                </Button>
              ) : (
                <div className="rounded-sm border border-neutral-200 p-4">
                  <h3 className="mb-3 font-display text-lg font-bold uppercase">Reprogramar</h3>
                  <SlotSelector serviceId={a.service_id} date={newDate} onDateChange={setNewDate} value={newStart} onChange={setNewStart} outside={outside} onOutsideChange={setOutside} excludeId={a.id} />
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" disabled={!newStart} loading={actions.reschedule.isPending} onClick={() => newStart && actions.reschedule.mutate({ starts_at: newStart, allow_outside_hours: outside }, { onSuccess: () => setRescheduling(false) })}>
                      Guardar nuevo horario
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRescheduling(false)}>Cancelar</Button>
                  </div>
                </div>
              )}
            </section>
          )}

          <section>
            <TextArea label="Observaciones internas" hint="Sólo visibles para el equipo." value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
            <Button size="sm" variant="dark" className="mt-2" disabled={notes === (a.internal_notes ?? '')} loading={actions.notes.isPending} onClick={() => actions.notes.mutate(notes)}>
              Guardar observaciones
            </Button>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold uppercase">Cobros</h3>
              {!showPayment && <Button size="sm" variant="ghost" icon={<Plus className="size-4" aria-hidden />} onClick={() => setShowPayment(true)}>Registrar cobro</Button>}
            </div>
            {a.payments.length === 0 ? (
              <p className="text-sm text-ink-soft">Sin cobros registrados.</p>
            ) : (
              <ul className="divide-y divide-neutral-200 rounded-sm border border-neutral-200 text-sm">
                {a.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <span className="font-semibold">{formatMoney(p.amount)}</span>
                    <span>{PAYMENT_METHOD_LABELS[p.method]}</span>
                    <span>{PAYMENT_STATUS_LABELS[p.status]}{p.paid_at ? ` · ${formatDateTime(p.paid_at)}` : ''}</span>
                    {p.reference && <span className="text-ink-soft">Ref: {p.reference}</span>}
                    {p.status === 'pending' && (
                      <Button size="sm" variant="ghost" loading={actions.updatePayment.isPending} onClick={() => actions.updatePayment.mutate({ paymentId: p.id, amount: p.amount, method: p.method, status: 'paid', reference: p.reference })}>
                        Marcar cobrado
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {showPayment && (
              <form
                noValidate
                className="mt-3 grid gap-3 rounded-sm border border-neutral-200 p-4 sm:grid-cols-2"
                onSubmit={paymentForm.handleSubmit((v) =>
                  actions.payment.mutate(
                    { amount: v.amount.replace(',', '.'), method: v.method as PaymentMethod, status: v.status as PaymentStatus, reference: v.reference || undefined },
                    { onSuccess: () => setShowPayment(false) },
                  ),
                )}
              >
                <TextInput label="Importe (ARS)" inputMode="decimal" required error={paymentForm.formState.errors.amount?.message} {...paymentForm.register('amount')} />
                <Controller
                  control={paymentForm.control}
                  name="method"
                  render={({ field }) => (
                    <SelectMenu {...field} label="Medio de pago" options={Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label }))} />
                  )}
                />
                <Controller
                  control={paymentForm.control}
                  name="status"
                  render={({ field }) => (
                    <SelectMenu {...field} label="Estado" options={Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))} />
                  )}
                />
                <TextInput label="Referencia (opcional)" {...paymentForm.register('reference')} />
                <div className="flex gap-2 sm:col-span-2">
                  <Button type="submit" size="sm" loading={actions.payment.isPending}>Guardar cobro</Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowPayment(false)}>Cancelar</Button>
                </div>
              </form>
            )}
          </section>

          <section>
            <h3 className="mb-2 font-display text-lg font-bold uppercase">Enlace de gestión del cliente</h3>
            <p className="text-sm text-ink-soft">{a.has_active_link ? 'El cliente tiene un enlace activo.' : 'No hay enlaces activos.'} Por seguridad el enlace sólo se muestra al generarlo.</p>
            {link && (
              <p className="mt-2 break-all rounded-sm bg-neutral-50 p-2 font-mono text-xs">{link}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" icon={<Link2 className="size-4" aria-hidden />} loading={actions.regenerateLink.isPending} onClick={() => actions.regenerateLink.mutate(undefined, { onSuccess: (d) => setLink(d.manage_url) })}>
                Generar nuevo enlace
              </Button>
              {a.has_active_link && (
                <Button size="sm" variant="ghost" loading={actions.revokeLink.isPending} onClick={() => actions.revokeLink.mutate(undefined, { onSuccess: () => setLink(null) })}>
                  Revocar enlaces
                </Button>
              )}
            </div>
            {(actions.regenerateLink.error || actions.revokeLink.error) && (
              <p role="alert" className="mt-2 text-sm text-red-700">{errorMessage(actions.regenerateLink.error ?? actions.revokeLink.error)}</p>
            )}
          </section>

          <section>
            <h3 className="mb-2 font-display text-lg font-bold uppercase">Historial</h3>
            <ol className="space-y-3 border-l-2 border-neutral-200 pl-4 text-sm">
              {a.history.map((h, i) => (
                <li key={i}>
                  <p className="font-semibold">
                    {h.from_status && h.from_status !== h.to_status ? `${STATUS_LABELS[h.from_status]} → ` : ''}
                    {STATUS_LABELS[h.to_status]}
                  </p>
                  <p className="text-ink-soft">
                    {formatDateTime(h.changed_at)} · {h.changed_by ?? (h.source === 'customer' ? 'Cliente (enlace)' : h.source === 'online' ? 'Reserva online' : 'Sistema')}
                  </p>
                  {h.note && <p className="mt-0.5">{h.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </Dialog>
  )
}
