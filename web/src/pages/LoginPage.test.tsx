import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../lib/i18n';
import { LoginPage } from './LoginPage';

type Reply = { status: number; body: unknown };
let routes: Record<string, Reply>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  routes = {
    'GET /api/auth/me': { status: 401, body: { error: { code: 'unauthorized', message: 'Sign in.' } } },
    'GET /api/meta': { status: 200, body: { demoMode: true, timeZone: 'Asia/Jerusalem' } },
  };
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const reply = routes[`${init?.method ?? 'GET'} ${url}`] ?? {
      status: 404,
      body: { error: { code: 'not_found' } },
    };
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function renderLogin(locale: 'ar' | 'en' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial={locale}>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<p>Floor page</p>} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const posts = () =>
  fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');

describe('LoginPage', () => {
  it('explains what is wrong in the app language before calling the server', async () => {
    renderLogin('ar');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));

    const email = screen.getByLabelText('البريد الإلكتروني');
    expect(email).toHaveAccessibleDescription(/هذا الحقل مطلوب/);
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveFocus();
    expect(posts()).toHaveLength(0);

    // The message disappears as soon as the field is edited.
    await userEvent.type(email, 'omar');
    expect(email).not.toHaveAttribute('aria-invalid');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));
    expect(email).toHaveAccessibleDescription(/name@example\.com/);
    expect(posts()).toHaveLength(0);
  });

  it('signs in, sends the CSRF header and leaves the page', async () => {
    routes['POST /api/auth/login'] = {
      status: 200,
      body: { user: { id: 2, email: 'omar@turs.demo', fullName: 'Omar Saleh', role: 'technician' } },
    };
    renderLogin();
    await userEvent.type(screen.getByLabelText('Email'), ' omar@turs.demo ');
    await userEvent.type(screen.getByLabelText('Password'), ' spaced pass ');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Floor page')).toBeInTheDocument();
    const [, init] = posts()[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Turs-Client']).toBe('web');
    // Email is trimmed; the password goes exactly as typed.
    expect(JSON.parse(init.body as string)).toEqual({ email: 'omar@turs.demo', password: ' spaced pass ' });
  });

  it('shows the translated reason when the credentials are wrong', async () => {
    routes['POST /api/auth/login'] = {
      status: 401,
      body: { error: { code: 'invalid_credentials', message: 'Email or password is incorrect.' } },
    };
    renderLogin('ar');
    await userEvent.type(screen.getByLabelText('البريد الإلكتروني'), 'omar@turs.demo');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
  });

  it('offers one-click demo access only when the server is in demo mode', async () => {
    routes['POST /api/auth/demo'] = {
      status: 200,
      body: { user: { id: 1, email: 'supervisor@turs.demo', fullName: 'Lina Haddad', role: 'supervisor' } },
    };
    renderLogin();
    await userEvent.click(await screen.findByRole('button', { name: 'Enter as supervisor' }));
    expect(await screen.findByText('Floor page')).toBeInTheDocument();
    expect(JSON.parse((posts()[0] as [string, RequestInit])[1].body as string)).toEqual({
      role: 'supervisor',
    });
  });

  it('hides demo access otherwise', async () => {
    routes['GET /api/meta'] = { status: 200, body: { demoMode: false, timeZone: 'Asia/Jerusalem' } };
    renderLogin();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/meta', expect.anything()));
    expect(screen.queryByRole('button', { name: 'Enter as supervisor' })).not.toBeInTheDocument();
  });

  it('switches language in place', async () => {
    renderLogin('en');
    await userEvent.click(screen.getByRole('button', { name: 'العربية' }));
    expect(screen.getByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
  });
});
