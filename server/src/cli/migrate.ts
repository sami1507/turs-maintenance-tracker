import { pool } from '../db.js';
import { migrate } from '../lib/migrate.js';

const applied = await migrate((line) => console.log(`[migrate] ${line}`));
console.log(
  applied.length
    ? `[migrate] done — ${applied.length} migration(s) applied`
    : '[migrate] nothing to do — schema is up to date',
);
await pool.end();
