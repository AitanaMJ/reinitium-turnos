import { customerSchema } from './schema'

const valid = { first_name: 'Lucía', last_name: 'Pérez', phone: '381 522 4292', email: '', notes: '', accepted_policies: true as const }

describe('customerSchema', () => {
  it('acepta datos válidos con email opcional vacío', () => {
    expect(customerSchema.safeParse(valid).success).toBe(true)
  })
  it('exige aceptar las políticas', () => {
    expect(customerSchema.safeParse({ ...valid, accepted_policies: false }).success).toBe(false)
  })
  it('rechaza teléfonos sin código de área', () => {
    const r = customerSchema.safeParse({ ...valid, phone: '522 4292' })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]?.message).toMatch(/código de área/)
  })
  it('valida el email si se completa', () => {
    expect(customerSchema.safeParse({ ...valid, email: 'no-es-email' }).success).toBe(false)
    expect(customerSchema.safeParse({ ...valid, email: 'a@b.com' }).success).toBe(true)
  })
  it('rechaza nombres con números y notas largas', () => {
    expect(customerSchema.safeParse({ ...valid, first_name: 'J0hn' }).success).toBe(false)
    expect(customerSchema.safeParse({ ...valid, notes: 'x'.repeat(501) }).success).toBe(false)
  })
})
