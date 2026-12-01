import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowDown, ArrowUp, ImageUp, Plus, Trash2 } from 'lucide-react'
import { useChangePassword } from '@/features/authentication/api'
import { useIsAdmin } from '@/features/authentication/RequireAuth'
import { useServiceMutations } from '@/features/services/adminApi'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { Checkbox, TextArea, TextInput } from '@/shared/ui/Field'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { ErrorState, LoadingBlock } from '@/shared/ui/States'
import { Logo } from '@/shared/ui/Logo'
import { errorMessage } from '@/shared/api/http'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { PAYMENT_METHOD_LABELS, type Faq, type PaymentMethod } from '@/shared/types'
import { useSaveSettings, useSettings, type Settings } from '@/features/settings/api'


const TEMPLATE_LABELS: Record<string, string> = {
  customer_booking: 'Mensaje del cliente al reservar',
  confirmation: 'Confirmación (panel → cliente)',
  reminder: 'Recordatorio',
  reschedule: 'Reprogramación',
  cancellation: 'Cancelación',
}

function Section({ title, description, children, onSubmit, saving, error, saved, readOnly }: { title: string; description?: string; children: ReactNode; onSubmit: (e: FormEvent) => void; saving: boolean; error: unknown; saved: boolean; readOnly: boolean }) {
  return (
    <Panel title={title}>
      {description && <p className="-mt-2 mb-4 text-sm text-ink-soft">{description}</p>}
      <form noValidate onSubmit={onSubmit} className="space-y-4">
        <fieldset disabled={readOnly} className="space-y-4">{children}</fieldset>
        {Boolean(error) && <ErrorState error={error} />}
        {saved && <p role="status" className="text-sm font-semibold text-emerald-700">Guardado.</p>}
        {!readOnly && <Button type="submit" variant="dark" loading={saving}>Guardar</Button>}
      </form>
    </Panel>
  )
}

/** Hook mínimo para secciones: estado local + guardado parcial. */
function useSection<T extends Partial<Settings>>(initial: T | undefined) {
  const save = useSaveSettings()
  const [values, setValues] = useState<T | undefined>(initial)
  const [saved, setSaved] = useState(false)
  useEffect(() => setValues(initial), [initial])
  const set = (patch: Partial<T>) => { setSaved(false); setValues((v) => ({ ...(v as T), ...patch })) }
  const submit = (e: FormEvent, transform?: (v: T) => Partial<Settings>) => {
    e.preventDefault()
    if (!values) return
    save.mutate(transform ? transform(values) : values, { onSuccess: () => setSaved(true) })
  }
  return { values, set, submit, save, saved }
}

function BusinessSection({ s, readOnly }: { s: Settings; readOnly: boolean }) {
  const { values: v, set, submit, save, saved } = useSection(useMemo(() => ({ business_name: s.business_name, tagline: s.tagline, address: s.address, city: s.city, whatsapp_phone: s.whatsapp_phone, instagram_url: s.instagram_url, maps_url: s.maps_url, email: s.email ?? '', logo_url: s.logo_url }), [s]))
  const { upload } = useServiceMutations()
  if (!v) return null
  return (
    <Section title="Información del negocio" onSubmit={(e) => submit(e, (x) => ({ ...x, email: x.email || null }))} saving={save.isPending} error={save.error} saved={saved} readOnly={readOnly}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput label="Nombre comercial" value={v.business_name} onChange={(e) => set({ business_name: e.target.value })} />
        <TextInput label="Bajada" value={v.tagline} onChange={(e) => set({ tagline: e.target.value })} />
        <TextInput label="Dirección" value={v.address} onChange={(e) => set({ address: e.target.value })} />
        <TextInput label="Ciudad" value={v.city} onChange={(e) => set({ city: e.target.value })} />
        <TextInput label="WhatsApp" type="tel" value={v.whatsapp_phone} onChange={(e) => set({ whatsapp_phone: e.target.value })} />
        <TextInput label="Email de contacto (opcional)" type="email" value={v.email ?? ''} onChange={(e) => set({ email: e.target.value })} />
        <TextInput label="Instagram (URL)" value={v.instagram_url} onChange={(e) => set({ instagram_url: e.target.value })} />
        <TextInput label="Google Maps (URL)" value={v.maps_url} onChange={(e) => set({ maps_url: e.target.value })} />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-semibold">Logo</p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-sm bg-carbon px-4 py-3"><Logo src={v.logo_url} key={v.logo_url ?? 'none'} /></div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-neutral-300 px-3 py-2 text-sm font-semibold hover:border-carbon">
            <ImageUp className="size-4" aria-hidden /> {upload.isPending ? 'Subiendo…' : 'Subir logo'}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) upload.mutate({ file, kind: 'logo' }, { onSuccess: (d) => set({ logo_url: d.url }) })
              e.target.value = ''
            }} />
          </label>
          {v.logo_url && <button type="button" className="text-sm text-red-700 underline" onClick={() => set({ logo_url: null })}>Usar logo por defecto</button>}
        </div>
        {upload.error && <p role="alert" className="mt-1 text-sm text-red-700">{errorMessage(upload.error)}</p>}
        <p className="mt-1 text-xs text-ink-soft">Recomendado: PNG o WebP con fondo transparente. Para SVG, reemplazá public/brand/logo.svg.</p>
      </div>
    </Section>
  )
}


function BookingRulesSection({ s, readOnly }: { s: Settings; readOnly: boolean }) {
  const { values: v, set, submit, save, saved } = useSection(useMemo(() => ({ confirmation_mode: s.confirmation_mode, min_notice_hours: s.min_notice_minutes / 60, max_days_ahead: s.max_days_ahead, cancellation_min_hours: s.cancellation_min_hours, payment_methods: s.payment_methods }), [s]))
  if (!v) return null
  return (
    <Section
      title="Reservas"
      description="Reglas que usa el sistema para calcular la disponibilidad online. El intervalo entre horarios ofrecidos se configura en Horarios de atención."
      onSubmit={(e) => submit(e, ({ min_notice_hours, ...rest }) => ({ ...rest, min_notice_minutes: Math.round(Number(min_notice_hours) * 60) }) as Partial<Settings>)}
      saving={save.isPending}
      error={save.error}
      saved={saved}
      readOnly={readOnly}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectMenu
          label="Modo de confirmación"
          value={v.confirmation_mode}
          onChange={(value) => set({ confirmation_mode: value as Settings['confirmation_mode'] })}
          hint="Manual: la reserva queda pendiente hasta que la confirmes."
          options={[
            { value: 'manual', label: 'Manual (requiere aprobación)' },
            { value: 'automatic', label: 'Automática' },
          ]}
        />
        <TextInput label="Anticipación mínima (horas)" type="number" min={0} step={0.5} value={v.min_notice_hours} onChange={(e) => set({ min_notice_hours: Number(e.target.value) })} />
        <TextInput label="Anticipación máxima (días)" type="number" min={1} max={365} value={v.max_days_ahead} onChange={(e) => set({ max_days_ahead: Number(e.target.value) })} />
        <TextInput label="Cambios online hasta (horas antes)" type="number" min={0} max={168} value={v.cancellation_min_hours} onChange={(e) => set({ cancellation_min_hours: Number(e.target.value) })} />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Medios de pago habilitados</legend>
        <div className="flex flex-wrap gap-4">
          {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
            <Checkbox key={m} label={PAYMENT_METHOD_LABELS[m]} checked={v.payment_methods.includes(m)} onChange={(e) => set({ payment_methods: e.target.checked ? [...v.payment_methods, m] : v.payment_methods.filter((x) => x !== m) })} />
          ))}
        </div>
      </fieldset>
    </Section>
  )
}

function PoliciesSection({ s, readOnly }: { s: Settings; readOnly: boolean }) {
  const { values: v, set, submit, save, saved } = useSection(useMemo(() => ({ booking_policy: s.booking_policy, cancellation_policy: s.cancellation_policy }), [s]))
  if (!v) return null
  return (
    <Section title="Políticas" description="Se muestran al cliente antes de confirmar la reserva." onSubmit={submit} saving={save.isPending} error={save.error} saved={saved} readOnly={readOnly}>
      <TextArea label="Política de reserva" rows={4} value={v.booking_policy} onChange={(e) => set({ booking_policy: e.target.value })} />
      <TextArea label="Política de cancelación" rows={4} value={v.cancellation_policy} onChange={(e) => set({ cancellation_policy: e.target.value })} />
    </Section>
  )
}

function FaqSection({ s, readOnly }: { s: Settings; readOnly: boolean }) {
  const { values: v, set, submit, save, saved } = useSection(useMemo(() => ({ faqs: s.faqs }), [s]))
  if (!v) return null
  const update = (i: number, patch: Partial<Faq>) => set({ faqs: v.faqs.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  const swap = (i: number, j: number) => {
    const next = [...v.faqs]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    set({ faqs: next })
  }
  return (
    <Section title="Preguntas frecuentes" description="Las respuestas entre corchetes son textos a completar por el negocio." onSubmit={submit} saving={save.isPending} error={save.error} saved={saved} readOnly={readOnly}>
      <ol className="space-y-4">
        {v.faqs.map((f, i) => (
          <li key={i} className="rounded-sm border border-neutral-200 p-3">
            <TextInput label={`Pregunta ${i + 1}`} value={f.question} onChange={(e) => update(i, { question: e.target.value })} />
            <TextArea className="mt-2" label="Respuesta" value={f.answer} onChange={(e) => update(i, { answer: e.target.value })} />
            {!readOnly && (
              <div className="mt-2 flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => swap(i, i - 1)} icon={<ArrowUp className="size-4" aria-hidden />}>Subir</Button>
                <Button size="sm" variant="ghost" disabled={i === v.faqs.length - 1} onClick={() => swap(i, i + 1)} icon={<ArrowDown className="size-4" aria-hidden />}>Bajar</Button>
                <Button size="sm" variant="ghost" className="text-red-700" onClick={() => set({ faqs: v.faqs.filter((_, j) => j !== i) })} icon={<Trash2 className="size-4" aria-hidden />}>Eliminar</Button>
              </div>
            )}
          </li>
        ))}
      </ol>
      {!readOnly && <Button variant="ghost" icon={<Plus className="size-4" aria-hidden />} onClick={() => set({ faqs: [...v.faqs, { question: '', answer: '' }] })}>Agregar pregunta</Button>}
    </Section>
  )
}

function TemplatesSection({ s, readOnly }: { s: Settings; readOnly: boolean }) {
  const { values: v, set, submit, save, saved } = useSection(useMemo(() => ({ whatsapp_templates: s.whatsapp_templates }), [s]))
  if (!v) return null
  return (
    <Section title="Mensajes de WhatsApp" description="Variables disponibles: {nombre}, {servicio}, {fecha}, {hora}, {codigo}. Los mensajes se abren en WhatsApp; no se envían automáticamente." onSubmit={submit} saving={save.isPending} error={save.error} saved={saved} readOnly={readOnly}>
      {Object.keys(TEMPLATE_LABELS).map((k) => (
        <TextArea key={k} label={TEMPLATE_LABELS[k]!} rows={3} value={v.whatsapp_templates[k] ?? ''} onChange={(e) => set({ whatsapp_templates: { ...v.whatsapp_templates, [k]: e.target.value } })} />
      ))}
    </Section>
  )
}

const passwordSchema = z
  .object({
    current_password: z.string().min(1, 'Ingresá tu contraseña actual.'),
    new_password: z.string().min(10, 'Mínimo 10 caracteres.').refine((v) => /\d|[^\p{L}]/u.test(v) && /\p{L}/u.test(v), 'Combiná letras con números o símbolos.'),
    confirm: z.string(),
  })
  .refine((d) => d.new_password === d.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden.' })
type PasswordForm = z.infer<typeof passwordSchema>

function PasswordSection() {
  const change = useChangePassword()
  const form = useForm<PasswordForm>({ resolver: zodResolver(passwordSchema), defaultValues: { current_password: '', new_password: '', confirm: '' } })
  const [done, setDone] = useState(false)
  return (
    <Panel title="Cambiar contraseña">
      <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => { setDone(false); change.mutate({ current_password: v.current_password, new_password: v.new_password }, { onSuccess: () => { setDone(true); form.reset() } }) })}>
        <TextInput label="Contraseña actual" type="password" autoComplete="current-password" error={form.formState.errors.current_password?.message} {...form.register('current_password')} />
        <TextInput label="Nueva contraseña" type="password" autoComplete="new-password" error={form.formState.errors.new_password?.message} {...form.register('new_password')} />
        <TextInput label="Repetí la nueva contraseña" type="password" autoComplete="new-password" error={form.formState.errors.confirm?.message} {...form.register('confirm')} />
        {change.error && <ErrorState error={change.error} />}
        {done && <p role="status" className="text-sm font-semibold text-emerald-700">Contraseña actualizada. Se cerraron las demás sesiones.</p>}
        <Button type="submit" variant="dark" loading={change.isPending}>Actualizar contraseña</Button>
      </form>
    </Panel>
  )
}

export default function SettingsPage() {
  useDocumentMeta('Configuración', undefined, true)
  const readOnly = !useIsAdmin()
  const q = useSettings()
  return (
    <>
      <PageHeader title="Configuración" description={readOnly ? 'Sólo lectura: la edición requiere rol administrador.' : undefined} />
      {q.isLoading ? <LoadingBlock rows={6} /> : q.error || !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
          <div className="space-y-4">
            <BusinessSection s={q.data} readOnly={readOnly} />
            <BookingRulesSection s={q.data} readOnly={readOnly} />
            <PoliciesSection s={q.data} readOnly={readOnly} />
            <PasswordSection />
          </div>
          <div className="space-y-4">
            <FaqSection s={q.data} readOnly={readOnly} />
            <TemplatesSection s={q.data} readOnly={readOnly} />
          </div>
        </div>
      )}
    </>
  )
}
