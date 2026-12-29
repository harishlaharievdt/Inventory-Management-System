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

export const transactionIdParamSchema = z.object({
  id: z.uuid('Transaction id must be a valid UUID'),
});

export const listTransactionsLedgerQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    product_id: z.string().trim().min(1).max(64).optional(),
    transaction_type: z.enum(['purchase', 'sale']).optional(),
    start_date: dateFilterSchema.optional(),
    end_date: dateFilterSchema.optional(),
    sort_by: z
      .enum(['occurred_at', 'processed_at', 'quantity', 'total_cost'])
      .default('occurred_at'),
    sort_order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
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
      search?: string | undefined;
      product_id?: string | undefined;
      transaction_type?: 'purchase' | 'sale' | undefined;
      start_date?: string | undefined;
      end_date?: string | undefined;
      sort_by: 'occurred_at' | 'processed_at' | 'quantity' | 'total_cost';
      sort_order: 'asc' | 'desc';
      page: number;
      limit: number;
    } => ({
      ...data,
      start_date: data.start_date ? normalizeDateBoundary(data.start_date, 'start') : undefined,
      end_date: data.end_date ? normalizeDateBoundary(data.end_date, 'end') : undefined,
    })
  );

export type TransactionIdParam = z.infer<typeof transactionIdParamSchema>;
export type ListTransactionsLedgerQuery = z.infer<typeof listTransactionsLedgerQuerySchema>;
