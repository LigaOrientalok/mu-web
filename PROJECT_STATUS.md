# Estado del proyecto — Aetheria MMORPG

## Fase actual: Fase 2.1 completada (Lorencia y personaje visibles en navegador)

- Repo: `aetheria-mmorpg`, rama `main`, `origin` = `https://github.com/LigaOrientalok/mu-web.git`.
- Stack sin cambios: PostgreSQL + Redis + Node/Express API + Colyseus + React + Babylon.js + TypeScript.
- Fase 1 (base multijugador, persistencia, economía única, admin) verificada y estable.
- Fase 2 (ciudad 3D Lorencia) implementada, compilada, probada y pusheada (`ce176f2`).
- Fase 2.1: corregida la visualización real en navegador y completado el pulido visual de Lorencia y del personaje.

## Diagnóstico y causa raíz (Fase 2.1)

- Antes del fix: `<canvas>` quedaba en `300x150`, WebGL con `avgLum=0` y `distinctColors=1`, `window.__AETHERIA_DIAG__=null`, HUD `HP 0/0`, sin `GameScene` iniciada.
- Causa 1: `game-client/src/App.tsx` creaba `new GameScene(...)` dentro de `room.onMessage(EV.WELCOME)` justo después de `setWelcome(data)`, cuando `canvasRef.current` aún era `null` (React no había montado el canvas).
- Causa 2: `setHud({ ...data.character })` en `WELCOME` sobrescribía los valores certeros de `onStateChange` (DTO plano sin `maxHp/str/agi/vit/ene`) → `HP 306/0`.
- Causa 3: el `useEffect` inicial llamaba `scene.snapTo(...)` pero no `scene.sync(...)`, por lo que el personaje propio no se creaba hasta el siguiente cambio de estado de Colyseus.
- Correcciones:
  - `GameScene` se crea ahora en `useEffect([welcome, pushLog])` tras montar el canvas, con cleanup de RAF/scene.
  - `buildSceneSnapshot(state)` centraliza el snapshot y se llama tanto en `onStateChange` como al inicializar la escena.
  - `applyHudFromState(state)` alimenta el HUD desde el estado autoritativo.
  - Callbacks usan `roomRef.current?.send(...)`; `myIdRef` se fija en `WELCOME`.
  - `window.error`, `unhandledrejection`, `engine.onContextLostObservable` y `onFatalError` muestran errores en pantalla.
  - Instrumentación `window.__AETHERIA_DIAG__` y logs `[Aetheria Render]` en `scene.ts` (versión de Babylon, canvas, meshes, luces, cámara, `visuals`, `playerPosition`, `frames`, `fps`, `contextLost`).

## Mejoras visuales Fase 2.1

- `world/materials.ts`: texturas procedurales de piedra (sillares), madera (tablones), corteza y follaje; reemplazo de materiales planos.
- `world/props.ts`: rocas, vallas con jardines, antorchas con llama animada y 4 luces puntuales cálidas; masters instanciados movidos a `y=-200` para evitar ocultar instancias.
- `world/structures.ts`: cimientos de piedra, vigas diagonales, arco de puerta, contraventanas y carteles colgantes en herrería/tienda.
- `world/LorenciaWorld.ts`: tone mapping ACES, contraste/exposición, sombras con blur más limpias y `receiveShadows` en suelo/plaza.
- `entities/CharacterVisual.ts`: torso acorazado, hombreras, yelmo con visera/cresta, espada con guarda/pomo, escudo con emblema, capa, guanteletes, grebas y botas; animación idle/walk/run, barra dinámica y metadatos de picking en todos los meshes.

## Verificación

- `npm.cmd run typecheck` — OK (8 workspaces).
- `npm.cmd run build` — OK (cliente, admin y paquetes).
- `npm.cmd test` — 13/13 OK (3 archivos: `formulas`, `lorencia`, `full-stack`).
- Verificación real con Chrome headless/CDP sobre el túnel activo (`game-client/.env.local`, sin URL ni credenciales hardcodeadas en docs):
  - Login `niko_player`, personaje `Niko` → `lorencia`, HUD `Niko Caballero · Nv 1 | HP 306/306 | MP 74/74 | EXP 0 / 301 | Oro 0 · FUE 28 AGI 18 VIT 26 ENE 10 · Puntos 5`.
  - Babylon `8.56.2`, canvas `1264x649`, `meshes=699`, `activeMeshes=590..664`, luces `hemi`, `sun`, `torchLight0..3`, `activeCamera=isoCamera` ortográfica, `visuals=9` (1 jugador + 4 NPCs + 4 portales), `playerPosition` presente, `contextLost=false`.
  - Render WebGL no negro: `avgLum≈110–121`, `distinctColors≈170–193`; sin excepciones JS (solo `404 favicon.ico`).
  - Clic en suelo y WASD mueven al personaje con pathfinding/colasiones y la cámara sigue al jugador; posición segura persistida entre sesiones.
  - Capturas reales: `screenshots/01-lorencia-spawn.png`, `screenshots/02-lorencia-movimiento.png`, `screenshots/03-lorencia-camara.png`.

## Entregables Fase 2 (base)

- Datos: `game-data/src/lorencia.json`, `maps.json` (`aurelia` → `lorencia`, portales a `vega_ceniza` y retorno `portal_lorencia`).
- Navegación compartida: `shared/src/navigation.ts` (`isWalkable`, `findPath`, `moveWithCollisions`, `validateSpawn`).
- Servidor autoritativo: pathfinding en `MSG.MOVE`, `MSG.INTERACT_NPC` + `EV.NPC_DIALOG`, `safeX/safeZ` en `game-server/src/room.ts`.
- Migración `database/migrations/002_lorencia.sql`.
- Cliente 3D modular: `world/*`, `entities/CharacterVisual.ts`, `ui/Minimap.tsx`, `scene.ts`, `App.tsx`, `styles.css`.

## Uso local en Windows

1. Docker Desktop corriendo (*Engine running*, sin cuenta).
2. Terminal 1: `npm.cmd run dev` (API `:3001`, Colyseus `:2567`, Vite `:5173`).
3. Terminal 2: `cloudflared tunnel --url http://localhost:5173` (dejar abierta; si cambia la URL, actualizar `game-client/.env.local` con `VITE_GAME_URL=wss://<nueva-url>/ws` y reiniciar Terminal 1).
4. `game-client/.env.local` contiene `VITE_GAME_URL=wss://<subdominio>.trycloudflare.com/ws` (archivo local sin commitear).
5. `Ctrl+C` para detener; si `concurrently` pregunta `¿Desea terminar el trabajo por lotes (S/N)?` → `S` + Enter.
6. PowerShell bloquea `npm.ps1`: usar siempre `npm.cmd`.

## Próximos pasos (Fase 3+)

- Implementar tienda/forja de Dorn y Lira sobre la economía única.
- Sustituir modelo procedural por assets/glTF animados.
- Combate con habilidades visibles, effect feedback y XP en ciudad segura desactivada.
- Más mapas y contenido de progresión; pruebas de carga multijugador.

## Estado de documentación

- `PROJECT_STATUS.md`, `ARCHITECTURE.md`, `GAME_DESIGN.md`, `README.md` actualizados para Fase 2; `PROJECT_STATUS.md` actualizado para Fase 2.1.
