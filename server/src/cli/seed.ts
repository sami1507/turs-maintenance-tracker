import { config } from '../config.js';
import { pool } from '../db.js';
import { isSeeded, seed } from '../lib/seed.js';

if (config.isProduction) {
  console.error('[seed] refusing to load demo data when NODE_ENV=production');
  process.exit(1);
}
if (await isSeeded()) {
  console.log('[seed] database already has data — run `npm run db:reset` to start over');
} else {
  const summary = await seed({ locale: config.seedLocale, password: config.seedPassword });
  console.log('[seed] demo data loaded:', summary);
}
await pool.end();
