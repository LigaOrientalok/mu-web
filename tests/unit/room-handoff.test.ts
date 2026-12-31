import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getMap } from '@aetheria/game-data';
import { WorldRoom } from '@aetheria/game-server/dist/room.js';
import { WorldState, PlayerState } from '@aetheria/game-server/dist/state.js';

const requireFromGameServer = createRequire(path.resolve('game-server/package.json'));
const jwt = requireFromGameServer('jsonwebtoken');

const SECRET = 'test-secret-at-least-32-bytes-long-123456';

function makeRoomHarness() {
  const room: any = Object.create(WorldRoom.prototype);
  room.players = new Map();
  room.state = new WorldState();
  Object.defineProperty(room, 'roomId', { value: 'room-old', writable: true, configurable: true });
  room.maxClients = 50;
  room.map = getMap('lorencia');
  room.nodeId = 'test-node';
  room.broadcast = () => {};
  room.repos = { instances: { upsert: async () => {} } };
  return room;
}

describe('WorldRoom portal handoff (onLeave/onJoin)', () => {
  it('onLeave libera maps y presence ANTES de esperar saveRuntime lento', async () => {
    const room = makeRoomHarness();
    const ps = new PlayerState();
    ps.id = 'char-1';
    ps.name = 'AuroTest';
    room.state.players.set('char-1', ps);
    const rt = { client: { sessionId: 's1' }, state: ps, char: { id: 'char-1' }, destX: null, destZ: null, path: [] };
    room.players.set('s1', rt);

    const order: string[] = [];
    let presenceOwner: string | null = 'room-old';
    let resolveSave!: () => void;
    const slowSave = new Promise<void>((r) => { resolveSave = r; });
    room.coordination = {
      removePresence: async (id: string) => { order.push('removePresence:' + id); presenceOwner = null; },
    };
    room.saveRuntime = () => { order.push('saveStart'); return slowSave; };

    const leaveP = room.onLeave({ sessionId: 's1' });
    await new Promise(r => setTimeout(r, 30));

    expect(presenceOwner).toBeNull();
    expect(room.players.has('s1')).toBe(false);
    expect(room.state.players.has('char-1')).toBe(false);
    expect(order).toEqual(['removePresence:char-1', 'saveStart']);

    resolveSave();
    await leaveP;
  });

  it('onLeave nunca rechaza aunque fallen saveRuntime o coordination', async () => {
    const room = makeRoomHarness();
    const ps = new PlayerState();
    ps.id = 'char-2';
    room.state.players.set('char-2', ps);
    room.players.set('s2', { client: { sessionId: 's2' }, state: ps, char: { id: 'char-2' }, destX: null, destZ: null, path: [] });
    room.coordination = { removePresence: async () => { throw new Error('coord down'); } };
    room.saveRuntime = () => Promise.reject(new Error('pg down'));

    await expect(room.onLeave({ sessionId: 's2' })).resolves.toBeUndefined();
    expect(room.players.size).toBe(0);
    expect(room.state.players.size).toBe(0);
  });

  it('onJoin tolera handoff breve de presence vieja pero sigue rechazando doble sesion activa', async () => {
    const token = jwt.sign({ sub: 'acc-1', username: 'u1' }, SECRET);
    const char = {
      id: 'char-3', accountId: 'acc-1', name: 'CabHandoff', class: 'caballero',
      level: 1, exp: 0, gold: 0, statPoints: 0,
      attributes: { str: 15, agi: 15, vit: 15, ene: 15 },
      hp: 200, mp: 80, x: 2, z: 3, safeX: 0, safeZ: 5, mapId: 'lorencia', items: [],
    };

    const makeJoinRoom = () => {
      const room = makeRoomHarness();
      Object.defineProperty(room, 'roomId', { value: 'room-new', writable: true, configurable: true });
      room.secret = SECRET;
      room.map = getMap('lorencia');
      room.repos = { characters: { getById: async () => char }, instances: { upsert: async () => {} } };
      return room;
    };

    const rHandoff = makeJoinRoom();
    let getCalls = 0;
    let savedRoomId: string | null = null;
    rHandoff.coordination = {
      getPresence: async () => (++getCalls <= 2 ? 'room-old' : null),
      setPresence: async (_id: string, rid: string) => { savedRoomId = rid; },
    };
    await rHandoff.onJoin({ sessionId: 's3' }, { token, characterId: char.id });
    expect(savedRoomId).toBe('room-new');
    expect(rHandoff.players.size).toBe(1);

    const rDup = makeJoinRoom();
    rDup.coordination = {
      getPresence: async () => 'room-old',
      setPresence: async () => { throw new Error('no deberia setPresence en doble sesion'); },
    };
    await expect(rDup.onJoin({ sessionId: 's4' }, { token, characterId: char.id })).rejects.toThrow('otra instancia');
    expect(rDup.players.size).toBe(0);
  }, 15000);
});
