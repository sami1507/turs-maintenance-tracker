import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import type pg from 'pg';
import { loadUser, requireAuth } from './auth/sessions.js';
import { config, repoRoot } from './config.js';
import { pool } from './db.js';
import { HttpError } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { handoverRouter, SHIFTS } from './routes/handover.js';
import { insightsRouter } from './routes/insights.js';
import { machinesRouter } from './routes/machines.js';
import { partsRouter } from './routes/parts.js';
import { CATEGORIES, workOrdersRouter } from './routes/workOrders.js';

/**
 * Cheap CSRF defence on top of SameSite cookies: state-changing requests must
 * carry a custom header, which a cross-site form or image cannot add.
 */
const requireClientHeader: RequestHandler = (req, _res, next) => {
  const safe = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  if (!safe && req.get('x-turs-client') !== 'web') {
    throw new HttpError(400, 'missing_client_header', 'Missing X-Turs-Client header.');
  }
  next();
};

/** Map known Postgres constraint failures to helpful 4xx answers. */
function fromDatabaseError(err: pg.DatabaseError): HttpError | undefined {
  switch (err.code) {
    case '23505': // unique_violation
      return new HttpError(409, 'duplicate', 'A record with the same code already exists.', {
        constraint: err.constraint,
      });
    case '23514': // check_violation
      if (err.constraint === 'parts_stock_not_negative') {
        return new HttpError(409, 'insufficient_stock', 'Stock cannot go below zero.');
      }
      return new HttpError(409, 'constraint', 'That change would leave the data in an invalid state.', {
        constraint: err.constraint,
      });
    case '23503': // foreign_key_violation
      return new HttpError(409, 'in_use', 'This record is referenced by other data.', {
        constraint: err.constraint,
      });
    default:
      return undefined;
  }
}

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let error: HttpError | undefined;
  if (err instanceof HttpError) error = err;
  else if (err?.type === 'entity.parse.failed') {
    error = new HttpError(400, 'invalid_json', 'Request body is not valid JSON.');
  } else if (typeof err?.code === 'string' && typeof err?.severity === 'string') {
    error = fromDatabaseError(err as pg.DatabaseError);
  }
  if (!error) {
    if (!config.isTest) console.error('[error]', err);
    error = new HttpError(500, 'internal', 'Something went wrong on our side.');
  }
  res.status(error.status).json({
    error: { code: error.code, message: error.message, ...(error.details ?? {}) },
  });
};

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    helmet({
      // Only promise HTTPS where it is actually served over HTTPS; otherwise a
      // plain-HTTP demo on a LAN address would have its own assets upgraded away.
      strictTransportSecurity: config.isProduction,
      contentSecurityPolicy: {
        directives: { 'upgrade-insecure-requests': config.isProduction ? [] : null },
      },
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.get('/health', async (_req, res) => {
    await pool.query('select 1');
    res.json({ status: 'ok' });
  });
  api.get('/meta', (_req, res) => {
    res.json({
      demoMode: config.demoMode,
      timeZone: config.plantTz,
      shifts: SHIFTS,
      categories: CATEGORIES,
    });
  });
  api.use(requireClientHeader);
  api.use(loadUser);
  api.use('/auth', authRouter);
  api.use(requireAuth);
  api.use('/', machinesRouter);
  api.use('/work-orders', workOrdersRouter);
  api.use('/parts', partsRouter);
  api.use('/insights', insightsRouter);
  api.use('/handover', handoverRouter);
  api.use((_req, _res) => {
    throw new HttpError(404, 'not_found', 'Unknown API route.');
  });
  app.use('/api', api);

  // Production: one process serves the API and the built web app.
  const webDist = resolve(repoRoot, 'web/dist');
  if (existsSync(resolve(webDist, 'index.html'))) {
    app.use(express.static(webDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(resolve(webDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
