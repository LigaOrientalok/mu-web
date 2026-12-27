# Diseño del juego — Aetheria MMORPG

## Principios

- Un solo mundo global persistente, una sola economía: el oro y los ítems valen lo mismo en Lorencia y en Vega de Ceniza.
- Servidor autoritativo: el cliente nunca decide posición, daño, botín ni estado de inventario.
- Progresión visible a largo plazo (nivel 400) sin instancias privadas ni reinicios de economía.
- Ciudad segura como hub social y de aprovisionamiento; combate fuera de las murallas.

## Lorencia (Fase 2)

Ciudad amurallada de 70×70 unidades, spawn `(0, 6)`, `safeRadius: 34` (zona segura; no se pierde oro al morir dentro).

Composición:
- Plaza central con fuente y caminos de adoquín en cruz.
- Herrería (`smithy`, oeste) y tienda (`shop`, este).
- 8 casas distribuidas en los cuadrantes, 4 torres en las esquinas, 4 puertas cardinales y murallas perimetrales.
- Árboles, farolas y bancos como decoración con colisión donde corresponde.
- 4 portales cardinales hacia Vega de Ceniza; retorno `portal_lorencia` → `(0, 24)`.

### NPCs

| ID | Nombre | Rol | Diálogo |
| --- | --- | --- | --- |
| `guia_elena` | Guía Elena | Bienvenida | Explica movimiento (clic/WASD/Shift) y a quién visitar |
| `herrero_dorn` | Herrero Dorn | Herrero | Forja de armas/armaduras (templado planeado) |
| `comerciante_lira` | Comerciante Lira | Comerciante | Pociones y provisiones; economía única |
| `guardia_roland` | Guardia Roland | Guardia | Indica la puerta sur a Vega de Ceniza y la zona segura |

Interacción: acercarse a ≤ 3.5 unidades y hacer clic sobre el NPC (o pulsar interactuar) → `MSG.INTERACT_NPC` → `EV.NPC_DIALOG` con líneas de diálogo. Los NPCs tienen radio de 0.55 (no se puede caminar encima de ellos, pero sí junto a ellos).

## Controles

- **Clic izquierdo en el suelo**: mover por ruta A* evitando edificios, murallas, fuente, árboles y NPCs; marcador dorado de destino.
- **Clic en NPC / portal / monstruo**: interactuar / viajar / objetivo de combate.
- **WASD o flechas**: caminar en dirección relativa a la cámara isométrica.
- **Shift + movimiento**: correr (`anim: run`, mayor velocidad autoritativa).
- **Rueda del ratón**: zoom ortográfico limitado; la cámara sigue al personaje sin rotación libre.

## Clases y combate (Fase 1, base)

- `caballero` (FUE), `arcanista` (ENE), `exploradora` (AGI), `hibrido` (equilibrado).
- Daño, defensas, curación y EXP siguen `shared/src/formulas.ts`; curva hasta nivel 400.
- Vega de Ceniza: zona de combate con monstruos (`lobo_sombra`, etc.), botín, oro y EXP; portal de retorno a Lorencia.

## Economía e inventario

- Oro, ítems y stats se persisten en PostgreSQL y se sincronizan al entrar (`EV.WELCOME`, `EV.INVENTORY`).
- Consumibles utilizables desde el inventario (`MSG.USE_ITEM`); tienda/forja se integrarán sobre este mismo sistema sin monedas separadas.

## Seguridad y zona segura

- `isInSafeZone` usa `safeRadius` desde `map.spawn`.
- Dentro de zona segura se guarda `safeX/safeZ` y se usa como punto de respawn/reconexión válido (validado con `isWalkable`).
- Portal y spawn siempre se validan contra colisiones antes de aterrizar al jugador.

## Estética

- Isométrica 3D con materiales y texturas procedurales (sin sprites planos ni imágenes 2D como mundo).
- Iluminación hemisférica + solar con sombras adaptativas y niebla suave.
- Personajes modulares con animación procedural de extremidades, capa/arma por clase, sombra, nombre y barra de vida.
- Minimapa en vivo con obstáculos, caminos, NPCs, portales y jugadores.
