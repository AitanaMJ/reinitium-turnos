import { useRef, useState } from 'react'
import { CalendarPlus, Check, Copy, Link2, MapPin, MessageCircle } from 'lucide-react'
import { manageApi, type BookingResult } from '@/features/booking/api'
import { useGsap } from '@/shared/hooks/useGsap'
import { gsap } from '@/shared/lib/motion'
import { formatDuration, formatLongDate, formatMoney, formatTime } from '@/shared/lib/format'

export function Confirmation({ result }: { result: BookingResult }) {
  const ref = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  useGsap(ref, () => {
    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } })
    tl.fromTo('[data-check-circle]', { strokeDashoffset: 190 }, { strokeDashoffset: 0, duration: 0.9 })
      .fromTo('[data-check-mark]', { strokeDashoffset: 50 }, { strokeDashoffset: 0, duration: 0.5 }, '-=0.3')
      .from('[data-confirm-item]', { opacity: 0, y: 16, stagger: 0.06, duration: 0.6 }, '-=0.2')
  })

  const pending = result.requires_approval

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(result.manage_url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div ref={ref} className="mx-auto max-w-3xl" role="status" aria-live="polite">
      <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
        <svg viewBox="0 0 64 64" className="size-16 shrink-0" aria-hidden>
          <circle data-check-circle cx="32" cy="32" r="30" fill="none" stroke={pending ? '#a3a3a3' : '#FF6900'} strokeWidth="3" strokeDasharray="190" />
          <path data-check-mark d="M19 33 l9 9 l17 -19" fill="none" stroke={pending ? '#101010' : '#FF6900'} strokeWidth="4" strokeLinecap="square" strokeDasharray="50" />
        </svg>
        <div data-confirm-item>
          <p className="eyebrow text-energy-dark">{pending ? 'Solicitud enviada' : 'Turno confirmado'}</p>
          <h2 className="mt-1 font-display text-4xl leading-none font-extrabold uppercase sm:text-5xl">
            {pending ? `¡Gracias, ${result.customer_first_name}!` : `¡Listo, ${result.customer_first_name}!`}
          </h2>
          <p className="mt-3 max-w-xl text-ink-soft">
            {pending
              ? 'Recibimos tu solicitud. Todavía no está confirmada: te vamos a contactar por WhatsApp para confirmarla.'
              : 'Tu turno quedó reservado. Te esperamos.'}
          </p>
        </div>
      </div>

      <div data-confirm-item className="mt-10 grid gap-px overflow-hidden border border-carbon/10 bg-carbon/10 sm:grid-cols-2">
        <div className="bg-white p-5 sm:col-span-2">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink-soft">Código de reserva</p>
          <p className="mt-1 font-display text-4xl font-extrabold tracking-[0.08em] text-carbon">{result.code}</p>
        </div>
        {[
          ['Servicio', result.service_name],
          ['Estado', result.status_label],
          ['Fecha', formatLongDate(result.starts_at)],
          ['Horario', `${formatTime(result.starts_at)} a ${formatTime(result.ends_at)} h`],
          ['Duración', formatDuration(result.duration_minutes)],
          ['Precio', formatMoney(result.price)],
        ].map(([label, value]) => (
          <div key={label} className="bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink-soft">{label}</p>
            <p className="mt-1 text-lg font-semibold">{value}</p>
          </div>
        ))}
        <div className="bg-white p-5 sm:col-span-2">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink-soft">Dónde</p>
          <p className="mt-1 font-semibold">
            {result.business.address}, {result.business.city}
          </p>
          <a href={result.business.maps_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-energy-dark hover:underline">
            <MapPin className="size-4" aria-hidden /> Ver en Google Maps
          </a>
        </div>
      </div>

      <div data-confirm-item className="mt-6 grid gap-3 sm:grid-cols-2">
        <a href={result.whatsapp_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center justify-center gap-2 bg-[#1f8f4e] px-5 font-display font-bold uppercase tracking-[0.12em] text-white hover:bg-[#187540]">
          <MessageCircle className="size-5" aria-hidden /> Avisar por WhatsApp
        </a>
        <a href={manageApi.icsUrl(result.manage_token)} className="inline-flex h-12 items-center justify-center gap-2 bg-carbon px-5 font-display font-bold uppercase tracking-[0.12em] text-ice hover:bg-energy hover:text-carbon">
          <CalendarPlus className="size-5" aria-hidden /> Agregar al calendario
        </a>
      </div>

      <div data-confirm-item className="mt-6 border-l-4 border-energy bg-white p-5">
        <p className="flex items-center gap-2 font-semibold">
          <Link2 className="size-4 text-energy-dark" aria-hidden /> Tu enlace personal para cancelar o reprogramar
        </p>
        <p className="mt-1 text-sm text-ink-soft">Guardalo: es privado y es la única forma de gestionar tu turno sin escribirnos.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <a href={result.manage_url} className="min-w-0 flex-1 truncate border border-carbon/15 bg-paper px-3 py-2.5 font-mono text-sm text-carbon hover:border-carbon">
            {result.manage_url}
          </a>
          <button type="button" onClick={copyLink} className="inline-flex items-center justify-center gap-2 border border-carbon px-4 py-2.5 text-sm font-semibold hover:bg-carbon hover:text-ice">
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            {copied ? 'Copiado' : 'Copiar enlace'}
          </button>
        </div>
      </div>
    </div>
  )
}
