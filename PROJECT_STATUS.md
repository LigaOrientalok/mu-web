# Estado del proyecto — Aetheria MMORPG

## Fase actual: Fase 2 completada (Lorencia jugable)

- Repo: `aetheria-mmorpg`, rama `main`, `origin` = `https://github.com/LigaOrientalok/mu-web.git`.
- Stack sin cambios: PostgreSQL + Redis + Node/Express API + Colyseus + React + Babylon.js + TypeScript.
- Fase 1 (base multijugador, persistencia, economía única, admin) verificada y estable.
- Fase 2 (ciudad 3D Lorencia): implementada, compilada, probada y verificada en vivo.

## Verificación

- `npm.cmd run typecheck` — OK (8 workspaces).
- `npm.cmd run build` — OK (cliente, admin y paquetes).
- `npm.cmd test` — 13/13 OK (3 archivos: `formulas`, `lorencia`, `full-stack`).
- En vivo vía Cloudflare Tunnel (`https://<subdominio>.trycloudflare.com`, configurado en `game-client/.env.local`):
  - `/api/health` → `{"status":"ok","db":"up"}`.
  - Login `niko_player`, personaje `Niko` → `mapId: lorencia`, `safeX/safeZ` persistidos.
  - `world_lorencia`: 4 NPCs, spawn `(0,6)`, movimiento y `NPC_DIALOG` de Guía Elena OK.
  - Cliente dev servido con `Minimap`, `INTERACT_NPC`, `NPC_DIALOG`, `lorencia`.

## Entregables Fase 2

- Datos: `game-data/src/lorencia.json` (estructuras, murallas, torres, puertas, fuente, árboles, farolas, 4 NPCs), `maps.json` (rename `aurelia` → `lorencia`, 4 portales a `vega_ceniza`, retorno `portal_lorencia`).
- Navegación compartida: `shared/src/navigation.ts` (`isWalkable`, `findPath` A* + smoothing, `moveWithCollisions`, `validateSpawn`).
- Servidor autoritativo: pathfinding en `MSG.MOVE`, `run`, `MSG.INTERACT_NPC` + `EV.NPC_DIALOG`, validación de spawn y `safeX/safeZ` en `game-server/src/room.ts`.
- Migración `database/migrations/002_lorencia.sql`: `safe_x`/`safe_z` y `aurelia` → `lorencia`.
- Cliente 3D modular: `world/materials.ts`, `world/structures.ts`, `world/props.ts`, `world/LorenciaWorld.ts`, `world/CameraRig.ts`, `entities/CharacterVisual.ts`, `ui/Minimap.tsx`, `scene.ts`, `App.tsx`, `styles.css`.

## Uso local en Windows

1. Docker Desktop corriendo (*Engine running*, sin cuenta).
2. Terminal 1: `npm.cmd run dev` (API `:3001`, Colyseus `:2567`, Vite `:5173`).
3. Terminal 2: `cloudflared tunnel --url http://localhost:5173` (dejar abierta; si cambia la URL, actualizar `game-client/.env.local` con `VITE_GAME_URL=wss://<nueva-url>/ws` y reiniciar Terminal 1).
4. `game-client/.env.local` contiene `VITE_GAME_URL=wss://<subdominio>.trycloudflare.com/ws` (archivo local sin commitear).
5. `Ctrl+C` para detener; si `concurrently` pregunta `¿Desea terminar el trabajo por lotes (S/N)?` → `S` + Enter.
6. PowerShell bloquea `npm.ps1`: usar siempre `npm.cmd`.

## Próximos pasos (Fase 3+)

- Implementar tienda/forja de Dorn y Lira sobre la economía única.
- Mejorar modelo de personaje y animaciones (assets reales en lugar de procedurales).
- Combate con habilidades visibles, effect feedback y XP en ciudad segura desactivada.
- Más mapas y contenido de progresión; pruebas de carga multijugador.

## Estado de documentación

- `PROJECT_STATUS.md`, `ARCHITECTURE.md`, `GAME_DESIGN.md`, `README.md` actualizados para Fase 2.
