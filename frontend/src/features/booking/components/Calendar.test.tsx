import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Calendar, monthRange, shiftMonth } from './Calendar'

describe('Calendar', () => {
  it('calcula meses', () => {
    expect(shiftMonth('2030-12', 1)).toBe('2031-01')
    expect(monthRange('2030-02')).toEqual({ first: '2030-02-01', last: '2030-02-28' })
  })

  it('habilita sólo días disponibles y navega con teclado', async () => {
    const onSelect = vi.fn()
    render(
      <Calendar
        month="2030-03"
        onMonthChange={() => {}}
        minMonth="2030-03"
        maxMonth="2030-04"
        available={new Set(['2030-03-04', '2030-03-05'])}
        selected={null}
        onSelect={onSelect}
      />,
    )
    const byDay = (day: string) => document.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)!
    const day4 = byDay('2030-03-04')
    expect(day4).toHaveAccessibleName(/con horarios disponibles/)
    expect(byDay('2030-03-06')).toBeDisabled()
    expect(byDay('2030-03-06')).toHaveAccessibleName(/sin disponibilidad/)
    expect(day4).toHaveAttribute('tabindex', '0')
    day4.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(byDay('2030-03-05')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith('2030-03-05')
    expect(screen.getByRole('button', { name: 'Mes anterior' })).toBeDisabled()
  })
})
