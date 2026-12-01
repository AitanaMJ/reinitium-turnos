import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { AlertTriangle, ImageUp, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  useCategories,
  useServicesPage,
  useCategoryMutations,
  useResources,
  useServiceMutations,
  type AdminService,
  type ServiceInput,
} from './adminApi'
import { useIsAdmin } from '@/features/authentication/RequireAuth'
import { useFeatures } from '@/features/authentication/api'
import { SelectMenu } from '@/shared/ui/SelectMenu'
import { PAGE_SIZE, Pagination, useClampPage } from '@/shared/ui/Pagination'
import { PageHeader, Panel } from '@/shared/layout/AdminLayout'
import { Button } from '@/shared/ui/Button'
import { Dialog } from '@/shared/ui/Dialog'
import { Checkbox, TextArea, TextInput } from '@/shared/ui/Field'
import { EmptyState, ErrorState, LoadingBlock } from '@/shared/ui/States'
import { BrandImage } from '@/shared/ui/BrandImage'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'
import { errorMessage } from '@/shared/api/http'
import { formatDuration, formatMoney } from '@/shared/lib/format'

const optionalInt = (min: number, max: number, label: string) =>
  z.string().trim().refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), `${label}: entre ${min} y ${max}.`)

const schema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio.').max(100),
  description: z.string().trim().max(2000),
  category_id: z.string(),
  duration_minutes: optionalInt(5, 480, 'Duración'),
  price: z.string().trim().refine((v) => v === '' || /^\d+([.,]\d{1,2})?$/.test(v), 'Precio inválido (ej. 15000 o 15000,50).'),
  buffer_minutes: optionalInt(0, 120, 'Preparación'),
  display_order: optionalInt(0, 10000, 'Orden'),
  image_url: z.string(),
  active: z.boolean(),
  online_booking: z.boolean(),
  requires_professional: z.boolean(),
  resource_ids: z.array(z.string()),
})
type FormValues = z.infer<typeof schema>

function toForm(s?: AdminService): FormValues {
  return {
    name: s?.name ?? '',
    description: s?.description ?? '',
    category_id: s?.category_id ? String(s.category_id) : '',
    duration_minutes: s?.duration_minutes ? String(s.duration_minutes) : '',
    price: s?.price ?? '',
    buffer_minutes: String(s?.buffer_minutes ?? 0),
    display_order: String(s?.display_order ?? 0),
    image_url: s?.image_url ?? '',
    active: s?.active ?? true,
    online_booking: s?.online_booking ?? false,
    requires_professional: s?.requires_professional ?? true,
    resource_ids: (s?.resource_ids ?? []).map(String),
  }
}

function toInput(v: FormValues, advanced: boolean): ServiceInput {
  const base = {
    name: v.name,
    description: v.description,
    category_id: v.category_id ? Number(v.category_id) : null,
    duration_minutes: v.duration_minutes ? Number(v.duration_minutes) : null,
    price: v.price ? v.price.replace(',', '.') : null,
    buffer_minutes: Number(v.buffer_minutes || 0),
    image_url: v.image_url || null,
    active: v.active,
    online_booking: v.online_booking,
    display_order: Number(v.display_order || 0),
  }
  // Panel simplificado: no se envían recursos, así el backend conserva la configuración existente.
  return advanced ? { ...base, requires_professional: v.requires_professional, resource_ids: v.resource_ids.map(Number) } : base
}

function ServiceDialog({ service, open, onClose }: { service: AdminService | null; open: boolean; onClose: () => void }) {
  const categories = useCategories()
  const { advanced_resources: advanced } = useFeatures()
  const resources = useResources(advanced)
  const { save, upload } = useServiceMutations()
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: toForm() })
  useEffect(() => {
    if (open) {
      form.reset(toForm(service ?? undefined))
      save.reset()
      upload.reset()
    }
  }, [open, service]) // eslint-disable-line react-hooks/exhaustive-deps
  const imageUrl = form.watch('image_url')
  const errors = form.formState.errors
  const equipment = (resources.data ?? []).filter((r) => r.kind !== 'professional')

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={service ? 'Editar servicio' : 'Nuevo servicio'}
      size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" form="service-form" loading={save.isPending}>Guardar</Button></>}
    >
      <form
        id="service-form"
        noValidate
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={form.handleSubmit((v) => save.mutate({ id: service?.id ?? null, body: toInput(v, advanced) }, { onSuccess: onClose }))}
      >
        <TextInput className="sm:col-span-2" label="Nombre" required error={errors.name?.message} {...form.register('name')} />
        <TextArea className="sm:col-span-2" label="Descripción" hint="Evitá promesas médicas o resultados garantizados." error={errors.description?.message} {...form.register('description')} />
        <Controller
          control={form.control}
          name="category_id"
          render={({ field }) => (
            <SelectMenu
              {...field}
              label="Categoría"
              options={[{ value: '', label: 'Sin categoría' }, ...(categories.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          )}
        />
        <TextInput label="Orden de visualización" inputMode="numeric" error={errors.display_order?.message} {...form.register('display_order')} />
        <TextInput label="Duración (minutos)" inputMode="numeric" hint="Obligatoria para reservar." error={errors.duration_minutes?.message} {...form.register('duration_minutes')} />
        <TextInput label="Precio (ARS)" inputMode="decimal" hint="Obligatorio para reservar online." error={errors.price?.message} {...form.register('price')} />
        <TextInput label="Preparación entre sesiones (min)" inputMode="numeric" error={errors.buffer_minutes?.message} {...form.register('buffer_minutes')} />
        <div>
          <p className="mb-1.5 text-sm font-semibold">Imagen</p>
          <div className="flex items-center gap-3">
            <BrandImage src={imageUrl || null} alt="Imagen del servicio" placeholder="Sin imagen" className="size-16 shrink-0" />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-neutral-300 px-3 py-2 text-sm font-semibold hover:border-carbon">
              <ImageUp className="size-4" aria-hidden /> {upload.isPending ? 'Subiendo…' : 'Subir imagen'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) upload.mutate({ file, kind: 'service' }, { onSuccess: (d) => form.setValue('image_url', d.url, { shouldDirty: true }) })
                e.target.value = ''
              }} />
            </label>
            {imageUrl && <button type="button" className="text-sm text-red-700 underline" onClick={() => form.setValue('image_url', '')}>Quitar</button>}
          </div>
          {upload.error && <p role="alert" className="mt-1 text-sm text-red-700">{errorMessage(upload.error)}</p>}
        </div>
        <div className="space-y-3 sm:col-span-2">
          <Checkbox label="Activo (visible en el sitio)" {...form.register('active')} />
          <Checkbox label="Disponible para reservas online" {...form.register('online_booking')} />
          {advanced && <Checkbox label="Requiere profesional (se asigna automáticamente uno libre)" {...form.register('requires_professional')} />}
        </div>
        {advanced && equipment.length > 0 && (
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-semibold">Recursos requeridos</legend>
            <p className="mb-2 text-xs text-ink-soft">El turno ocupa UNO libre de los marcados. Marcá varias unidades iguales para atender en simultáneo.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {equipment.map((r) => (
                <label key={r.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" value={String(r.id)} className="size-4 accent-[var(--color-energy)]" {...form.register('resource_ids')} />
                  {r.name}{!r.active && ' (inactivo)'}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {save.error && <ErrorState className="sm:col-span-2" error={save.error} />}
      </form>
    </Dialog>
  )
}

function CategoriesPanel() {
  const categories = useCategories()
  const { save, remove } = useCategoryMutations()
  const [name, setName] = useState('')
  return (
    <Panel title="Categorías">
      <ul className="mb-3 divide-y divide-neutral-100">
        {(categories.data ?? []).map((c) => (
          <li key={c.id} className="flex items-center justify-between py-2 text-sm">
            <span>{c.name}</span>
            <button type="button" className="grid size-8 place-items-center rounded-sm text-red-700 hover:bg-red-50" aria-label={`Eliminar categoría ${c.name}`} onClick={() => remove.mutate(c.id)}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate({ id: null, name, display_order: (categories.data?.length ?? 0) + 1 }, { onSuccess: () => setName('') }) }}>
        <TextInput label="Nueva categoría" value={name} onChange={(e) => setName(e.target.value)} className="flex-1" />
        <Button type="submit" size="md" variant="dark" loading={save.isPending}>Agregar</Button>
      </form>
      {(save.error || remove.error) && <p role="alert" className="mt-2 text-sm text-red-700">{errorMessage(save.error ?? remove.error)}</p>}
    </Panel>
  )
}

export default function ServicesAdminPage() {
  useDocumentMeta('Servicios', undefined, true)
  const isAdmin = useIsAdmin()
  const [page, setPage] = useState(1)
  const services = useServicesPage(page)
  useClampPage(page, services.data?.total, PAGE_SIZE, setPage)
  const { setActive } = useServiceMutations()
  const [editing, setEditing] = useState<AdminService | null>(null)
  const [open, setOpen] = useState(false)

  if (!isAdmin) return <ErrorState error={new Error('Sólo administradores pueden gestionar servicios.')} />

  return (
    <>
      <PageHeader
        title="Servicios"
        description="Los servicios sin precio o duración no se pueden reservar online."
        actions={<Button icon={<Plus className="size-4" aria-hidden />} onClick={() => { setEditing(null); setOpen(true) }}>Nuevo servicio</Button>}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Panel>
          {services.isLoading ? (
            <LoadingBlock rows={6} />
          ) : services.error ? (
            <ErrorState error={services.error} onRetry={() => services.refetch()} />
          ) : !services.data?.items.length ? (
            <EmptyState title="Todavía no hay servicios" />
          ) : (
            <>
            <ul className="divide-y divide-neutral-100">
              {services.data.items.map((s) => (
                <li key={s.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                  <BrandImage src={s.image_url} alt={s.name} placeholder="Sin imagen" className="hidden size-14 shrink-0 sm:block" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-xl font-bold uppercase">{s.name}</span>
                      {!s.active && <span className="rounded-sm bg-neutral-200 px-1.5 text-xs font-bold">Inactivo</span>}
                      {s.bookable ? <span className="rounded-sm bg-emerald-100 px-1.5 text-xs font-bold text-emerald-900">Reservable online</span> : null}
                    </p>
                    <p className="text-sm text-ink-soft">{s.category_name ?? 'Sin categoría'} · {formatDuration(s.duration_minutes)} · {formatMoney(s.price)}{s.buffer_minutes ? ` · +${s.buffer_minutes} min prep.` : ''}</p>
                    {s.missing_configuration.length > 0 && (
                      <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-800"><AlertTriangle className="size-3.5" aria-hidden /> Falta configurar: {s.missing_configuration.join(', ')}</p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" loading={setActive.isPending && setActive.variables?.id === s.id} onClick={() => setActive.mutate({ id: s.id, active: !s.active })}>
                      {s.active ? 'Desactivar' : 'Activar'}
                    </Button>
                    <Button size="sm" variant="dark" icon={<Pencil className="size-3.5" aria-hidden />} onClick={() => { setEditing(s); setOpen(true) }}>Editar</Button>
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageSize={PAGE_SIZE} total={services.data.total} onPageChange={setPage} noun="servicios" />
            </>
          )}
          {setActive.error && <ErrorState className="mt-3" error={setActive.error} />}
        </Panel>
        <CategoriesPanel />
      </div>
      <ServiceDialog service={editing} open={open} onClose={() => setOpen(false)} />
    </>
  )
}
