import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { verifyPassword } from '../auth/password.js';
import { currentUser, endSession, requireAuth, startSession, type Role } from '../auth/sessions.js';
import { config } from '../config.js';
import { one } from '../db.js';
import { HttpError, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => config.isTest,
  handler: () => {
    throw new HttpError(429, 'too_many_attempts', 'Too many sign-in attempts. Try again in a minute.');
  },
});

const loginBody = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(200),
});

interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  password_hash: string;
}
const publicUser = (u: UserRow) => ({ id: u.id, email: u.email, fullName: u.full_name, role: u.role });

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = parse(loginBody, req.body);
  const user = await one<UserRow>(
    `select id, email, full_name, role, password_hash
       from users where lower(email) = $1 and is_active`,
    [email],
  );
  // Same response for "no such user" and "wrong password".
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect.');
  }
  await startSession(res, user.id);
  res.json({ user: publicUser(user) });
});

/**
 * One-click sign-in for the seeded demo accounts. Only mounted behaviour when
 * DEMO_MODE=true; otherwise the route answers 404 like any unknown path.
 */
authRouter.post('/demo', async (req, res) => {
  if (!config.demoMode) throw notFound('Route');
  const { role } = parse(z.object({ role: z.enum(['technician', 'supervisor']) }), req.body);
  const user = await one<UserRow>(
    `select id, email, full_name, role, password_hash
       from users
      where role = $1 and is_active and email like '%@turs.demo'
      order by id limit 1`,
    [role],
  );
  if (!user) throw notFound('Demo account');
  await startSession(res, user.id);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', async (req, res) => {
  await endSession(req, res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: currentUser(req) });
});
