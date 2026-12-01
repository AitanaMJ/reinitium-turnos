/** Formateo de fechas, horas y montos en la zona horaria y moneda del negocio. */

export const BUSINESS_TZ = 'America/Argentina/Tucuman'
const LOCALE = 'es-AR'

const cache = new Map<string, Intl.DateTimeFormat>()
function fmt(options: Intl.DateTimeFormatOptions, tz = BUSINESS_TZ): Intl.DateTimeFormat {
  const key = tz + JSON.stringify(options)
  let f = cache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE, { timeZone: tz, ...options })
    cache.set(key, f)
  }
  return f
}

export const formatTime = (iso: string) => fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))

export const formatDate = (iso: string) =>
  fmt({ day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))

export const formatLongDate = (iso: string) => {
  const text = fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const formatDateTime = (iso: string) => `${formatDate(iso)} ${formatTime(iso)}`

/** Clave YYYY-MM-DD de un instante en la zona del negocio. */
export function dateKey(iso: string | Date): string {
  const parts = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(
    typeof iso === 'string' ? new Date(iso) : iso,
  )
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export const todayKey = () => dateKey(new Date())

/** Suma días a una clave YYYY-MM-DD (aritmética de calendario, sin zona). */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

export function weekdayOf(key: string): number {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7 // 0 = lunes
}

export function keyLabel(key: string, options: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return fmt(options, 'UTC').format(new Date(Date.UTC(y, m - 1, d, 12)))
}

/** Convierte fecha local del negocio + HH:MM a ISO con offset (Tucumán no usa horario de verano: -03:00). */
export function localToIso(key: string, hhmm: string): string {
  return `${key}T${hhmm}:00-03:00`
}

const money = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 })

export function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? money.format(n) : '—'
}

export function formatDuration(minutes: number | null | undefined): string {
  if (!minutes) return '—'
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

export const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const

export function formatPhone(e164: string): string {
  const m = /^\+549(\d{3})(\d{3})(\d{4})$/.exec(e164)
  return m ? `+54 9 ${m[1]} ${m[2]}-${m[3]}` : e164
}
