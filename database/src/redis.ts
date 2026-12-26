import { Redis } from 'ioredis';

export interface Coordination {
  setPresence(characterId: string, instanceKey: string, ttlSeconds?: number): Promise<void>;
  getPresence(characterId: string): Promise<string | null>;
  removePresence(characterId: string): Promise<void>;
  acquireLock(key: string, ttlMs: number): Promise<boolean>;
  releaseLock(key: string): Promise<void>;
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, handler: (message: string) => void): Promise<void>;
  rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean>;
  close(): Promise<void>;
}

export class RedisCoordination implements Coordination {
  readonly client: Redis;

  constructor(url = process.env.REDIS_URL || 'redis://localhost:6379') {
    this.client = new Redis(url, { maxRetriesPerRequest: 2, lazyConnect: false });
  }

  async setPresence(characterId: string, instanceKey: string, ttlSeconds = 60): Promise<void> {
    await this.client.set(`presence:${characterId}`, instanceKey, 'EX', ttlSeconds);
  }
  async getPresence(characterId: string): Promise<string | null> {
    return this.client.get(`presence:${characterId}`);
  }
  async removePresence(characterId: string): Promise<void> {
    await this.client.del(`presence:${characterId}`);
  }
  async acquireLock(key: string, ttlMs: number): Promise<boolean> {
    const res = await this.client.set(`lock:${key}`, '1', 'PX', ttlMs, 'NX');
    return res === 'OK';
  }
  async releaseLock(key: string): Promise<void> {
    await this.client.del(`lock:${key}`);
  }
  async publish(channel: string, message: string): Promise<void> {
    await this.client.publish(channel, message);
  }
  async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    const sub = this.client.duplicate();
    await sub.subscribe(channel);
    sub.on('message', (_ch, msg) => handler(msg));
  }
  async rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
    const count = await this.client.incr(`rl:${key}`);
    if (count === 1) await this.client.expire(`rl:${key}`, windowSeconds);
    return count <= max;
  }
  async close(): Promise<void> {
    await this.client.quit();
  }
}

export class MemoryCoordination implements Coordination {
  private presence = new Map<string, string>();
  private locks = new Map<string, number>();
  private counters = new Map<string, { count: number; expiresAt: number }>();
  private handlers = new Map<string, ((msg: string) => void)[]>();

  async setPresence(characterId: string, instanceKey: string): Promise<void> {
    this.presence.set(characterId, instanceKey);
  }
  async getPresence(characterId: string): Promise<string | null> {
    return this.presence.get(characterId) ?? null;
  }
  async removePresence(characterId: string): Promise<void> {
    this.presence.delete(characterId);
  }
  async acquireLock(key: string, ttlMs: number): Promise<boolean> {
    const until = this.locks.get(key) ?? 0;
    if (Date.now() < until) return false;
    this.locks.set(key, Date.now() + ttlMs);
    return true;
  }
  async releaseLock(key: string): Promise<void> {
    this.locks.delete(key);
  }
  async publish(channel: string, message: string): Promise<void> {
    for (const h of this.handlers.get(channel) ?? []) h(message);
  }
  async subscribe(channel: string, handler: (msg: string) => void): Promise<void> {
    this.handlers.set(channel, [...(this.handlers.get(channel) ?? []), handler]);
  }
  async rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
    const now = Date.now();
    const c = this.counters.get(key);
    if (!c || c.expiresAt < now) {
      this.counters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return true;
    }
    c.count++;
    return c.count <= max;
  }
  async close(): Promise<void> {
    this.handlers.clear();
  }
}
