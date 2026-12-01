import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

/**
 * Las pruebas E2E NO usan la base ni los servidores de desarrollo.
 *
 * Playwright levanta su propio backend (puerto 8011) y su propio Vite (5181) contra la base
 * exclusiva `reinitium_e2e`, que se recrea vacía en cada corrida (`app.cli reset-e2e-db`). El CLI
 * rechaza cualquier base cuyo nombre no termine en `_test` o `_e2e`, y el backend corre con
 * APP_ENV=test, que aplica el mismo control al iniciar. Así los datos de prueba nunca llegan a
 * la base de desarrollo (5180/8010) ni a producción.
 *
 * El administrador de pruebas se crea en cada corrida con una contraseña aleatoria que vive sólo
 * en memoria (los workers heredan estas variables del proceso principal).
 */
/** Misma conexión que backend/.env (no versionado), apuntando a la base descartable `reinitium_e2e`. */
function defaultE2eDatabaseUrl(): string {
  const envFile = fileURLToPath(new URL('../backend/.env', import.meta.url))
  const lines = existsSync(envFile) ? readFileSync(envFile, 'utf8').split(/\r?\n/) : []
  const line = lines.find((l) => l.startsWith('DATABASE_URL='))
  if (!line) throw new Error('Definí E2E_DATABASE_URL o DATABASE_URL en backend/.env para las pruebas E2E.')
  return line.slice('DATABASE_URL='.length).trim().replace(/\/[^/?]+(\?.*)?$/, '/reinitium_e2e$1')
}
const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? defaultE2eDatabaseUrl()
const API_PORT = Number(process.env.E2E_API_PORT ?? 8011)
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5181)
const WEB_URL = `http://localhost:${WEB_PORT}`

process.env.E2E_ADMIN_EMAIL ??= 'admin@e2e.reinitium.test'
process.env.E2E_ADMIN_PASSWORD ??= `E2e-${randomBytes(12).toString('base64url')}!9`

const python = process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python'

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: './test-results',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Tucuman',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: [
    {
      name: 'api-e2e',
      cwd: '../backend',
      command: `${python} -m app.cli reset-e2e-db && ${python} -m uvicorn app.main:app_factory --factory --host 127.0.0.1 --port ${API_PORT}`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        APP_ENV: 'test',
        DATABASE_URL: E2E_DATABASE_URL,
        PUBLIC_BASE_URL: WEB_URL,
        CORS_ORIGINS: WEB_URL,
        RATE_LIMIT_ENABLED: 'false',
        ADMIN_EMAIL: process.env.E2E_ADMIN_EMAIL,
        ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD,
        ADMIN_NAME: 'Admin pruebas',
      },
    },
    {
      name: 'web-e2e',
      command: `npx vite --host localhost --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_PORT: String(WEB_PORT), VITE_BACKEND_URL: `http://127.0.0.1:${API_PORT}` },
    },
  ],
})
