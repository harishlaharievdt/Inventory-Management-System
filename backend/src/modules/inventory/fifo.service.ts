import { Decimal } from 'decimal.js';
import { ApiError } from '../../utils/ApiError.js';

export const FifoDecimal = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export interface FifoBatchSnapshot {
  id: string;
  remaining_quantity: number;
  unit_cost: string;
  purchased_at: Date;
  created_at: Date;
}

export interface FifoBatchAllocationPlan {
  inventory_batch_id: string;
  quantity_consumed: number;
  unit_cost: string;
  total_cost: string;
  previous_remaining_quantity: number;
  new_remaining_quantity: number;
}

export interface FifoCalculationResult {
  requestedQuantity: number;
  totalConsumedQuantity: number;
  totalSaleCost: string;
  remainingQuantity: number;
  remainingInventoryCost: string;
  averageRemainingCost: string;
  allocations: FifoBatchAllocationPlan[];
}

export interface InventoryValuationSummary {
  totalQuantity: number;
  totalValue: string;
  averageUnitCost: string;
}

/**
 * Sorts batches deterministically in FIFO order:
 * purchased_at ASC -> created_at ASC -> id ASC
 */
export function sortBatchesFifo<T extends FifoBatchSnapshot>(batches: readonly T[]): T[] {
  return [...batches].sort((a, b) => {
    const purchasedDiff = a.purchased_at.getTime() - b.purchased_at.getTime();
    if (purchasedDiff !== 0) return purchasedDiff;

    const createdDiff = a.created_at.getTime() - b.created_at.getTime();
    if (createdDiff !== 0) return createdDiff;

    return a.id.localeCompare(b.id);
  });
}

/**
 * Calculates remaining stock quantity, total inventory value, and weighted average cost
 * using exact arbitrary-precision decimal arithmetic.
 */
export function calculateInventoryValuation(
  batches: readonly Pick<FifoBatchSnapshot, 'remaining_quantity' | 'unit_cost'>[]
): InventoryValuationSummary {
  let totalQuantity = 0;
  let totalValueDec = new FifoDecimal(0);

  for (const batch of batches) {
    if (batch.remaining_quantity <= 0) continue;
    totalQuantity += batch.remaining_quantity;
    const batchValue = new FifoDecimal(batch.unit_cost).mul(batch.remaining_quantity);
    totalValueDec = totalValueDec.add(batchValue);
  }

  const averageCostDec = totalQuantity > 0 ? totalValueDec.div(totalQuantity) : new FifoDecimal(0);

  return {
    totalQuantity,
    totalValue: totalValueDec.toFixed(4),
    averageUnitCost: averageCostDec.toFixed(4),
  };
}

/**
 * Pure FIFO allocation algorithm.
 * Consumes oldest available batches first and computes exact cost allocations via decimal.js.
 */
export function calculateFifoAllocation(
  batches: readonly FifoBatchSnapshot[],
  requestedQuantity: number
): FifoCalculationResult {
  if (!Number.isSafeInteger(requestedQuantity) || requestedQuantity <= 0) {
    throw ApiError.badRequest('Sale quantity must be a positive integer', [
      {
        field: 'quantity',
        message: 'Quantity must be greater than 0',
        code: 'INVALID_QUANTITY',
      },
    ]);
  }

  const orderedBatches = sortBatchesFifo(batches).filter((batch) => batch.remaining_quantity > 0);

  const totalAvailable = orderedBatches.reduce((sum, batch) => sum + batch.remaining_quantity, 0);

  if (totalAvailable < requestedQuantity) {
    throw ApiError.conflict(
      `Insufficient stock: requested ${String(requestedQuantity)}, available ${String(totalAvailable)}`,
      [
        {
          field: 'quantity',
          message: `Only ${String(totalAvailable)} units available in stock`,
          code: 'INSUFFICIENT_STOCK',
        },
      ]
    );
  }

  let remainingToConsume = requestedQuantity;
  let totalSaleCostDec = new FifoDecimal(0);
  const allocations: FifoBatchAllocationPlan[] = [];
  const postSaleBatches: Array<{ remaining_quantity: number; unit_cost: string }> = [];

  for (const batch of orderedBatches) {
    if (remainingToConsume === 0) {
      postSaleBatches.push({
        remaining_quantity: batch.remaining_quantity,
        unit_cost: batch.unit_cost,
      });
      continue;
    }

    const consumed = Math.min(remainingToConsume, batch.remaining_quantity);
    const newRemaining = batch.remaining_quantity - consumed;

    const unitCostDec = new FifoDecimal(batch.unit_cost);
    const allocationCostDec = unitCostDec.mul(consumed);
    totalSaleCostDec = totalSaleCostDec.add(allocationCostDec);

    allocations.push({
      inventory_batch_id: batch.id,
      quantity_consumed: consumed,
      unit_cost: unitCostDec.toFixed(4),
      total_cost: allocationCostDec.toFixed(4),
      previous_remaining_quantity: batch.remaining_quantity,
      new_remaining_quantity: newRemaining,
    });

    if (newRemaining > 0) {
      postSaleBatches.push({
        remaining_quantity: newRemaining,
        unit_cost: batch.unit_cost,
      });
    }

    remainingToConsume -= consumed;
  }

  const valuationAfterSale = calculateInventoryValuation(postSaleBatches);

  return {
    requestedQuantity,
    totalConsumedQuantity: requestedQuantity,
    totalSaleCost: totalSaleCostDec.toFixed(4),
    remainingQuantity: valuationAfterSale.totalQuantity,
    remainingInventoryCost: valuationAfterSale.totalValue,
    averageRemainingCost: valuationAfterSale.averageUnitCost,
    allocations,
  };
}
