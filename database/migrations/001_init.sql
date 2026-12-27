CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  banned_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS characters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL UNIQUE,
  class TEXT NOT NULL CHECK (class IN ('caballero', 'arcanista', 'exploradora', 'hibrido')),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 400),
  exp BIGINT NOT NULL DEFAULT 0 CHECK (exp >= 0),
  stat_points INTEGER NOT NULL DEFAULT 5 CHECK (stat_points >= 0),
  str INTEGER NOT NULL CHECK (str > 0),
  agi INTEGER NOT NULL CHECK (agi > 0),
  vit INTEGER NOT NULL CHECK (vit > 0),
  ene INTEGER NOT NULL CHECK (ene > 0),
  hp INTEGER NOT NULL CHECK (hp >= 0),
  mp INTEGER NOT NULL CHECK (mp >= 0),
  map_id TEXT NOT NULL DEFAULT 'lorencia',
  x DOUBLE PRECISION NOT NULL DEFAULT 0,
  z DOUBLE PRECISION NOT NULL DEFAULT 6,
  safe_x DOUBLE PRECISION NOT NULL DEFAULT 0,
  safe_z DOUBLE PRECISION NOT NULL DEFAULT 6,
  gold BIGINT NOT NULL DEFAULT 0 CHECK (gold >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_characters_account ON characters(account_id);

CREATE TABLE IF NOT EXISTS item_instances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  equipped BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_items_owner ON item_instances(owner_id);

CREATE TABLE IF NOT EXISTS world_instances (
  instance_key TEXT PRIMARY KEY,
  map_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  player_count INTEGER NOT NULL DEFAULT 0,
  max_players INTEGER NOT NULL DEFAULT 100,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_world_instances_map ON world_instances(map_id, status);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID,
  action TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
