import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { http } from '@/shared/api/http'
import type { AppointmentStatus, Page, PaymentMethod, PaymentStatus, Slot } from '@/shared/types'

export interface AppointmentRow {
  id: number
  code: string
  starts_at: string
  ends_at: string
  status: AppointmentStatus
  source: 'online' | 'admin'
  service_id: number
  service_name: string
  duration_minutes: number
  buffer_minutes: number
  price: string | null
  customer_id: number
  customer_name: string
  customer_phone: string
  customer_email: string | null
  customer_notes: string | null
  internal_notes: string | null
  resources: string[]
  resource_ids: number[]
  paid_total: string
  created_at: string
}

export interface AppointmentDetail extends AppointmentRow {
  status_label: string
  allowed_transitions: AppointmentStatus[]
  whatsapp_links: Record<'confirmation' | 'reminder' | 'reschedule' | 'cancellation', string>
  history: { from_status: AppointmentStatus | null; to_status: AppointmentStatus; source: string; note: string | null; changed_at: string; changed_by: string | null }[]
  payments: { id: number; amount: string; method: PaymentMethod; status: PaymentStatus; paid_at: string | null; reference: string | null; created_at: string }[]
  cancelled_at: string | null
  cancellation_reason: string | null
  has_active_link: boolean
}

export type AppointmentQuick = 'created_today' | 'today' | 'upcoming' | 'pending'
export type AppointmentSort = 'created_desc' | 'created_asc' | 'starts_asc' | 'starts_desc'

export interface AppointmentFilters {
  date_from?: string
  date_to?: string
  service_id?: number | string | ''
  status?: AppointmentStatus | ''
  resource_id?: number | ''
  customer_id?: number
  q?: string
  quick?: AppointmentQuick | ''
  sort?: AppointmentSort
  page?: number
  page_size?: number
}

export const apptKeys = {
  all: ['admin', 'appointments'] as const,
  list: (f: AppointmentFilters) => ['admin', 'appointments', 'list', f] as const,
  detail: (id: number) => ['admin', 'appointments', 'detail', id] as const,
  slots: (serviceId: number, date: string, exclude?: number, includePast = false) =>
    ['admin', 'slots', serviceId, date, exclude ?? 0, includePast] as const,
  blocks: (from: string, to: string) => ['admin', 'blocks', from, to] as const,
}

export function useAppointments(filters: AppointmentFilters, enabled = true) {
  return useQuery({
    queryKey: apptKeys.list(filters),
    queryFn: ({ signal }) => http.get<Page<AppointmentRow>>('/api/admin/appointments', { ...filters }, signal),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useAppointment(id: number | null) {
  return useQuery({
    queryKey: apptKeys.detail(id ?? 0),
    enabled: id !== null,
    queryFn: ({ signal }) => http.get<AppointmentDetail>(`/api/admin/appointments/${id}`, undefined, signal),
  })
}

/** `includePast` (sólo panel): horarios ya transcurridos, para registrar sesiones realizadas. */
export function useAdminSlots(serviceId: number | null, date: string | null, excludeId?: number, includePast = false) {
  return useQuery({
    queryKey: apptKeys.slots(serviceId ?? 0, date ?? '', excludeId, includePast),
    enabled: Boolean(serviceId && date),
    queryFn: ({ signal }) =>
      http.get<Slot[]>(
        '/api/admin/availability/slots',
        { service_id: serviceId, date, exclude_appointment_id: excludeId, include_past: includePast || undefined },
        signal,
      ),
  })
}

export interface StartCheck {
  available: boolean
  reason: string | null
  message: string
}

/** Disponibilidad de un inicio EXACTO (cualquier minuto). Indicador previo: se revalida al guardar. */
export function useStartCheck(
  serviceId: number | null,
  startsAt: string | null,
  opts: { excludeId?: number; includePast?: boolean; outside?: boolean } = {},
) {
  return useQuery({
    queryKey: ['admin', 'slots', 'check', serviceId ?? 0, startsAt ?? '', opts.excludeId ?? 0, Boolean(opts.includePast), Boolean(opts.outside)],
    enabled: Boolean(serviceId && startsAt),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      http.get<StartCheck>(
        '/api/admin/availability/check',
        {
          service_id: serviceId,
          starts_at: startsAt,
          exclude_appointment_id: opts.excludeId,
          include_past: opts.includePast || undefined,
          allow_outside_hours: opts.outside || undefined,
        },
        signal,
      ),
  })
}

export interface BlockedSlot {
  id: number
  starts_at: string
  ends_at: string
  resource_id: number | null
  reason: string | null
}

export function useBlocks(from: string, to: string) {
  return useQuery({
    queryKey: apptKeys.blocks(from, to),
    queryFn: ({ signal }) => http.get<BlockedSlot[]>('/api/admin/schedule/blocks', { from, to }, signal),
  })
}

/** Mutaciones del detalle: todas devuelven el detalle actualizado y refrescan listados. */
export function useAppointmentActions(id: number) {
  const qc = useQueryClient()
  const onSuccess = (data: AppointmentDetail) => {
    qc.setQueryData(apptKeys.detail(id), data)
    qc.invalidateQueries({ queryKey: apptKeys.all })
    qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] })
    qc.invalidateQueries({ queryKey: ['admin', 'payments'] })
    qc.invalidateQueries({ queryKey: ['admin', 'slots'] })
  }
  return {
    status: useMutation({
      mutationFn: (body: { status: AppointmentStatus; note?: string }) => http.post<AppointmentDetail>(`/api/admin/appointments/${id}/status`, body),
      onSuccess,
    }),
    reschedule: useMutation({
      mutationFn: (body: { starts_at: string; allow_outside_hours: boolean }) =>
        http.post<AppointmentDetail>(`/api/admin/appointments/${id}/reschedule`, body),
      onSuccess,
    }),
    notes: useMutation({
      mutationFn: (internal_notes: string) => http.put<AppointmentDetail>(`/api/admin/appointments/${id}/notes`, { internal_notes }),
      onSuccess,
    }),
    payment: useMutation({
      mutationFn: (body: { amount: string; method: PaymentMethod; status: PaymentStatus; reference?: string }) =>
        http.post<AppointmentDetail>(`/api/admin/appointments/${id}/payments`, body),
      onSuccess,
    }),
    updatePayment: useMutation({
      mutationFn: ({ paymentId, ...body }: { paymentId: number; amount: string; method: PaymentMethod; status: PaymentStatus; reference?: string | null }) =>
        http.put<AppointmentDetail>(`/api/admin/payments/${paymentId}`, body),
      onSuccess,
    }),
    regenerateLink: useMutation({
      mutationFn: () => http.post<{ manage_url: string }>(`/api/admin/appointments/${id}/link`),
      onSuccess: () => qc.invalidateQueries({ queryKey: apptKeys.detail(id) }),
    }),
    revokeLink: useMutation({
      mutationFn: () => http.delete<void>(`/api/admin/appointments/${id}/link`),
      onSuccess: () => qc.invalidateQueries({ queryKey: apptKeys.detail(id) }),
    }),
  }
}

export interface ManualAppointmentBody {
  service_id: number
  starts_at: string
  customer_id?: number | null
  customer?: { first_name: string; last_name: string; phone: string; email?: string | null } | null
  notes?: string | null
  internal_notes?: string | null
  status: 'pending' | 'confirmed' | 'completed'
  allow_outside_hours: boolean
  /** Cobro registrado en la misma operación (mismo commit que el turno). */
  payment?: { amount: string; method: PaymentMethod; status: 'paid' | 'pending'; reference?: string | null } | null
}

export function useCreateAppointment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: ManualAppointmentBody) => http.post<{ id: number; code: string; manage_url: string }>('/api/admin/appointments', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: apptKeys.all })
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] })
      qc.invalidateQueries({ queryKey: ['admin', 'slots'] })
      qc.invalidateQueries({ queryKey: ['admin', 'payments'] })
      qc.invalidateQueries({ queryKey: ['admin', 'customers'] })
    },
  })
}

export function useBlockActions() {
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'blocks'] })
    qc.invalidateQueries({ queryKey: ['admin', 'slots'] })
  }
  return {
    create: useMutation({
      mutationFn: (body: { starts_at: string; ends_at: string; resource_id: number | null; reason: string | null }) =>
        http.post<BlockedSlot>('/api/admin/schedule/blocks', body),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: (id: number) => http.delete<void>(`/api/admin/schedule/blocks/${id}`), onSuccess: invalidate }),
  }
}
