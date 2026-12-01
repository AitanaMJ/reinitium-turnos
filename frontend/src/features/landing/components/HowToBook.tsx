import { useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { ButtonLink } from '@/shared/ui/Button'
import { useGsap } from '@/shared/hooks/useGsap'
import { gsap } from '@/shared/lib/motion'

const STEPS = [
  { title: 'Elegí tu tratamiento', text: 'Mirá la duración y el valor de cada servicio antes de decidir.' },
  { title: 'Seleccioná fecha y horario', text: 'Ves sólo los horarios realmente disponibles, en tiempo real.' },
  { title: 'Completá tus datos', text: 'Nombre, apellido y WhatsApp. Sin crear cuentas ni contraseñas.' },
  { title: 'Confirmá tu turno', text: 'Recibís tu código, el resumen y un enlace para gestionarlo.' },
]

export function HowToBook() {
  const ref = useRef<HTMLElement>(null)
  useGsap(ref, () => {
    gsap.fromTo('[data-track-progress]', { scaleX: 0 }, {
      scaleX: 1,
      ease: 'none',
      scrollTrigger: { trigger: '[data-steps]', start: 'top 80%', end: 'bottom 60%', scrub: true },
    })
    gsap.from('[data-step]', {
      opacity: 0,
      y: 30,
      stagger: 0.12,
      duration: 0.8,
      ease: 'expo.out',
      scrollTrigger: { trigger: '[data-steps]', start: 'top 85%' },
    })
  })

  return (
    <section ref={ref} aria-labelledby="como-title" className="relative overflow-hidden bg-graphite text-ice">
      <div className="mx-auto max-w-[1400px] px-4 py-20 sm:px-6 lg:px-10 lg:py-28">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="eyebrow text-energy">Cómo reservar</p>
            <h2 id="como-title" className="mt-4 font-display text-[clamp(2.6rem,6vw,4.8rem)] leading-[0.9] font-extrabold uppercase">
              Tu turno en
              <br />
              cuatro pasos
            </h2>
          </div>
          <ButtonLink to="/reservar" size="lg" icon={<ArrowRight className="size-5" aria-hidden />}>
            Empezar ahora
          </ButtonLink>
        </div>

        <div data-steps className="relative mt-16">
          <div className="absolute left-0 right-0 top-[1.15rem] hidden h-px bg-white/15 lg:block" aria-hidden>
            <div data-track-progress className="h-full origin-left bg-energy" />
          </div>
          <ol className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
            {STEPS.map((step, i) => (
              <li key={step.title} data-step className="relative">
                <span className="relative z-10 grid size-10 place-items-center bg-energy font-display text-lg font-extrabold text-carbon">
                  {i + 1}
                </span>
                <h3 className="mt-6 font-display text-2xl font-bold uppercase">{step.title}</h3>
                <p className="mt-2 max-w-xs leading-relaxed text-ice/70">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
