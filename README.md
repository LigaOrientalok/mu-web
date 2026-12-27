# Aetheria MMORPG

MMORPG 3D multijugador con servidor autoritativo, mundo global persistente y economía única. Construido con Babylon.js, React, TypeScript, Node.js, Colyseus y PostgreSQL.

## Estado

**Fase 2 completada**: Lorencia, primera ciudad 3D jugable (murallas, edificios, fuente, NPCs interactivos, colisiones, pathfinding A*, cámara isométrica, minimapa y migración de persistencia). Ver `PROJECT_STATUS.md`, `ARCHITECTURE.md` y `GAME_DESIGN.md`.

## Requisitos

- Node.js 20+ (probado en 24), npm.
- Docker Desktop con *Engine running* (PostgreSQL + Redis).

## Arranque local (Windows PowerShell)

```powershell
npm.cmd run dev
```

En otra terminal, exponer el cliente por Cloudflare Tunnel:

```powershell
cloudflared tunnel --url http://localhost:5173
```

Copiar la URL `https://<subdominio>.trycloudflare.com` a `game-client/.env.local`:

```
VITE_GAME_URL=wss://<subdominio>.trycloudflare.com/ws
```

Y reiniciar `npm.cmd run dev`. El Vite dev server hace proxy de `/api` → `http://localhost:3001` y `/ws` → `http://localhost:2567`, de modo que un único túnel sirve HTTP y WebSocket.

> PowerShell bloquea `npm.ps1` por Execution Policy en esta máquina: usar siempre `npm.cmd`. Para detener con `Ctrl+C`, si `concurrently` pregunta `¿Desea terminar el trabajo por lotes (S/N)?`, responder `S` + Enter.

Servicios: API `http://localhost:3001`, Colyseus `ws://localhost:2567`, cliente `http://localhost:5173`. Healthcheck: `/api/health` → `{"status":"ok","db":"up"}`.

## Comandos

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
```

`npm.cmd test` ejecuta Vitest con PostgreSQL embebido (integración real de API + Colyseus + persistencia) y tests unitarios de fórmulas y navegación de Lorencia.

## Cuenta de prueba

Ya existe el personaje `Niko` (`caballero`) en `lorencia` asociado al usuario local `niko_player`. También puede registrarse una cuenta nueva desde la pantalla de inicio (requiere usuario, email y contraseña).

## Controles

- Clic izquierdo: caminar por ruta evitando obstáculos; clic en NPC/portal/monstruo: interactuar.
- WASD / flechas: caminar; Shift: correr; rueda: zoom.
- Zona segura de Lorencia: radio 34 desde el spawn `(0, 6)`; 4 portales a Vega de Ceniza.
