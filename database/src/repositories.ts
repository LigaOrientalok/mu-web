import { randomUUID } from 'node:crypto';
import type { Pool } from './pool.js';
import {
  rowToSnapshot,
  type AccountRow,
  type CharacterRow,
  type CharacterSnapshot,
  type CharacterWithItems,
  type ItemInstance,
} from './types.js';
import type { Attributes, ClassId } from '@aetheria/shared';

export class DuplicateError extends Error {
  constructor(message: string) { super(message); this.name = 'DuplicateError'; }
}

interface ItemRow { id: string; owner_id: string; item_id: string; quantity: number; equipped: boolean }

function itemRowToDTO(r: ItemRow): ItemInstance {
  return { id: r.id, ownerId: r.owner_id, itemId: r.item_id, quantity: r.quantity, equipped: r.equipped };
}

export class AccountRepository {
  constructor(private readonly pool: Pool) {}

  async create(username: string, email: string, passwordHash: string): Promise<AccountRow> {
    try {
      const res = await this.pool.query<AccountRow>(
        'INSERT INTO accounts (username, email, password_hash) VALUES ($1, $2, $3) RETURNING *',
        [username, email, passwordHash]
      );
      return res.rows[0];
    } catch (err: any) {
      if (err.code === '23505') throw new DuplicateError('Usuario o email ya registrado');
      throw err;
    }
  }

  async findByUsername(username: string): Promise<AccountRow | null> {
    const res = await this.pool.query<AccountRow>('SELECT * FROM accounts WHERE username = $1', [username]);
    return res.rows[0] ?? null;
  }

  async findById(id: string): Promise<AccountRow | null> {
    const res = await this.pool.query<AccountRow>('SELECT * FROM accounts WHERE id = $1', [id]);
    return res.rows[0] ?? null;
  }

  async updateLastLogin(id: string): Promise<void> {
    await this.pool.query('UPDATE accounts SET last_login_at = now() WHERE id = $1', [id]);
  }

  async listAll(limit = 100): Promise<AccountRow[]> {
    const res = await this.pool.query<AccountRow>('SELECT * FROM accounts ORDER BY created_at DESC LIMIT $1', [limit]);
    return res.rows;
  }
}

export class CharacterRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: {
    accountId: string;
    name: string;
    cls: ClassId;
    attributes: Attributes;
    hp: number;
    mp: number;
    mapId: string;
    x: number;
    z: number;
    startingItems: { itemId: string; quantity: number }[];
  }): Promise<CharacterWithItems> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      let res;
      try {
        res = await client.query<CharacterRow>(
          `INSERT INTO characters (account_id, name, class, str, agi, vit, ene, hp, mp, map_id, x, z, safe_x, safe_z)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
          [
            input.accountId, input.name, input.cls,
            input.attributes.str, input.attributes.agi, input.attributes.vit, input.attributes.ene,
            input.hp, input.mp, input.mapId, input.x, input.z, input.x, input.z,
          ]
        );
      } catch (err: any) {
        if (err.code === '23505') throw new DuplicateError('Nombre de personaje ya en uso');
        throw err;
      }
      const char = res.rows[0];
      for (const item of input.startingItems) {
        await client.query(
          'INSERT INTO item_instances (owner_id, item_id, quantity) VALUES ($1,$2,$3)',
          [char.id, item.itemId, item.quantity]
        );
      }
      await client.query('COMMIT');
      const items = await this.getItems(char.id);
      return { ...rowToSnapshot(char), items };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listByAccount(accountId: string): Promise<CharacterSnapshot[]> {
    const res = await this.pool.query<CharacterRow>(
      'SELECT * FROM characters WHERE account_id = $1 ORDER BY created_at ASC',
      [accountId]
    );
    return res.rows.map(rowToSnapshot);
  }

  async getById(id: string): Promise<CharacterWithItems | null> {
    const res = await this.pool.query<CharacterRow>('SELECT * FROM characters WHERE id = $1', [id]);
    if (!res.rows[0]) return null;
    const items = await this.getItems(id);
    return { ...rowToSnapshot(res.rows[0]), items };
  }

  async getItems(ownerId: string): Promise<ItemInstance[]> {
    const res = await this.pool.query<ItemRow>(
      'SELECT * FROM item_instances WHERE owner_id = $1 ORDER BY created_at ASC',
      [ownerId]
    );
    return res.rows.map(itemRowToDTO);
  }

  async saveProgress(char: CharacterSnapshot, items?: ItemInstance[]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE characters SET
          level=$2, exp=$3, stat_points=$4, str=$5, agi=$6, vit=$7, ene=$8,
          hp=$9, mp=$10, map_id=$11, x=$12, z=$13, safe_x=$14, safe_z=$15, gold=$16, updated_at=now()
         WHERE id=$1`,
        [
          char.id, char.level, char.exp, char.statPoints,
          char.attributes.str, char.attributes.agi, char.attributes.vit, char.attributes.ene,
          char.hp, char.mp, char.mapId, char.x, char.z, char.safeX, char.safeZ, char.gold,
        ]
      );
      if (items) {
        await client.query('DELETE FROM item_instances WHERE owner_id = $1', [char.id]);
        for (const it of items) {
          await client.query(
            'INSERT INTO item_instances (id, owner_id, item_id, quantity, equipped) VALUES ($1,$2,$3,$4,$5)',
            [it.id, char.id, it.itemId, it.quantity, it.equipped]
          );
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async delete(id: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM characters WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async listAll(limit = 200): Promise<CharacterSnapshot[]> {
    const res = await this.pool.query<CharacterRow>('SELECT * FROM characters ORDER BY level DESC, updated_at DESC LIMIT $1', [limit]);
    return res.rows.map(rowToSnapshot);
  }
}

export interface WorldInstanceRecord {
  instance_key: string;
  map_id: string;
  node_id: string;
  status: string;
  player_count: number;
  max_players: number;
  updated_at: Date;
}

export class WorldInstanceRepository {
  constructor(private readonly pool: Pool) {}

  async upsert(key: string, mapId: string, nodeId: string, playerCount: number, maxPlayers = 100): Promise<void> {
    await this.pool.query(
      `INSERT INTO world_instances (instance_key, map_id, node_id, player_count, max_players)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (instance_key) DO UPDATE SET
         player_count = EXCLUDED.player_count,
         node_id = EXCLUDED.node_id,
         status = 'active',
         updated_at = now()`,
      [key, mapId, nodeId, playerCount, maxPlayers]
    );
  }

  async list(): Promise<WorldInstanceRecord[]> {
    const res = await this.pool.query<WorldInstanceRecord>('SELECT * FROM world_instances ORDER BY map_id, instance_key');
    return res.rows;
  }
}

export interface Repositories {
  accounts: AccountRepository;
  characters: CharacterRepository;
  instances: WorldInstanceRepository;
  pool: Pool;
}

export function createRepositories(pool: Pool): Repositories {
  return {
    pool,
    accounts: new AccountRepository(pool),
    characters: new CharacterRepository(pool),
    instances: new WorldInstanceRepository(pool),
  };
}

export function newItemId(): string {
  return randomUUID();
}
