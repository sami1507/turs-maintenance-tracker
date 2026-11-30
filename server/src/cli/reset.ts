import { config } from '../config.js';
import { pool } from '../db.js';
import { dropAll, migrate } from '../lib/migrate.js';
import { seed } from '../lib/seed.js';

if (config.isProduction) {
  console.error('[reset] refusing to wipe the database when NODE_ENV=production');
  process.exit(1);
}
await dropAll();
console.log('[reset] schema dropped');
await migrate((line) => console.log(`[reset] ${line}`));
const summary = await seed({ locale: config.seedLocale, password: config.seedPassword });
console.log('[reset] demo data loaded:', summary);
await pool.end();
