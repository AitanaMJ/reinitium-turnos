import {
  closestOptionIndex,
  formatDisplayDate,
  isValidTime,
  maskDateInput,
  maskTimeInput,
  parseDisplayDate,
  parseTime,
  timeOptions,
} from './dates'

describe('fechas DD/MM/AAAA', () => {
  it('formatea y vuelve a interpretar sin cambiar el formato interno ISO', () => {
    expect(formatDisplayDate('2026-11-30')).toBe('30/11/2026')
    expect(parseDisplayDate('30/11/2026')).toBe('2026-11-30')
    expect(parseDisplayDate('3/1/2027')).toBe('2027-01-03')
    expect(parseDisplayDate('30-11-2026')).toBe('2026-11-30')
    expect(parseDisplayDate('30112026')).toBe('2026-11-30')
  })

  it('rechaza fechas inválidas o inexistentes', () => {
    for (const bad of ['31/02/2026', '29/02/2027', '00/01/2026', '15/13/2026', '2026-11-30', 'hoy', '', '1/1/26']) {
      expect(parseDisplayDate(bad)).toBeNull()
    }
    expect(parseDisplayDate('29/02/2028')).toBe('2028-02-29') // bisiesto
    expect(formatDisplayDate('2026-02-31')).toBe('')
  })

  it('agrega las barras mientras se escribe', () => {
    expect(maskDateInput('3011')).toBe('30/11')
    expect(maskDateInput('30112026')).toBe('30/11/2026')
    expect(maskDateInput('30a11b2026999')).toBe('30/11/2026')
    expect(maskDateInput('15/042030')).toBe('15/04/2030') // sigue escribiendo tras la barra automática
    expect(maskDateInput('15/04/2')).toBe('15/04/2')
    expect(maskDateInput('3/1/2027')).toBe('3/1/2027')
  })
})

describe('horas en formato 24 h', () => {
  it('acepta escrituras habituales', () => {
    expect(parseTime('9')).toBe('09:00')
    expect(parseTime('930')).toBe('09:30')
    expect(parseTime('0930')).toBe('09:30')
    expect(parseTime('21.30')).toBe('21:30')
    expect(parseTime('9:5')).toBe('09:05')
    expect(parseTime('21h')).toBe('21:00')
    expect(parseTime('00:00')).toBe('00:00')
  })

  it('rechaza horas inválidas y formatos AM/PM', () => {
    for (const bad of ['25:00', '24:00', '12:75', '9 pm', 'abc', '', '12:3:4']) expect(parseTime(bad)).toBeNull()
    expect(isValidTime('23:59')).toBe(true)
    expect(isValidTime('7:00')).toBe(false)
  })

  it('genera sugerencias por intervalo y encuentra la más cercana', () => {
    expect(timeOptions(60, '09:00', '13:00')).toEqual(['09:00', '10:00', '11:00', '12:00', '13:00'])
    expect(timeOptions(30, '16:00', '17:00')).toEqual(['16:00', '16:30', '17:00'])
    const opts = timeOptions(30, '09:00', '12:00')
    expect(opts[closestOptionIndex(opts, '10:40')]).toBe('10:30')
    expect(maskTimeInput('2130')).toBe('21:30')
  })
})
