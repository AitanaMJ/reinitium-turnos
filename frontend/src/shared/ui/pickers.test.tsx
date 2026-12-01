import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DatePicker } from './DatePicker'
import { TimePicker } from './TimePicker'
import { SelectMenu } from './SelectMenu'
import { Pagination, pageItems } from './Pagination'

function ControlledDate(props: { initial?: string; min?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(props.initial ?? '')
  return (
    <DatePicker
      label="Fecha"
      value={value}
      min={props.min}
      onChange={(v) => {
        setValue(v)
        props.onChange?.(v)
      }}
    />
  )
}

function ControlledTime(props: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(props.initial ?? '')
  return (
    <TimePicker
      label="Hora"
      value={value}
      step={60}
      min="09:00"
      max="13:00"
      onChange={(v) => {
        setValue(v)
        props.onChange?.(v)
      }}
    />
  )
}

describe('DatePicker', () => {
  it('muestra DD/MM/AAAA y entrega la fecha en formato ISO', async () => {
    const onChange = vi.fn()
    render(<ControlledDate initial="2030-03-04" onChange={onChange} />)
    const input = screen.getByLabelText('Fecha')
    expect(input).toHaveValue('04/03/2030')
    await userEvent.clear(input)
    await userEvent.type(input, '15042030')
    expect(input).toHaveValue('15/04/2030')
    expect(onChange).toHaveBeenLastCalledWith('2030-04-15')
  })

  it('marca fechas inválidas sin cambiar el valor', async () => {
    const onChange = vi.fn()
    render(<ControlledDate initial="2030-03-04" onChange={onChange} />)
    const input = screen.getByLabelText('Fecha')
    await userEvent.clear(input)
    onChange.mockClear()
    await userEvent.type(input, '31022030')
    expect(await screen.findByRole('alert')).toHaveTextContent('Fecha inválida')
    expect(onChange).not.toHaveBeenCalledWith(expect.stringMatching(/2030-02/))
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })

  it('abre un calendario en español, desde el lunes, navegable con teclado', async () => {
    const onChange = vi.fn()
    render(<ControlledDate initial="2030-03-04" min="2030-03-02" onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir calendario: Fecha' }))
    const panel = screen.getByRole('dialog', { name: 'Calendario: Fecha' })
    const headers = Array.from(panel.querySelectorAll('.rn-dp-weekday')).map((h) => h.textContent?.toLowerCase())
    expect(headers[0]).toMatch(/^lu/)
    expect(within(panel).getByRole('button', { name: /^marzo 2030|marzo de 2030. Elegir/i })).toBeInTheDocument()
    // Días anteriores al mínimo deshabilitados.
    expect(within(panel).getByRole('button', { name: /\b1 de marzo de 2030/i })).toBeDisabled()
    // Foco en el día seleccionado; flecha derecha + Enter elige el día siguiente.
    const selected = within(panel).getByRole('button', { name: /\b4 de marzo de 2030/i })
    expect(selected).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('2030-03-05')
    expect(screen.queryByRole('dialog', { name: 'Calendario: Fecha' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Fecha')).toHaveValue('05/03/2030')
  })

  it('cierra con Escape y tiene botones Hoy y Limpiar', async () => {
    render(<ControlledDate initial="2030-03-04" />)
    const toggle = screen.getByRole('button', { name: 'Abrir calendario: Fecha' })
    await userEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Hoy' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Calendario: Fecha' })).not.toBeInTheDocument()
    expect(toggle).toHaveFocus()
    await userEvent.click(toggle)
    await userEvent.click(screen.getByRole('button', { name: 'Limpiar' }))
    expect(screen.getByLabelText('Fecha')).toHaveValue('')
  })
})

describe('TimePicker', () => {
  it('usa 24 h sin AM/PM y acepta escritura directa', async () => {
    const onChange = vi.fn()
    render(<ControlledTime onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Hora' })
    await userEvent.type(input, '1030')
    expect(input).toHaveValue('10:30')
    expect(onChange).toHaveBeenLastCalledWith('10:30')
    await userEvent.clear(input)
    await userEvent.type(input, '11')
    await userEvent.tab()
    expect(input).toHaveValue('11:00')
    expect(document.body.textContent).not.toMatch(/\b(AM|PM|a\. m\.|p\. m\.)\b/i)
  })

  it('rechaza horarios inválidos o fuera de rango', async () => {
    const onChange = vi.fn()
    render(<ControlledTime initial="10:00" onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Hora' })
    await userEvent.clear(input)
    await userEvent.type(input, '2575')
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('Horario inválido')
    expect(onChange).toHaveBeenLastCalledWith('')
    await userEvent.clear(input)
    await userEvent.type(input, '20:00')
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('entre 09:00 y 13:00')
  })

  it('lista sugerencias navegables con teclado', async () => {
    const onChange = vi.fn()
    render(<ControlledTime onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Hora' })
    input.focus()
    await userEvent.keyboard('{ArrowDown}')
    const options = screen.getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['09:00', '10:00', '11:00', '12:00', '13:00'])
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('11:00')
    expect(input).toHaveFocus()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('escribe cualquier minuto sin redondear y sin perder el foco', async () => {
    const onChange = vi.fn()
    render(<ControlledTime onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Hora' })
    await userEvent.click(input)
    await userEvent.type(input, '1047')
    expect(input).toHaveFocus()
    expect(input).toHaveValue('10:47')
    expect(onChange).toHaveBeenLastCalledWith('10:47')
    // Abrir la lista y cerrarla no cambia el valor exacto.
    await userEvent.keyboard('{ArrowDown}{Escape}')
    await userEvent.tab()
    expect(input).toHaveValue('10:47')
    expect(onChange).toHaveBeenLastCalledWith('10:47')
  })

  it('al abrir resalta el horario actual del campo aunque no esté en la grilla', async () => {
    render(<ControlledTime initial="11:35" />)
    const input = screen.getByRole('combobox', { name: 'Hora' })
    input.focus()
    await userEvent.keyboard('{ArrowDown}')
    const list = screen.getByRole('listbox')
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['09:00', '10:00', '11:00', '11:35', '12:00', '13:00'])
    const selected = within(list).getByRole('option', { selected: true })
    expect(selected).toHaveTextContent('11:35')
    // La opción activa (la que se centra al abrir) es la del valor, no la primera de la lista.
    expect(input).toHaveAttribute('aria-activedescendant', selected.id)
  })
})

describe('SelectMenu', () => {
  it('es accesible y se maneja con teclado', async () => {
    const onChange = vi.fn()
    render(
      <SelectMenu
        label="Estado"
        value="pending"
        onChange={onChange}
        options={[
          { value: '', label: 'Todos' },
          { value: 'pending', label: 'Pendiente' },
          { value: 'confirmed', label: 'Confirmado' },
        ]}
      />,
    )
    const button = screen.getByRole('combobox', { name: 'Estado' })
    expect(button).toHaveTextContent('Pendiente')
    button.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('option', { name: 'Pendiente' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith('confirmed')
    expect(button).toHaveFocus()
  })
})

describe('Pagination', () => {
  it('muestra el rango visible y el total, y marca la página actual', async () => {
    const onPage = vi.fn()
    render(<Pagination page={2} pageSize={10} total={24} onPageChange={onPage} />)
    expect(screen.getByText(/Mostrando/)).toHaveTextContent('Mostrando 11–20 de 24 registros')
    expect(screen.getByRole('button', { name: 'Página 2' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(screen.getByRole('button', { name: /Siguiente/ }))
    expect(onPage).toHaveBeenCalledWith(3)
  })

  it('deshabilita los extremos y abrevia con elipsis', () => {
    render(<Pagination page={1} pageSize={10} total={5} onPageChange={() => {}} />)
    expect(screen.getByText(/Mostrando/)).toHaveTextContent('Mostrando 1–5 de 5 registros')
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument() // una sola página
    expect(pageItems(6, 12)).toEqual([1, 'gap', 5, 6, 7, 'gap', 12])
    expect(pageItems(1, 3)).toEqual([1, 2, 3])
  })
})
