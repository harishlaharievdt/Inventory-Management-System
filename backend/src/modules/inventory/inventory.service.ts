import crypto from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import {
  calculateFifoAllocation,
  calculateInventoryValuation,
  FifoDecimal,
  type InventoryValuationSummary,
} from './fifo.service.js';
import {
  sseInventoryNotifier,
  type IInventoryEventNotifier,
} from '../events/inventory.notifier.js';
import {
  pgInventoryQueryRepository,
  type GlobalInventorySummary,
  type IInventoryQueryRepository,
  type InventoryOverviewItem,
  type ProductInventoryDetail,
} from './inventory.query.repository.js';
import {
  pgInventoryUnitOfWork,
  type InventoryBatchEntity,
  type IInventoryUnitOfWork,
  type LockedProductRecord,
  type SaleBatchAllocationEntity,
  type TransactionEntity,
} from './inventory.repository.js';
import {
  purchaseInputSchema,
  saleInputSchema,
  type ListBatchesQuery,
  type ListInventoryQuery,
  type ListTransactionsQuery,
  type PurchaseInput,
  type SaleInput,
} from './inventory.validation.js';

export interface RecordPurchaseResult {
  duplicate: boolean;
  transaction: TransactionEntity;
  batch: InventoryBatchEntity | null;
  inventorySummary: InventoryValuationSummary | null;
}

export interface RecordSaleResult {
  duplicate: boolean;
  transaction: TransactionEntity;
  allocations: SaleBatchAllocationEntity[];
  inventorySummary: InventoryValuationSummary;
}

export interface ProductInventorySummaryResult {
  product: LockedProductRecord;
  summary: InventoryValuationSummary;
  activeBatches: InventoryBatchEntity[];
}

export class InventoryService {
  constructor(
    private readonly unitOfWork: IInventoryUnitOfWork = pgInventoryUnitOfWork,
    private readonly queryRepo: IInventoryQueryRepository = pgInventoryQueryRepository,
    private readonly notifier: IInventoryEventNotifier = sseInventoryNotifier
  ) {}

  async recordPurchase(rawInput: PurchaseInput): Promise<RecordPurchaseResult> {
    const parsed = purchaseInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw ApiError.badRequest(
        'Invalid purchase payload',
        parsed.error.issues.map((issue) => ({
          field: issue.path.join('.') || 'purchase',
          message: issue.message,
          code: issue.code,
        }))
      );
    }

    const input = parsed.data;
    const eventId = input.event_id ?? crypto.randomUUID();
    const occurredAt = input.occurred_at ? new Date(input.occurred_at) : new Date();
    const totalCost = new FifoDecimal(input.unit_price).mul(input.quantity).toFixed(4);

    const txOutcome = await this.unitOfWork.runInTransaction(async (tx) => {
      const claimed = await tx.claimEvent(eventId, 'purchase');
      if (!claimed) {
        const existingTx = await tx.findTransactionByEventId(eventId);
        if (!existingTx) {
          throw ApiError.conflict(`Duplicate event_id "${eventId}" already exists`, [
            { field: 'event_id', message: 'Event already processed', code: 'DUPLICATE_EVENT' },
          ]);
        }

        const batches = await tx.lockAvailableBatchesForProduct(existingTx.product_id);
        return {
          result: {
            duplicate: true,
            transaction: existingTx,
            batch: null,
            inventorySummary: calculateInventoryValuation(batches),
          } satisfies RecordPurchaseResult,
          productMeta: null,
        };
      }

      const product = await tx.lockProductByIdentifier(input.product_id);
      if (!product) {
        throw ApiError.notFound(`Product "${input.product_id}" not found`, [
          { field: 'product_id', message: 'Product does not exist', code: 'PRODUCT_NOT_FOUND' },
        ]);
      }

      if (!product.is_active) {
        throw ApiError.conflict(`Product "${product.product_id}" is inactive`, [
          {
            field: 'product_id',
            message: 'Cannot purchase inactive product',
            code: 'PRODUCT_INACTIVE',
          },
        ]);
      }

      const transaction = await tx.insertTransaction({
        event_id: eventId,
        product_id: product.id,
        transaction_type: 'purchase',
        quantity: input.quantity,
        total_cost: totalCost,
        occurred_at: occurredAt,
      });

      const batch = await tx.insertBatch({
        product_id: product.id,
        purchase_transaction_id: transaction.id,
        purchased_quantity: input.quantity,
        remaining_quantity: input.quantity,
        unit_cost: input.unit_price,
        purchased_at: occurredAt,
      });

      const activeBatches = await tx.lockAvailableBatchesForProduct(product.id);
      const inventorySummary = calculateInventoryValuation(activeBatches);

      await tx.markEventProcessed(eventId);

      return {
        result: {
          duplicate: false,
          transaction,
          batch,
          inventorySummary,
        } satisfies RecordPurchaseResult,
        productMeta: product,
      };
    });

    // Notify connected SSE clients ONLY AFTER DB transaction commits successfully
    if (!txOutcome.result.duplicate && txOutcome.productMeta) {
      this.notifier.notifyTransactionCommitted({
        transaction_id: txOutcome.result.transaction.id,
        event_id: txOutcome.result.transaction.event_id,
        product_uuid: txOutcome.productMeta.id,
        product_code: txOutcome.productMeta.product_id,
        product_name: txOutcome.productMeta.name,
        transaction_type: 'purchase',
        quantity: txOutcome.result.transaction.quantity,
        fifo_total_cost: txOutcome.result.transaction.total_cost,
        occurred_at: txOutcome.result.transaction.occurred_at.toISOString(),
        current_quantity: txOutcome.result.inventorySummary.totalQuantity,
        total_inventory_cost: txOutcome.result.inventorySummary.totalValue,
        average_cost_per_unit: txOutcome.result.inventorySummary.averageUnitCost,
      });
    }

    return txOutcome.result;
  }

  async recordSale(rawInput: SaleInput): Promise<RecordSaleResult> {
    const parsed = saleInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw ApiError.badRequest(
        'Invalid sale payload',
        parsed.error.issues.map((issue) => ({
          field: issue.path.join('.') || 'sale',
          message: issue.message,
          code: issue.code,
        }))
      );
    }

    const input = parsed.data;
    const eventId = input.event_id ?? crypto.randomUUID();
    const occurredAt = input.occurred_at ? new Date(input.occurred_at) : new Date();

    const txOutcome = await this.unitOfWork.runInTransaction(async (tx) => {
      const claimed = await tx.claimEvent(eventId, 'sale');
      if (!claimed) {
        const existingTx = await tx.findTransactionByEventId(eventId);
        if (!existingTx) {
          throw ApiError.conflict(`Duplicate event_id "${eventId}" already exists`, [
            { field: 'event_id', message: 'Event already processed', code: 'DUPLICATE_EVENT' },
          ]);
        }

        const existingAllocations = await tx.getSaleAllocationsByTransactionId(existingTx.id);
        const remainingBatches = await tx.lockAvailableBatchesForProduct(existingTx.product_id);
        return {
          result: {
            duplicate: true,
            transaction: existingTx,
            allocations: existingAllocations,
            inventorySummary: calculateInventoryValuation(remainingBatches),
          } satisfies RecordSaleResult,
          productMeta: null,
        };
      }

      // Lock product row first to serialize concurrent sales/purchases for the same product
      const product = await tx.lockProductByIdentifier(input.product_id);
      if (!product) {
        throw ApiError.notFound(`Product "${input.product_id}" not found`, [
          { field: 'product_id', message: 'Product does not exist', code: 'PRODUCT_NOT_FOUND' },
        ]);
      }

      if (!product.is_active) {
        throw ApiError.conflict(`Product "${product.product_id}" is inactive`, [
          {
            field: 'product_id',
            message: 'Cannot sell inactive product',
            code: 'PRODUCT_INACTIVE',
          },
        ]);
      }

      // Fetch and lock active batches in strict deterministic FIFO order
      const availableBatches = await tx.lockAvailableBatchesForProduct(product.id);

      const fifoResult = calculateFifoAllocation(availableBatches, input.quantity);

      const saleTransaction = await tx.insertTransaction({
        event_id: eventId,
        product_id: product.id,
        transaction_type: 'sale',
        quantity: input.quantity,
        total_cost: fifoResult.totalSaleCost,
        occurred_at: occurredAt,
      });

      for (const allocation of fifoResult.allocations) {
        await tx.updateBatchRemainingQuantity(
          allocation.inventory_batch_id,
          allocation.new_remaining_quantity,
          allocation.quantity_consumed
        );
      }

      const persistedAllocations = await tx.insertSaleAllocations(
        fifoResult.allocations.map((allocation) => ({
          sale_transaction_id: saleTransaction.id,
          inventory_batch_id: allocation.inventory_batch_id,
          quantity_consumed: allocation.quantity_consumed,
          unit_cost: allocation.unit_cost,
          total_cost: allocation.total_cost,
        }))
      );

      await tx.markEventProcessed(eventId);

      return {
        result: {
          duplicate: false,
          transaction: saleTransaction,
          allocations: persistedAllocations,
          inventorySummary: {
            totalQuantity: fifoResult.remainingQuantity,
            totalValue: fifoResult.remainingInventoryCost,
            averageUnitCost: fifoResult.averageRemainingCost,
          },
        } satisfies RecordSaleResult,
        productMeta: product,
      };
    });

    // Notify connected SSE clients ONLY AFTER DB transaction commits successfully
    if (!txOutcome.result.duplicate && txOutcome.productMeta) {
      this.notifier.notifyTransactionCommitted({
        transaction_id: txOutcome.result.transaction.id,
        event_id: txOutcome.result.transaction.event_id,
        product_uuid: txOutcome.productMeta.id,
        product_code: txOutcome.productMeta.product_id,
        product_name: txOutcome.productMeta.name,
        transaction_type: 'sale',
        quantity: txOutcome.result.transaction.quantity,
        fifo_total_cost: txOutcome.result.transaction.total_cost,
        occurred_at: txOutcome.result.transaction.occurred_at.toISOString(),
        current_quantity: txOutcome.result.inventorySummary.totalQuantity,
        total_inventory_cost: txOutcome.result.inventorySummary.totalValue,
        average_cost_per_unit: txOutcome.result.inventorySummary.averageUnitCost,
      });
    }

    return txOutcome.result;
  }

  async getProductInventorySummary(identifier: string): Promise<ProductInventorySummaryResult> {
    const product = await this.unitOfWork.findProductByIdentifier(identifier);
    if (!product) {
      throw ApiError.notFound(`Product "${identifier}" not found`, [
        { field: 'productId', message: 'Product does not exist', code: 'PRODUCT_NOT_FOUND' },
      ]);
    }

    const activeBatches = await this.unitOfWork.getActiveBatchesForProduct(product.id);
    const summary = calculateInventoryValuation(activeBatches);

    return {
      product,
      summary,
      activeBatches,
    };
  }

  async listTransactions(query: ListTransactionsQuery): Promise<{
    items: TransactionEntity[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { items, total } = await this.unitOfWork.listTransactions(query);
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

  async getSaleAllocations(saleTransactionId: string): Promise<SaleBatchAllocationEntity[]> {
    return this.unitOfWork.getSaleAllocations(saleTransactionId);
  }

  async listInventoryOverview(query: ListInventoryQuery): Promise<{
    items: InventoryOverviewItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { items, total } = await this.queryRepo.listInventoryOverview(query);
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

  async getGlobalInventorySummary(): Promise<GlobalInventorySummary> {
    return this.queryRepo.getGlobalSummary();
  }

  async getProductInventoryDetail(productIdentifier: string): Promise<ProductInventoryDetail> {
    const detail = await this.queryRepo.getProductInventory(productIdentifier);
    if (!detail) {
      throw ApiError.notFound(`Product "${productIdentifier}" not found`, [
        { field: 'productId', message: 'Product does not exist', code: 'PRODUCT_NOT_FOUND' },
      ]);
    }
    return detail;
  }

  async listProductBatches(
    productIdentifier: string,
    query: ListBatchesQuery
  ): Promise<{
    product: ProductInventoryDetail;
    items: InventoryBatchEntity[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const product = await this.getProductInventoryDetail(productIdentifier);
    const { items, total } = await this.queryRepo.listProductBatches(product.id, query);
    return {
      product,
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }
}

export const inventoryService = new InventoryService();
