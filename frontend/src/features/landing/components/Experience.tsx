import { useRef } from 'react'
import { BrandImage } from '@/shared/ui/BrandImage'
import { SITE_IMAGES } from '@/shared/config/assets'
import { useGsap } from '@/shared/hooks/useGsap'
import { gsap } from '@/shared/lib/motion'

const PILLARS = [
  {
    title: 'Recuperación',
    text: 'Trabajamos sobre la carga que deja el entrenamiento y la rutina, combinando técnicas manuales y equipamiento específico.',
  },
  {
    title: 'Bienestar',
    text: 'Un espacio tranquilo, sesiones con tiempo propio y atención personalizada para que puedas desconectar.',
  },
  {
    title: 'Rendimiento',
    text: 'Pensado para quienes entrenan: corredores, ciclistas, equipos y cualquier persona que quiera sentirse mejor para volver a moverse.',
  },
]

const STATEMENT = ['La parte del', 'entrenamiento que', 'pasa después', 'del entrenamiento.']

export function Experience() {
  const ref = useRef<HTMLElement>(null)

  useGsap(ref, () => {
    gsap.from('[data-statement-line]', {
      yPercent: 100,
      opacity: 0,
      duration: 1,
      ease: 'expo.out',
      stagger: 0.08,
      scrollTrigger: { trigger: '[data-statement]', start: 'top 80%' },
    })
    gsap.utils.toArray<HTMLElement>('[data-parallax]').forEach((el) => {
      const speed = Number(el.dataset.parallax ?? 10)
      gsap.fromTo(el, { yPercent: speed }, {
        yPercent: -speed,
        ease: 'none',
        scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true },
      })
    })
    gsap.utils.toArray<HTMLElement>('[data-reveal-mask]').forEach((el) => {
      gsap.fromTo(el, { clipPath: 'inset(0% 0% 100% 0%)' }, {
        clipPath: 'inset(0% 0% 0% 0%)',
        duration: 1.2,
        ease: 'expo.inOut',
        scrollTrigger: { trigger: el, start: 'top 85%' },
      })
    })
    gsap.from('[data-pillar]', {
      opacity: 0,
      y: 30,
      duration: 0.8,
      stagger: 0.12,
      ease: 'expo.out',
      scrollTrigger: { trigger: '[data-pillars]', start: 'top 85%' },
    })
  })

  return (
    <section ref={ref} id="nosotros" aria-labelledby="nosotros-title" className="grain relative overflow-hidden bg-carbon text-ice">
      <div className="mx-auto max-w-[1400px] px-4 py-20 sm:px-6 lg:px-10 lg:py-32">
        <div className="grid gap-14 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-6">
            <p className="eyebrow text-energy">Nuestro enfoque</p>
            <h2 id="nosotros-title" className="sr-only">
              El enfoque de REINITIUM
            </h2>
            <p data-statement aria-hidden className="mt-6 font-display text-[clamp(2.4rem,5vw,4.5rem)] leading-[0.92] font-extrabold uppercase">
              {STATEMENT.map((line, i) => (
                <span key={line} className="block overflow-hidden">
                  <span data-statement-line className={i === 2 ? 'block text-energy' : 'block'}>
                    {line}
                  </span>
                </span>
              ))}
            </p>
            <p className="sr-only">La parte del entrenamiento que pasa después del entrenamiento.</p>
            <p className="mt-8 max-w-lg text-lg leading-relaxed text-ice/75">
              REINITIUM nace para darle a la recuperación el lugar que merece dentro de cualquier rutina física. Te
              escuchamos, entendemos tu actividad y te proponemos el trabajo que mejor se adapta a vos.
            </p>
          </div>
          <div className="relative grid grid-cols-6 gap-4 lg:col-span-6">
            <div className="col-span-4 col-start-1" data-reveal-mask>
              <div data-parallax="6" className="aspect-[3/4]">
                <BrandImage src={SITE_IMAGES.experience1} alt="Espacio de trabajo de REINITIUM" placeholder="Foto vertical del espacio o del trabajo manual (public/images/experiencia-1.jpg)." className="size-full" />
              </div>
            </div>
            <div className="col-span-3 col-start-4 -mt-24 self-end sm:-mt-40" data-reveal-mask>
              <div data-parallax="14" className="aspect-[4/3]">
                <BrandImage src={SITE_IMAGES.experience2} alt="Equipamiento de recuperación" placeholder="Foto horizontal de equipamiento (public/images/experiencia-2.jpg)." className="size-full" />
              </div>
            </div>
            <div className="track-lines absolute -bottom-6 left-0 h-10 w-1/2 opacity-70" aria-hidden />
          </div>
        </div>

        <ul data-pillars className="mt-20 grid gap-10 border-t border-white/10 pt-12 md:grid-cols-3 md:gap-8 lg:mt-28">
          {PILLARS.map((p, i) => (
            <li key={p.title} data-pillar className="relative pl-14 md:pl-0">
              <span className="absolute left-0 top-1 font-display text-4xl font-extrabold text-transparent [-webkit-text-stroke:1px_var(--color-energy)] md:static md:block">
                0{i + 1}
              </span>
              <h3 className="font-display text-3xl font-bold uppercase md:mt-4">{p.title}</h3>
              <p className="mt-3 max-w-sm leading-relaxed text-ice/70">{p.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
