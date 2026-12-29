import { Decimal } from 'decimal.js';
import { z } from 'zod';

const QUANTITY_SCHEMA = z
  .union([
    z.number().int('Quantity must be an integer'),
    z
      .string()
      .trim()
      .regex(/^\d+$/, 'Quantity must be a positive integer')
      .transform((val) => Number(val)),
  ])
  .refine((val) => Number.isSafeInteger(val) && val > 0, {
    error: 'Quantity must be a positive safe integer greater than 0',
  });

const UNIT_PRICE_SCHEMA = z
  .union([
    z.number().nonnegative('unit_price must be >= 0'),
    z
      .string()
      .trim()
      .regex(
        /^\d+(\.\d{1,4})?$/,
        'unit_price must be a non-negative decimal with up to 4 decimals'
      ),
  ])
  .transform((val) => {
    const dec = new Decimal(val);
    if (dec.isNaN() || !dec.isFinite() || dec.isNegative()) {
      throw new Error('Invalid unit_price');
    }
    return dec.toFixed(4);
  });

export const purchaseInputSchema = z.object({
  event_id: z.string().trim().min(1).max(128).optional(),
  product_id: z.string().trim().min(1, 'product_id is required').max(64),
  quantity: QUANTITY_SCHEMA,
  unit_price: UNIT_PRICE_SCHEMA,
  occurred_at: z.iso.datetime({ offset: true }).optional(),
});

export const saleInputSchema = z.object({
  event_id: z.string().trim().min(1).max(128).optional(),
  product_id: z.string().trim().min(1, 'product_id is required').max(64),
  quantity: QUANTITY_SCHEMA,
  occurred_at: z.iso.datetime({ offset: true }).optional(),
});

export const productIdentifierParamSchema = z.object({
  productId: z.string().trim().min(1).max(64),
});

export const transactionIdParamSchema = z.object({
  transactionId: z.uuid('transactionId must be a valid UUID'),
});

export const listTransactionsQuerySchema = z.object({
  product_id: z.string().trim().min(1).max(64).optional(),
  transaction_type: z.enum(['purchase', 'sale']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const listInventoryQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  is_active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  in_stock_only: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  sort_by: z
    .enum([
      'product_id',
      'product_name',
      'current_quantity',
      'total_inventory_cost',
      'average_cost_per_unit',
    ])
    .default('product_id'),
  sort_order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const listBatchesQuerySchema = z.object({
  include_exhausted: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  sort_by: z
    .enum(['purchased_at', 'remaining_quantity', 'unit_cost', 'created_at'])
    .default('purchased_at'),
  sort_order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PurchaseInput = z.infer<typeof purchaseInputSchema>;
export type SaleInput = z.infer<typeof saleInputSchema>;
export type ProductIdentifierParam = z.infer<typeof productIdentifierParamSchema>;
export type TransactionIdParam = z.infer<typeof transactionIdParamSchema>;
export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;
export type ListInventoryQuery = z.infer<typeof listInventoryQuerySchema>;
export type ListBatchesQuery = z.infer<typeof listBatchesQuerySchema>;
