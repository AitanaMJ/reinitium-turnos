import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { Lock } from 'lucide-react'
import { useLogin, useSession } from './api'
import { Button } from '@/shared/ui/Button'
import { TextInput } from '@/shared/ui/Field'
import { Logo } from '@/shared/ui/Logo'
import { errorMessage } from '@/shared/api/http'
import { useDocumentMeta } from '@/shared/hooks/useDocumentMeta'

const schema = z.object({
  email: z.string().trim().min(1, 'Ingresá tu email.').email('El email no parece válido.'),
  password: z.string().min(1, 'Ingresá tu contraseña.'),
})
type LoginForm = z.infer<typeof schema>

export default function LoginPage() {
  useDocumentMeta('Ingreso al panel', undefined, true)
  const session = useSession()
  const login = useLogin()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/admin'
  const { register, handleSubmit, formState } = useForm<LoginForm>({ resolver: zodResolver(schema) })

  if (session.data) return <Navigate to={from} replace />

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="grain relative hidden flex-col justify-between overflow-hidden bg-carbon p-12 text-ice lg:flex">
        <Logo />
        <p className="font-display text-7xl leading-[0.85] font-extrabold uppercase">
          Panel
          <br />
          de <span className="text-energy">gestión</span>
        </p>
        <div className="track-lines h-8 w-2/3 opacity-60" aria-hidden />
      </div>
      <div className="flex items-center justify-center bg-paper px-4 py-16">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <Logo tone="dark" />
          </div>
          <h1 className="font-display text-4xl font-extrabold uppercase text-carbon">Ingresar</h1>
          <p className="mt-2 text-sm text-ink-soft">Acceso exclusivo para el equipo de REINITIUM.</p>
          <form
            noValidate
            className="mt-8 space-y-5"
            onSubmit={handleSubmit((values) => login.mutate(values, { onSuccess: () => navigate(from, { replace: true }) }))}
          >
            <TextInput label="Email" type="email" autoComplete="username" error={formState.errors.email?.message} {...register('email')} />
            <TextInput label="Contraseña" type="password" autoComplete="current-password" error={formState.errors.password?.message} {...register('password')} />
            {login.error && (
              <p role="alert" className="border-l-4 border-red-600 bg-red-50 p-3 text-sm font-medium text-red-900">
                {errorMessage(login.error)}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" loading={login.isPending} icon={<Lock className="size-4" aria-hidden />}>
              Ingresar
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
