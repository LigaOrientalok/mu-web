import { createPool } from './pool.js';
import { runMigrations } from './migrate.js';
import { createRepositories } from './repositories.js';

async function main() {
  const pool = createPool();
  try {
    const applied = await runMigrations(pool);
    console.log('Migraciones:', applied.length ? applied.join(', ') : 'sin cambios');
    const repos = createRepositories(pool);
    console.log('Cuentas existentes:', (await repos.accounts.listAll(1000)).length);
    console.log('Personajes existentes:', (await repos.characters.listAll(1000)).length);
  } finally {
    await pool.end();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
