import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { Loader2 } from 'lucide-react'
import { useSession } from './api'
import { ErrorState } from '@/shared/ui/States'

export function RequireAuth({ children }: { children: ReactNode }) {
  const session = useSession()
  const location = useLocation()
  if (session.isLoading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper" role="status">
        <Loader2 className="size-8 animate-spin text-energy" aria-hidden />
        <span className="sr-only">Verificando sesión…</span>
      </div>
    )
  }
  if (session.error) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper p-6">
        <ErrorState error={session.error} onRetry={() => session.refetch()} />
      </div>
    )
  }
  if (!session.data) return <Navigate to="/admin/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

export function useIsAdmin(): boolean {
  return useSession().data?.role === 'admin'
}
