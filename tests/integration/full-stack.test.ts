import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import request from 'supertest';
import { Client } from 'colyseus.js';
import { createPool, createRepositories, MemoryCoordination, runMigrations, type Repositories } from '@aetheria/database';
import { createApiApp } from '@aetheria/api/dist/app.js';
import { startGameServer } from '@aetheria/game-server/dist/index.js';
import { EV, MSG, isWalkable } from '@aetheria/shared';
import { getMap } from '@aetheria/game-data';

const PG_DIR = 'C:/Users/Niko/AppData/Local/Temp/opencode/pg-aetheria-test';
const PG_PORT = 55433;
const SECRET = 'test-secret-at-least-32-bytes-long-123456';
const ADMIN_KEY = 'test-admin-key';

let pg: EmbeddedPostgres;
let pool: ReturnType<typeof createPool>;
let repos: Repositories;
let coordination: MemoryCoordination;
let api: ReturnType<typeof createApiApp>;
let game: Awaited<ReturnType<typeof startGameServer>>;
let wsUrl = '';

async function register(username: string) {
  const res = await request(api).post('/api/auth/register').send({
    username, email: `${username}@test.local`, password: 'secret123',
  }).expect(201);
  return { token: res.body.token as string, account: res.body.account };
}

async function createChar(token: string, name: string, cls: string) {
  const res = await request(api).post('/api/characters')
    .set('Authorization', `Bearer ${token}`)
    .send({ name, class: cls })
    .expect(201);
  return res.body;
}

function waitFor<T>(fn: () => T | undefined | null | false, label = 'condición', timeout = 15000, interval = 100): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const val = fn();
      if (val) { clearInterval(timer); resolve(val as T); }
      else if (Date.now() - start > timeout) { clearInterval(timer); reject(new Error(`timeout esperando ${label}`)); }
    }, interval);
  });
}

beforeAll(async () => {
  pg = new EmbeddedPostgres({
    databaseDir: PG_DIR,
    port: PG_PORT,
    user: 'postgres',
    password: 'password',
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  if (!existsSync(path.join(PG_DIR, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
  try {
    await pg.createDatabase('aetheria_test');
  } catch {
    await pg.dropDatabase('aetheria_test');
    await pg.createDatabase('aetheria_test');
  }
  pool = createPool(`postgres://postgres:password@localhost:${PG_PORT}/aetheria_test`);
  await runMigrations(pool);
  repos = createRepositories(pool);
  coordination = new MemoryCoordination();
  api = createApiApp({ repos, coordination, jwtSecret: SECRET, adminKey: ADMIN_KEY });
  game = await startGameServer({ repos, coordination, port: 0, secret: SECRET, nodeId: 'test-node' });
  wsUrl = `ws://127.0.0.1:${game.port}`;
}, 120000);

afterAll(async () => {
  try { await game?.server.gracefullyShutdown(false); } catch {}
  try { game?.httpServer.close(); } catch {}
  try { await pool?.end(); } catch {}
  try { await pg?.stop(); } catch {}
}, 60000);

describe('integración real: PostgreSQL + API + Colyseus', () => {
  it('registro, login, creación de personaje y panel admin', async () => {
    const suffix = Date.now().toString().slice(-6);
    const { token, account } = await register(`Alpha${suffix}`);
    expect(token).toBeTruthy();

    const me = await request(api).get('/api/me').set('Authorization', `Bearer ${token}`).expect(200);
    expect(me.body.username).toBe(account.username);

    const login = await request(api).post('/api/auth/login')
      .send({ username: account.username, password: 'secret123' }).expect(200);
    expect(login.body.token).toBeTruthy();

    const char = await createChar(token, `Knight${suffix}`, 'caballero');
    expect(char.class).toBe('caballero');
    expect(char.level).toBe(1);
    expect(char.mapId).toBe('lorencia');

    await request(api).post('/api/characters')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: char.name, class: 'caballero' }).expect(409);

    const overview = await request(api).get('/api/admin/overview')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Admin-Key', ADMIN_KEY).expect(200);
    expect(overview.body.accounts.some((a: any) => a.id === account.id)).toBe(true);
    expect(overview.body.characters.some((c: any) => c.id === char.id)).toBe(true);
  });

  it('dos jugadores simultáneos, movimiento autoritativo, combate y persistencia', async () => {
    const suffix = (Date.now() + 1).toString().slice(-6);
    const a = await register(`HeroA${suffix}`);
    const b = await register(`HeroB${suffix}`);
    const charA = await createChar(a.token, `Alfa${suffix}`, 'caballero');
    const charB = await createChar(b.token, `Beta${suffix}`, 'arcanista');

    await repos.characters.saveProgress({ ...charA, mapId: 'vega_ceniza', x: -6, z: -18 }, undefined);
    await repos.characters.saveProgress({ ...charB, mapId: 'vega_ceniza', x: 0, z: -22 }, undefined);

    const clientA = new Client(wsUrl);
    const clientB = new Client(wsUrl);
    const roomA = await clientA.joinOrCreate('world_vega_ceniza', { token: a.token, characterId: charA.id });
    const roomB = await clientB.joinOrCreate('world_vega_ceniza', { token: b.token, characterId: charB.id });

    const welcomeA = new Promise<any>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('sin welcome A')), 10000);
      roomA.onMessage(EV.WELCOME, (d: any) => { clearTimeout(t); resolve(d); });
    });
    roomA.onMessage(EV.SYSTEM, () => {});
    roomB.onMessage(EV.SYSTEM, () => {});
    roomA.onError(code => console.log('roomA error', code));
    roomB.onError(code => console.log('roomB error', code));
    roomA.onLeave(code => console.log('roomA leave', code));
    roomB.onLeave(code => console.log('roomB leave', code));
    roomA.send(MSG.READY, {});
    roomB.send(MSG.READY, {});

    const welcome = await welcomeA;
    expect(welcome.map.id).toBe('vega_ceniza');
    expect(welcome.items.length).toBeGreaterThan(0);

    await waitFor(() => (roomA.state as any).players.size === 2 && (roomB.state as any).players.size === 2, '2 jugadores en sala');
    expect((roomA.state as any).players.get(charA.id).name).toBe(charA.name);
    expect((roomB.state as any).players.has(charA.id)).toBe(true);

    const beforeX = (roomA.state as any).players.get(charB.id).x;
    roomB.send(MSG.MOVE, { x: beforeX + 5, z: -22 });
    await waitFor(() => (roomA.state as any).players.get(charB.id).x > beforeX + 1.5, 'movimiento autoritativo');

    const beforeExp = (roomA.state as any).players.get(charA.id).exp;
    const beforeGold = (roomA.state as any).players.get(charA.id).gold;
    const gainPromise = new Promise<any>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('sin ganancia de combate')), 20000);
      roomA.onMessage(EV.GAIN, (d: any) => { if (d.exp > 0) { clearTimeout(t); resolve(d); } });
    });
    const me = (roomA.state as any).players.get(charA.id);
    const monsterIds = Array.from((roomA.state as any).monsters.keys()) as string[];
    const lobos = monsterIds.filter(id => id.startsWith('lobo_sombra'));
    const monsterId = lobos.sort((a, b) => {
      const ma = (roomA.state as any).monsters.get(a);
      const mb = (roomA.state as any).monsters.get(b);
      return Math.hypot(ma.x - me.x, ma.z - me.z) - Math.hypot(mb.x - me.x, mb.z - me.z);
    })[0];
    expect(monsterId).toBeTruthy();
    const target = (roomA.state as any).monsters.get(monsterId);
    roomA.send(MSG.MOVE, { x: target.x, z: target.z });
    roomA.send(MSG.ATTACK, { targetId: monsterId });
    const interval = setInterval(() => roomA.send(MSG.ATTACK, { targetId: monsterId }), 600);
    let gain;
    try { gain = await gainPromise; }
    finally { clearInterval(interval); }
    expect(gain.exp).toBeGreaterThan(0);
    expect(gain.gold).toBeGreaterThan(0);
    await waitFor(() => (roomA.state as any).players.get(charA.id).exp > beforeExp, 'exp en estado');
    await waitFor(() => (roomA.state as any).players.get(charA.id).gold > beforeGold, 'oro en estado');

    const saved = await repos.characters.getById(charA.id);
    expect(saved!.exp).toBeGreaterThan(beforeExp);
    expect(saved!.gold).toBeGreaterThan(beforeGold);

    roomA.send(MSG.ALLOCATE_STAT, { stat: 'str' });
    await waitFor(() => (roomA.state as any).players.get(charA.id).str === charA.attributes.str + 1, 'asignación de atributo');

    const portalPromise = new Promise<any>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('sin cambio de mapa')), 15000);
      roomA.onMessage(EV.MAP_CHANGED, (d: any) => { clearTimeout(t); resolve(d); });
    });
    roomA.send(MSG.MOVE, { x: 0, z: -27 });
    await waitFor(() => Math.abs((roomA.state as any).players.get(charA.id).z + 27) < 2, 'caminar al portal', 15000);
    roomA.send(MSG.ENTER_PORTAL, { portalId: 'portal_lorencia' });
    const changed = await portalPromise;
    expect(changed.mapId).toBe('lorencia');
    const afterPortal = await repos.characters.getById(charA.id);
    expect(afterPortal!.mapId).toBe('lorencia');

    roomA.leave();
    roomB.leave();
  }, 90000);

  it('Lorencia: NPCs, colisiones y posición segura persistida', async () => {
    const suffix = (Date.now() + 2).toString().slice(-6);
    const user = await register(`Citizen${suffix}`);
    const char = await createChar(user.token, `Ciudadano${suffix}`, 'caballero');
    const client = new Client(wsUrl);
    const room = await client.joinOrCreate('world_lorencia', { token: user.token, characterId: char.id });

    const welcome = new Promise<any>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('sin welcome lorencia')), 10000);
      room.onMessage(EV.WELCOME, (d: any) => { clearTimeout(t); resolve(d); });
    });
    room.onMessage(EV.SYSTEM, () => {});
    room.send(MSG.READY, {});
    expect((await welcome).map.id).toBe('lorencia');

    await waitFor(() => (room.state as any).npcs.size === 4, '4 NPCs en Lorencia');
    const npc = (room.state as any).npcs.get('guia_elena');
    expect(npc.name).toBe('Guía Elena');

    room.send(MSG.MOVE, { x: -14, z: -11 });
    await new Promise(r => setTimeout(r, 1200));
    const blocked = (room.state as any).players.get(char.id);
    expect(isWalkable(blocked.x, blocked.z, getMap('lorencia'))).toBe(true);

    room.send(MSG.MOVE, { x: 2.5, z: 7.5 });
    await waitFor(() => {
      const p = (room.state as any).players.get(char.id);
      return Math.hypot(p.x - 2.5, p.z - 7.5) < 1;
    }, 'acercarse a Guía Elena');

    const dialog = new Promise<any>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('sin diálogo NPC')), 10000);
      room.onMessage(EV.NPC_DIALOG, (d: any) => { clearTimeout(t); resolve(d); });
    });
    room.send(MSG.INTERACT_NPC, { npcId: 'guia_elena' });
    const reply = await dialog;
    expect(reply.name).toBe('Guía Elena');
    expect(reply.dialogue.length).toBeGreaterThan(0);

    await new Promise(r => setTimeout(r, 1200));
    const saved = await repos.characters.getById(char.id);
    expect(saved!.mapId).toBe('lorencia');
    expect(isWalkable(saved!.safeX, saved!.safeZ, getMap('lorencia'))).toBe(true);
    expect(saved!.safeX).toBeGreaterThan(-34);

    room.leave();
  }, 60000);
});
