import { useQuery } from '@tanstack/react-query'
import { http } from '@/shared/api/http'
import type { PublicSettings } from '@/shared/types'

export function usePublicSettings() {
  return useQuery({
    queryKey: ['public', 'settings'],
    queryFn: ({ signal }) => http.get<PublicSettings>('/api/public/settings', undefined, signal),
    staleTime: 5 * 60_000,
  })
}

export function whatsappHref(phoneE164: string, message?: string): string {
  const digits = phoneE164.replace(/\D/g, '')
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}`
}
