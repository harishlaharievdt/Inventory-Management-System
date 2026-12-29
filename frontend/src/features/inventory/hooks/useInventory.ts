import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchInventoryOverview,
  fetchProductBatches,
  recordPurchase,
  recordSale,
} from '../services/inventory.service';
import type {
  InventoryQueryParams,
  RecordPurchasePayload,
  RecordSalePayload,
} from '../types/inventory.types';

export function useInventoryOverviewQuery(params: InventoryQueryParams) {
  return useQuery({
    queryKey: ['inventory', 'overview', params],
    queryFn: () => fetchInventoryOverview(params),
  });
}

export function useProductBatchesQuery(
  productId: string | null,
  includeExhausted: boolean,
  page: number
) {
  return useQuery({
    queryKey: ['inventory', 'batches', productId, includeExhausted, page],
    queryFn: () => fetchProductBatches(productId ?? '', includeExhausted, page),
    enabled: Boolean(productId),
  });
}

export function useRecordPurchaseMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: RecordPurchasePayload) => recordPurchase(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useRecordSaleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: RecordSalePayload) => recordSale(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
