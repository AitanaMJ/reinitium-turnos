import { Plus } from 'lucide-react'
import { usePublicSettings } from '@/shared/hooks/usePublicSettings'
import { Skeleton } from '@/shared/ui/States'

export function FaqSection() {
  const { data, isLoading } = usePublicSettings()
  const faqs = data?.faqs ?? []

  return (
    <section id="preguntas" aria-labelledby="faq-title" className="bg-ice text-carbon">
      <div className="mx-auto grid max-w-[1400px] gap-12 px-4 py-20 sm:px-6 lg:grid-cols-12 lg:px-10 lg:py-28">
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-28">
            <p className="eyebrow text-energy-dark">Preguntas frecuentes</p>
            <h2 id="faq-title" className="mt-4 font-display text-[clamp(2.6rem,5.5vw,4.4rem)] leading-[0.9] font-extrabold uppercase">
              Antes de
              <br />
              tu sesión
            </h2>
            <p className="mt-5 max-w-sm leading-relaxed text-ink-soft">
              ¿No encontrás lo que buscás? Escribinos por WhatsApp y te respondemos.
            </p>
          </div>
        </div>
        <div className="lg:col-span-8">
          {isLoading ? (
            <div className="space-y-4" role="status" aria-label="Cargando preguntas">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : (
            <ul className="border-t border-carbon/15">
              {faqs.map((faq) => (
                <li key={faq.question} className="border-b border-carbon/15">
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-left font-display text-xl font-bold uppercase tracking-wide marker:hidden sm:text-2xl [&::-webkit-details-marker]:hidden">
                      {faq.question}
                      <Plus className="size-6 shrink-0 text-energy-dark transition-transform duration-300 group-open:rotate-45" aria-hidden />
                    </summary>
                    <p className="max-w-2xl whitespace-pre-line pb-6 leading-relaxed text-ink-soft">{faq.answer}</p>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
