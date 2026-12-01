import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, CalendarX2, MessageCircle, RefreshCw } from 'lucide-react'
import { bookingKeys, manageApi, useManagedAppointment, type PublicAppointment } from './api'
import { DateTimePicker } from './components/DateTimePicker'
import { Button, ButtonLink } from '@/shared/ui/Button'
import { Dialog } from '@/shared/ui/Dialog'
import { TextArea } from '@/shared/ui/Field'
import { ErrorState, LoadingBlock } from '@/shared/ui/States'
import { usePublicSettings } from '@/shared/hooks/usePublicSettings'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { ApiError } from '@/shared/api/http'
import { dateKey, formatDateTime, formatDuration, formatLongDate, formatMoney, formatTime } from '@/shared/lib/format'
import { cn } from '@/shared/lib/cn'
import type { Slot } from '@/shared/types'

const STATUS_TONE: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-900',
  confirmed: 'bg-emerald-100 text-emerald-900',
  cancelled: 'bg-neutral-200 text-neutral-700',
  completed: 'bg-sky-100 text-sky-900',
  no_show: 'bg-red-100 text-red-900',
  in_progress: 'bg-violet-100 text-violet-900',
}

export default function ManageBookingPage() {
  useDocumentMeta('Gestioná tu turno', undefined, true)
  const { token = '' } = useParams()
  const qc = useQueryClient()
  const query = useManagedAppointment(token)
  const settings = usePublicSettings()
  const [mode, setMode] = useState<'view' | 'reschedule'>('view')
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [day, setDay] = useState<string | null>(null)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const onUpdated = (data: PublicAppointment, message: string) => {
    qc.setQueryData(bookingKeys.manage(token), data)
    qc.invalidateQueries({ queryKey: ['availability'] })
    setNotice(message)
  }

  const cancel = useMutation({
    mutationFn: () => manageApi.cancel(token, reason),
    onSuccess: (data) => {
      setCancelOpen(false)
      onUpdated(data, 'Tu turno fue cancelado.')
    },
  })
  const reschedule = useMutation({
    mutationFn: (startsAt: string) => manageApi.reschedule(token, startsAt),
    onSuccess: (data) => {
      setMode('view')
      setSlot(null)
      onUpdated(data, `Listo: tu turno ahora es el ${formatLongDate(data.starts_at)} a las ${formatTime(data.starts_at)} h.`)
    },
  })

  const a = query.data
  const invalid = query.error instanceof ApiError && query.error.status === 404

  return (
    <div className="min-h-dvh bg-paper text-carbon">
      <div className="grain bg-carbon pb-10 pt-24 text-ice lg:pt-32">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <p className="eyebrow text-energy">Tu turno</p>
          <h1 className="mt-3 font-display text-[clamp(2.4rem,6vw,4rem)] leading-[0.9] font-extrabold uppercase">
            {a ? a.service_name : 'Gestioná tu turno'}
          </h1>
          {a && <p className="mt-3 font-display text-2xl tracking-[0.08em] text-ice/80">{a.code}</p>}
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        {query.isLoading ? (
          <LoadingBlock label="Cargando tu turno" rows={4} />
        ) : invalid ? (
          <div className="space-y-4">
            <p className="text-lg font-semibold">Este enlace no es válido o ya expiró.</p>
            <p className="text-ink-soft">Si necesitás hacer un cambio, escribinos por WhatsApp con tu código de reserva.</p>
            <ButtonLink to="/reservar">Reservar un turno nuevo</ButtonLink>
          </div>
        ) : query.error || !a ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : (
          <>
            {notice && (
              <p role="status" className="mb-6 border-l-4 border-energy bg-white p-4 font-semibold">
                {notice}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <span className={cn('px-3 py-1 text-sm font-bold uppercase tracking-wide', STATUS_TONE[a.status])}>{a.status_label}</span>
              {a.status === 'pending' && <span className="text-sm text-ink-soft">Te vamos a contactar para confirmarlo.</span>}
            </div>

            <dl className="mt-6 grid gap-px overflow-hidden border border-carbon/10 bg-carbon/10 sm:grid-cols-2">
              {[
                ['Fecha', formatLongDate(a.starts_at)],
                ['Horario', `${formatTime(a.starts_at)} a ${formatTime(a.ends_at)} h`],
                ['Duración', formatDuration(a.duration_minutes)],
                ['Precio', formatMoney(a.price)],
                ['Lugar', `${a.business.address}, ${a.business.city}`],
              ].map(([k, v]) => (
                <div key={k} className="bg-white p-4">
                  <dt className="text-xs font-bold uppercase tracking-[0.2em] text-ink-soft">{k}</dt>
                  <dd className="mt-1 font-semibold">{v}</dd>
                </div>
              ))}
            </dl>

            {mode === 'view' && (
              <>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  <a href={a.whatsapp_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center justify-center gap-2 bg-[#1f8f4e] font-display font-bold uppercase tracking-[0.12em] text-white hover:bg-[#187540]">
                    <MessageCircle className="size-5" aria-hidden /> Escribir por WhatsApp
                  </a>
                  {a.status !== 'cancelled' && (
                    <a href={manageApi.icsUrl(token)} className="inline-flex h-12 items-center justify-center gap-2 bg-carbon font-display font-bold uppercase tracking-[0.12em] text-ice hover:bg-energy hover:text-carbon">
                      <CalendarPlus className="size-5" aria-hidden /> Agregar al calendario
                    </a>
                  )}
                </div>

                {(a.can_cancel || a.can_reschedule) && (
                  <div className="mt-10 border-t border-carbon/10 pt-8">
                    <h2 className="font-display text-2xl font-bold uppercase">¿Necesitás un cambio?</h2>
                    <p className="mt-2 text-sm text-ink-soft">Podés hacerlo online hasta el {formatDateTime(a.change_deadline)} h.</p>
                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                      {a.can_reschedule && (
                        <Button variant="dark" icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => { setMode('reschedule'); setDay(dateKey(a.starts_at)); setNotice(null) }}>
                          Reprogramar
                        </Button>
                      )}
                      {a.can_cancel && (
                        <Button variant="secondary" className="!bg-white !text-carbon" icon={<CalendarX2 className="size-4" aria-hidden />} onClick={() => setCancelOpen(true)}>
                          Cancelar turno
                        </Button>
                      )}
                    </div>
                  </div>
                )}
                {!a.can_cancel && (a.status === 'pending' || a.status === 'confirmed') && (
                  <p className="mt-8 text-sm text-ink-soft">
                    Ya pasó el plazo para cambios online ({settings.data?.cancellation_min_hours ?? 12} h antes). Escribinos por
                    WhatsApp y lo resolvemos.
                  </p>
                )}
              </>
            )}

            {mode === 'reschedule' && (
              <div className="mt-10 border-t border-carbon/10 pt-8">
                <h2 className="font-display text-2xl font-bold uppercase">Elegí el nuevo horario</h2>
                <div className="mt-6">
                  <DateTimePicker
                    serviceId={a.service_id}
                    maxDaysAhead={settings.data?.max_days_ahead ?? 60}
                    selectedDay={day}
                    selectedSlot={slot}
                    onDayChange={setDay}
                    onSlotChange={setSlot}
                    token={token}
                  />
                </div>
                {reschedule.error && <ErrorState className="mt-6" error={reschedule.error} />}
                <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                  <Button variant="ghost" onClick={() => setMode('view')}>
                    Volver
                  </Button>
                  <Button disabled={!slot || slot.starts_at === a.starts_at} loading={reschedule.isPending} onClick={() => slot && reschedule.mutate(slot.starts_at)}>
                    Confirmar nuevo horario
                  </Button>
                </div>
              </div>
            )}

            <p className="mt-12 text-sm">
              <Link to="/" className="font-semibold underline underline-offset-4 hover:text-energy-dark">
                Volver al inicio
              </Link>
            </p>
          </>
        )}
      </div>

      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancelar turno"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              No, mantener
            </Button>
            <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
              Sí, cancelar
            </Button>
          </>
        }
      >
        <p>¿Seguro que querés cancelar tu turno? El horario quedará libre para otra persona.</p>
        <TextArea className="mt-4" label="Motivo (opcional)" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        {cancel.error && <ErrorState className="mt-4" error={cancel.error} />}
      </Dialog>
    </div>
  )
}
