export type AppointmentStatus = 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'no_show'
export type PaymentMethod = 'cash' | 'transfer' | 'other'
export type PaymentStatus = 'pending' | 'paid' | 'voided'
export type ResourceKind = 'professional' | 'equipment' | 'room'

export interface Faq {
  question: string
  answer: string
}

export interface PublicSettings {
  business_name: string
  tagline: string
  address: string
  city: string
  whatsapp_phone: string
  instagram_url: string
  maps_url: string
  email: string | null
  logo_url: string | null
  timezone: string
  confirmation_mode: 'automatic' | 'manual'
  max_days_ahead: number
  cancellation_min_hours: number
  booking_policy: string
  cancellation_policy: string
  payment_methods: { code: PaymentMethod; label: string }[]
  faqs: Faq[]
  business_hours: { weekday: number; opens_at: string; closes_at: string }[]
}

export interface Service {
  id: number
  slug: string
  name: string
  description: string
  category_id: number | null
  category_name: string | null
  duration_minutes: number | null
  price: string | null
  image_url: string | null
  display_order: number
  bookable: boolean
}

export interface Slot {
  starts_at: string
  ends_at: string
  label: string
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  page_size: number
  totals?: Record<string, string> | null
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  in_progress: 'En curso',
  completed: 'Completado',
  cancelled: 'Cancelado',
  no_show: 'No asistió',
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  other: 'Otro',
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Pendiente',
  paid: 'Cobrado',
  voided: 'Anulado',
}

export const RESOURCE_KIND_LABELS: Record<ResourceKind, string> = {
  professional: 'Profesional',
  equipment: 'Equipo',
  room: 'Sala',
}
