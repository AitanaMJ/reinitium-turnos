import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, ArrowRight, Clock } from 'lucide-react'
import { usePublicServices } from '@/features/services/api'
import { useCreateBooking } from '@/features/booking/api'
import { customerSchema, type CustomerForm } from '@/features/booking/schema'
import { Stepper } from './components/Stepper'
import { DateTimePicker } from './components/DateTimePicker'
import { Confirmation } from './components/Confirmation'
import { Button } from '@/shared/ui/Button'
import { Checkbox, TextArea, TextInput } from '@/shared/ui/Field'
import { ErrorState, Skeleton } from '@/shared/ui/States'
import { usePublicSettings } from '@/shared/hooks/usePublicSettings'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { ApiError, errorMessage } from '@/shared/api/http'
import { gsap, prefersReducedMotion } from '@/shared/lib/motion'
import { formatDuration, formatLongDate, formatMoney, formatTime } from '@/shared/lib/format'
import { cn } from '@/shared/lib/cn'
import type { Service, Slot } from '@/shared/types'

function ServiceOption({ service, selected, onSelect }: { service: Service; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'group flex w-full flex-col gap-2 border-2 bg-white p-5 text-left transition-[border-color,transform] duration-200 hover:-translate-y-0.5',
        selected ? 'border-energy' : 'border-transparent hover:border-carbon/30',
      )}
    >
      <span className="flex items-start justify-between gap-4">
        <span className="font-display text-2xl leading-none font-extrabold uppercase">{service.name}</span>
        <span className={cn('mt-1 size-4 shrink-0 border-2', selected ? 'border-energy bg-energy' : 'border-carbon/30')} aria-hidden />
      </span>
      <span className="text-sm leading-relaxed text-ink-soft">{service.description}</span>
      <span className="mt-1 flex items-center gap-4 text-sm font-semibold">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="size-4 text-energy" aria-hidden />
          {formatDuration(service.duration_minutes)}
        </span>
        <span>{formatMoney(service.price)}</span>
      </span>
    </button>
  )
}

export default function BookingPage() {
  useDocumentMeta('Reservá tu turno', 'Elegí tratamiento, fecha y horario y reservá tu turno en REINITIUM sin crear una cuenta.')
  const [params] = useSearchParams()
  const services = usePublicServices()
  const settings = usePublicSettings()
  const booking = useCreateBooking()

  const [step, setStep] = useState(0)
  const [serviceId, setServiceId] = useState<number | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [slot, setSlot] = useState<Slot | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const bookable = useMemo(() => (services.data ?? []).filter((s) => s.bookable), [services.data])
  const service = bookable.find((s) => s.id === serviceId) ?? null

  // Preselección por ?servicio=slug
  useEffect(() => {
    const slug = params.get('servicio')
    if (slug && serviceId === null && bookable.length) {
      const found = bookable.find((s) => s.slug === slug)
      if (found) {
        setServiceId(found.id)
        setStep(1)
      }
    }
  }, [params, bookable, serviceId])

  // Transición entre pasos + foco en el título del paso (accesibilidad).
  useLayoutEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
    if (!panelRef.current || prefersReducedMotion()) return
    const tween = gsap.fromTo(panelRef.current, { opacity: 0, x: 24 }, { opacity: 1, x: 0, duration: 0.45, ease: 'expo.out' })
    return () => {
      tween.kill()
    }
  }, [step, booking.isSuccess])

  const form = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema),
    defaultValues: { first_name: '', last_name: '', phone: '', email: '', notes: '', accepted_policies: false as unknown as true, website: '' },
    mode: 'onTouched',
  })

  const goTo = (next: number) => {
    setStep(next)
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }

  const submit = () => {
    if (!service || !slot) return
    const v = form.getValues()
    booking.mutate(
      {
        service_id: service.id,
        starts_at: slot.starts_at,
        customer: { first_name: v.first_name, last_name: v.last_name, phone: v.phone, email: v.email || null },
        notes: v.notes || null,
        accepted_policies: v.accepted_policies,
        website: v.website,
      },
      {
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'slot_unavailable') {
            setSlot(null)
            goTo(1)
          }
        },
      },
    )
  }

  const stepTitles = ['Elegí tu tratamiento', 'Seleccioná fecha y horario', 'Completá tus datos', 'Revisá y confirmá']

  return (
    <div className="min-h-dvh bg-paper text-carbon">
      <div className="grain bg-carbon pb-8 pt-24 text-ice lg:pt-32">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <p className="eyebrow text-energy">Reserva online</p>
          <h1 className="mt-3 font-display text-[clamp(2.6rem,7vw,4.6rem)] leading-[0.9] font-extrabold uppercase">
            {booking.isSuccess ? 'Reserva registrada' : 'Reservá tu turno'}
          </h1>
          {!booking.isSuccess && (
            <div className="mt-8">
              <Stepper current={step} onStepClick={goTo} />
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:py-14">
        <div ref={panelRef}>
          {booking.isSuccess && booking.data ? (
            <Confirmation result={booking.data} />
          ) : (
            <>
              <h2 ref={headingRef} tabIndex={-1} className="font-display text-3xl font-extrabold uppercase outline-none">
                <span className="text-energy-dark">{step + 1}.</span> {stepTitles[step]}
              </h2>

              {step === 0 && (
                <div className="mt-6">
                  {services.error ? (
                    <ErrorState error={services.error} onRetry={() => services.refetch()} />
                  ) : services.isLoading ? (
                    <div className="grid gap-3 sm:grid-cols-2" role="status" aria-label="Cargando tratamientos">
                      {Array.from({ length: 6 }, (_, i) => (
                        <Skeleton key={i} className="h-36" />
                      ))}
                    </div>
                  ) : bookable.length === 0 ? (
                    <p className="text-ink-soft">
                      Por el momento no hay tratamientos disponibles para reservar online. Escribinos por WhatsApp y te
                      ayudamos.
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2" role="list">
                      {bookable.map((s) => (
                        <div role="listitem" key={s.id}>
                          <ServiceOption
                            service={s}
                            selected={s.id === serviceId}
                            onSelect={() => {
                              if (s.id !== serviceId) {
                                setDay(null)
                                setSlot(null)
                              }
                              setServiceId(s.id)
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {step === 1 && service && (
                <div className="mt-6">
                  <p className="mb-6 text-ink-soft">
                    <span className="font-semibold text-carbon">{service.name}</span> · {formatDuration(service.duration_minutes)}
                  </p>
                  <DateTimePicker
                    serviceId={service.id}
                    maxDaysAhead={settings.data?.max_days_ahead ?? 60}
                    selectedDay={day}
                    selectedSlot={slot}
                    onDayChange={setDay}
                    onSlotChange={setSlot}
                  />
                </div>
              )}

              {step === 2 && (
                <form
                  id="customer-form"
                  noValidate
                  className="mt-6 grid gap-5 sm:grid-cols-2"
                  onSubmit={form.handleSubmit(() => goTo(3))}
                >
                  <TextInput label="Nombre" required autoComplete="given-name" error={form.formState.errors.first_name?.message} {...form.register('first_name')} />
                  <TextInput label="Apellido" required autoComplete="family-name" error={form.formState.errors.last_name?.message} {...form.register('last_name')} />
                  <TextInput
                    label="Teléfono o WhatsApp"
                    required
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="381 522 4292"
                    hint="Con código de área. Lo usamos para confirmarte el turno."
                    error={form.formState.errors.phone?.message}
                    {...form.register('phone')}
                  />
                  <TextInput label="Email (opcional)" type="email" autoComplete="email" error={form.formState.errors.email?.message} {...form.register('email')} />
                  <TextArea
                    className="sm:col-span-2"
                    label="Observaciones (opcional)"
                    hint="Información operativa, por ejemplo si llegás con poco margen. No incluyas datos médicos."
                    maxLength={500}
                    error={form.formState.errors.notes?.message}
                    {...form.register('notes')}
                  />
                  <div className="hidden" aria-hidden>
                    <label>
                      No completar
                      <input tabIndex={-1} autoComplete="off" {...form.register('website')} />
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <details className="mb-4 border border-carbon/10 bg-white p-4 text-sm">
                      <summary className="cursor-pointer font-semibold">Leer políticas de reserva y cancelación</summary>
                      <p className="mt-3 whitespace-pre-line text-ink-soft">{settings.data?.booking_policy}</p>
                      <p className="mt-3 whitespace-pre-line text-ink-soft">{settings.data?.cancellation_policy}</p>
                    </details>
                    <Checkbox
                      label="Leí y acepto las políticas de reserva y cancelación."
                      error={form.formState.errors.accepted_policies?.message}
                      {...form.register('accepted_policies')}
                    />
                  </div>
                </form>
              )}

              {step === 3 && service && slot && (
                <div className="mt-6 space-y-6">
                  <dl className="grid gap-px overflow-hidden border border-carbon/10 bg-carbon/10 sm:grid-cols-2">
                    {[
                      ['Tratamiento', service.name],
                      ['Fecha', formatLongDate(slot.starts_at)],
                      ['Horario', `${formatTime(slot.starts_at)} a ${formatTime(slot.ends_at)} h`],
                      ['Duración', formatDuration(service.duration_minutes)],
                      ['Precio', formatMoney(service.price)],
                      ['A nombre de', `${form.getValues('first_name')} ${form.getValues('last_name')}`],
                      ['WhatsApp', form.getValues('phone')],
                      ['Lugar', `${settings.data?.address ?? ''}, ${settings.data?.city ?? ''}`],
                    ].map(([k, v]) => (
                      <div key={k} className="bg-white p-4">
                        <dt className="text-xs font-bold uppercase tracking-[0.2em] text-ink-soft">{k}</dt>
                        <dd className="mt-1 font-semibold">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {settings.data?.confirmation_mode === 'manual' && (
                    <p className="border-l-4 border-energy bg-white p-4 text-sm">
                      Tu solicitud quedará <strong>pendiente de confirmación</strong>. Te vamos a contactar por WhatsApp para
                      confirmarla.
                    </p>
                  )}
                  {booking.error && <ErrorState error={booking.error} />}
                </div>
              )}

              {booking.error && step === 1 && (
                <p role="alert" className="mt-6 border-l-4 border-red-600 bg-red-50 p-4 text-sm text-red-900">
                  {errorMessage(booking.error)}
                </p>
              )}

              <div className="mt-10 flex flex-col-reverse gap-3 border-t border-carbon/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
                {step > 0 ? (
                  <Button variant="ghost" icon={<ArrowLeft className="size-4" aria-hidden />} onClick={() => goTo(step - 1)}>
                    Volver
                  </Button>
                ) : (
                  <span />
                )}
                {step === 0 && (
                  <Button size="lg" disabled={!service} onClick={() => goTo(1)} icon={<ArrowRight className="size-5" aria-hidden />}>
                    Continuar
                  </Button>
                )}
                {step === 1 && (
                  <Button size="lg" disabled={!slot} onClick={() => goTo(2)} icon={<ArrowRight className="size-5" aria-hidden />}>
                    Continuar
                  </Button>
                )}
                {step === 2 && (
                  <Button size="lg" type="submit" form="customer-form" icon={<ArrowRight className="size-5" aria-hidden />}>
                    Revisar reserva
                  </Button>
                )}
                {step === 3 && (
                  <Button size="lg" loading={booking.isPending} onClick={submit}>
                    {settings.data?.confirmation_mode === 'manual' ? 'Enviar solicitud' : 'Confirmar turno'}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
