import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Menu, X } from 'lucide-react'
import { ButtonLink } from '@/shared/ui/Button'
import { Logo } from '@/shared/ui/Logo'
import { cn } from '@/shared/lib/cn'
import { usePublicSettings } from '@/shared/hooks/usePublicSettings'

export const NAV_ITEMS = [
  { href: '/#inicio', label: 'Inicio' },
  { href: '/#servicios', label: 'Servicios' },
  { href: '/#nosotros', label: 'Nosotros' },
  { href: '/#preguntas', label: 'Preguntas frecuentes' },
  { href: '/#contacto', label: 'Contacto' },
]

export function PublicHeader() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const location = useLocation()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const { data: settings } = usePublicSettings()

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Cerrar el menú al navegar.
  useEffect(() => setOpen(false), [location.pathname, location.hash])

  // Menú móvil: bloquea scroll, Escape cierra y devuelve el foco, foco inicial en el primer enlace.
  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    menuRef.current?.querySelector<HTMLElement>('a')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
      if (e.key === 'Tab' && menuRef.current) {
        const items = Array.from(menuRef.current.querySelectorAll<HTMLElement>('a,button'))
        const first = items[0]
        const last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          toggleRef.current?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          toggleRef.current?.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <header
      className={cn(
        'fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-300',
        scrolled || open ? 'border-b border-white/10 bg-carbon/95 backdrop-blur-sm' : 'border-b border-transparent bg-transparent',
      )}
    >
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[60] focus:bg-energy focus:px-4 focus:py-2 focus:font-semibold focus:text-carbon"
      >
        Saltar al contenido
      </a>
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-6 px-4 sm:px-6 lg:h-20 lg:px-10">
        <Link to="/" aria-label="REINITIUM, ir al inicio" className="shrink-0">
          <Logo src={settings?.logo_url} />
        </Link>

        <nav aria-label="Principal" className="hidden lg:block">
          <ul className="flex items-center gap-7 text-[0.92rem] font-medium text-ice/80">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <a href={item.href} className="relative py-2 transition-colors hover:text-ice after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-energy after:transition-transform hover:after:scale-x-100">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <ButtonLink to="/reservar" size="sm" className="hidden min-[420px]:inline-flex">
            Reservá tu turno
          </ButtonLink>
          <button
            ref={toggleRef}
            type="button"
            className="grid size-11 place-items-center text-ice lg:hidden"
            aria-expanded={open}
            aria-controls="menu-movil"
            aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-6" aria-hidden /> : <Menu className="size-6" aria-hidden />}
          </button>
        </div>
      </div>

      <div
        id="menu-movil"
        ref={menuRef}
        hidden={!open}
        className="h-[calc(100dvh-4rem)] overflow-y-auto border-t border-white/10 bg-carbon px-4 pb-10 pt-6 sm:px-6 lg:hidden"
      >
        <nav aria-label="Menú móvil">
          <ul className="flex flex-col">
            {NAV_ITEMS.map((item, i) => (
              <li key={item.href} className="border-b border-white/10">
                <a
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="flex items-baseline gap-4 py-4 font-display text-3xl font-bold uppercase tracking-wide text-ice hover:text-energy"
                >
                  <span className="font-sans text-xs font-semibold text-energy">0{i + 1}</span>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <ButtonLink to="/reservar" size="lg" className="mt-8 w-full" onClick={() => setOpen(false)}>
          Reservá tu turno
        </ButtonLink>
      </div>
    </header>
  )
}
