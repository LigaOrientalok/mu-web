import { createApiApp } from './app.js';
import { createPool, createRepositories, RedisCoordination, runMigrations } from '@aetheria/database';

async function main() {
  const pool = createPool();
  await runMigrations(pool);
  const repos = createRepositories(pool);
  const coordination = new RedisCoordination();
  const app = createApiApp({
    repos,
    coordination,
    jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
    adminKey: process.env.ADMIN_API_KEY || 'admin_dev_key',
  });
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => console.log(`[api] escuchando en :${port}`));
}

main().catch(err => { console.error(err); process.exit(1); });
