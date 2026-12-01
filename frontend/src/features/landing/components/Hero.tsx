import { useRef } from 'react'
import { ArrowDownRight, ArrowRight } from 'lucide-react'
import { ButtonLink } from '@/shared/ui/Button'
import { BrandImage } from '@/shared/ui/BrandImage'
import { SITE_IMAGES } from '@/shared/config/assets'
import { useGsap } from '@/shared/hooks/useGsap'
import { gsap } from '@/shared/lib/motion'

const LINES = ['Recuperá.', 'Rendí.', 'Reiniciá.']

export function Hero({ serviceNames }: { serviceNames: string[] }) {
  const ref = useRef<HTMLElement>(null)

  useGsap(ref, () => {
    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } })
    tl.from('[data-hero-line]', { yPercent: 110, duration: 1.1, stagger: 0.12 })
      .from('[data-hero-fade]', { opacity: 0, y: 18, duration: 0.8, stagger: 0.08 }, '-=0.7')
      .fromTo(
        '[data-hero-image]',
        { clipPath: 'inset(100% 0% 0% 0%)' },
        { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.3, ease: 'expo.inOut' },
        0.15,
      )
      .from('[data-hero-image] img, [data-hero-image] [role=img]', { scale: 1.18, duration: 1.6 }, 0.15)
      .fromTo('[data-hero-path]', { strokeDashoffset: 1400 }, { strokeDashoffset: 0, duration: 2.2, ease: 'power2.inOut' }, 0.4)
    gsap.to('[data-hero-image]', {
      yPercent: -6,
      ease: 'none',
      scrollTrigger: { trigger: ref.current, start: 'top top', end: 'bottom top', scrub: true },
    })
  })

  const ticker = serviceNames.length ? serviceNames : ['Masajes', 'Crioterapia', 'Sauna húmedo', 'Elongación']

  return (
    <section ref={ref} id="inicio" aria-labelledby="hero-title" className="grain relative overflow-hidden bg-carbon pt-24 lg:pt-28">
      {/* Trazo de movimiento (zancada) */}
      <svg className="pointer-events-none absolute inset-x-0 bottom-24 h-48 w-full opacity-60" viewBox="0 0 1440 200" preserveAspectRatio="none" aria-hidden>
        <path
          data-hero-path
          d="M0 150 C 180 150, 240 60, 380 70 S 560 170, 720 140 S 940 30, 1080 50 S 1300 150, 1440 110"
          stroke="#FF6900"
          strokeWidth="2"
          fill="none"
          strokeDasharray="1400"
        />
      </svg>

      <div className="relative mx-auto grid max-w-[1400px] gap-10 px-4 pb-16 sm:px-6 lg:grid-cols-12 lg:gap-8 lg:px-10 lg:pb-24">
        <div className="flex flex-col justify-center lg:col-span-7 lg:pt-6">
          <p data-hero-fade className="eyebrow flex items-center gap-3 text-energy">
            <span className="h-px w-10 bg-energy" aria-hidden />
            Recuperación deportiva · Tafí Viejo
          </p>
          <h1 id="hero-title" className="mt-6 font-display text-[clamp(3.6rem,13.5vw,10.5rem)] leading-[0.84] font-extrabold uppercase tracking-[-0.01em]">
            {LINES.map((line, i) => (
              <span key={line} className="block overflow-hidden pb-[0.04em]">
                <span
                  data-hero-line
                  className={
                    i === 2
                      ? 'block text-transparent [-webkit-text-stroke:2px_var(--color-ice)] sm:[-webkit-text-stroke:3px_var(--color-ice)]'
                      : 'block'
                  }
                >
                  {line.slice(0, -1)}
                  <span className="text-energy [-webkit-text-stroke:0]">.</span>
                </span>
              </span>
            ))}
          </h1>
          <p data-hero-fade className="mt-8 max-w-xl text-lg leading-relaxed text-ice/80">
            Un espacio dedicado a tu recuperación, bienestar y rendimiento físico. Encontrá el tratamiento adecuado para
            vos y reservá tu próximo turno.
          </p>
          <div data-hero-fade className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <ButtonLink to="/reservar" size="lg" icon={<ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden />}>
              Reservá tu turno
            </ButtonLink>
            <a
              href="#servicios"
              className="inline-flex h-14 items-center gap-2 px-2 font-display text-lg font-semibold uppercase tracking-[0.12em] text-ice/90 underline decoration-energy decoration-2 underline-offset-8 hover:text-energy"
            >
              Conocé nuestros servicios
              <ArrowDownRight className="size-5" aria-hidden />
            </a>
          </div>
        </div>

        <div className="relative lg:col-span-5">
          <div className="absolute -left-3 top-10 bottom-10 hidden w-2 bg-energy lg:block" aria-hidden />
          <div data-hero-image className="relative aspect-[4/5] w-full max-h-[78vh]">
            <BrandImage
              src={SITE_IMAGES.hero}
              alt="Sesión de recuperación en REINITIUM"
              placeholder="Fotografía principal del espacio o de una sesión (public/images/hero.jpg)."
              className="size-full"
              priority
            />
          </div>
          <p className="absolute -bottom-4 right-0 bg-ice px-4 py-2 font-display text-sm font-bold uppercase tracking-[0.2em] text-carbon">
            San Martín 56 · 1° piso
          </p>
        </div>
      </div>

      {/* Ticker de servicios */}
      <div className="relative overflow-hidden border-y border-white/10 bg-carbon py-4" aria-hidden>
        <div className="flex w-max animate-[ticker_38s_linear_infinite] gap-8 whitespace-nowrap motion-reduce:animate-none">
          {[...ticker, ...ticker, ...ticker].map((name, i) => (
            <span key={i} className="flex items-center gap-8 font-display text-2xl font-bold uppercase tracking-wide text-ice/70">
              {name}
              <span className="text-energy">/</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
