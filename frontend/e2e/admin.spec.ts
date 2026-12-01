import { expect, test, type Locator, type Page } from '@playwright/test'

const EMAIL = process.env.E2E_ADMIN_EMAIL!
const PASSWORD = process.env.E2E_ADMIN_PASSWORD!
const TZ = 'America/Argentina/Tucuman'

const keyIn = (days: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + days * 86_400_000))
const display = (key: string) => key.split('-').reverse().join('/')

async function login(page: Page) {
  await page.goto('/admin/login')
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
}

async function chooseOption(scope: Locator | Page, page: Page, label: string | RegExp, option: string | RegExp) {
  await scope.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option }).click()
}

/** Crea turnos por la API real (misma sesión y CSRF que el navegador) en días sucesivos. */
async function createViaApi(page: Page, count: number, offsetDays: number) {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'rn_csrf')!.value
  const services = await (await page.request.get('/api/admin/services')).json()
  const masaje = services.find((s: { slug: string }) => s.slug === 'masajes')
  for (let i = 0; i < count; i++) {
    const res = await page.request.post('/api/admin/appointments', {
      headers: { 'X-CSRF-Token': csrf },
      data: {
        service_id: masaje.id,
        starts_at: `${keyIn(offsetDays + i)}T08:00:00-03:00`,
        customer: { first_name: 'Prueba', last_name: 'Automatizada', phone: `381 7${String(10 + i)} ${String(1000 + offsetDays)}` },
        status: 'confirmed',
        allow_outside_hours: true,
      },
    })
    expect(res.status(), await res.text()).toBe(201)
  }
}

test.describe('panel administrativo', () => {
  test('rutas protegidas redirigen al login y credenciales inválidas muestran error', async ({ page }) => {
    await page.goto('/admin/turnos')
    await expect(page).toHaveURL(/\/admin\/login/)
    await page.getByLabel('Email').fill(EMAIL)
    await page.getByLabel('Contraseña').fill('clave-incorrecta')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page.getByRole('alert')).toContainText('incorrectos')
  })

  test('turno manual con selectores propios, estado inicial, búsqueda sin recarga, cobro y agenda', async ({ page, isMobile }) => {
    await login(page)
    const nav = async (name: string) => {
      if (isMobile) await page.getByRole('button', { name: 'Abrir menú del panel' }).click()
      await page.getByRole('link', { name, exact: true }).click()
    }
    // Panel simplificado: sin selector de profesional/recurso ni controles nativos de fecha/hora.
    await nav('Agenda')
    await expect(page.getByRole('combobox', { name: /Profesional/ })).toHaveCount(0)
    await expect(page.locator('input[type="date"], input[type="time"]')).toHaveCount(0)

    await nav('Turnos')
    await page.getByRole('button', { name: 'Nuevo turno' }).click()
    const dialog = page.getByRole('dialog', { name: 'Nuevo turno' })
    await chooseOption(dialog, page, /Servicio/, /Masajes/)

    // Día con horarios libres en los próximos 14 días, escribiendo la fecha a mano (DD/MM/AAAA).
    let found = false
    for (let i = 1; i <= 14 && !found; i++) {
      const date = dialog.getByRole('textbox', { name: /^Fecha/ })
      await date.fill(display(keyIn(i)))
      await date.press('Enter')
      const slot = dialog.locator('fieldset button[aria-pressed]').first()
      try {
        await slot.waitFor({ timeout: 2500 })
        await slot.click()
        found = true
      } catch {
        /* día sin horarios */
      }
    }
    expect(found).toBe(true)

    // Búsqueda de cliente: el modal no se mueve ni pierde el foco mientras se escribe.
    const search = dialog.getByLabel('Buscar cliente')
    await search.click()
    const before = await dialog.boundingBox()
    let requests = 0
    page.on('request', (r) => {
      if (r.url().includes('/api/admin/customers?')) requests++
    })
    await search.pressSequentially('Nadie Todavia', { delay: 60 })
    await expect(search).toBeFocused()
    await expect(dialog.getByText(/Sin resultados/)).toBeVisible()
    expect(requests).toBeLessThanOrEqual(2) // con debounce: no una consulta por tecla
    expect(Math.abs((await dialog.boundingBox())!.y - before!.y)).toBeLessThan(2)

    await dialog.getByRole('radio', { name: 'Cliente nuevo' }).click()
    const suffix = String(Date.now()).slice(-6)
    await dialog.getByLabel(/^Nombre/).fill('Admin')
    await dialog.getByLabel(/^Apellido/).fill('Automatizada')
    await dialog.getByLabel(/^Teléfono/).fill(`381 6${suffix.slice(0, 2)} ${suffix.slice(2, 6)}`)
    await chooseOption(dialog, page, 'Estado inicial', /Pendiente/)
    await page.getByRole('button', { name: 'Crear turno' }).click()

    const detail = page.getByRole('dialog', { name: /Turno RN-/ })
    await expect(detail).toBeVisible()
    await expect(detail.getByText('Pendiente').first()).toBeVisible() // estado inicial respetado
    await expect(detail.getByText('Asignado a')).toHaveCount(0)
    await detail.getByRole('button', { name: 'Confirmar' }).click()
    await expect(detail.getByText('Confirmado').first()).toBeVisible()
    await detail.getByRole('button', { name: 'Registrar cobro' }).click()
    await detail.getByLabel('Importe (ARS)').fill('15000')
    await detail.getByRole('button', { name: 'Guardar cobro' }).click()
    await expect(detail.getByText('Efectivo')).toBeVisible()
    await detail.getByRole('button', { name: 'Cerrar' }).click()

    // El turno recién creado aparece primero (orden por creación) y en "Creados hoy".
    const firstRow = isMobile ? page.locator('main ul.divide-y > li').first() : page.locator('tbody tr').first()
    await expect(firstRow).toContainText('Admin Automatizada')
    await page.getByRole('radio', { name: 'Creados hoy' }).click()
    await expect(page).toHaveURL(/quick=created_today/)
    await expect(firstRow).toContainText('Admin Automatizada')

    await nav('Agenda')
    await page.getByRole('tab', { name: 'Semana' }).click()
    await page.getByRole('tab', { name: 'Mes' }).click()
    await expect(page.getByRole('heading', { name: 'Agenda' })).toBeVisible()

    await nav('Cobros')
    await expect(page.getByText('Cobrado (filtro actual)')).toBeVisible()
  })

  test('sesión ya realizada: fecha pasada, estado completado y cobro en una sola operación', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Se valida una vez en escritorio')
    await login(page)
    await page.goto('/admin/turnos')
    await page.getByRole('button', { name: 'Nuevo turno' }).click()
    const dialog = page.getByRole('dialog', { name: 'Nuevo turno' })
    await dialog.getByRole('radio', { name: 'Sesión ya realizada' }).click()
    await expect(dialog.getByRole('combobox', { name: 'Estado inicial' })).toHaveCount(0)
    await chooseOption(dialog, page, /Servicio/, /Masajes/)
    await expect(dialog.getByLabel(/^Importe/)).toHaveValue(/^\d+$/)

    // Un día pasado con horarios ya transcurridos (el calendario permite fechas anteriores a hoy).
    let found = false
    for (let i = 1; i <= 14 && !found; i++) {
      const date = dialog.getByRole('textbox', { name: /^Fecha/ })
      await date.fill(display(keyIn(-i)))
      await date.press('Enter')
      const slot = dialog.locator('fieldset button[aria-pressed]').first()
      try {
        await slot.waitFor({ timeout: 2500 })
        await slot.click()
        found = true
      } catch {
        /* día sin horarios */
      }
    }
    expect(found).toBe(true)
    await dialog.getByRole('radio', { name: 'Cliente nuevo' }).click()
    const suffix = String(Date.now()).slice(-6)
    await dialog.getByLabel(/^Nombre/).fill('Sesion')
    await dialog.getByLabel(/^Apellido/).fill('Realizada')
    await dialog.getByLabel(/^Teléfono/).fill(`381 5${suffix.slice(0, 2)} ${suffix.slice(2, 6)}`)
    await page.getByRole('button', { name: 'Registrar sesión' }).click()

    const detail = page.getByRole('dialog', { name: /Turno RN-/ })
    await expect(detail).toBeVisible()
    await expect(detail.getByText('Completado').first()).toBeVisible()
    await expect(detail.getByText('Efectivo')).toBeVisible()
    await expect(detail.getByText(/Sesión realizada/)).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Confirmar' })).toHaveCount(0)
  })

  test('sitio público: no ofrece ni acepta fechas pasadas', async ({ page }) => {
    const services = await (await page.request.get('/api/public/services')).json()
    const masaje = services.find((s: { slug: string }) => s.slug === 'masajes')
    for (let i = 1; i <= 7; i++) {
      const res = await page.request.get('/api/public/availability/slots', { params: { service_id: masaje.id, date: keyIn(-i), include_past: 'true' } })
      expect(await res.json()).toEqual([])
    }
    const res = await page.request.post('/api/public/bookings', {
      data: {
        service_id: masaje.id,
        starts_at: `${keyIn(-1)}T10:00:00-03:00`,
        customer: { first_name: 'Pasado', last_name: 'Rechazado', phone: '381 599 0001' },
        accepted_policies: true,
      },
    })
    expect(res.status()).toBe(409)
    await page.goto('/reservar')
    await page.getByRole('button', { name: /Masajes/ }).first().click()
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByRole('button', { name: 'Mes anterior' })).toBeDisabled()
  })

  test('horario exacto: 17:05 y 17:23 sin excepción, superposición detectada y reprogramación a 18:47', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Se valida una vez en escritorio')
    await login(page)
    // Días hábiles futuros (L–V 16–21 en el seed) que no usan otras pruebas.
    const weekday = (from: number) => {
      for (let i = from; ; i++) {
        const d = new Date(`${keyIn(i)}T12:00:00-03:00`).getUTCDay()
        if (d >= 1 && d <= 5) return { key: keyIn(i), offset: i }
      }
    }
    const day1 = weekday(20)
    const day2 = weekday(day1.offset + 1)

    const newAppointment = async (day: string, hhmm: string) => {
      await page.goto('/admin/turnos')
      await page.getByRole('button', { name: 'Nuevo turno' }).click()
      const dialog = page.getByRole('dialog', { name: 'Nuevo turno' })
      await chooseOption(dialog, page, /Servicio/, /Masajes/)
      const date = dialog.getByRole('textbox', { name: /^Fecha/ })
      await date.fill(display(day))
      await date.press('Enter')
      const time = dialog.getByRole('combobox', { name: /Hora de inicio/ })
      await time.click()
      await time.pressSequentially(hhmm.replace(':', ''), { delay: 40 })
      await expect(time).toBeFocused() // escribir no le quita el foco
      await expect(time).toHaveValue(hhmm) // sin redondeos
      await expect(dialog.getByRole('checkbox', { name: /Horario excepcional/ })).not.toBeChecked()
      return dialog
    }
    const newCustomer = async (dialog: Locator, last: string, phone: string) => {
      await dialog.getByRole('radio', { name: 'Cliente nuevo' }).click()
      await dialog.getByLabel(/^Nombre/).fill('Exacta')
      await dialog.getByLabel(/^Apellido/).fill(last)
      await dialog.getByLabel(/^Teléfono/).fill(phone)
      await page.getByRole('button', { name: 'Crear turno' }).click()
    }
    const status = (scope: Locator, text: string | RegExp) => scope.getByRole('status').filter({ hasText: text })

    // 17:05 dentro del horario de atención: disponible y se guarda tal cual.
    let form = await newAppointment(day1.key, '17:05')
    await expect(status(form, 'Horario disponible.')).toBeVisible()
    await newCustomer(form, 'Minuto', '381 411 1705')
    let detail = page.getByRole('dialog', { name: /Turno RN-/ })
    await expect(detail.getByText(/17:05/).first()).toBeVisible()
    await detail.getByRole('button', { name: 'Cerrar' }).click()

    // 17:23 el mismo día se superpone (17:05 + 60 min + preparación): indicador y rechazo al guardar.
    form = await newAppointment(day1.key, '17:23')
    await expect(status(form, /superpone/)).toBeVisible()
    await newCustomer(form, 'Choque', '381 411 1724')
    await expect(form.getByRole('alert').filter({ hasText: /superpone/ })).toBeVisible()
    await page.getByRole('button', { name: 'Cancelar' }).click()

    // 17:23 otro día: se crea normalmente.
    form = await newAppointment(day2.key, '17:23')
    await expect(status(form, 'Horario disponible.')).toBeVisible()
    await newCustomer(form, 'Segundo', '381 411 1823')
    detail = page.getByRole('dialog', { name: /Turno RN-/ })
    await expect(detail.getByText(/17:23/).first()).toBeVisible()

    // Reprogramación administrativa a un minuto fuera de la grilla.
    await detail.getByRole('button', { name: 'Reprogramar' }).click()
    const newDate = detail.getByRole('textbox', { name: /^Fecha/ })
    await newDate.fill(display(day2.key))
    await newDate.press('Enter')
    const newTime = detail.getByRole('combobox', { name: /Hora de inicio/ })
    await newTime.fill('18:47')
    await newTime.press('Enter')
    await expect(status(detail, 'Horario disponible.')).toBeVisible()
    await detail.getByRole('button', { name: 'Guardar nuevo horario' }).click()
    await expect(detail.getByText(/Reprogramado de .*17:23 a .*18:47/)).toBeVisible()
  })

  test('intervalo de reservas online configurable y TimePicker centrado en el valor', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Se valida una vez en escritorio')
    await login(page)
    await page.goto('/admin/disponibilidad')

    // El TimePicker abre posicionado sobre el horario del campo (no desde 00:00) y sin mover la página.
    const closing = page.getByRole('combobox', { name: /^Cierre/ }).first()
    const current = await closing.inputValue()
    const scrollBefore = await page.evaluate(() => window.scrollY)
    await page.getByRole('button', { name: /Ver horarios sugeridos: Cierre/ }).first().click()
    const panel = page.locator('[data-floating-open]')
    const selected = panel.getByRole('option', { selected: true })
    await expect(selected).toHaveText(current)
    const p = (await panel.boundingBox())!
    const o = (await selected.boundingBox())!
    expect(Math.abs(o.y + o.height / 2 - (p.y + p.height / 2))).toBeLessThan(o.height)
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore)
    await page.keyboard.press('Escape')

    // Configuración de reservas online: persistida y aplicada a la página pública.
    const section = () => page.locator('section', { has: page.getByRole('heading', { name: 'Configuración de reservas online' }) })
    await expect(section().getByText(/Desde el panel administrativo siempre podés asignar cualquier horario exacto/)).toBeVisible()
    await chooseOption(section(), page, /Intervalo entre horarios ofrecidos/, 'Cada 15 minutos')
    await section().getByRole('button', { name: 'Guardar intervalo' }).click()
    await expect(section().getByText(/Intervalo guardado/)).toBeVisible()
    await page.reload()
    await expect(page.getByRole('combobox', { name: /Intervalo entre horarios ofrecidos/ })).toContainText('Cada 15 minutos')

    const services = await (await page.request.get('/api/public/services')).json()
    const masaje = services.find((s: { slug: string }) => s.slug === 'masajes')
    let checked = false
    for (let i = 3; i <= 14 && !checked; i++) {
      const slots: { starts_at: string }[] = await (await page.request.get('/api/public/availability/slots', { params: { service_id: masaje.id, date: keyIn(i) } })).json()
      const times = slots.map((s) => new Date(s.starts_at).getTime())
      const steps = times.slice(1).map((t, j) => (t - times[j]!) / 60000).filter((m) => m < 60)
      if (steps.length > 3) {
        expect(new Set(steps)).toEqual(new Set([15]))
        checked = true
      }
    }
    expect(checked).toBe(true)

    // La reserva pública agrupa los horarios por franja (Mañana / Tarde).
    await page.goto('/reservar')
    await page.getByRole('button', { name: /Masajes/ }).first().click()
    await page.getByRole('button', { name: 'Continuar' }).click()
    await page.getByRole('button', { name: /con horarios disponibles/ }).first().click()
    await expect(page.getByText(/^(Mañana|Tarde)$/).first()).toBeVisible()

    // Se restablece el valor por defecto para el resto de las pruebas.
    await page.goto('/admin/disponibilidad')
    await chooseOption(section(), page, /Intervalo entre horarios ofrecidos/, 'Cada 30 minutos')
    await section().getByRole('button', { name: 'Guardar intervalo' }).click()
    await expect(section().getByText(/Intervalo guardado/)).toBeVisible()
  })

  test('paginación de 10, filtros combinados y limpiar filtros', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Se valida una vez en escritorio')
    await login(page)
    await createViaApi(page, 11, 30)
    await page.goto('/admin/turnos')
    await expect(page.locator('tbody tr')).toHaveCount(10)
    const summary = page.getByText(/^Mostrando/)
    await expect(summary).toHaveText(/Mostrando 1–10 de \d+ turnos/)
    const total = Number((await summary.textContent())!.match(/de (\d+)/)![1])
    expect(total).toBeGreaterThanOrEqual(11)
    await expect(page.getByRole('button', { name: 'Página 1' })).toHaveAttribute('aria-current', 'page')
    await page.getByRole('button', { name: 'Página 2' }).click()
    await expect(summary).toHaveText(new RegExp(`Mostrando 11–${Math.min(20, total)} de ${total}`))
    await expect(page).toHaveURL(/page=2/)

    // Cambiar un filtro u orden vuelve a la página 1 y conserva el resto.
    await chooseOption(page, page, 'Ordenar por', 'Fecha del turno ascendente')
    await expect(page).not.toHaveURL(/page=/)
    await page.getByRole('radio', { name: 'Próximos' }).click()
    await expect(page).toHaveURL(/quick=upcoming/)
    await expect(page).toHaveURL(/sort=starts_asc/)
    await page.getByLabel('Buscar').fill('automatizada')
    await expect(page).toHaveURL(/q=automatizada/, { timeout: 3000 })
    await page.getByRole('button', { name: 'Limpiar filtros' }).first().click()
    await expect(page).toHaveURL(/\/admin\/turnos$/)

    // Clientes: 10 por página y búsqueda sin distinguir mayúsculas.
    await page.goto('/admin/clientes')
    await expect(page.locator('tbody tr')).toHaveCount(10)
    await page.getByLabel('Buscar').fill('AUTOMATIZADA')
    await expect(page).toHaveURL(/q=AUTOMATIZADA/, { timeout: 3000 })
    await expect(page.getByText(/^Mostrando/)).toBeVisible()

    // Feriados y días especiales: 10 por página con el componente compartido.
    const csrf = (await page.context().cookies()).find((c) => c.name === 'rn_csrf')!.value
    for (let i = 0; i < 11; i++) {
      const res = await page.request.post('/api/admin/schedule/exceptions', {
        headers: { 'X-CSRF-Token': csrf },
        data: { day: keyIn(200 + i), closed: true, reason: `Cierre ${i + 1}` },
      })
      expect(res.status(), await res.text()).toBe(201)
    }
    await page.goto('/admin/disponibilidad')
    const exceptions = page.locator('section', { has: page.getByRole('heading', { name: 'Feriados y días especiales' }) })
    await expect(exceptions.getByText(/Mostrando 1–10 de \d+ días especiales/)).toBeVisible()
    await exceptions.getByRole('button', { name: 'Página 2' }).click()
    await expect(exceptions.getByText(/Mostrando 11–/)).toBeVisible()
  })
})
