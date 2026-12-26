export interface CharacterDTO {
  id: string;
  accountId: string;
  name: string;
  class: string;
  level: number;
  exp: number;
  statPoints: number;
  attributes: { str: number; agi: number; vit: number; ene: number };
  hp: number;
  mp: number;
  mapId: string;
  x: number;
  z: number;
  gold: number;
}

export interface ItemInstanceDTO {
  id: string;
  ownerId: string;
  itemId: string;
  quantity: number;
  equipped: boolean;
}

const TOKEN_KEY = 'aetheria.jwt';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = opts.token !== undefined ? opts.token : getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}
