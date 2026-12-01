import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, http } from '@/shared/api/http'

export interface Features {
  /** Gestión de profesionales/recursos en el panel (por defecto oculta; el backend asigna automáticamente). */
  advanced_resources: boolean
}

export interface AdminUser {
  id: number
  email: string
  full_name: string
  role: 'admin' | 'staff'
  features: Features
}

interface SessionResponse {
  user: Omit<AdminUser, 'features'>
  csrf_token: string
  features?: Partial<Features>
}

const withFeatures = (data: SessionResponse): AdminUser => ({
  ...data.user,
  features: { advanced_resources: Boolean(data.features?.advanced_resources) },
})

export const authKeys = { me: ['auth', 'me'] as const }

export function useSession() {
  return useQuery({
    queryKey: authKeys.me,
    queryFn: async ({ signal }) => {
      try {
        return withFeatures(await http.get<SessionResponse>('/api/auth/me', undefined, signal))
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null
        throw err
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  })
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { email: string; password: string }) => http.post<SessionResponse>('/api/auth/login', body),
    onSuccess: (data) => {
      qc.setQueryData(authKeys.me, withFeatures(data))
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => http.post<void>('/api/auth/logout'),
    onSettled: () => {
      qc.setQueryData(authKeys.me, null)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] === 'admin' })
    },
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) => http.post<void>('/api/auth/change-password', body),
  })
}

/** Funciones opcionales habilitadas para este despliegue. */
export function useFeatures(): Features {
  return useSession().data?.features ?? { advanced_resources: false }
}
