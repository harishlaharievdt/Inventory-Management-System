import { z } from 'zod';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function normalizeDateBoundary(value: string, bound: 'start' | 'end'): string {
  if (DATE_ONLY_REGEX.test(value)) {
    return bound === 'start' ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`;
  }
  return value;
}

const dateFilterSchema = z
  .string()
  .trim()
  .refine(
    (val) => DATE_ONLY_REGEX.test(val) || z.iso.datetime({ offset: true }).safeParse(val).success,
    { error: 'Date must be YYYY-MM-DD or an ISO-8601 datetime with timezone offset' }
  );

export const stockOverviewQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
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
    .default('total_inventory_cost'),
  sort_order: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const recentTransactionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  transaction_type: z.enum(['purchase', 'sale']).optional(),
  product_id: z.string().trim().min(1).max(64).optional(),
});

export const inventoryValuationQuerySchema = z
  .object({
    product_id: z.string().trim().min(1).max(64).optional(),
    start_date: dateFilterSchema.optional(),
    end_date: dateFilterSchema.optional(),
  })
  .refine(
    (data) => {
      if (!data.start_date || !data.end_date) return true;
      const startMs = new Date(normalizeDateBoundary(data.start_date, 'start')).getTime();
      const endMs = new Date(normalizeDateBoundary(data.end_date, 'end')).getTime();
      return startMs <= endMs;
    },
    {
      error: 'start_date must be less than or equal to end_date',
      path: ['start_date'],
    }
  )
  .transform(
    (
      data
    ): {
      product_id?: string | undefined;
      start_date?: string | undefined;
      end_date?: string | undefined;
    } => ({
      ...data,
      start_date: data.start_date ? normalizeDateBoundary(data.start_date, 'start') : undefined,
      end_date: data.end_date ? normalizeDateBoundary(data.end_date, 'end') : undefined,
    })
  );

export type StockOverviewQuery = z.infer<typeof stockOverviewQuerySchema>;
export type RecentTransactionsQuery = z.infer<typeof recentTransactionsQuerySchema>;
export type InventoryValuationQuery = z.infer<typeof inventoryValuationQuerySchema>;
