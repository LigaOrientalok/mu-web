# Estado del proyecto — Aetheria MMORPG

## Estado actual: Lorencia + Vega de Ceniza con modelos GLB, 16 skills en vivo y E2E completo 154/154 OK

- Modelos glTF/GLB con skeleton y PBR para los 4 personajes jugables (caballero, arcanista, exploradora, híbrido Caminante del Umbral), 4 NPCs, monstruos de ambos mapas y jefe `rey_umbral`; IBL y glow configurables (`low/medium/high`).
- Dos mapas conectados por portal físico: Lorencia (ciudad segura, 4 NPCs con diálogo y `talk` animado) y Vega de Ceniza (zona de combate, 7 modelos de monstruo únicos, EXP/oro/drops persistidos en PostgreSQL).
- 16 habilidades activas (4 por clase) con cooldown autoritativo y en HUD, proyectiles/AoE/melee, cast e impactos replicados por `castId` en ambos clientes, VFX por elemento (incluidos escudos con burbuja 3D), pixel-diff WebGL y mitigación de daño de escudo validada en servidor.
- Jefe Rey del Umbral: selección por clic real, telegrafías `Cataclismo` (AoE con `windupMs`) con dodge posicional comprobado, daño de boss sincronizado y muerte/respawn de jugadores en safe point con restauración de HP/MP, pilar VFX y animación `death`/`idle`.
- Clases y gate híbrido verificados (403 antes de nivel 150; creación permitida con personaje nivel 150). El personaje en entrenamiento (goblin training) no otorga EXP/oro/drops y respawna con el mismo ID.
- **Fix de handoff de portal (`d7582bf`)**:
  - `game-server/src/room.ts` `onLeave`: elimina presencia de sala (`players`/`state.players`) y `removePresence` en Redis **antes** de `saveRuntime` (evita que el heartbeat reponga presencia y bloquee el `onJoin` destino con `Personaje ya conectado en otra instancia`). Persistencia de `map_id` en `enterPortal` sigue siendo awaited antes de `MAP_CHANGED`.
  - `game-server/src/room.ts` `onJoin`: tolera un handoff breve de presence de la sala anterior (sondeo hasta 1500 ms) pero sigue rechazando doble sesión activa (`Personaje ya conectado`).
  - `game-client/src/App.tsx`: `leaveRoom()` devuelve `Promise<void>` y `joinWorld()` espera la salida previa (con cota de 2 s) y reintenta `joinOrCreate` (hasta 4 intentos con backoff 350/700/1200 ms) en vez de abandonar con escena ya dispuesta.
- **Verificación actual (commit `d7582bf` + fixes E2E del arnés en local)**:
  - `npm run typecheck --workspaces --if-present` — OK (8 workspaces).
  - `npx vitest run` — **16/16 OK** (4 archivos: `formulas`, `lorencia`, `room-handoff` nuevo, `full-stack` integración).
  - E2E en vivo completo con 2 instancias de Chrome (SwiftShader/WebGL real), PostgreSQL, API, Colyseus y Vite: **154/154 checks OK (0 fallos, `fatal: null`, exit code 0, 27,4 min)**. Incluye portales Lorencia↔Vega en ambos sentidos y retorno, 16/16 skills con VFX/cooldown/impacto/pixel-diff OK, escudos servidor/cliente, Cataclismo AoE + dodge, muerte/respawn en safe point, persistencia de EXP/oro/`map_id`, zoom/rueda/calidad, 0 fugas de luces/burbujas/VFX, 0 `pageerror`, 0 `.render-error` y los 15 GLBs descargados HTTP 200 en ambos clientes.

## Historial Fase 2.1 (Lorencia inicial)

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
- ~~Sustituir modelo procedural por assets/glTF animados~~ (hecho: personajes, NPCs, monstruos y jefe GLB animados).
- ~~Combate con habilidades visibles, effect feedback y XP en ciudad segura desactivada~~ (hecho: 16 skills con VFX y progresión en Vega de Ceniza).
- Más mapas y contenido de progresión; pruebas de carga multijugador.

## Estado de documentación

- `PROJECT_STATUS.md`, `ARCHITECTURE.md`, `GAME_DESIGN.md`, `README.md` actualizados para Fase 2; `PROJECT_STATUS.md` actualizado para Fase 2.1.
