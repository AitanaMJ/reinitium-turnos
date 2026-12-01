import { ArrowRight, Instagram, MapPin, MessageCircle } from 'lucide-react'
import { ButtonLink } from '@/shared/ui/Button'
import { BrandImage } from '@/shared/ui/BrandImage'
import { SITE_IMAGES } from '@/shared/config/assets'
import { usePublicSettings, whatsappHref } from '@/shared/hooks/usePublicSettings'
import { WEEKDAYS, formatPhone } from '@/shared/lib/format'
import type { PublicSettings } from '@/shared/types'

function groupHours(hours: PublicSettings['business_hours']): { days: string; ranges: string }[] {
  const byDay = new Map<number, string[]>()
  for (const h of hours) byDay.set(h.weekday, [...(byDay.get(h.weekday) ?? []), `${h.opens_at}–${h.closes_at}`])
  const rows: { start: number; end: number; ranges: string }[] = []
  for (let d = 0; d < 7; d++) {
    const ranges = byDay.get(d)?.join(' y ')
    if (!ranges) continue
    const last = rows[rows.length - 1]
    if (last && last.ranges === ranges && last.end === d - 1) last.end = d
    else rows.push({ start: d, end: d, ranges })
  }
  return rows.map((r) => ({
    days: r.start === r.end ? WEEKDAYS[r.start]! : `${WEEKDAYS[r.start]} a ${WEEKDAYS[r.end]!.toLowerCase()}`,
    ranges: r.ranges,
  }))
}

export function ContactSection() {
  const { data: s } = usePublicSettings()
  const phone = s?.whatsapp_phone ?? '+5493815224292'
  const hours = groupHours(s?.business_hours ?? [])

  return (
    <section id="contacto" aria-labelledby="contacto-title" className="grain relative bg-carbon text-ice">
      <div className="mx-auto grid max-w-[1400px] gap-12 px-4 py-20 sm:px-6 lg:grid-cols-12 lg:px-10 lg:py-28">
        <div className="lg:col-span-6">
          <p className="eyebrow text-energy">Contacto</p>
          <h2 id="contacto-title" className="mt-4 font-display text-[clamp(2.8rem,6.5vw,5.4rem)] leading-[0.88] font-extrabold uppercase">
            Te esperamos
            <br />
            en <span className="text-energy">Tafí Viejo</span>
          </h2>

          <dl className="mt-12 grid gap-8 sm:grid-cols-2">
            <div>
              <dt className="eyebrow text-muted">Dirección</dt>
              <dd className="mt-2 leading-relaxed">
                {s?.address ?? 'San Martín 56, primer piso, oficina 3'}
                <br />
                {s?.city ?? 'Tafí Viejo, Tucumán, Argentina'}
                <a
                  href={s?.maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex items-center gap-2 font-semibold text-energy hover:underline"
                >
                  <MapPin className="size-4" aria-hidden /> Abrir en Google Maps
                </a>
              </dd>
            </div>
            <div>
              <dt className="eyebrow text-muted">Horarios</dt>
              <dd className="mt-2">
                {hours.length ? (
                  <ul className="space-y-1">
                    {hours.map((h) => (
                      <li key={h.days}>
                        <span className="font-semibold">{h.days}:</span> {h.ranges}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-ice/70">Consultá nuestros horarios por WhatsApp.</p>
                )}
              </dd>
            </div>
            <div>
              <dt className="eyebrow text-muted">WhatsApp</dt>
              <dd className="mt-2">
                <a href={whatsappHref(phone, '¡Hola, REINITIUM! Quería hacer una consulta.')} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 hover:text-energy">
                  <MessageCircle className="size-4 text-energy" aria-hidden />
                  {formatPhone(phone)}
                </a>
              </dd>
            </div>
            <div>
              <dt className="eyebrow text-muted">Instagram</dt>
              <dd className="mt-2">
                <a href={s?.instagram_url ?? 'https://www.instagram.com/reinitium.recuperacion.masajes/'} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 break-all hover:text-energy">
                  <Instagram className="size-4 shrink-0 text-energy" aria-hidden />
                  @reinitium.recuperacion.masajes
                </a>
              </dd>
            </div>
          </dl>

          <ButtonLink to="/reservar" size="lg" className="mt-12" icon={<ArrowRight className="size-5" aria-hidden />}>
            Reservá tu turno
          </ButtonLink>
        </div>
        <div className="lg:col-span-6">
          <BrandImage src={SITE_IMAGES.space} alt="El espacio de REINITIUM" placeholder="Foto del consultorio o de la fachada (public/images/espacio.jpg)." className="aspect-[4/3] w-full lg:aspect-[4/5]" />
        </div>
      </div>
    </section>
  )
}
