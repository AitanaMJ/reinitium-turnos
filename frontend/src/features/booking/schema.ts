import { z } from 'zod'

const nameField = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Ingresá tu ${label}.`)
    .max(80, `El ${label} es demasiado largo.`)
    .regex(/^[\p{L}\p{M}' .-]+$/u, `Revisá el ${label}: sólo letras, espacios y guiones.`)

export const customerSchema = z.object({
  first_name: nameField('nombre'),
  last_name: nameField('apellido'),
  phone: z
    .string()
    .trim()
    .min(1, 'Ingresá tu teléfono o WhatsApp.')
    .refine((v) => v.replace(/\D/g, '').length >= 10 && v.replace(/\D/g, '').length <= 15, {
      message: 'Incluí el código de área. Ejemplo: 381 522 4292.',
    }),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, { message: 'El email no parece válido.' }),
  notes: z.string().trim().max(500, 'Máximo 500 caracteres.'),
  accepted_policies: z.literal(true, { errorMap: () => ({ message: 'Para continuar tenés que aceptar las políticas.' }) }),
  website: z.string().max(0).optional(), // honeypot
})

export type CustomerForm = z.input<typeof customerSchema>
