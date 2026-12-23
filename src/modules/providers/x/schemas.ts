import { z } from 'zod';

// https://docs.x.com/fundamentals/authentication/oauth-2-0/oauth-1-0a-token-exchange
export const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});
