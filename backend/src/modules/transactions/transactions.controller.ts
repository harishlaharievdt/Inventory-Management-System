import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse.js';
import type { ListTransactionsLedgerQuery, TransactionIdParam } from './transactions.schema.js';
import {
  transactionsService as defaultTransactionsService,
  type TransactionsService,
} from './transactions.service.js';

export class TransactionsController {
  constructor(private readonly service: TransactionsService = defaultTransactionsService) {}

  async list(req: Request, res: Response): Promise<void> {
    const result = await this.service.listTransactions(
      req.query as unknown as ListTransactionsLedgerQuery
    );
    ApiResponse.success(res, result, 'Transactions ledger retrieved successfully');
  }

  async getById(req: Request, res: Response): Promise<void> {
    const { id } = req.params as TransactionIdParam;
    const transaction = await this.service.getTransactionById(id);
    ApiResponse.success(res, { transaction }, 'Transaction retrieved successfully');
  }

  async getAllocations(req: Request, res: Response): Promise<void> {
    const { id } = req.params as TransactionIdParam;
    const result = await this.service.getTransactionAllocations(id);
    ApiResponse.success(res, result, 'Transaction FIFO batch allocations retrieved successfully');
  }
}
