import { useQuery } from '@tanstack/react-query'
import { http } from '@/shared/api/http'
import type { Service } from '@/shared/types'

export const servicesKeys = { public: ['public', 'services'] as const }

export function usePublicServices() {
  return useQuery({
    queryKey: servicesKeys.public,
    queryFn: ({ signal }) => http.get<Service[]>('/api/public/services', undefined, signal),
    staleTime: 60_000,
  })
}
