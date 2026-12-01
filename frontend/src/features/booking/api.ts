import { useMutation, useQuery } from '@tanstack/react-query'
import { http } from '@/shared/api/http'
import type { AppointmentStatus, Slot } from '@/shared/types'

export interface BookingRequest {
  service_id: number
  starts_at: string
  customer: { first_name: string; last_name: string; phone: string; email?: string | null }
  notes?: string | null
  accepted_policies: boolean
  website?: string
}

export interface PublicAppointment {
  code: string
  status: AppointmentStatus
  status_label: string
  service_id: number
  service_name: string
  starts_at: string
  ends_at: string
  duration_minutes: number
  price: string | null
  can_cancel: boolean
  can_reschedule: boolean
  change_deadline: string
  whatsapp_url: string
  business: { name: string; address: string; city: string; whatsapp_phone: string; maps_url: string }
}

export interface BookingResult extends PublicAppointment {
  customer_first_name: string
  manage_token: string
  manage_url: string
  requires_approval: boolean
}

export const bookingKeys = {
  days: (serviceId: number, from: string, to: string, token?: string) => ['availability', 'days', serviceId, from, to, token ?? ''] as const,
  slots: (serviceId: number, date: string, token?: string) => ['availability', 'slots', serviceId, date, token ?? ''] as const,
  manage: (token: string) => ['manage', token] as const,
}

/** Días con disponibilidad. Con `token`, se consulta en modo reprogramación (excluye el propio turno). */
export function useAvailableDays(serviceId: number | null, from: string, to: string, token?: string) {
  return useQuery({
    queryKey: bookingKeys.days(serviceId ?? 0, from, to, token),
    enabled: serviceId !== null,
    queryFn: ({ signal }) =>
      token
        ? http.get<string[]>(`/api/public/manage/${encodeURIComponent(token)}/days`, { from, to }, signal)
        : http.get<string[]>('/api/public/availability/days', { service_id: serviceId, from, to }, signal),
    staleTime: 30_000,
  })
}

export function useSlots(serviceId: number | null, date: string | null, token?: string) {
  return useQuery({
    queryKey: bookingKeys.slots(serviceId ?? 0, date ?? '', token),
    enabled: serviceId !== null && date !== null,
    queryFn: ({ signal }) =>
      token
        ? http.get<Slot[]>(`/api/public/manage/${encodeURIComponent(token)}/slots`, { date }, signal)
        : http.get<Slot[]>('/api/public/availability/slots', { service_id: serviceId, date }, signal),
    staleTime: 10_000,
    refetchInterval: 60_000, // disponibilidad casi en tiempo real
  })
}

export function useCreateBooking() {
  return useMutation({ mutationFn: (body: BookingRequest) => http.post<BookingResult>('/api/public/bookings', body) })
}

export function useManagedAppointment(token: string) {
  return useQuery({
    queryKey: bookingKeys.manage(token),
    queryFn: ({ signal }) => http.get<PublicAppointment>(`/api/public/manage/${encodeURIComponent(token)}`, undefined, signal),
    retry: false,
  })
}

export const manageApi = {
  cancel: (token: string, reason?: string) =>
    http.post<PublicAppointment>(`/api/public/manage/${encodeURIComponent(token)}/cancel`, { reason: reason || null }),
  reschedule: (token: string, starts_at: string) =>
    http.post<PublicAppointment>(`/api/public/manage/${encodeURIComponent(token)}/reschedule`, { starts_at }),
  icsUrl: (token: string) => `/api/public/manage/${encodeURIComponent(token)}/calendar.ics`,
}
