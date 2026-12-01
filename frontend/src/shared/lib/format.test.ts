import { addDays, dateKey, formatDuration, formatMoney, formatPhone, formatTime, localToIso, weekdayOf } from './format'

describe('format', () => {
  it('formatea horas en la zona de Tucumán', () => {
    expect(formatTime('2030-03-04T13:00:00Z')).toBe('10:00')
    expect(dateKey('2030-03-05T02:30:00Z')).toBe('2030-03-04') // 23:30 del día anterior en Tucumán
  })
  it('aritmética de fechas de calendario', () => {
    expect(addDays('2030-02-28', 1)).toBe('2030-03-01')
    expect(weekdayOf('2030-03-04')).toBe(0) // lunes
    expect(localToIso('2030-03-04', '09:30')).toBe('2030-03-04T09:30:00-03:00')
  })
  it('moneda, duración y teléfono', () => {
    expect(formatMoney('15000.50')).toMatch(/15\.000,5/)
    expect(formatMoney(null)).toBe('—')
    expect(formatDuration(90)).toBe('1 h 30 min')
    expect(formatDuration(45)).toBe('45 min')
    expect(formatPhone('+5493815224292')).toBe('+54 9 381 522-4292')
  })
})
