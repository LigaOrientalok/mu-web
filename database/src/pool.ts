import pg from 'pg';
export type Pool = pg.Pool;

export function createPool(connectionString = process.env.DATABASE_URL || 'postgres://aetheria:aetheria_dev@localhost:5432/aetheria'): Pool {
  return new pg.Pool({ connectionString, max: 20, idleTimeoutMillis: 30000 });
}
