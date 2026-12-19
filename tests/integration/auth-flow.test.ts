import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { user } from '@/db/schema';
import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock('next/headers', () => ({
  headers: async () => currentHeaders,
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));

let currentHeaders = new Headers();

const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;

function cookieHeader(response: Response): string {
  const cookies = response.headers.getSetCookie();
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
}

describe('authentication flow', () => {
  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  beforeAll(async () => {
    await client`delete from "user" where email like 'auth-flow-%'`;
  });

  it('registers, logs in, keeps a valid session and invalidates it on logout', async () => {
    const { auth } = await import('@/modules/auth/auth');
    const email = 'auth-flow-user@example.com';
    await client`delete from "user" where email = ${email}`;

    const signUp = await auth.api.signUpEmail({
      body: {
        name: 'Flujo',
        email,
        password: 'password-123',
        timezone: 'America/Santo_Domingo',
      },
      asResponse: true,
    });
    expect(signUp.status).toBe(200);

    const [created] = await db.select().from(user).where(eq(user.email, email));
    expect(created?.timezone).toBe('America/Santo_Domingo');

    const signIn = await auth.api.signInEmail({
      body: { email, password: 'password-123' },
      asResponse: true,
    });
    expect(signIn.status).toBe(200);
    const cookie = cookieHeader(signIn);
    expect(cookie).toContain('session');

    const sessionResponse = await auth.api.getSession({
      headers: new Headers({ cookie }),
    });
    expect(sessionResponse?.user.email).toBe(email);

    const signOut = await auth.api.signOut({
      headers: new Headers({ cookie }),
      asResponse: true,
    });
    expect(signOut.status).toBe(200);

    const afterLogout = await auth.api.getSession({
      headers: new Headers({ cookie }),
    });
    expect(afterLogout).toBeNull();

  });

  it('returns an identifiable error when the email is already registered', async () => {
    const { auth } = await import('@/modules/auth/auth');
    const email = 'auth-flow-dup@example.com';
    await client`delete from "user" where email = ${email}`;
    await auth.api.signUpEmail({
      body: { name: 'Dup', email, password: 'password-123' },
    });

    const duplicate = await auth.api.signUpEmail({
      body: { name: 'Dup', email, password: 'password-123' },
      asResponse: true,
    });
    expect(duplicate.status).toBeGreaterThanOrEqual(400);
    const body = (await duplicate.json()) as { code?: string; message?: string };
    expect(`${body.code ?? ''} ${body.message ?? ''}`).toMatch(/exist/i);
  });

  it('returns the same generic error for a wrong email and a wrong password', async () => {
    const { auth } = await import('@/modules/auth/auth');
    const email = 'auth-flow-login@example.com';
    await client`delete from "user" where email = ${email}`;
    await auth.api.signUpEmail({
      body: { name: 'Login', email, password: 'password-123' },
    });

    const wrongPassword = await auth.api.signInEmail({
      body: { email, password: 'wrong-password' },
      asResponse: true,
    });
    const unknownEmail = await auth.api.signInEmail({
      body: { email: 'auth-flow-missing@example.com', password: 'password-123' },
      asResponse: true,
    });

    expect(wrongPassword.status).toBe(unknownEmail.status);
    const first = (await wrongPassword.json()) as { code?: string; message?: string };
    const second = (await unknownEmail.json()) as { code?: string; message?: string };
    expect(first.code).toBe(second.code);
    expect(first.message).toBe(second.message);
  });

  it('stores UTC when the registration timezone is invalid', async () => {
    const { auth } = await import('@/modules/auth/auth');
    const email = 'auth-flow-tz@example.com';
    await client`delete from "user" where email = ${email}`;
    await auth.api.signUpEmail({
      body: {
        name: 'Zona',
        email,
        password: 'password-123',
        timezone: 'Not/AZone',
      },
    });
    const [created] = await db.select().from(user).where(eq(user.email, email));
    expect(created?.timezone).toBe('UTC');
  });

  it('requireUser redirects pages and returns UNAUTHORIZED for actions', async () => {
    const { requireUser } = await import('@/modules/auth/session');
    currentHeaders = new Headers();

    await expect(requireUser({ next: '/dashboard' })).rejects.toThrow('REDIRECT:/login?next=%2Fdashboard');

    const action = await requireUser({ mode: 'action' });
    expect(action).toEqual({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });

    const { auth } = await import('@/modules/auth/auth');
    const email = 'auth-flow-session@example.com';
    await client`delete from "user" where email = ${email}`;
    await auth.api.signUpEmail({
      body: { name: 'Sesion', email, password: 'password-123' },
    });
    const signIn = await auth.api.signInEmail({
      body: { email, password: 'password-123' },
      asResponse: true,
    });
    currentHeaders = new Headers({ cookie: cookieHeader(signIn) });
    const signedIn = await requireUser({ mode: 'action' });
    expect(signedIn.ok).toBe(true);
    if (signedIn.ok) {
      expect(signedIn.data.user.email).toBe(email);
    }
  });
});
