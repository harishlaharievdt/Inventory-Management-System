import { axiosClient } from '../../../shared/api/axiosClient';
import type { ApiSuccessResponse } from '../../../shared/types/api.types';
import type {
  CreateProductPayload,
  PaginatedProducts,
  Product,
  ProductQueryParams,
  UpdateProductPayload,
} from '../types/product.types';

export async function fetchProducts(params: ProductQueryParams): Promise<PaginatedProducts> {
  const response = await axiosClient.get<ApiSuccessResponse<PaginatedProducts>>('/products', {
    params: {
      page: params.page,
      limit: params.limit,
      ...(params.search ? { search: params.search } : {}),
      ...(params.is_active !== undefined ? { is_active: String(params.is_active) } : {}),
    },
  });
  return response.data.data;
}

export async function createProduct(payload: CreateProductPayload): Promise<Product> {
  const response = await axiosClient.post<ApiSuccessResponse<{ product: Product }>>(
    '/products',
    payload
  );
  return response.data.data.product;
}

export async function updateProduct(id: string, payload: UpdateProductPayload): Promise<Product> {
  const response = await axiosClient.patch<ApiSuccessResponse<{ product: Product }>>(
    `/products/${id}`,
    payload
  );
  return response.data.data.product;
}

export async function deleteOrDeactivateProduct(
  id: string
): Promise<{ action: 'deleted' | 'deactivated'; product: Product }> {
  const response = await axiosClient.delete<
    ApiSuccessResponse<{ action: 'deleted' | 'deactivated'; product: Product }>
  >(`/products/${id}`);
  return response.data.data;
}
