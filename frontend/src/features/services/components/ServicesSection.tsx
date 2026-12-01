import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, Clock } from 'lucide-react'
import { usePublicServices } from '@/features/services/api'
import { ErrorState, Skeleton } from '@/shared/ui/States'
import { formatDuration, formatMoney } from '@/shared/lib/format'
import { useGsap } from '@/shared/hooks/useGsap'
import { gsap } from '@/shared/lib/motion'
import { cn } from '@/shared/lib/cn'
import type { Service } from '@/shared/types'

function ServiceRow({ service, index }: { service: Service; index: number }) {
  return (
    <li data-service-row className="group border-t border-carbon/15 last:border-b">
      <article className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 py-7 sm:grid-cols-[4rem_1fr_auto] sm:items-center sm:gap-x-6 lg:grid-cols-[5rem_minmax(0,1.1fr)_minmax(0,1fr)_auto] lg:py-9">
        <span className="font-display text-lg font-bold text-energy tabular-nums">{String(index + 1).padStart(2, '0')}</span>
        <div className="min-w-0">
          <h3 className="font-display text-[clamp(2rem,5vw,3.4rem)] leading-[0.95] font-extrabold uppercase hyphens-auto [overflow-wrap:anywhere] text-carbon transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:translate-x-2">
            {service.name}
          </h3>
          {service.category_name && (
            <p className="mt-1 text-xs font-semibold uppercase tracking-[0.2em] text-ink-soft">{service.category_name}</p>
          )}
        </div>
        <p className="col-span-2 max-w-md text-[0.95rem] leading-relaxed text-ink-soft sm:col-span-1 sm:col-start-2 lg:col-start-3">
          {service.description}
        </p>
        <div className="col-span-2 flex flex-wrap items-center justify-between gap-4 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:flex-col sm:items-end lg:col-start-4">
          <div className="flex items-center gap-4 text-sm font-semibold text-carbon">
            {service.duration_minutes ? (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-4 text-energy" aria-hidden />
                {formatDuration(service.duration_minutes)}
              </span>
            ) : null}
            {service.price ? <span>{formatMoney(service.price)}</span> : null}
          </div>
          {service.bookable ? (
            <Link
              to={`/reservar?servicio=${service.slug}`}
              className="inline-flex items-center gap-2 bg-carbon px-4 py-2.5 font-display text-sm font-bold uppercase tracking-[0.14em] text-ice transition-colors hover:bg-energy hover:text-carbon"
              aria-label={`Reservar ${service.name}`}
            >
              Reservar
              <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
            </Link>
          ) : (
            <span className="text-sm font-medium text-ink-soft">Consultá disponibilidad por WhatsApp</span>
          )}
        </div>
      </article>
    </li>
  )
}

export function ServicesSection() {
  const { data, isLoading, error, refetch } = usePublicServices()
  const [category, setCategory] = useState<string | null>(null)
  const ref = useRef<HTMLElement>(null)

  const categories = useMemo(
    () => Array.from(new Set((data ?? []).map((s) => s.category_name).filter((c): c is string => Boolean(c)))),
    [data],
  )
  const visible = useMemo(() => (data ?? []).filter((s) => !category || s.category_name === category), [data, category])

  useGsap(
    ref,
    () => {
      gsap.from('[data-services-title] > span > span', {
        yPercent: 105,
        duration: 1,
        ease: 'expo.out',
        stagger: 0.1,
        scrollTrigger: { trigger: '[data-services-title]', start: 'top 85%' },
      })
      gsap.utils.toArray<HTMLElement>('[data-service-row]').forEach((row) => {
        gsap.from(row, { opacity: 0, y: 40, duration: 0.9, ease: 'expo.out', scrollTrigger: { trigger: row, start: 'top 92%' } })
      })
    },
    [data?.length],
  )

  return (
    <section ref={ref} id="servicios" aria-labelledby="servicios-title" className="relative bg-ice text-carbon">
      <div className="mx-auto max-w-[1400px] px-4 py-20 sm:px-6 lg:px-10 lg:py-32">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="eyebrow text-energy-dark">Servicios</p>
            <h2 id="servicios-title" data-services-title className="mt-4 font-display text-[clamp(3rem,8vw,6.5rem)] leading-[0.88] font-extrabold uppercase">
              <span className="block overflow-hidden"><span className="block">Tratamientos</span></span>
              <span className="block overflow-hidden"><span className="block">para cada etapa</span></span>
            </h2>
          </div>
          <div className="flex flex-col justify-end gap-6 lg:col-span-5">
            <p className="max-w-md text-lg leading-relaxed text-ink-soft">
              Elegí el trabajo que mejor acompaña tu entrenamiento o tu día a día. Si tenés dudas sobre cuál te conviene,
              escribinos antes de reservar.
            </p>
            {categories.length > 1 && (
              <div role="group" aria-label="Filtrar por categoría" className="flex flex-wrap gap-2">
                {[null, ...categories].map((c) => (
                  <button
                    key={c ?? 'all'}
                    type="button"
                    aria-pressed={category === c}
                    onClick={() => setCategory(c)}
                    className={cn(
                      'border px-3.5 py-1.5 text-sm font-semibold transition-colors',
                      category === c ? 'border-carbon bg-carbon text-ice' : 'border-carbon/25 hover:border-carbon',
                    )}
                  >
                    {c ?? 'Todos'}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mt-14 lg:mt-20">
          {error ? (
            <ErrorState error={error} onRetry={() => refetch()} />
          ) : isLoading ? (
            <div role="status" aria-label="Cargando servicios" className="space-y-6">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="py-10 text-ink-soft">Pronto vas a encontrar acá nuestros tratamientos.</p>
          ) : (
            <ol>
              {visible.map((s, i) => (
                <ServiceRow key={s.id} service={s} index={i} />
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  )
}
