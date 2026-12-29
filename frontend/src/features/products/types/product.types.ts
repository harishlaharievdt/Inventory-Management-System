export interface Product {
  id: string;
  product_id: string;
  name: string;
  sku: string;
  description: string | null;
  unit: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedProducts {
  items: Product[];
  pagination: PaginationMeta;
}

export interface ProductQueryParams {
  search?: string | undefined;
  is_active?: boolean | undefined;
  page: number;
  limit: number;
}

export interface CreateProductPayload {
  product_id: string;
  name: string;
  sku: string;
  description?: string | null;
  unit: string;
  is_active: boolean;
}

export type UpdateProductPayload = Partial<CreateProductPayload>;
