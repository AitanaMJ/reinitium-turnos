import { expect, test, type Locator, type Page } from '@playwright/test'

const WIDTHS = [320, 390, 768, 1366, 1440]
const EMAIL = process.env.E2E_ADMIN_EMAIL!
const PASSWORD = process.env.E2E_ADMIN_PASSWORD!

async function login(page: Page) {
  await page.goto('/admin/login')
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
}

/**
 * El panel flotante debe estar completo dentro de la ventana y ser el elemento visible en sus
 * esquinas y centro (es decir, no lo recorta ni lo tapa el modal ni ningún contenedor con scroll).
 */
async function expectFullyVisible(page: Page, panel: Locator) {
  await expect(panel).toBeVisible()
  const box = (await panel.boundingBox())!
  const vp = page.viewportSize()!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 0.5)
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 0.5)
  const onTop = await panel.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const points = [
      [r.left + 4, r.top + 4],
      [r.right - 4, r.top + 4],
      [r.left + 4, r.bottom - 4],
      [r.right - 4, r.bottom - 4],
      [r.left + r.width / 2, r.top + r.height / 2],
    ]
    return points.every(([x, y]) => {
      const hit = document.elementFromPoint(x!, y!)
      return hit !== null && el.contains(hit)
    })
  })
  expect(onTop).toBe(true)
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

test.describe('responsive y selectores dentro de modales', () => {
  test.skip(({ isMobile }) => isMobile, 'Recorre todos los anchos desde el proyecto de escritorio')

  for (const width of WIDTHS) {
    test(`panel a ${width}px: calendario, horarios y select sin recortes`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: width < 768 ? 760 : 900 })
      await login(page)
      for (const path of ['/admin', '/admin/agenda', '/admin/turnos', '/admin/clientes', '/admin/cobros', '/admin/servicios', '/admin/disponibilidad', '/reservar']) {
        await page.goto(path)
        await page.waitForLoadState('networkidle')
        await noHorizontalOverflow(page)
      }

      await page.goto('/admin/turnos')
      await page.getByRole('button', { name: 'Nuevo turno' }).click()
      const dialog = page.getByRole('dialog', { name: 'Nuevo turno' })
      await expect(dialog).toBeVisible()

      // Calendario
      await dialog.getByRole('button', { name: 'Abrir calendario: Fecha' }).click()
      const calendar = page.getByRole('dialog', { name: 'Calendario: Fecha' })
      await expectFullyVisible(page, calendar)
      await page.screenshot({ path: info.outputPath(`calendario-${width}.png`) })
      // Escape cierra sólo el calendario, no el modal.
      await page.keyboard.press('Escape')
      await expect(calendar).toBeHidden()
      await expect(dialog).toBeVisible()

      // Select personalizado
      await dialog.getByRole('combobox', { name: /Servicio/ }).click()
      await expect(page.getByRole('listbox', { name: /Servicio/ })).toBeVisible()
      await expectFullyVisible(page, page.locator('[data-floating-open]'))
      await page.getByRole('option', { name: /Masajes/ }).click()

      // Hora de inicio siempre editable (TimePicker de 24 h), sin activar el horario excepcional.
      await expect(dialog.getByRole('checkbox', { name: /Horario excepcional/ })).not.toBeChecked()
      const time = dialog.getByRole('combobox', { name: /Hora de inicio/ })
      await time.scrollIntoViewIfNeeded()
      await time.click()
      await time.press('ArrowDown')
      const times = page.getByRole('listbox', { name: /Horarios: Hora de inicio/ })
      await expect(times).toBeVisible()
      // Se mide el panel flotante (la lista larga se desplaza dentro de él).
      await expectFullyVisible(page, page.locator('[data-floating-open]'))
      await expect(times.getByRole('option').first()).toHaveText(/^\d{2}:\d{2}$/)
      await expect(times).not.toContainText(/AM|PM/i)
      await page.screenshot({ path: info.outputPath(`horarios-${width}.png`) })
      await page.keyboard.press('Escape')
      await expect(times).toBeHidden()
      await expect(dialog).toBeVisible()

      // Encabezado y acciones del modal siempre accesibles.
      await expect(page.getByRole('button', { name: 'Crear turno' })).toBeInViewport()
      await expect(dialog.getByRole('heading', { name: 'Nuevo turno' })).toBeInViewport()
    })
  }

  test('teclado: el calendario se abre con flecha abajo y se navega por días', async ({ page }) => {
    await login(page)
    await page.goto('/admin/turnos')
    const from = page.getByRole('textbox', { name: /^Desde/ })
    await from.focus()
    await from.press('ArrowDown')
    const calendar = page.getByRole('dialog', { name: 'Calendario: Desde' })
    await expect(calendar).toBeVisible()
    const focused = page.locator(':focus')
    const before = await focused.getAttribute('aria-label')
    await page.keyboard.press('ArrowRight')
    expect(await page.locator(':focus').getAttribute('aria-label')).not.toBe(before)
    await page.keyboard.press('Enter')
    await expect(calendar).toBeHidden()
    await expect(from).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/)
    await expect(page).toHaveURL(/date_from=\d{4}-\d{2}-\d{2}/)
  })
})

test.describe('servicios de la página pública', () => {
  for (const width of [1440, 768, 390]) {
    test(`a ${width}px: sin imagen flotante ni placeholders, descripciones legibles`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Se recorren los anchos desde un solo proyecto')
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      const section = page.locator('#servicios')
      await section.scrollIntoViewIfNeeded()
      const rows = section.locator('[data-service-row]')
      await expect(rows.first()).toBeVisible()
      const count = await rows.count()

      for (let i = 0; i < count; i++) {
        const row = rows.nth(i)
        await row.scrollIntoViewIfNeeded()
        await expect(row).toHaveCSS('opacity', '1')
        if (width >= 1024) await row.hover()
        // Ningún elemento del sitio público tapa la descripción (ni imágenes ni placeholders).
        const description = row.locator('article > p')
        await expect(description).toBeVisible()
        const covered = await description.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const points = [
            [r.left + 2, r.top + 2],
            [r.right - 2, r.top + 2],
            [r.left + r.width / 2, r.top + r.height / 2],
            [r.left + 2, r.bottom - 2],
            [r.right - 2, r.bottom - 2],
          ]
          return points.some(([x, y]) => {
            const hit = document.elementFromPoint(x!, y!)
            return hit !== null && !el.contains(hit) && !hit.contains(el)
          })
        })
        expect(covered).toBe(false)
        // Texto completo, sin recortes por overflow.
        expect(await description.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      }

      await expect(section.getByText(/Foto pendiente|cargala desde el panel/i)).toHaveCount(0)
      await expect(section.locator('img, [role="img"]')).toHaveCount(0)
      await expect(section.getByRole('link', { name: /^Reservar / }).first()).toBeVisible()
      await noHorizontalOverflow(page)
    })
  }
})
