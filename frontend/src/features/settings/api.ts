import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { http } from '@/shared/api/http'
import type { Faq, PaymentMethod } from '@/shared/types'

export interface Settings {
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
  slot_interval_minutes: number
  min_notice_minutes: number
  max_days_ahead: number
  cancellation_min_hours: number
  booking_policy: string
  cancellation_policy: string
  payment_methods: PaymentMethod[]
  faqs: Faq[]
  whatsapp_templates: Record<string, string>
}

/** Intervalos válidos entre horarios ofrecidos online (el backend también acepta 45 por compatibilidad). */
export const SLOT_INTERVAL_OPTIONS = [5, 10, 15, 20, 30, 60] as const

export function useSettings() {
  return useQuery({ queryKey: ['admin', 'settings'], queryFn: ({ signal }) => http.get<Settings>('/api/admin/settings', undefined, signal) })
}

export function useSaveSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<Settings>) => http.put<Settings>('/api/admin/settings', changes),
    onSuccess: (data) => {
      qc.setQueryData(['admin', 'settings'], data)
      qc.invalidateQueries({ queryKey: ['public', 'settings'] })
      // Cambia la grilla de horarios ofrecidos y sugeridos.
      qc.invalidateQueries({ queryKey: ['admin', 'slots'] })
      qc.invalidateQueries({ queryKey: ['public'] })
    },
  })
}
