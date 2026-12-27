import type { Attributes, ClassId } from '@aetheria/shared';

export interface AccountRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  created_at: Date;
  last_login_at: Date | null;
  banned_at: Date | null;
}

export interface CharacterRow {
  id: string;
  account_id: string;
  name: string;
  class: ClassId;
  level: number;
  exp: string;
  stat_points: number;
  str: number;
  agi: number;
  vit: number;
  ene: number;
  hp: number;
  mp: number;
  map_id: string;
  x: number;
  z: number;
  safe_x: number;
  safe_z: number;
  gold: string;
  created_at: Date;
  updated_at: Date;
}

export interface CharacterSnapshot {
  id: string;
  accountId: string;
  name: string;
  class: ClassId;
  level: number;
  exp: number;
  statPoints: number;
  attributes: Attributes;
  hp: number;
  mp: number;
  mapId: string;
  x: number;
  z: number;
  safeX: number;
  safeZ: number;
  gold: number;
}

export interface ItemInstance {
  id: string;
  ownerId: string;
  itemId: string;
  quantity: number;
  equipped: boolean;
}

export interface CharacterWithItems extends CharacterSnapshot {
  items: ItemInstance[];
}

export function rowToSnapshot(row: CharacterRow): CharacterSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    class: row.class,
    level: row.level,
    exp: Number(row.exp),
    statPoints: row.stat_points,
    attributes: { str: row.str, agi: row.agi, vit: row.vit, ene: row.ene },
    hp: row.hp,
    mp: row.mp,
    mapId: row.map_id,
    x: row.x,
    z: row.z,
    safeX: row.safe_x,
    safeZ: row.safe_z,
    gold: Number(row.gold),
  };
}
