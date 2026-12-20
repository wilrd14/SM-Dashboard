import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { session, user } from '@/db/schema';
import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

let currentHeaders = new Headers();

vi.mock('next/headers', () => ({
  headers: async () => currentHeaders,
  cookies: async () => ({ set: () => undefined }),
}));

const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 1 });
const db = drizzle(client);
const email = 'settings-session@example.com';

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

describe('deleteUserAction', () => {
  beforeAll(async () => {
    await client`delete from "user" where email = ${email}`;
  });

  afterAll(async () => {
    await client`delete from "user" where email = ${email}`;
    await client.end();
  });

  it('deletes the signed-in user and closes the session', async () => {
    const { auth } = await import('@/modules/auth/auth');
    const { deleteUserAction } = await import('@/modules/settings/actions');

    await auth.api.signUpEmail({
      body: { name: 'Borrar', email, password: 'password-123' },
    });
    const signIn = await auth.api.signInEmail({
      body: { email, password: 'password-123' },
      asResponse: true,
    });
    const cookie = cookieHeader(signIn);
    currentHeaders = new Headers({ cookie });

    const [created] = await db.select().from(user).where(eq(user.email, email));
    expect(created).toBeDefined();
    const userId = created?.id ?? '';
    expect(await db.select().from(session).where(eq(session.userId, userId))).not.toHaveLength(0);

    const signOut = vi.spyOn(auth.api, 'signOut');
    const result = await deleteUserAction({ confirmEmail: email });

    expect(result).toEqual({ ok: true, data: undefined });
    expect(await db.select().from(user).where(eq(user.id, userId))).toHaveLength(0);
    expect(await db.select().from(session).where(eq(session.userId, userId))).toHaveLength(0);
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    // signOut clears the session cookie for the request that deleted the account.
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut.mock.calls[0]?.[0]?.headers).toBe(currentHeaders);
    signOut.mockRestore();
  });

  it('keeps the user and the session when the confirmation email is missing or differs', async () => {
    const { auth } = await import('@/modules/auth/auth');
    const { deleteUserAction } = await import('@/modules/settings/actions');

    await auth.api.signUpEmail({
      body: { name: 'Conservar', email, password: 'password-123' },
    });
    const signIn = await auth.api.signInEmail({
      body: { email, password: 'password-123' },
      asResponse: true,
    });
    const cookie = cookieHeader(signIn);
    currentHeaders = new Headers({ cookie });

    const signOut = vi.spyOn(auth.api, 'signOut');
    const missing = await deleteUserAction({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.code).toBe('VALIDATION');
      expect(missing.error.fields?.confirmEmail).toBeDefined();
    }
    const blank = await deleteUserAction({ confirmEmail: '   ' });
    expect(blank.ok).toBe(false);

    const result = await deleteUserAction({ confirmEmail: 'other@example.com' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION');
    }
    expect(await db.select().from(user).where(eq(user.email, email))).toHaveLength(1);
    expect((await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.email).toBe(
      email,
    );
    expect(signOut).not.toHaveBeenCalled();
    signOut.mockRestore();
  });
});
