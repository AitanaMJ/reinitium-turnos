import { useEffect, useRef } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useCreateAppointment, type ManualAppointmentBody } from '@/features/appointments/api'
import { useAdminServices } from '@/features/services/adminApi'
import { CustomerSearch, type CustomerHit } from '@/features/customers/components/CustomerSearch'
import { SlotSelector } from './SlotSelector'
import { Dialog } from '@/shared/ui/Dialog'
import { Button } from '@/shared/ui/Button'
import { Checkbox, TextArea, TextInput } from '@/shared/ui/Field'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { ErrorState } from '@/shared/ui/States'
import { formatDuration, localToIso, todayKey } from '@/shared/lib/format'
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/shared/types'

const nameRule = /^[\p{L}\p{M}' .-]+$/u
const amountRule = /^\d{1,10}([.,]\d{1,2})?$/

export const newAppointmentSchema = z
  .object({
    service_id: z.string().min(1, 'Elegí un servicio.'),
    date: z.string().min(1, 'Elegí una fecha.'),
    starts_at: z.string().nullable(),
    outside: z.boolean(),
    mode: z.enum(['existing', 'new']),
    customer: z.custom<CustomerHit>().nullable(),
    first_name: z.string(),
    last_name: z.string(),
    phone: z.string(),
    email: z.string(),
    /** upcoming = turno a futuro; realized = sesión que ya se hizo (se guarda como completada). */
    kind: z.enum(['upcoming', 'realized']),
    status: z.enum(['confirmed', 'pending']),
    internal_notes: z.string().max(1000, 'Máximo 1000 caracteres.'),
    with_payment: z.boolean(),
    pay_amount: z.string(),
    pay_method: z.enum(['cash', 'transfer', 'other']),
    pay_status: z.enum(['paid', 'pending']),
    pay_reference: z.string().max(120, 'Máximo 120 caracteres.'),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
    if (v.kind === 'realized' && v.date && v.date > todayKey()) issue('date', 'Una sesión realizada no puede tener fecha futura.')
    if (!v.starts_at) issue('starts_at', 'Ingresá la hora de inicio (HH:mm) o elegí un horario sugerido.')
    if (v.with_payment) {
      const amount = v.pay_amount.trim()
      if (!amount) issue('pay_amount', 'Ingresá el importe.')
      else if (!amountRule.test(amount) || Number(amount.replace(',', '.')) <= 0) issue('pay_amount', 'Importe inválido. Ejemplo: 15000 o 15000,50.')
    }
    if (v.mode === 'existing') {
      if (!v.customer) issue('customer', 'Buscá y seleccioná un cliente, o cargá uno nuevo.')
      return
    }
    // Sólo se validan (y se envían) los datos del modo elegido.
    if (!v.first_name.trim()) issue('first_name', 'Ingresá el nombre.')
    else if (!nameRule.test(v.first_name.trim())) issue('first_name', 'Sólo letras, espacios y guiones.')
    if (!v.last_name.trim()) issue('last_name', 'Ingresá el apellido.')
    else if (!nameRule.test(v.last_name.trim())) issue('last_name', 'Sólo letras, espacios y guiones.')
    const digits = v.phone.replace(/\D/g, '').length
    if (!v.phone.trim()) issue('phone', 'Ingresá el teléfono.')
    else if (digits < 10 || digits > 15) issue('phone', 'Incluí el código de área. Ejemplo: 381 522 4292.')
    if (v.email.trim() && !z.string().email().safeParse(v.email.trim()).success) issue('email', 'El email no parece válido.')
  })

export type NewAppointmentValues = z.infer<typeof newAppointmentSchema>

const defaults = (date: string): NewAppointmentValues => ({
  service_id: '',
  date,
  starts_at: null,
  outside: false,
  mode: 'existing',
  customer: null,
  first_name: '',
  last_name: '',
  phone: '',
  email: '',
  kind: 'upcoming',
  status: 'confirmed',
  internal_notes: '',
  with_payment: false,
  pay_amount: '',
  pay_method: 'cash',
  pay_status: 'paid',
  pay_reference: '',
})

/** Arma el cuerpo de la API enviando SÓLO los datos del cliente del modo seleccionado. */
export function toManualBody(v: NewAppointmentValues): ManualAppointmentBody {
  return {
    service_id: Number(v.service_id),
    starts_at: v.starts_at!,
    customer_id: v.mode === 'existing' ? v.customer!.id : null,
    customer:
      v.mode === 'new'
        ? { first_name: v.first_name.trim(), last_name: v.last_name.trim(), phone: v.phone.trim(), email: v.email.trim() || null }
        : null,
    internal_notes: v.internal_notes.trim() || null,
    status: v.kind === 'realized' ? 'completed' : v.status,
    allow_outside_hours: v.outside,
    payment: v.with_payment
      ? {
          amount: v.pay_amount.trim().replace(',', '.'),
          method: v.pay_method as PaymentMethod,
          status: v.pay_status,
          reference: v.pay_reference.trim() || null,
        }
      : null,
  }
}

function Section({ title, step, children }: { title: string; step: number; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="flex items-center gap-2 border-b border-neutral-200 pb-2 font-display text-lg font-bold uppercase tracking-wide">
        <span className="grid size-6 place-items-center rounded-sm bg-carbon text-xs text-ice" aria-hidden>
          {step}
        </span>
        {title}
      </h3>
      {children}
    </section>
  )
}

interface Props {
  open: boolean
  onClose: () => void
  initialDate?: string
  onCreated?: (id: number) => void
}

export function NewAppointmentDialog({ open, onClose, initialDate, onCreated }: Props) {
  const services = useAdminServices()
  const create = useCreateAppointment()
  const form = useForm<NewAppointmentValues>({ resolver: zodResolver(newAppointmentSchema), defaultValues: defaults(initialDate ?? todayKey()) })
  const { control, formState, watch, setValue, handleSubmit } = form
  const errors = formState.errors

  // Reinicia el formulario sólo al ABRIR el modal (no en cada render ni al escribir).
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open && !wasOpen.current) {
      form.reset(defaults(initialDate ?? todayKey()))
      create.reset()
    }
    wasOpen.current = open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const serviceId = watch('service_id')
  const mode = watch('mode')
  const kind = watch('kind')
  const withPayment = watch('with_payment')
  const active = (services.data ?? []).filter((s) => s.active && s.duration_minutes)

  /** Propone el precio del servicio como importe si todavía no se cargó uno. */
  const suggestAmount = (id: string) => {
    const price = active.find((s) => String(s.id) === id)?.price
    if (price && !form.getValues('pay_amount')) setValue('pay_amount', String(Number(price)))
  }

  const changeKind = (next: 'upcoming' | 'realized') => {
    setValue('kind', next)
    const date = form.getValues('date')
    const today = todayKey()
    // Mantiene fecha y hora si siguen siendo válidas para el nuevo tipo; si no, la fecha vuelve a hoy
    // conservando la hora escrita.
    if (date && ((next === 'realized' && date > today) || (next === 'upcoming' && date < today))) {
      const time = form.getValues('starts_at')?.slice(11, 16)
      setValue('date', today)
      setValue('starts_at', time ? localToIso(today, time) : null)
    }
    if (next === 'realized' && !form.getValues('with_payment')) {
      setValue('with_payment', true)
      suggestAmount(form.getValues('service_id'))
    }
  }

  const submit = handleSubmit((values) => {
    if (create.isPending) return
    create.mutate(toManualBody(values), {
      onSuccess: (data) => {
        onCreated?.(data.id)
        onClose()
      },
    })
  })

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Nuevo turno"
      description="La disponibilidad y las superposiciones se validan en el servidor al guardar, también para sesiones ya realizadas."
      size="xl"
      mobileFullScreen
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={create.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="new-appointment-form" loading={create.isPending}>
            {create.isPending ? 'Guardando…' : kind === 'realized' ? 'Registrar sesión' : 'Crear turno'}
          </Button>
        </>
      }
    >
      <form id="new-appointment-form" noValidate onSubmit={submit} className="grid gap-x-8 gap-y-8 lg:grid-cols-2">
        <Section title="Datos del turno" step={1}>
          <SegmentedControl
            label="Tipo de registro"
            value={kind}
            onChange={(v) => changeKind(v as 'upcoming' | 'realized')}
            segments={[
              { value: 'upcoming', label: 'Turno a futuro' },
              { value: 'realized', label: 'Sesión ya realizada' },
            ]}
          />
          <Controller
            control={control}
            name="service_id"
            render={({ field }) => (
              <SelectMenu
                {...field}
                label="Servicio"
                required
                placeholder="Elegí un servicio…"
                error={errors.service_id?.message}
                options={active.map((s) => ({ value: String(s.id), label: s.name, hint: formatDuration(s.duration_minutes) }))}
                onChange={(v) => {
                  field.onChange(v)
                  if (form.getValues('with_payment')) suggestAmount(v)
                }}
              />
            )}
          />
          <Controller
            control={control}
            name="date"
            render={({ field: dateField }) => (
              <Controller
                control={control}
                name="starts_at"
                render={({ field: startField }) => (
                  <SlotSelector
                    serviceId={serviceId ? Number(serviceId) : null}
                    date={dateField.value}
                    onDateChange={dateField.onChange}
                    value={startField.value}
                    onChange={(iso) => startField.onChange(iso)}
                    outside={watch('outside')}
                    onOutsideChange={(v) => setValue('outside', v)}
                    dateError={errors.date?.message}
                    timeError={errors.starts_at?.message}
                    realized={kind === 'realized'}
                  />
                )}
              />
            )}
          />
        </Section>

        <Section title="Datos del cliente" step={2}>
          <Controller
            control={control}
            name="mode"
            render={({ field }) => (
              <SegmentedControl
                label="Tipo de cliente"
                value={field.value}
                onChange={field.onChange}
                segments={[
                  { value: 'existing', label: 'Cliente existente' },
                  { value: 'new', label: 'Cliente nuevo' },
                ]}
              />
            )}
          />
          {/* Ambos bloques quedan montados: cambiar de modo no borra lo cargado en el otro. */}
          <div hidden={mode !== 'existing'}>
            <Controller
              control={control}
              name="customer"
              render={({ field }) => <CustomerSearch selected={field.value} onSelect={field.onChange} error={errors.customer?.message} />}
            />
          </div>
          <div hidden={mode !== 'new'} className="grid gap-3 sm:grid-cols-2">
            <TextInput label="Nombre" required autoComplete="off" error={errors.first_name?.message} {...form.register('first_name')} />
            <TextInput label="Apellido" required autoComplete="off" error={errors.last_name?.message} {...form.register('last_name')} />
            <TextInput label="Teléfono" required type="tel" autoComplete="off" placeholder="381 522 4292" error={errors.phone?.message} {...form.register('phone')} />
            <TextInput label="Email (opcional)" type="email" autoComplete="off" error={errors.email?.message} {...form.register('email')} />
          </div>
          {kind === 'realized' ? (
            <p className="rounded-sm border border-neutral-200 bg-neutral-50 p-3 text-sm">
              Estado: <strong>Completado</strong>. Queda registrado en el historial y en la auditoría como carga posterior.
            </p>
          ) : (
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <SelectMenu
                  {...field}
                  label="Estado inicial"
                  options={[
                    { value: 'confirmed', label: 'Confirmado', hint: 'El turno queda confirmado al crearlo.' },
                    { value: 'pending', label: 'Pendiente', hint: 'Requiere confirmación posterior.' },
                  ]}
                />
              )}
            />
          )}
          <TextArea label="Observaciones internas" hint="No las ve el cliente." error={errors.internal_notes?.message} {...form.register('internal_notes')} />

          <div className="space-y-3 border-t border-neutral-200 pt-4">
            <Checkbox
              label={kind === 'realized' ? 'Registrar el cobro de la sesión' : 'Registrar un cobro o seña ahora'}
              checked={withPayment}
              onChange={(e) => {
                setValue('with_payment', e.target.checked)
                if (e.target.checked) suggestAmount(form.getValues('service_id'))
              }}
            />
            {withPayment && (
              <div className="grid gap-3 sm:grid-cols-2">
                <TextInput label="Importe (ARS)" required inputMode="decimal" autoComplete="off" error={errors.pay_amount?.message} {...form.register('pay_amount')} />
                <Controller
                  control={control}
                  name="pay_method"
                  render={({ field }) => (
                    <SelectMenu {...field} label="Medio de pago" options={Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label }))} />
                  )}
                />
                <Controller
                  control={control}
                  name="pay_status"
                  render={({ field }) => (
                    <SelectMenu
                      {...field}
                      label="Estado del cobro"
                      options={[
                        { value: 'paid', label: 'Cobrado', hint: kind === 'realized' ? 'Fecha de cobro: el fin de la sesión.' : undefined },
                        { value: 'pending', label: 'Pendiente' },
                      ]}
                    />
                  )}
                />
                <TextInput label="Referencia (opcional)" autoComplete="off" error={errors.pay_reference?.message} {...form.register('pay_reference')} />
              </div>
            )}
          </div>
        </Section>

        {create.error && <ErrorState className="lg:col-span-2" error={create.error} />}
      </form>
    </Dialog>
  )
}
