import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { one, query } from '../db.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export const SESSION_COOKIE = 'turs_session';

export type Role = 'technician' | 'supervisor';
export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: Role;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/',
    maxAge: config.sessionTtlHours * 3_600_000,
  };
}

/** Create a session row and set the cookie. The raw token never touches the database. */
export async function startSession(res: Response, userId: number): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await query(
    `insert into sessions (user_id, token_hash, expires_at)
     values ($1, $2, now() + make_interval(hours => $3))`,
    [userId, digest(token), config.sessionTtlHours],
  );
  // Opportunistic clean-up keeps the table small without a scheduler.
  await query('delete from sessions where expires_at < now()');
  res.cookie(SESSION_COOKIE, token, cookieOptions());
}

export async function endSession(req: Request, res: Response): Promise<void> {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token === 'string') {
    await query('delete from sessions where token_hash = $1', [digest(token)]);
  }
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
}

/** Attach `req.user` when the request carries a valid, unexpired session. */
export async function loadUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token === 'string' && token.length > 0) {
    const row = await one<{ id: number; email: string; full_name: string; role: Role }>(
      `select u.id, u.email, u.full_name, u.role
         from sessions s
         join users u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > now() and u.is_active`,
      [digest(token)],
    );
    if (row) req.user = { id: row.id, email: row.email, fullName: row.full_name, role: row.role };
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) throw unauthorized();
  next();
}

export function requireRole(role: Role) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw unauthorized();
    if (req.user.role !== role) {
      throw forbidden('role_required', `Only a ${role} can do this.`);
    }
    next();
  };
}

/** The signed-in user; only call behind `requireAuth`. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
