import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import {
  CalendarDays,
  ClipboardList,
  Clock3,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { Logo } from '@/shared/ui/Logo'
import { cn } from '@/shared/lib/cn'
import { useLogout, useSession } from '@/features/authentication/api'

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/admin/turnos', label: 'Turnos', icon: ClipboardList },
  { to: '/admin/clientes', label: 'Clientes', icon: Users },
  { to: '/admin/cobros', label: 'Cobros', icon: Wallet },
  { to: '/admin/servicios', label: 'Servicios', icon: Sparkles, adminOnly: true },
  { to: '/admin/disponibilidad', label: 'Horarios de atención', icon: Clock3 },
  { to: '/admin/configuracion', label: 'Configuración', icon: Settings },
]

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { data: user } = useSession()
  const logout = useLogout()
  return (
    <div className="flex h-full flex-col bg-carbon text-ice">
      <div className="flex h-16 items-center px-5">
        <Logo className="h-7" />
      </div>
      <nav aria-label="Panel" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {NAV.filter((n) => !n.adminOnly || user?.role === 'admin').map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-sm px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive ? 'bg-energy text-carbon' : 'text-ice/75 hover:bg-white/5 hover:text-ice',
                  )
                }
              >
                <Icon className="size-[1.1rem]" aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="border-t border-white/10 p-4">
        <a href="/" target="_blank" rel="noopener" className="mb-3 flex items-center gap-2 text-xs text-muted hover:text-ice">
          <ExternalLink className="size-3.5" aria-hidden /> Ver sitio público
        </a>
        <p className="truncate text-sm font-semibold">{user?.full_name}</p>
        <p className="truncate text-xs text-muted">{user?.role === 'admin' ? 'Administrador' : 'Staff'}</p>
        <button
          type="button"
          onClick={() => logout.mutate()}
          className="mt-3 flex items-center gap-2 text-sm text-ice/70 hover:text-energy"
        >
          <LogOut className="size-4" aria-hidden /> Cerrar sesión
        </button>
      </div>
    </div>
  )
}

export function AdminLayout() {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  useEffect(() => setOpen(false), [location.pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="min-h-dvh bg-[#f4f4f1] text-carbon">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <Sidebar />
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú del panel">
          <button type="button" className="absolute inset-0 bg-carbon/60" aria-label="Cerrar menú" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-neutral-200 bg-white/95 px-4 backdrop-blur lg:hidden">
          <button type="button" onClick={() => setOpen(true)} className="grid size-10 place-items-center" aria-label="Abrir menú del panel" aria-expanded={open}>
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
          <Logo tone="dark" className="h-6 text-xl" />
        </header>
        <main id="contenido" className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="font-display text-3xl font-extrabold uppercase tracking-wide sm:text-4xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Panel({ title, children, className, actions }: { title?: string; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={cn('rounded-sm border border-neutral-200 bg-white p-4 sm:p-5', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="font-display text-xl font-bold uppercase tracking-wide">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}
