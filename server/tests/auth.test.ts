import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '../src/db.js';
import { Client, closeDb, freshSchema, loadFixture, PASSWORD } from './helpers.js';

beforeAll(freshSchema);
beforeEach(loadFixture);
afterAll(closeDb);

describe('authentication', () => {
  it('signs in with the right password and remembers the session', async () => {
    const client = Client.anonymous();
    const login = await client.post('/api/auth/login', {
      email: 'A@Turs.Demo ', // case and stray whitespace are forgiven
      password: PASSWORD,
    });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ email: 'a@turs.demo', role: 'technician' });
    expect(login.body.user).not.toHaveProperty('password_hash');

    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.fullName).toBe('Omar Saleh');
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const client = Client.anonymous();
    const wrong = await client.post('/api/auth/login', { email: 'a@turs.demo', password: 'nope-nope' });
    const unknown = await client.post('/api/auth/login', { email: 'ghost@turs.demo', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.error.code).toBe('invalid_credentials');
  });

  it('stores only a digest of the session token and sets a hardened cookie', async () => {
    const client = Client.anonymous();
    const login = await client.post('/api/auth/login', { email: 'a@turs.demo', password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const token = /turs_session=([^;]+)/.exec(cookie)![1]!;
    const [session] = await query<{ token_hash: string }>('select token_hash from sessions');
    expect(session!.token_hash).toHaveLength(64);
    expect(session!.token_hash).not.toBe(token);
  });

  it('rejects requests without a session, after logout, and after expiry', async () => {
    expect((await Client.anonymous().get('/api/work-orders')).status).toBe(401);

    const client = await Client.as('a@turs.demo');
    expect((await client.get('/api/work-orders')).status).toBe(200);
    await query(`update sessions set expires_at = now() - interval '1 minute'`);
    expect((await client.get('/api/work-orders')).status).toBe(401);

    const again = await Client.as('a@turs.demo');
    expect((await again.post('/api/auth/logout')).status).toBe(204);
    expect((await again.get('/api/auth/me')).status).toBe(401);
  });

  it('locks out deactivated accounts immediately', async () => {
    const client = await Client.as('a@turs.demo');
    await query(`update users set is_active = false where email = 'a@turs.demo'`);
    expect((await client.get('/api/auth/me')).status).toBe(401);
    const retry = await Client.anonymous().post('/api/auth/login', {
      email: 'a@turs.demo',
      password: PASSWORD,
    });
    expect(retry.status).toBe(401);
  });

  it('refuses state-changing requests that lack the client header', async () => {
    const { default: request } = await import('supertest');
    const { app } = await import('./helpers.js');
    const res = await request(app).post('/api/auth/login').send({ email: 'a@turs.demo', password: PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('missing_client_header');
  });

  it('validates the login payload field by field', async () => {
    const res = await Client.anonymous().post('/api/auth/login', { email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation');
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'password']);
  });
});

describe('demo sign-in', () => {
  it('signs in the seeded account for a role when DEMO_MODE is on', async () => {
    const client = Client.anonymous();
    const res = await client.post('/api/auth/demo', { role: 'supervisor' });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('supervisor');
    expect((await client.get('/api/auth/me')).body.user.email).toBe('supervisor@turs.demo');
  });

  it('does not exist when DEMO_MODE is off', async () => {
    vi.stubEnv('DEMO_MODE', 'false');
    vi.resetModules();
    const { createApp } = await import('../src/app.js');
    const { pool } = await import('../src/db.js');
    const { default: request } = await import('supertest');
    try {
      const res = await request(createApp())
        .post('/api/auth/demo')
        .set('X-Turs-Client', 'web')
        .send({ role: 'supervisor' });
      expect(res.status).toBe(404);
      const meta = await request(createApp()).get('/api/meta');
      expect(meta.body.demoMode).toBe(false);
    } finally {
      await pool.end();
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
