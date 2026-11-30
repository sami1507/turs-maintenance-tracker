import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { migrate } from './lib/migrate.js';

// Bring the schema up to date before accepting traffic.
await migrate((line) => console.log(`[migrate] ${line}`));

const server = createApp().listen(config.port, () => {
  console.log(
    `[turs] API on http://localhost:${config.port} (${config.env}, plant time zone ${config.plantTz}` +
      `${config.demoMode ? ', demo mode' : ''})`,
  );
});

function shutdown(signal: string) {
  console.log(`[turs] ${signal} received, shutting down`);
  server.close(() => {
    void pool.end().then(() => process.exit(0));
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
