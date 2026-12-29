import { z } from 'zod';

export const loginBodySchema = z.object({
  username: z.string().trim().min(3, 'Username must be at least 3 characters').max(100),
  password: z.string().min(1, 'Password is required').max(128),
});

export type LoginInput = z.infer<typeof loginBodySchema>;
