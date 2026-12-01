import { Link } from 'react-router'
import { Instagram, MapPin, MessageCircle } from 'lucide-react'
import { Logo } from '@/shared/ui/Logo'
import { usePublicSettings, whatsappHref } from '@/shared/hooks/usePublicSettings'
import { formatPhone } from '@/shared/lib/format'
import { NAV_ITEMS } from './PublicHeader'

export function PublicFooter() {
  const { data: s } = usePublicSettings()
  const year = new Date().getFullYear()
  return (
    <footer className="grain border-t border-white/10 bg-carbon text-ice">
      <div className="mx-auto grid max-w-[1400px] gap-12 px-4 py-16 sm:px-6 md:grid-cols-12 md:gap-x-6 lg:gap-x-12 lg:px-10 [&>*]:min-w-0">
        <div className="md:col-span-5">
          <Logo src={s?.logo_url} />
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
            {s?.tagline ?? 'Recuperación Deportiva y Masajes'}. Un espacio para tu recuperación, tu bienestar y tu
            rendimiento en Tafí Viejo.
          </p>
        </div>
        <nav aria-label="Pie de página" className="md:col-span-3">
          <p className="eyebrow text-energy">Navegación</p>
          <ul className="mt-4 space-y-2 text-sm text-ice/80">
            {NAV_ITEMS.map((i) => (
              <li key={i.href}>
                <a href={i.href} className="hover:text-energy">
                  {i.label}
                </a>
              </li>
            ))}
            <li>
              <Link to="/reservar" className="hover:text-energy">
                Reservar turno
              </Link>
            </li>
          </ul>
        </nav>
        <div className="md:col-span-4">
          <p className="eyebrow text-energy">Contacto</p>
          <ul className="mt-4 space-y-3 text-sm text-ice/80">
            <li className="flex gap-3">
              <MapPin className="mt-0.5 size-4 shrink-0 text-energy" aria-hidden />
              <span>
                {s?.address ?? 'San Martín 56, primer piso, oficina 3'}
                <br />
                {s?.city ?? 'Tafí Viejo, Tucumán, Argentina'}
              </span>
            </li>
            <li>
              <a
                href={whatsappHref(s?.whatsapp_phone ?? '+5493815224292')}
                target="_blank"
                rel="noopener noreferrer"
                className="flex gap-3 hover:text-energy"
              >
                <MessageCircle className="size-4 shrink-0 text-energy" aria-hidden />
                {formatPhone(s?.whatsapp_phone ?? '+5493815224292')}
              </a>
            </li>
            <li>
              <a
                href={s?.instagram_url ?? 'https://www.instagram.com/reinitium.recuperacion.masajes/'}
                target="_blank"
                rel="noopener noreferrer"
                className="flex gap-3 hover:text-energy"
              >
                <Instagram className="size-4 shrink-0 text-energy" aria-hidden />
                @reinitium.recuperacion.masajes
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-2 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-10">
          <p>© {year} REINITIUM. Todos los derechos reservados.</p>
          <p>
            Desarrollado por <span className="text-ice/70">GAP Programming</span>
          </p>
        </div>
      </div>
    </footer>
  )
}
