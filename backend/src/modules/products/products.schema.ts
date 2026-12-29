import { z } from 'zod';

export const productIdParamSchema = z.object({
  id: z.uuid('Product id must be a valid UUID'),
});

export const createProductBodySchema = z.object({
  product_id: z
    .string()
    .trim()
    .min(2, 'product_id must be at least 2 characters')
    .max(64, 'product_id must be at most 64 characters')
    .regex(
      /^[A-Za-z0-9_-]+$/,
      'product_id may only contain letters, numbers, underscores, and hyphens'
    ),
  name: z.string().trim().min(2, 'Product name must be at least 2 characters').max(255),
  sku: z.string().trim().min(2, 'SKU must be at least 2 characters').max(100),
  description: z.string().trim().max(2000).nullable().optional(),
  unit: z.string().trim().min(1, 'Unit is required').max(32).default('pcs'),
  is_active: z.boolean().optional().default(true),
});

export const updateProductBodySchema = z
  .object({
    product_id: z
      .string()
      .trim()
      .min(2, 'product_id must be at least 2 characters')
      .max(64)
      .regex(
        /^[A-Za-z0-9_-]+$/,
        'product_id may only contain letters, numbers, underscores, and hyphens'
      )
      .optional(),
    name: z
      .string()
      .trim()
      .min(2, 'Product name must be at least 2 characters')
      .max(255)
      .optional(),
    sku: z.string().trim().min(2, 'SKU must be at least 2 characters').max(100).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    unit: z.string().trim().min(1).max(32).optional(),
    is_active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field must be provided to update a product',
  });

export const listProductsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  is_active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export type ProductIdParam = z.infer<typeof productIdParamSchema>;
export type CreateProductInput = z.infer<typeof createProductBodySchema>;
export type UpdateProductInput = z.infer<typeof updateProductBodySchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
