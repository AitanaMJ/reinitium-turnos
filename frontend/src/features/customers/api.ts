import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { http } from '@/shared/api/http'
import type { Page } from '@/shared/types'
import { PAGE_SIZE } from '@/shared/ui/Pagination'

export interface CustomerRow {
  id: number
  first_name: string
  last_name: string
  phone: string
  email: string | null
  admin_notes: string | null
  completed_sessions: number
  total_appointments: number
  last_visit: string | null
  /** Fecha en que reservó por última vez (creación de su turno más reciente). */
  last_booking_at: string | null
  /** Alta del cliente. */
  created_at: string
}

export type CustomerDetail = CustomerRow

export type CustomerQuick = 'registered_today' | 'booked_today'
export type CustomerSort = 'created_desc' | 'created_asc' | 'last_booking' | 'name_asc' | 'name_desc'

export interface CustomerFilters {
  q?: string
  quick?: CustomerQuick | ''
  sort?: CustomerSort
  page?: number
}

export function useCustomers(filters: CustomerFilters) {
  return useQuery({
    queryKey: ['admin', 'customers', 'list', filters],
    queryFn: ({ signal }) => http.get<Page<CustomerRow>>('/api/admin/customers', { ...filters, page_size: PAGE_SIZE }, signal),
    placeholderData: keepPreviousData,
  })
}

export function useCustomer(id: number) {
  return useQuery({
    queryKey: ['admin', 'customer', id],
    queryFn: ({ signal }) => http.get<CustomerDetail>(`/api/admin/customers/${id}`, undefined, signal),
  })
}

export function useUpdateCustomer(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { first_name: string; last_name: string; phone: string; email: string | null; admin_notes: string | null }) =>
      http.put<CustomerDetail>(`/api/admin/customers/${id}`, body),
    onSuccess: (data) => {
      qc.setQueryData(['admin', 'customer', id], data)
      qc.invalidateQueries({ queryKey: ['admin', 'customers'] })
      qc.invalidateQueries({ queryKey: ['admin', 'appointments'] })
    },
  })
}
