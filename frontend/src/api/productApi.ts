import api from './axios'
import { Category, PaginatedResponse, Product } from '../types'

interface ProductFilters {
  search?: string
  category?: string
  min_price?: number
  max_price?: number
  ordering?: string
  page?: number
}

export const productApi = {
  getProducts: (params?: ProductFilters) => api.get<PaginatedResponse<Product>>('/products/', { params }),

  getProduct: (id: number) => api.get<Product>(`/products/${id}/`),

  getSimilar: (id: number) => api.get<Product[]>(`/products/${id}/similar/`),

  getCategories: () => api.get<Category[] | PaginatedResponse<Category>>('/categories/'),
}
