import express, { type Express } from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { gameConfig, getClass, getMap } from '@aetheria/game-data';
import { CLASS_IDS, computeDerivedStats } from '@aetheria/shared';
import { DuplicateError, type Coordination, type Repositories } from '@aetheria/database';
import { authMiddleware, signToken } from './auth.js';

const registerSchema = z.object({
  username: z.string().regex(/^[A-Za-z0-9_]{3,20}$/, 'Usuario: 3-20 letras, números o _'),
  email: z.string().email(),
  password: z.string().min(6).max(72),
});
const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});
const createCharSchema = z.object({
  name: z.string().regex(/^[A-Za-zÁÉÍÓÚáéíóúñÑ][A-Za-zÁÉÍÓÚáéíóúñÑ0-9_ ]{2,17}$/, 'Nombre inválido (3-18 caracteres)'),
  class: z.enum(CLASS_IDS),
});

export interface ApiOptions {
  repos: Repositories;
  coordination: Coordination;
  jwtSecret: string;
  adminKey: string;
}

export function createApiApp(opts: ApiOptions): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '64kb' }));
  const requireAuth = authMiddleware(opts.jwtSecret);

  app.get('/api/health', async (_req, res) => {
    try {
      await opts.repos.pool.query('SELECT 1');
      res.json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  app.get('/api/config', (_req, res) => res.json(gameConfig));

  app.post('/api/auth/register', async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0].message }); return; }
    const { username, email, password } = parsed.data;
    const rateOk = await opts.coordination.rateLimit(`register:${req.ip}`, 60, 60);
    if (!rateOk) { res.status(429).json({ error: 'Demasiados intentos' }); return; }
    const hash = await bcrypt.hash(password, 10);
    try {
      const acc = await opts.repos.accounts.create(username, email.toLowerCase(), hash);
      await opts.repos.accounts.updateLastLogin(acc.id);
      res.status(201).json({ token: signToken({ sub: acc.id, username: acc.username }, opts.jwtSecret), account: { id: acc.id, username: acc.username, email: acc.email } });
    } catch (err) {
      if (err instanceof DuplicateError) { res.status(409).json({ error: err.message }); return; }
      throw err;
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Credenciales inválidas' }); return; }
    const { username, password } = parsed.data;
    const acc = await opts.repos.accounts.findByUsername(username);
    if (!acc || acc.banned_at || !(await bcrypt.compare(password, acc.password_hash))) {
      res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
      return;
    }
    await opts.repos.accounts.updateLastLogin(acc.id);
    res.json({ token: signToken({ sub: acc.id, username: acc.username }, opts.jwtSecret), account: { id: acc.id, username: acc.username, email: acc.email } });
  });

  app.get('/api/me', requireAuth, async (req, res) => {
    const acc = await opts.repos.accounts.findById((req as any).auth.sub);
    if (!acc) { res.status(404).json({ error: 'Cuenta no encontrada' }); return; }
    res.json({ id: acc.id, username: acc.username, email: acc.email, createdAt: acc.created_at });
  });

  app.get('/api/characters', requireAuth, async (req, res) => {
    const chars = await opts.repos.characters.listByAccount((req as any).auth.sub);
    res.json(chars);
  });

  app.post('/api/characters', requireAuth, async (req, res) => {
    const parsed = createCharSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0].message }); return; }
    const accountId = (req as any).auth.sub;
    const existing = await opts.repos.characters.listByAccount(accountId);
    if (existing.length >= 5) { res.status(400).json({ error: 'Máximo 5 personajes por cuenta' }); return; }
    const cls = getClass(parsed.data.class);
    if (cls.hybridUnlockLevel) {
      const hasHighLevel = existing.some(c => c.level >= cls.hybridUnlockLevel!);
      if (!hasHighLevel) { res.status(403).json({ error: `Requiere un personaje nivel ${cls.hybridUnlockLevel}` }); return; }
    }
    const stats = computeDerivedStats(cls, cls.base, 1);
    const city = getMap('lorencia');
    try {
      const char = await opts.repos.characters.create({
        accountId,
        name: parsed.data.name.trim(),
        cls: cls.id,
        attributes: cls.base,
        hp: stats.maxHp,
        mp: stats.maxMp,
        mapId: city.id,
        x: city.spawn.x,
        z: city.spawn.z,
        startingItems: [
          { itemId: 'pocion_vida', quantity: 5 },
          { itemId: 'pocion_mana', quantity: 3 },
        ],
      });
      res.status(201).json(char);
    } catch (err) {
      if (err instanceof DuplicateError) { res.status(409).json({ error: err.message }); return; }
      throw err;
    }
  });

  app.delete('/api/characters/:id', requireAuth, async (req, res) => {
    const char = await opts.repos.characters.getById(req.params.id);
    if (!char || char.accountId !== (req as any).auth.sub) { res.status(404).json({ error: 'Personaje no encontrado' }); return; }
    await opts.repos.characters.delete(char.id);
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAuth, (req, res) => {
    if (req.headers['x-admin-key'] !== opts.adminKey) { res.status(403).json({ error: 'Acceso denegado' }); return; }
    Promise.all([
      opts.repos.accounts.listAll(500),
      opts.repos.characters.listAll(500),
      opts.repos.instances.list(),
    ]).then(([accounts, characters, instances]) => {
      res.json({
        accounts: accounts.map(a => ({ id: a.id, username: a.username, email: a.email, createdAt: a.created_at, bannedAt: a.banned_at })),
        characters,
        instances,
      });
    }).catch(err => res.status(500).json({ error: String(err) }));
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[api]', err);
    res.status(500).json({ error: 'Error interno' });
  });

  return app;
}
