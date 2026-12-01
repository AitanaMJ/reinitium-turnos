import { ApiError, buildUrl, http } from './http'

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

describe('http', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('omite parámetros vacíos al construir URLs', () => {
    expect(buildUrl('/api/x', { a: 1, b: '', c: undefined, d: 'ñ' })).toBe('/api/x?a=1&d=%C3%B1')
  })

  it('envía el token CSRF desde la cookie en escrituras', async () => {
    document.cookie = 'rn_csrf=abc123'
    const fetchMock = vi.fn(() => json({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    await http.post('/api/admin/x', { a: 1 })
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect((init.headers as Record<string, string>)['X-CSRF-Token']).toBe('abc123')
    expect(init.credentials).toBe('include')
  })

  it('convierte errores del backend en ApiError con mensaje legible', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ error: { code: 'slot_unavailable', message: 'Ese horario ya no está disponible.' } }, 409)))
    await expect(http.get('/api/x')).rejects.toMatchObject({ status: 409, code: 'slot_unavailable', message: 'Ese horario ya no está disponible.' })
  })

  it('informa errores de red', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    await expect(http.get('/api/x')).rejects.toBeInstanceOf(ApiError)
  })
})
