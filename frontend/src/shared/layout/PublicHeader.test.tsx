import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PublicHeader } from './PublicHeader'

function setup() {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PublicHeader />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('menú hamburguesa', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('abre, enfoca el primer enlace, cierra con Escape y devuelve el foco', async () => {
    setup()
    const toggle = screen.getByRole('button', { name: 'Abrir menú' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Cerrar menú' })).toHaveAttribute('aria-expanded', 'true')
    const nav = screen.getByRole('navigation', { name: 'Menú móvil' })
    expect(nav.querySelector('a')).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('navigation', { name: 'Menú móvil' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Abrir menú' })).toHaveFocus()
  })

  it('incluye todos los enlaces de navegación y la reserva', () => {
    setup()
    for (const name of ['Inicio', 'Servicios', 'Nosotros', 'Preguntas frecuentes', 'Contacto']) {
      expect(screen.getAllByRole('link', { name, hidden: true }).length).toBeGreaterThan(0)
    }
    expect(screen.getAllByRole('link', { name: 'Reservá tu turno', hidden: true }).length).toBeGreaterThan(0)
  })
})
