/**
 * Utilidades puras de fecha y hora para los selectores del panel y del sitio.
 *
 * Formato interno (API): fechas `YYYY-MM-DD` y horas `HH:mm` (24 h) en la zona del negocio.
 * Formato visible: `DD/MM/AAAA` y `HH:mm`.
 */

const pad = (n: number) => String(n).padStart(2, '0')

export function isValidDateKey(key: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && y >= 1900 && y <= 2200
}

/** `2026-11-30` → `30/11/2026`. Devuelve '' si la clave no es válida. */
export function formatDisplayDate(key: string | null | undefined): string {
  if (!key || !isValidDateKey(key)) return ''
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y}`
}

/**
 * Interpreta lo que escribe la persona: `30/11/2026`, `30-11-2026`, `30.11.2026`, `30112026`, `3/1/2026`.
 * Devuelve la clave `YYYY-MM-DD` o null si la fecha no existe (p. ej. 31/02).
 */
export function parseDisplayDate(text: string): string | null {
  const t = text.trim()
  let d: number, m: number, y: number
  const sep = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t)
  const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(t)
  if (sep) [d, m, y] = [Number(sep[1]), Number(sep[2]), Number(sep[3])]
  else if (compact) [d, m, y] = [Number(compact[1]), Number(compact[2]), Number(compact[3])]
  else return null
  const key = `${y}-${pad(m)}-${pad(d)}`
  return isValidDateKey(key) ? key : null
}

/** Máscara mientras se escribe: sólo dígitos y barras automáticas (`3011` → `30/11`). */
export function maskDateInput(raw: string): string {
  const cleaned = raw.replace(/[.-]/g, '/').replace(/[^\d/]/g, '')
  if (cleaned.includes('/')) {
    // Respeta las barras escritas a mano (3/1/2027) y completa las que faltan (15/042030 → 15/04/2030).
    const parts: string[] = []
    for (const segment of cleaned.split('/')) {
      let s = segment
      while (parts.length < 2 && s.length > 2) {
        parts.push(s.slice(0, 2))
        s = s.slice(2)
      }
      if (parts.length < 3) parts.push(s)
      else parts[2] += s
    }
    if (parts[2] !== undefined) parts[2] = parts[2].slice(0, 4)
    return parts.slice(0, 3).join('/')
  }
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

/** Clave → Date local a mediodía (evita corrimientos de día por zona horaria del navegador). */
export function keyToLocalDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d, 12)
}

export function localDateToKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// ------------------------------------------------------------------- horas
export function isValidTime(value: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(value)
  return Boolean(m) && Number(m![1]) <= 23 && Number(m![2]) <= 59
}

/**
 * Interpreta horas escritas a mano en formato 24 h: `9` → 09:00, `930` → 09:30, `21.30` → 21:30,
 * `9:5` → 09:05, `21h` → 21:00. Devuelve null si no es una hora válida (p. ej. 25:00 o 12:75).
 */
export function parseTime(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/\s*(hs?|horas?)$/, '')
  if (!t) return null
  let h: number, min: number
  const sep = /^(\d{1,2})[:.,h](\d{1,2})$/.exec(t)
  const digits = /^\d{1,4}$/.test(t) ? t : null
  if (sep) [h, min] = [Number(sep[1]), Number(sep[2])]
  else if (digits) {
    if (digits.length <= 2) [h, min] = [Number(digits), 0]
    else if (digits.length === 3) [h, min] = [Number(digits.slice(0, 1)), Number(digits.slice(1))]
    else [h, min] = [Number(digits.slice(0, 2)), Number(digits.slice(2))]
  } else return null
  if (h > 23 || min > 59) return null
  return `${pad(h)}:${pad(min)}`
}

/** Máscara mientras se escribe la hora: `0930` → `09:30`. */
export function maskTimeInput(raw: string): string {
  if (/[:.,h]/i.test(raw)) return raw.replace(/[^\d:.,h]/gi, '').replace(/[.,h]/gi, ':').slice(0, 5)
  const digits = raw.replace(/\D/g, '').slice(0, 4)
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`
}

export const timeToMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number]
  return h * 60 + m
}

export const minutesToTime = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`

/** Horarios sugeridos entre `min` y `max` (inclusive) cada `step` minutos. */
export function timeOptions(step = 30, min = '00:00', max = '23:59'): string[] {
  const out: string[] = []
  const safeStep = Math.max(1, Math.min(step, 720))
  for (let t = timeToMinutes(min); t <= timeToMinutes(max); t += safeStep) out.push(minutesToTime(t))
  return out
}

/** Índice de la opción más cercana (para enfocar la lista al abrir). */
export function closestOptionIndex(options: string[], value: string): number {
  if (!options.length) return -1
  if (!isValidTime(value)) return 0
  const target = timeToMinutes(value)
  let best = 0
  options.forEach((o, i) => {
    if (Math.abs(timeToMinutes(o) - target) < Math.abs(timeToMinutes(options[best]!) - target)) best = i
  })
  return best
}
