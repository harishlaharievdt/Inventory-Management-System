import { useQuery } from '@tanstack/react-query';
import { fetchTransactionAllocations, fetchTransactions } from '../services/transaction.service';
import type { TransactionsQueryParams } from '../types/transaction.types';

export function useTransactionsQuery(params: TransactionsQueryParams) {
  return useQuery({
    queryKey: ['transactions', 'ledger', params],
    queryFn: () => fetchTransactions(params),
  });
}

export function useTransactionAllocationsQuery(transactionId: string | null) {
  return useQuery({
    queryKey: ['transactions', 'allocations', transactionId],
    queryFn: () => fetchTransactionAllocations(transactionId ?? ''),
    enabled: Boolean(transactionId),
  });
}
