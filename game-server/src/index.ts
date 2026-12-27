import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express from 'express';
import cors from 'cors';
import { gameConfig } from '@aetheria/game-data';
import { createPool, createRepositories, RedisCoordination, runMigrations, type Coordination } from '@aetheria/database';
import { WorldRoom } from './room.js';

export interface StartGameServerOptions {
  port?: number;
  repos?: ReturnType<typeof createRepositories>;
  coordination?: Coordination;
  secret?: string;
  nodeId?: string;
}

export async function startGameServer(opts: StartGameServerOptions = {}) {
  const pool = opts.repos?.pool ?? createPool();
  if (!opts.repos && process.env.SKIP_MIGRATIONS !== 'true') await runMigrations(pool);
  const repos = opts.repos ?? createRepositories(pool);
  const coordination = opts.coordination ?? new RedisCoordination();
  const secret = opts.secret ?? process.env.JWT_SECRET ?? 'dev-secret-change-me';
  const nodeId = opts.nodeId ?? process.env.NODE_INSTANCE_ID ?? 'node-1';

  const app = express();
  app.use(cors());
  app.use('/health', (_req, res) => res.json({ status: 'ok', nodeId }));
  const httpServer = createServer(app);
  const server = new Server({ transport: new WebSocketTransport({ server: httpServer }) });
  for (const map of gameConfig.maps) {
    server.define(`world_${map.id}`, WorldRoom, {
      mapId: map.id,
      repos,
      coordination,
      secret,
      nodeId,
      config: gameConfig,
      maxClients: 100,
    });
  }
  server.define('world_aurelia', WorldRoom, {
    mapId: 'lorencia',
    repos,
    coordination,
    secret,
    nodeId,
    config: gameConfig,
    maxClients: 100,
  });
  const port = opts.port ?? Number(process.env.GAME_PORT || 2567);
  await server.listen(port);
  const actualPort = (httpServer.address() as { port: number }).port;
  console.log(`[game-server] ${nodeId} escuchando en :${actualPort}`);
  return { app, httpServer, server, port: actualPort, pool, repos, coordination };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startGameServer().catch(err => { console.error(err); process.exit(1); });
}
