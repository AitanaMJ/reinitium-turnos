import { ArrowRight } from 'lucide-react'
import { ButtonLink } from '@/shared/ui/Button'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'

export default function NotFoundPage() {
  useDocumentMeta('Página no encontrada', undefined, true)
  return (
    <section className="grain relative flex min-h-dvh items-center overflow-hidden bg-carbon pt-20 text-ice">
      <span aria-hidden className="pointer-events-none absolute -right-8 bottom-0 font-display text-[clamp(14rem,45vw,36rem)] leading-[0.75] font-extrabold text-transparent [-webkit-text-stroke:2px_rgb(255_105_0/0.35)]">
        404
      </span>
      <div className="relative mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-10">
        <p className="eyebrow text-energy">Error 404</p>
        <h1 className="mt-4 max-w-3xl font-display text-[clamp(3rem,9vw,7rem)] leading-[0.88] font-extrabold uppercase">
          Esta página se tomó un descanso
        </h1>
        <p className="mt-6 max-w-lg text-lg text-ice/75">La dirección que buscás no existe o cambió. Volvé al inicio o reservá tu turno.</p>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <ButtonLink to="/" size="lg" icon={<ArrowRight className="size-5" aria-hidden />}>
            Ir al inicio
          </ButtonLink>
          <ButtonLink to="/reservar" size="lg" variant="outline-light">
            Reservá tu turno
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}
