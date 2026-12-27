# Arquitectura — Aetheria MMORPG

## Visión general

Monorepo npm workspaces con un único mundo persistente y una sola economía. El servidor es la única fuente de verdad: posición, colisiones, combate, inventario, oro y progresión se validan en Node; el cliente Babylon.js solo envía intenciones y renderiza el estado sincronizado.

```
PostgreSQL (Docker) ←→ @aetheria/database ←→ @aetheria/api (Express/JWT)
                                           ←→ @aetheria/game-server (Colyseus)
@aetheria/game-data → @aetheria/shared ←→ @aetheria/game-client (React + Babylon.js)
                                        ←→ @aetheria/admin-panel
```

## Paquetes

| Paquete | Responsabilidad |
| --- | --- |
| `shared` | Zod schemas (`config.ts`, `protocol.ts`), fórmulas, `navigation.ts` (colisiones/A*) |
| `game-data` | JSON de clases, mapas, monstruos, ítems y `lorencia.json`; helpers `getMap`/`getNpc` y alias `aurelia` |
| `database` | Pool PG, migraciones `001_init.sql` + `002_lorencia.sql`, repositorios, coordinación (Redis/mem) |
| `api` | Auth, personajes, inventario, admin, `/api/health`, `/api/config` |
| `game-server` | Salas Colyseus `world_<mapId>`, estado autoritativo, ticks, portales, NPCs |
| `game-client` | React + Babylon.js, cámara isométrica, mundo modular, HUD, minimapa |
| `admin-panel` | Panel de administración |
| `tests` | Vitest unit + integración real con PostgreSQL embebido |

## Datos de Lorencia

- `game-data/src/lorencia.json` define `structures` (herrería, tienda, 8 casas, 4 torres, 4 puertas, murallas, fuente, árboles, farolas) y `npcs` con diálogos.
- `game-data/src/index.ts` convierte estructuras en `obstacles` (`layoutToCollisions`) y fusiona `obstacles`/`npcs`/`layout` en el `MapDef` expuesto a servidor y cliente.
- `getMap('aurelia')` y la sala `world_aurelia` permanecen como alias de compatibilidad hacia `lorencia`.

## Navegación autoritativa

`shared/src/navigation.ts`:
- `PLAYER_RADIUS = 0.45`, `MAP_MARGIN = 1.5`, grilla de 1 unidad con caché `WeakMap<MapDef, NavGrid>`.
- `isWalkable` considera límites, obstáculos (cajas/círculos) y radio de los NPCs.
- `findPath` = A* de 8 direcciones + line-of-sight smoothing.
- `moveWithCollisions` resuelve deslizamiento por eje; `validateSpawn` garantiza spawn transitable.

Flujo:
1. Cliente envía `MSG.MOVE { x, z, run }` (clic izquierdo, WASD o Shift).
2. Servidor valida con `validateSpawn`, calcula `findPath` y guarda `path`/`running` en el jugador.
3. `tickPlayerMovement` consume el path con `moveWithCollisions`, actualiza `rotation`, `anim` (`idle`/`walk`/`run`) y `moving`; `PlayerState` se sincroniza por Colyseus.
4. Si la posición está dentro de `safeRadius`, se actualiza `safeX/safeZ` y se persiste.

## Protocolo (`shared/src/protocol.ts`)

- `MSG.MOVE` (con `run`), `MSG.TARGET`, `MSG.ATTACK`, `MSG.CAST_SKILL`, `MSG.CHAT`, `MSG.ENTER_PORTAL`, `MSG.INTERACT_NPC`, `MSG.READY`, `MSG.ALLOCATE_STAT`, `MSG.USE_ITEM`.
- `EV.WELCOME`, `EV.SYSTEM`, `EV.NPC_DIALOG`, `EV.GAIN`, `EV.CHAT`, `EV.INVENTORY`, `EV.MAP_CHANGED`, `EV.PLAYER_DIED`, `EV.MONSTER_DIED`.
- `npcInteractSchema` valida `npcId`; servidor exige distancia ≤ 3.5 y cooldown 350 ms.

## Persistencia y migración

- `002_lorencia.sql`: agrega `safe_x`/`safe_z`, migra `aurelia` → `lorencia` en `characters` y `world_instances`, inicializa posición segura.
- `database/src/types.ts` y `repositories.ts` exponen `safeX/safeZ` en `CharacterRow` y `CharacterSnapshot`.
- Respawn y reconexión usan `map.spawn` o `safeX/safeZ` validados con `isWalkable`.

## Cliente 3D (Fase 2)

- `world/materials.ts`: texturas procedurales `DynamicTexture` (césped, adoquín, enlucido, madera, teja, piedra, agua, follaje).
- `world/structures.ts`: geometría modular de edificios, murallas, torres y puertas; `getStructureColor`.
- `world/props.ts`: fuente animada, instancias de árboles/farolas/arbustos, bancos, portal visual y marcador de destino.
- `world/LorenciaWorld.ts`: terreno, plaza, caminos, luces, sombras y calidad adaptativa.
- `world/CameraRig.ts`: `ArcRotateCamera` ortográfica isométrica fija (`alpha=-π/4`, `beta=0.88`), wheel zoom y follow suave con límites.
- `entities/CharacterVisual.ts`: humanoidal modular con palette por clase/NPC, animaciones `idle`/`walk`/`run`, sombra, etiqueta y barra HP.
- `scene.ts`: orquesta mundo, cámara, entidades, raycast de clic/NPC/portal, interpolación y datos de minimapa.
- `ui/Minimap.tsx` y `App.tsx`: HUD de conexión, minimapa en vivo, diálogo NPC, inventario, chat y log.

## Despliegue

- Local: `npm.cmd run dev` + `cloudflared tunnel --url http://localhost:5173`. Vite hace proxy de `/api` → `:3001` y `/ws` → `:2567`, con `allowedHosts: ['.trycloudflare.com']`.
- Producción: configuraciones en `deploy/` (Oracle nginx) y `vercel.json` / `fly.toml`; Docker Compose levanta PostgreSQL y Redis con puertos locales.
