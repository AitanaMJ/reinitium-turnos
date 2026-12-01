import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NewAppointmentDialog } from './NewAppointmentDialog'
import { todayKey } from '@/shared/lib/format'

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/shared/api/http', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/shared/api/http')>()
  return { ...original, http: { get, post, put: vi.fn(), delete: vi.fn() } }
})

const SERVICES = [{ id: 1, name: 'Masajes', active: true, duration_minutes: 60, price: '15000.00' }]
const SLOTS = [
  { starts_at: '2030-03-05T10:00:00-03:00', ends_at: '2030-03-05T11:00:00-03:00', label: '10:00' },
  { starts_at: '2030-03-05T11:15:00-03:00', ends_at: '2030-03-05T12:15:00-03:00', label: '11:15' },
]
// Horarios ya transcurridos (sólo se piden con include_past).
const PAST_SLOTS = [
  { starts_at: '2020-01-10T09:00:00-03:00', ends_at: '2020-01-10T10:00:00-03:00', label: '09:00' },
  { starts_at: '2020-01-10T10:00:00-03:00', ends_at: '2020-01-10T11:00:00-03:00', label: '10:00' },
]
const CUSTOMERS = [{ id: 7, first_name: 'Prueba', last_name: 'Pérez', phone: '+5493815224292' }]

const customerCalls = () => get.mock.calls.filter(([path]) => path === '/api/admin/customers')

function setup() {
  get.mockImplementation(async (path: string, params?: Record<string, unknown>) => {
    if (path === '/api/admin/services') return SERVICES
    if (path === '/api/admin/availability/slots') return params?.include_past ? PAST_SLOTS : SLOTS
    if (path === '/api/admin/customers') return { items: CUSTOMERS, total: 1, page: 1, page_size: 6 }
    if (path === '/api/admin/availability/check') return { available: true, reason: null, message: 'Horario disponible.' }
    throw new Error(`GET inesperado ${path}`)
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <NewAppointmentDialog open onClose={onClose} initialDate="2030-03-05" />
    </QueryClientProvider>,
  )
  return { onClose }
}

beforeEach(() => {
  get.mockReset()
  post.mockReset()
})

describe('Nuevo turno: búsqueda de clientes', () => {
  it('no recarga el formulario al escribir: conserva foco, nodo y datos, y busca una sola vez (debounce)', async () => {
    setup()
    const dialog = await screen.findByRole('dialog')
    const search = within(dialog).getByLabelText('Buscar cliente')
    const notes = within(dialog).getByLabelText('Observaciones internas')
    await userEvent.type(notes, 'Trae toalla')

    await userEvent.click(search)
    await userEvent.type(search, 'Prueba')
    // Mismo nodo, mismo foco, cursor al final y texto intacto mientras se escribe.
    expect(within(dialog).getByLabelText('Buscar cliente')).toBe(search)
    expect(search).toHaveFocus()
    expect(search).toHaveValue('Prueba')
    expect((search as HTMLInputElement).selectionStart).toBe(6)
    // Antes de 350 ms no se consultó; el indicador es local al área de resultados.
    expect(customerCalls()).toHaveLength(0)

    await waitFor(() => expect(customerCalls()).toHaveLength(1), { timeout: 1500 })
    expect(customerCalls()[0]![1]).toMatchObject({ q: 'Prueba' })
    expect(await within(dialog).findByRole('button', { name: /Prueba Pérez/ })).toBeInTheDocument()
    expect(notes).toHaveValue('Trae toalla')
    expect(search).toHaveFocus()
  })

  it('no busca con menos de 2 caracteres ni al cargar un cliente nuevo', async () => {
    setup()
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Buscar cliente'), 'P')
    await act(() => new Promise((r) => setTimeout(r, 450)))
    expect(customerCalls()).toHaveLength(0)
    expect(within(dialog).getByText(/al menos 2 letras/)).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('radio', { name: 'Cliente nuevo' }))
    const name = within(dialog).getByLabelText(/^Nombre/)
    await userEvent.type(name, 'Mariana')
    await userEvent.type(within(dialog).getByLabelText(/^Apellido/), 'Gómez')
    await act(() => new Promise((r) => setTimeout(r, 450)))
    expect(customerCalls()).toHaveLength(0)
    // Cambiar de modo y volver no borra lo cargado.
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Cliente existente' }))
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Cliente nuevo' }))
    expect(within(dialog).getByLabelText(/^Nombre/)).toHaveValue('Mariana')
  })
})

describe('Nuevo turno: envío', () => {
  async function chooseServiceAndSlot(dialog: HTMLElement) {
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Servicio/ }))
    await userEvent.click(await screen.findByRole('option', { name: /Masajes/ }))
    await userEvent.click(await within(dialog).findByRole('button', { name: '10:00' }))
  }

  it('respeta el estado inicial y envía sólo los datos del cliente seleccionado', async () => {
    let resolvePost: (v: unknown) => void = () => {}
    post.mockImplementation(() => new Promise((r) => (resolvePost = r)))
    const { onClose } = setup()
    const dialog = await screen.findByRole('dialog')
    await chooseServiceAndSlot(dialog)

    // Carga datos de cliente nuevo, pero termina eligiendo un cliente existente.
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Cliente nuevo' }))
    await userEvent.type(within(dialog).getByLabelText(/^Nombre/), 'No')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Cliente existente' }))
    await userEvent.type(within(dialog).getByLabelText('Buscar cliente'), 'Prueba')
    await userEvent.click(await within(dialog).findByRole('button', { name: /Prueba Pérez/ }, { timeout: 1500 }))

    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Estado inicial' }))
    await userEvent.click(screen.getByRole('option', { name: /Pendiente/ }))

    const submit = screen.getByRole('button', { name: 'Crear turno' })
    await userEvent.click(submit)
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(post.mock.calls[0]![0]).toBe('/api/admin/appointments')
    expect(post.mock.calls[0]![1]).toEqual({
      service_id: 1,
      starts_at: '2030-03-05T10:00:00-03:00',
      customer_id: 7,
      customer: null,
      internal_notes: null,
      status: 'pending',
      allow_outside_hours: false,
      payment: null,
    })
    // Deshabilitado durante el envío: un segundo clic no duplica la solicitud.
    const busy = screen.getByRole('button', { name: /Guardando/ })
    expect(busy).toBeDisabled()
    await userEvent.click(busy)
    expect(post).toHaveBeenCalledTimes(1)
    await act(async () => resolvePost({ id: 99, code: 'RN-AAAAAA', manage_url: 'x' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('registra una sesión ya realizada como completada, con horarios pasados y su cobro', async () => {
    post.mockResolvedValue({ id: 5, code: 'RN-BBBBBB', manage_url: 'x' })
    setup()
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Sesión ya realizada' }))
    // El estado queda fijo en Completado y se propone registrar el cobro.
    expect(within(dialog).queryByRole('combobox', { name: 'Estado inicial' })).not.toBeInTheDocument()
    expect(within(dialog).getByText('Completado')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Registrar el cobro de la sesión')).toBeChecked()

    await userEvent.click(within(dialog).getByRole('combobox', { name: /Servicio/ }))
    await userEvent.click(await screen.findByRole('option', { name: /Masajes/ }))
    // El importe se completa con el precio del servicio.
    expect(within(dialog).getByLabelText(/^Importe/)).toHaveValue('15000')
    await userEvent.click(await within(dialog).findByRole('button', { name: '10:00' }))
    const slotCall = get.mock.calls.find(([path, params]) => path === '/api/admin/availability/slots' && params?.include_past)
    expect(slotCall).toBeDefined()

    await userEvent.click(within(dialog).getByRole('radio', { name: 'Cliente nuevo' }))
    await userEvent.type(within(dialog).getByLabelText(/^Nombre/), 'Marta')
    await userEvent.type(within(dialog).getByLabelText(/^Apellido/), 'Quiroga')
    await userEvent.type(within(dialog).getByLabelText(/^Teléfono/), '381 433 2211')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar sesión' }))

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(post.mock.calls[0]![1]).toMatchObject({
      starts_at: `${todayKey()}T10:00:00-03:00`, // la sugerencia completa la hora sobre la fecha elegida
      status: 'completed',
      customer_id: null,
      payment: { amount: '15000', method: 'cash', status: 'paid', reference: null },
    })
  })

  it('permite escribir un minuto exacto (17:05) sin horario excepcional y lo envía sin redondear', async () => {
    post.mockResolvedValue({ id: 8, code: 'RN-CCCCCC', manage_url: 'x' })
    setup()
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Servicio/ }))
    await userEvent.click(await screen.findByRole('option', { name: /Masajes/ }))
    // La grilla es sólo de sugerencias: elegir una completa el campo editable.
    expect(await within(dialog).findByText('Horarios sugeridos')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: '10:00' }))
    const time = within(dialog).getByRole('combobox', { name: /Hora de inicio/ })
    expect(time).toHaveValue('10:00')
    await userEvent.clear(time)
    await userEvent.type(time, '1705')
    expect(time).toHaveFocus()
    expect(time).toHaveValue('17:05')
    // Indicador discreto de disponibilidad (debounce + consulta exacta).
    expect(await within(dialog).findByText('Horario disponible.', {}, { timeout: 2000 })).toBeInTheDocument()
    const checkCall = get.mock.calls.find(([path, params]) => path === '/api/admin/availability/check' && params?.starts_at === '2030-03-05T17:05:00-03:00')
    expect(checkCall).toBeDefined()
    expect(within(dialog).getByRole('checkbox', { name: /Horario excepcional/ })).not.toBeChecked()

    await userEvent.click(within(dialog).getByRole('radio', { name: 'Cliente nuevo' }))
    await userEvent.type(within(dialog).getByLabelText(/^Nombre/), 'Lara')
    await userEvent.type(within(dialog).getByLabelText(/^Apellido/), 'Ibarra')
    await userEvent.type(within(dialog).getByLabelText(/^Teléfono/), '381 600 0001')
    await userEvent.click(screen.getByRole('button', { name: 'Crear turno' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(post.mock.calls[0]![1]).toMatchObject({ starts_at: '2030-03-05T17:05:00-03:00', allow_outside_hours: false })
  })

  it('valida el importe del cobro antes de enviar', async () => {
    setup()
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByLabelText('Registrar un cobro o seña ahora'))
    await userEvent.type(within(dialog).getByLabelText(/^Importe/), 'abc')
    await userEvent.click(screen.getByRole('button', { name: 'Crear turno' }))
    expect(await within(dialog).findByText(/Importe inválido/)).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('muestra validaciones claras sin enviar', async () => {
    setup()
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(screen.getByRole('button', { name: 'Crear turno' }))
    expect(await within(dialog).findByText('Elegí un servicio.')).toBeInTheDocument()
    expect(within(dialog).getByText(/Ingresá la hora de inicio/)).toBeInTheDocument()
    expect(within(dialog).getByText(/seleccioná un cliente/)).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })
})
