import { ApiError } from '../../utils/ApiError.js';
import {
  pgTransactionsRepository,
  type ITransactionsRepository,
  type LedgerBatchAllocationItem,
  type TransactionLedgerItem,
} from './transactions.repository.js';
import type { ListTransactionsLedgerQuery } from './transactions.schema.js';

export class TransactionsService {
  constructor(private readonly repo: ITransactionsRepository = pgTransactionsRepository) {}

  async listTransactions(query: ListTransactionsLedgerQuery): Promise<{
    items: TransactionLedgerItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { items, total } = await this.repo.listTransactions(query);
    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getTransactionById(id: string): Promise<TransactionLedgerItem> {
    const tx = await this.repo.findById(id);
    if (!tx) {
      throw ApiError.notFound(`Transaction "${id}" not found`, [
        { field: 'id', message: 'Transaction does not exist', code: 'TRANSACTION_NOT_FOUND' },
      ]);
    }
    return tx;
  }

  async getTransactionAllocations(id: string): Promise<{
    transaction_id: string;
    transaction_type: 'purchase' | 'sale';
    fifo_total_cost: string;
    allocations: LedgerBatchAllocationItem[];
  }> {
    const { transaction, allocations } = await this.repo.getAllocationsByTransactionId(id);
    if (!transaction) {
      throw ApiError.notFound(`Transaction "${id}" not found`, [
        { field: 'id', message: 'Transaction does not exist', code: 'TRANSACTION_NOT_FOUND' },
      ]);
    }

    return {
      transaction_id: transaction.id,
      transaction_type: transaction.transaction_type,
      fifo_total_cost: transaction.fifo_total_cost,
      allocations,
    };
  }
}

export const transactionsService = new TransactionsService();
