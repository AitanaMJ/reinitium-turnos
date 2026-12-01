import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { http } from '@/shared/api/http'
import type { Page, ResourceKind, Service } from '@/shared/types'
import { PAGE_SIZE } from '@/shared/ui/Pagination'

export interface AdminService extends Service {
  buffer_minutes: number
  active: boolean
  online_booking: boolean
  requires_professional: boolean
  resource_ids: number[]
  missing_configuration: string[]
}

export interface ServiceInput {
  name: string
  description: string
  category_id: number | null
  duration_minutes: number | null
  price: string | null
  buffer_minutes: number
  image_url: string | null
  active: boolean
  online_booking: boolean
  display_order: number
  /** Opcionales: en el panel simplificado no se envían y el backend conserva/asigna automáticamente. */
  requires_professional?: boolean
  resource_ids?: number[]
}

export interface Category {
  id: number
  name: string
  display_order: number
}

export interface Resource {
  id: number
  name: string
  kind: ResourceKind
  active: boolean
  notes: string | null
}

export const adminCatalogKeys = {
  services: ['admin', 'services'] as const,
  categories: ['admin', 'categories'] as const,
  resources: ['admin', 'resources'] as const,
}

export function useAdminServices() {
  return useQuery({
    queryKey: adminCatalogKeys.services,
    queryFn: ({ signal }) => http.get<AdminService[]>('/api/admin/services', undefined, signal),
  })
}

/** Listado paginado del panel (10 por página, resuelto en el servidor). */
export function useServicesPage(page: number) {
  return useQuery({
    queryKey: [...adminCatalogKeys.services, 'page', page],
    queryFn: ({ signal }) => http.get<Page<AdminService>>('/api/admin/services/page', { page, page_size: PAGE_SIZE }, signal),
    placeholderData: keepPreviousData,
  })
}

export function useCategories() {
  return useQuery({
    queryKey: adminCatalogKeys.categories,
    queryFn: ({ signal }) => http.get<Category[]>('/api/admin/categories', undefined, signal),
  })
}

export function useResources(enabled = true) {
  return useQuery({
    queryKey: adminCatalogKeys.resources,
    enabled,
    queryFn: ({ signal }) => http.get<Resource[]>('/api/admin/resources', undefined, signal),
  })
}

export function useServiceMutations() {
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: adminCatalogKeys.services })
    qc.invalidateQueries({ queryKey: ['public', 'services'] })
  }
  return {
    save: useMutation({
      mutationFn: ({ id, body }: { id: number | null; body: ServiceInput }) =>
        id ? http.put<AdminService>(`/api/admin/services/${id}`, body) : http.post<AdminService>('/api/admin/services', body),
      onSuccess: invalidate,
    }),
    setActive: useMutation({
      mutationFn: ({ id, active }: { id: number; active: boolean }) => http.post<AdminService>(`/api/admin/services/${id}/active`, { active }),
      onSuccess: invalidate,
    }),
    upload: useMutation({
      mutationFn: ({ file, kind }: { file: File; kind: 'service' | 'logo' }) => {
        const fd = new FormData()
        fd.append('file', file)
        return http.post<{ url: string }>(`/api/admin/uploads/image?kind=${kind}`, fd)
      },
    }),
  }
}

export function useCategoryMutations() {
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: adminCatalogKeys.categories })
    qc.invalidateQueries({ queryKey: adminCatalogKeys.services })
  }
  return {
    save: useMutation({
      mutationFn: ({ id, name, display_order }: { id: number | null; name: string; display_order: number }) =>
        id ? http.put<Category>(`/api/admin/categories/${id}`, { name, display_order }) : http.post<Category>('/api/admin/categories', { name, display_order }),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: (id: number) => http.delete<void>(`/api/admin/categories/${id}`), onSuccess: invalidate }),
  }
}

export function useResourceMutations() {
  const qc = useQueryClient()
  return {
    save: useMutation({
      mutationFn: ({ id, body }: { id: number | null; body: Omit<Resource, 'id'> }) =>
        id ? http.put<Resource>(`/api/admin/resources/${id}`, body) : http.post<Resource>('/api/admin/resources', body),
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: adminCatalogKeys.resources })
        qc.invalidateQueries({ queryKey: ['admin', 'slots'] })
      },
    }),
  }
}
