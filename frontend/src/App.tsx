import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { Loader2 } from 'lucide-react'
import { PublicLayout } from '@/shared/layout/PublicLayout'
import { AdminLayout } from '@/shared/layout/AdminLayout'
import { RequireAuth } from '@/features/authentication/RequireAuth'

// División de código: el sitio público no descarga el panel y viceversa.
const HomePage = lazy(() => import('@/features/landing/HomePage'))
const BookingPage = lazy(() => import('@/features/booking/BookingPage'))
const ManageBookingPage = lazy(() => import('@/features/booking/ManageBookingPage'))
const NotFoundPage = lazy(() => import('@/shared/layout/NotFoundPage'))
const LoginPage = lazy(() => import('@/features/authentication/LoginPage'))
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'))
const AgendaPage = lazy(() => import('@/features/appointments/AgendaPage'))
const AppointmentsPage = lazy(() => import('@/features/appointments/AppointmentsPage'))
const CustomersPage = lazy(() => import('@/features/customers/CustomersPage'))
const CustomerDetailPage = lazy(() => import('@/features/customers/CustomerDetailPage'))
const PaymentsPage = lazy(() => import('@/features/payments/PaymentsPage'))
const ServicesAdminPage = lazy(() => import('@/features/services/ServicesAdminPage'))
const AvailabilityPage = lazy(() => import('@/features/availability/AvailabilityPage'))
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'))

function Fallback({ dark }: { dark?: boolean }) {
  return (
    <div className={`grid min-h-[60vh] place-items-center ${dark ? 'bg-carbon' : ''}`} role="status">
      <Loader2 className="size-7 animate-spin text-energy" aria-hidden />
      <span className="sr-only">Cargando…</span>
    </div>
  )
}

const page = (node: ReactNode, dark = false) => <Suspense fallback={<Fallback dark={dark} />}>{node}</Suspense>

export const routes = [
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: page(<HomePage />, true) },
      { path: '/reservar', element: page(<BookingPage />, true) },
      { path: '/turno/:token', element: page(<ManageBookingPage />, true) },
    ],
  },
  { path: '/admin/login', element: page(<LoginPage />) },
  {
    path: '/admin',
    element: (
      <RequireAuth>
        <AdminLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: page(<DashboardPage />) },
      { path: 'agenda', element: page(<AgendaPage />) },
      { path: 'turnos', element: page(<AppointmentsPage />) },
      { path: 'clientes', element: page(<CustomersPage />) },
      { path: 'clientes/:id', element: page(<CustomerDetailPage />) },
      { path: 'cobros', element: page(<PaymentsPage />) },
      { path: 'servicios', element: page(<ServicesAdminPage />) },
      { path: 'disponibilidad', element: page(<AvailabilityPage />) },
      { path: 'configuracion', element: page(<SettingsPage />) },
    ],
  },
  { path: '*', element: page(<NotFoundPage />, true) },
]

const router = createBrowserRouter(routes)

export default function App() {
  return <RouterProvider router={router} />
}
