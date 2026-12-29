import { z } from 'zod';

export const productFormSchema = z.object({
  product_id: z
    .string()
    .trim()
    .min(2, 'Product ID must be at least 2 characters')
    .max(64, 'Product ID must be at most 64 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'Only letters, numbers, underscores, and hyphens allowed'),
  name: z.string().trim().min(2, 'Product name must be at least 2 characters').max(255),
  sku: z.string().trim().min(2, 'SKU must be at least 2 characters').max(100),
  description: z.string().trim().max(2000).optional(),
  unit: z.string().trim().min(1, 'Unit is required').max(32),
  is_active: z.boolean(),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
