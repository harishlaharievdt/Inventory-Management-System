import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse.js';
import {
  inventoryService as defaultInventoryService,
  type InventoryService,
} from './inventory.service.js';
import type {
  ListBatchesQuery,
  ListInventoryQuery,
  ListTransactionsQuery,
  ProductIdentifierParam,
  PurchaseInput,
  SaleInput,
  TransactionIdParam,
} from './inventory.validation.js';

export class InventoryController {
  constructor(private readonly service: InventoryService = defaultInventoryService) {}

  async recordPurchase(req: Request, res: Response): Promise<void> {
    const result = await this.service.recordPurchase(req.body as PurchaseInput);
    const message = result.duplicate
      ? 'Purchase event already processed (idempotent replay)'
      : 'Purchase recorded and inventory batch created';
    ApiResponse.success(res, result, message, result.duplicate ? 200 : 201);
  }

  async recordSale(req: Request, res: Response): Promise<void> {
    const result = await this.service.recordSale(req.body as SaleInput);
    const message = result.duplicate
      ? 'Sale event already processed (idempotent replay)'
      : 'Sale recorded with FIFO batch allocations';
    ApiResponse.success(res, result, message, result.duplicate ? 200 : 201);
  }

  async getProductSummary(req: Request, res: Response): Promise<void> {
    const { productId } = req.params as ProductIdentifierParam;
    const result = await this.service.getProductInventorySummary(productId);
    ApiResponse.success(res, result, 'Product inventory summary retrieved');
  }

  async listTransactions(req: Request, res: Response): Promise<void> {
    const result = await this.service.listTransactions(
      req.query as unknown as ListTransactionsQuery
    );
    ApiResponse.success(res, result, 'Transactions retrieved successfully');
  }

  async getSaleAllocations(req: Request, res: Response): Promise<void> {
    const { transactionId } = req.params as TransactionIdParam;
    const allocations = await this.service.getSaleAllocations(transactionId);
    ApiResponse.success(res, { allocations }, 'Sale FIFO allocations retrieved');
  }

  async listInventoryOverview(req: Request, res: Response): Promise<void> {
    const result = await this.service.listInventoryOverview(
      req.query as unknown as ListInventoryQuery
    );
    ApiResponse.success(res, result, 'Inventory overview retrieved successfully');
  }

  async getGlobalSummary(_req: Request, res: Response): Promise<void> {
    const summary = await this.service.getGlobalInventorySummary();
    ApiResponse.success(res, { summary }, 'Inventory summary retrieved successfully');
  }

  async getProductInventory(req: Request, res: Response): Promise<void> {
    const { productId } = req.params as ProductIdentifierParam;
    const inventory = await this.service.getProductInventoryDetail(productId);
    ApiResponse.success(res, { inventory }, 'Product inventory retrieved successfully');
  }

  async listProductBatches(req: Request, res: Response): Promise<void> {
    const { productId } = req.params as ProductIdentifierParam;
    const result = await this.service.listProductBatches(
      productId,
      req.query as unknown as ListBatchesQuery
    );
    ApiResponse.success(res, result, 'Product inventory batches retrieved successfully');
  }
}

export const inventoryController = new InventoryController();
