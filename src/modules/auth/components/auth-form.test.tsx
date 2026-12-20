import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@/modules/auth/client', () => ({
  authClient: { signIn: { email: vi.fn() }, signUp: { email: vi.fn() } },
}));

const { AuthForm } = await import('./auth-form');

describe('AuthForm', () => {
  it('renders the login form with labelled fields and a link to register', () => {
    const html = renderToStaticMarkup(<AuthForm mode="login" />);

    expect(html).toContain('<h1');
    expect(html).toContain('Iniciar sesión');
    expect(html).toMatch(/<label[^>]*for="email"/);
    expect(html).toMatch(/<label[^>]*for="password"/);
    expect(html).toMatch(/autocomplete="current-password"/i);
    expect(html).toContain('href="/register"');
    expect(html).not.toContain('Mínimo 10 caracteres');
  });

  it('links the password hint with aria-describedby on register', () => {
    const html = renderToStaticMarkup(<AuthForm mode="register" />);

    expect(html).toContain('Crear cuenta');
    expect(html).toContain('id="password-hint"');
    expect(html).toContain('aria-describedby="password-hint"');
    expect(html).toMatch(/autocomplete="new-password"/i);
    expect(html).toContain('href="/login"');
  });

  it('keeps next in the link to the other page and shows the notice', () => {
    const html = renderToStaticMarkup(
      <AuthForm mode="login" next="/accounts" notice="Tu sesión ha caducado." />,
    );

    expect(html).toContain('href="/register?next=%2Faccounts"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Tu sesión ha caducado.');
  });
});
