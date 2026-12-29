import { z } from 'zod';

export const purchaseFormSchema = z.object({
  product_id: z.string().trim().min(1, 'Select a product'),
  quantity: z.coerce
    .number()
    .int('Quantity must be a whole number')
    .positive('Quantity must be greater than 0'),
  unit_price: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,4})?$/, 'Enter a valid non-negative price (up to 4 decimals)'),
});

export const saleFormSchema = z.object({
  product_id: z.string().trim().min(1, 'Select a product'),
  quantity: z.coerce
    .number()
    .int('Quantity must be a whole number')
    .positive('Quantity must be greater than 0'),
});

export type PurchaseFormValues = z.infer<typeof purchaseFormSchema>;
export type SaleFormValues = z.infer<typeof saleFormSchema>;
