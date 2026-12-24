import { z } from 'zod';

export const platformSchema = z.enum([
  'instagram',
  'facebook',
  'x',
  'linkedin',
  'tiktok',
  'youtube',
  'mock',
]);

export const disconnectAccountSchema = z.object({ accountId: z.uuid() });

/** `?accountId=` on `/api/connect/[platform]`; empty means a new connection. */
export const connectQuerySchema = z.object({ accountId: z.uuid().optional() });

/** Query the network sends back to the callback. `error` is set when the user cancels. */
export const callbackQuerySchema = z.object({
  code: z.string().min(1).max(4096).optional(),
  state: z.string().min(1).max(512).optional(),
  error: z.string().max(512).optional(),
});

/** Contents of the signed `oauth_state` cookie. */
export const oauthStatePayloadSchema = z.object({
  v: z.literal(1),
  state: z.string().min(1),
  codeVerifier: z.string().min(43).max(128),
  platform: platformSchema,
  userId: z.string().min(1),
  accountId: z.uuid().optional(),
  exp: z.number().int(),
});

/** An account a network returned after the code exchange. Validated before it is saved. */
export const authorizedAccountSchema = z.object({
  tokens: z.object({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1).optional(),
    expiresAt: z.date().optional(),
    scopes: z.array(z.string()),
  }),
  profile: z.object({
    externalId: z.string().min(1).max(255),
    handle: z.string().min(1).max(255),
    displayName: z.string().min(1).max(255),
    avatarUrl: z.url().optional(),
    profileUrl: z.url(),
  }),
});
