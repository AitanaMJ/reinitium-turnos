import { expect, test } from '@playwright/test'

/** Flujos públicos contra el backend real (base aislada `reinitium_e2e` con `seed-dev`, ver playwright.config.ts). */

test('la home carga sin desborde horizontal y sin errores de consola', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Recuperá')
  await expect(page.getByRole('heading', { name: /Tratamientos/i })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

test('menú móvil: abre, navega y cierra con Escape', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Sólo en viewport móvil')
  await page.goto('/')
  const toggle = page.getByRole('button', { name: 'Abrir menú' })
  await toggle.click()
  await expect(page.getByRole('button', { name: 'Cerrar menú' })).toHaveAttribute('aria-expanded', 'true')
  const mobileNav = page.getByRole('navigation', { name: 'Menú móvil' })
  await expect(mobileNav).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(mobileNav).toBeHidden()
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await mobileNav.getByRole('link', { name: /Preguntas frecuentes/ }).click()
  await expect(mobileNav).toBeHidden()
  await expect(page).toHaveURL(/#preguntas/)
})

test('flujo completo de reserva y gestión con enlace', async ({ page }) => {
  const suffix = String(Date.now()).slice(-7)
  await page.goto('/reservar')
  await page.getByRole('button', { name: /Masajes/ }).first().click()
  await page.getByRole('button', { name: 'Continuar' }).click()

  // Primer día disponible (navega meses si hace falta) y primer horario.
  // El calendario avanza solo al siguiente mes si el actual no tiene disponibilidad.
  const day = page.locator('[data-day]:not([disabled])').first()
  await day.waitFor({ timeout: 15_000 })
  await day.click()
  await page.locator('fieldset button[aria-pressed]').first().click()
  await page.getByRole('button', { name: 'Continuar' }).click()

  // Validación del formulario
  await page.getByRole('button', { name: 'Revisar reserva' }).click()
  await expect(page.getByText('Ingresá tu nombre.')).toBeVisible()

  await page.getByLabel('Nombre').fill('Prueba')
  await page.getByLabel('Apellido').fill('Automatizada')
  await page.getByLabel('Teléfono o WhatsApp').fill(`381 4${suffix.slice(0, 2)} ${suffix.slice(2, 6)}`)
  await page.getByLabel(/Leí y acepto/).check()
  await page.getByRole('button', { name: 'Revisar reserva' }).click()
  await expect(page.getByRole('heading', { name: /Revisá y confirmá/ })).toBeVisible()
  await page.getByRole('button', { name: /Enviar solicitud|Confirmar turno/ }).click()

  await expect(page.getByText('Código de reserva')).toBeVisible()
  const code = (await page.locator('text=/^RN-[A-Z0-9]{6}$/').first().textContent())?.trim()
  expect(code).toMatch(/^RN-/)
  await expect(page.getByRole('link', { name: /Agregar al calendario/ })).toBeVisible()
  const wa = await page.getByRole('link', { name: /Avisar por WhatsApp/ }).getAttribute('href')
  expect(wa).toContain('wa.me/5493815224292?text=')
  expect(decodeURIComponent(wa ?? '')).toContain(code ?? '')

  // Enlace de gestión
  const manageHref = await page.locator('a[href*="/turno/"]').first().getAttribute('href')
  await page.goto(new URL(manageHref!).pathname)
  await expect(page.getByText(code!)).toBeVisible()
  const cancel = page.getByRole('button', { name: 'Cancelar turno' })
  if (await cancel.isVisible()) {
    await cancel.click()
    await page.getByRole('button', { name: 'Sí, cancelar' }).click()
    await expect(page.getByText('Tu turno fue cancelado.')).toBeVisible()
  }
})

test('404 personalizada', async ({ page }) => {
  await page.goto('/esta-ruta-no-existe')
  await expect(page.getByRole('heading', { name: /descanso/i })).toBeVisible()
})
