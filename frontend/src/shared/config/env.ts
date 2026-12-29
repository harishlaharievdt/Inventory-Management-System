import { z } from 'zod';

const clientEnvSchema = z.object({
  VITE_API_BASE_URL: z.url().default('http://localhost:4000/api'),
  VITE_APP_NAME: z.string().min(1).default('Inventory Management System'),
});

const parsed = clientEnvSchema.safeParse({
  VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL,
  VITE_APP_NAME: import.meta.env.VITE_APP_NAME,
});

if (!parsed.success) {
  throw new Error('Invalid frontend environment configuration');
}

export const clientEnv = parsed.data;
