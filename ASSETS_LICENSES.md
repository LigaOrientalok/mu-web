# Licencias y procedencia de assets — Aetheria

Fecha de verificación de fuentes y licencias: **2026-12-29**.

Este documento cubre los modelos 3D esqueletados (`game-client/public/models/*.glb`), las animaciones retargetadas o compuestas, la textura de entorno IBL (`game-client/public/env/environmentSpecular.env`) y los gráficos/efectos generados por código del cliente. Ningún archivo fue extraído, copiado ni redistribuido desde **MU Online** ni de ningún otro juego comercial.

---

## 1. Resumen de licencias por categoría

| Categoría | Procedencia | Licencia | URL de licencia | ¿Uso comercial / modificación? | Origen IA declarado por la fuente |
|---|---|---|---|---|---|
| Mallas base de personajes, NPCs, monstruos y jefe (`*-rigged.glb` de Grab3D) | Grab3D (`https://grab3d.com`) | **CC0 1.0 Universal (Public Domain Dedication)** | `https://creativecommons.org/publicdomain/zero/1.0/` · términos del sitio: `https://grab3d.com/license/` | Sí: uso comercial, modificación y redistribución permitidos; no exige atribución ("as is") | **AI-assisted (Ruta A)**: borrador 3D generado por IA a partir de una imagen de referencia creada para ese modelo, limpiado/retrabajado en Blender y auto-riggeado por Grab3D |
| Armas y escudos (`w-*.glb` de Grab3D / Cozy Weapons & Armor Kit) | Grab3D (`https://grab3d.com`) | **CC0 1.0 Universal (Public Domain Dedication)** | `https://creativecommons.org/publicdomain/zero/1.0/` · `https://grab3d.com/license/` | Sí: uso comercial, modificación y redistribución permitidos; sin atribución obligatoria | **Procedural (Ruta B)**: geometría y texturas **no generadas por IA**; creadas con scripts Python de Blender escritos con asistencia de IA en código (`ai_assisted_code: true`) |
| Animaciones humanoides retargetadas (clips `UAL1.glb` / `UAL2.glb`) | **Quaternius — Universal Animation Library** (vía mirror `Dallolz/moorfall-assets`) | **CC0 1.0 Universal** | `https://creativecommons.org/publicdomain/zero/1.0/` · `https://quaternius.com/` · mirror `LICENSE.md`: `https://raw.githubusercontent.com/Dallolz/moorfall-assets/main/LICENSE.md` | Sí | **Sin IA generativa** según fuente (animaciones hechas a mano por Quaternius); en este proyecto solo se retargetan/recortan en Blender |
| Textura de entorno IBL prefiltrada `environmentSpecular.env` | **Babylon.js Assets** (`core/environments/environmentSpecular.env`) | **CC BY 4.0** (sin override específico en `core/environments/`) | `https://creativecommons.org/licenses/by/4.0/` · repo `https://github.com/BabylonJS/Assets` | Sí, con atribución | Asset oficial de Babylon.js; ver sección 4 |
| Retargeting, reducción de polígonos, ensamblado de armas, paleta del lobo y clips extra del lobo | Pipeline propio del proyecto (`build_models.py` en Blender Python) | Obra derivada CC0 de las bases CC0 | — | Sí | Código Python escrito con asistencia de IA; transformaciones geométricas numéricas (no modelos generativos) |
| Efectos visuales (slashes, proyectiles, rayos, círculos/AoE, telegraphs, burbujas de shield, partículas, pilares, popups) y texturas de barras/nombres | Código del proyecto (`game-client/src/vfx/SkillVfxManager.ts`, `CharacterVisual.ts`) | Código del proyecto | — | Sí | Generados en tiempo de ejecución con geometrías emisivas y `DynamicTexture` (canvas 2D local). **No hay imágenes externas ni texturas generadas por IA** |
| Iconos de skills del HUD (`SkillIcon`) | Código del proyecto (`game-client/src/App.tsx`) | Código del proyecto | — | Sí | Iconos SVG inline escritos en código. Solo UI, nunca sustituyen modelos 3D |
| Escenarios (ciudad de Lorencia, Vega de Ceniza, props, árboles, piedras, suelo) | Código del proyecto (`game-client/src/world/LorenciaWorld.ts`, `props.ts`) | Código del proyecto | — | Sí | Geometría procedural y materiales en código Babylon.js; no proceden de MU Online |

**Atribución recomendada (voluntaria pero agradecida por los autores):**
- Modelos base y armas: **Grab3D** — `https://grab3d.com` (CC0 1.0). Grab3D incluye en sus metadatos `"creditText": "Grab3D"` como crédito voluntario.
- Animaciones: **Quaternius — Universal Animation Library** — `https://quaternius.com` (CC0 1.0). Mirror utilizado para la descarga: `https://github.com/Dallolz/moorfall-assets` (cuyo `LICENSE.md` confirma CC0 1.0 para `animations/`, `characters/` y `weapons/` de Quaternius).
- Iluminación basada en imagen (IBL): **Babylon.js** — `https://www.babylonjs.com/` (`https://github.com/BabylonJS/Assets`, CC BY 4.0).

---

## 2. Origen de IA: declaración honesta (Ruta A vs Ruta B)

1. **Mallas de personajes, NPCs, monstruos y jefe — Ruta A (`origin: ai-assisted`, `ai_content: true` en el catálogo de Grab3D):**
   - Según la documentación de procedencia de Grab3D (`https://grab3d.com/how-we-make-models/`), las mallas High Detail **comienzan como borradores 3D generados por IA (Meshy) a partir de imágenes de referencia generadas para ese fin** y después se **limpian, corrigen y retexturizan en Blender** por Grab3D; los humanoides se auto-riggean y Grab3D rehornada/restaura la textura original sobre la malla riggeada.
   - Por tanto, **las geometrías y texturas base sí tienen origen generativo por IA (asistido, con retrabajo humano/herramientas en Blender)**, aunque la licencia aplicada sea CC0 1.0.
   - Sobre esas mallas base, el proyecto añade una transformación sustancial en Blender mediante script (`build_models.py`): normalización de altura y orientación (`+Z` hacia delante), mapeo de huesos al esqueleto UAL, retargeting de 9–11 clips por personaje, encaje y orientación de armas GLB en manos (`RightHand`/`LeftHand`), reducción de triángulos a ~30.000–39.500 y exportación PBR `.glb`.
   - **Implicación para publicación en tiendas/plataformas:** si una plataforma exige declarar contenido generado o asistido por IA (p. ej. encuestas de contenido de Steam), estos modelos deben declararse como **IA asistida / AI-assisted** en su arte 3D base (con limpieza en Blender), no como escultura 100% manual ni 100% procedural.

2. **Armas y escudos — Ruta B (`method: procedural`):**
   - Verificado en la ficha de arma (`longsword`, kit `https://grab3d.com/kits/cozy-weapons-armor/`) y en el archivo de licencia descargado junto a la guadaña (`w-scythe-LICENSE.txt`), que dice literalmente:
     - Licencia: `CC0 1.0 Universal (CC0 1.0) Public Domain Dedication` — Grab3D Germany — `https://creativecommons.org/publicdomain/zero/1.0/legalcode`
     - Procedencia/IA: `Method: procedural (no AI-generated geometry or textures, AI-assisted code)` — geometría y texturas construidas proceduralmente con scripts Blender **sin modelos generativos produciendo malla o textura**; los scripts fueron escritos con asistencia de IA para código.

3. **Clips del Lobo de Sombra (`lobo_sombra.glb`):**
   - Los clips de locomoción base (`idle`, `walk`, `run`) proceden de los clips cuadrúpedos nativos del rig `arctic-wolf` (`wolf_native_sample`, muestreo exacto en espacio de armature sin alterar rolls/T-pose).
   - Los clips `attack`, `hit` y `shield` son **curvas de rotación de huesos programadas en Python** (`wolf_custom_clip`, `brace`, etc.) sobre la pose base del propio lobo; `skill`, `cast` y `death` se derivan de su muestreo/clips propios. No se aplicó retarget humanoide sobre un cuadrúpedo.

4. **Textura de `lobo_sombra.glb`:**
   - No se creó con IA ni se descargó de internet. Es la **propia textura Base Color del `arctic-wolf` de Grab3D (CC0)** a la que `wolf_tint_basecolor()` aplicó en Blender una multiplicación por canal `(R*0.34+0.02, G*0.31+0.018, B*0.40+0.038)` para obtener un pelaje gris azulado oscuro coherente con su nombre ("Lobo de Sombra").
   - Es la **misma especie base (lobo) con paleta propia**; no se recoloreó una malla de otra especie para fingir un monstruo distinto. El resto de especies usan cada una **su propio modelo GLB de distinta geometría** (goblin, lobo, esqueleto, momia/centinela, gólem, krampus/demonio, rey/jefe del umbral).

---

## 3. Tabla completa de los 15 GLB empaquetados

Archivos en `game-client/public/models/`. Para cada modelo se indica:
- **Archivo fuente**: nombre local de la descarga en crudo (`<slug>-rigged.glb` para cuerpos; `w-<slug>.glb` para armas/escudos) y URL directa verificada.
- **URL canónica de ficha**: verificada contra el sitemap de Grab3D (`https://grab3d.com/sitemap-models.xml`) y accesible públicamente.

### 3.1 Cuerpos (1 GLB único por clase, NPC o especie)

| GLB final | Uso en Aetheria | Slug Grab3D y archivo fuente | URL directa GLB | Ficha canónica verificada | Tris aprox. / Clips incluidos |
|---|---|---|---|---|---|
| `caballero.glb` | Clase Caballero (caballero con armadura pesada) | `armored-knight` · `armored-knight-rigged.glb` | `https://grab3d.com/dl/armored-knight-rigged/armored-knight-rigged.glb` | `https://grab3d.com/models/characters/armored-knight/` | 39.498 tris · 11 clips (`idle,walk,run,sprint,attack,attack2,skill,cast,shield,hit,death`) |
| `arcanista.glb` | Clase Arcanista (mago) | `wizard` · `wizard-rigged.glb` | `https://grab3d.com/dl/wizard-rigged/wizard-rigged.glb` | `https://grab3d.com/models/characters/wizard/` | 34.999 tris · 11 clips |
| `exploradora.glb` | Clase Exploradora (arquera encapuchada) | `hooded-rogue` · `hooded-rogue-rigged.glb` | `https://grab3d.com/dl/hooded-rogue-rigged/hooded-rogue-rigged.glb` | `https://grab3d.com/models/characters/hooded-rogue/` | 35.000 tris · 11 clips |
| `hibrido.glb` | Clase Caminante del Umbral / Híbrido | `barbarian` · `barbarian-rigged.glb` | `https://grab3d.com/dl/barbarian-rigged/barbarian-rigged.glb` | `https://grab3d.com/models/characters/barbarian/` | 34.500 tris · 11 clips |
| `npc_elena.glb` | NPC Guía Elena (`bienvenida`) | `female-knight` · `female-knight-rigged.glb` | `https://grab3d.com/dl/female-knight-rigged/female-knight-rigged.glb` | `https://grab3d.com/models/characters/female-knight/` | 34.500 tris · 9 clips (`idle,walk,run,talk,attack,skill,shield,hit,death`) |
| `npc_dorn.glb` | NPC Herrero Dorn (`herrero`) | `viking` · `viking-rigged.glb` | `https://grab3d.com/dl/viking-rigged/viking-rigged.glb` | `https://grab3d.com/models/characters/viking/` | 34.500 tris · 8 clips (`idle,walk,run,talk,attack,skill,hit,death`) |
| `npc_lira.glb` | NPC Comerciante Lira (`comerciante`) | `queen` · `queen-rigged.glb` | `https://grab3d.com/dl/queen-rigged/queen-rigged.glb` | `https://grab3d.com/models/characters/queen/` | 29.999 tris · 8 clips con `talk` |
| `npc_roland.glb` | NPC Guardia Roland (`guardia`) | `leather-armor-warrior` · `leather-armor-warrior-rigged.glb` | `https://grab3d.com/dl/leather-armor-warrior-rigged/leather-armor-warrior-rigged.glb` | `https://grab3d.com/models/characters/leather-armor-warrior/` | 39.500 tris · 9 clips (`shield` sin `attack2`) |
| `goblin.glb` | Monstruo Goblin Saqueador | `goblin` · `goblin-rigged.glb` | `https://grab3d.com/dl/goblin-rigged/goblin-rigged.glb` | `https://grab3d.com/models/characters/goblin/` | 33.499 tris · 8 clips (`idle,walk,run,attack,skill,shield,hit,death`) |
| `lobo_sombra.glb` | Monstruo Lobo de Sombra | `arctic-wolf` · `arctic-wolf-rigged.glb` | `https://grab3d.com/dl/arctic-wolf-rigged/arctic-wolf-rigged.glb` | `https://grab3d.com/models/animals/arctic-wolf/` | 35.000 tris · 9 clips (`idle,walk,run,attack,skill,cast,shield,hit,death`; 34 huesos) |
| `skeleton_warrior.glb` | Monstruo Guerrero Esqueleto | `skeleton-warrior` · `skeleton-warrior-rigged.glb` | `https://grab3d.com/dl/skeleton-warrior-rigged/skeleton-warrior-rigged.glb` | `https://grab3d.com/models/characters/skeleton-warrior/` | 38.998 tris · 9 clips (`idle,walk,run,attack,attack2,skill,shield,hit,death`) |
| `centinela.glb` | Monstruo Centinela Rúnico | `mummy` · `mummy-rigged.glb` | `https://grab3d.com/dl/mummy-rigged/mummy-rigged.glb` | `https://grab3d.com/models/creatures/mummy/` | 34.500 tris · 9 clips |
| `golem.glb` | Monstruo Gólem de Musgo | `stone-golem` · `stone-golem-rigged.glb` | `https://grab3d.com/dl/stone-golem-rigged/stone-golem-rigged.glb` | `https://grab3d.com/models/creatures/stone-golem/` | 30.000 tris · 9 clips |
| `demonio.glb` | Monstruo Demonio de Ceniza | `krampus` · `krampus-rigged.glb` | `https://grab3d.com/dl/krampus-rigged/krampus-rigged.glb` | `https://grab3d.com/models/creatures/krampus/` | 29.999 tris · 11 clips (`cast` incluido) |
| `boss_umbral.glb` | Jefe Rey del Umbral (`rey_umbral`) | `king` · `king-rigged.glb` | `https://grab3d.com/dl/king-rigged/king-rigged.glb` | `https://grab3d.com/models/characters/king/` | 36.000 tris · 11 clips |

Licencia de los 15 cuerpos: **CC0 1.0 Universal** de Grab3D (`https://creativecommons.org/publicdomain/zero/1.0/`, términos en `https://grab3d.com/license/`). Origen IA: **Ruta A (`ai-assisted`, bases Meshy limpiadas en Blender)** según `https://grab3d.com/how-we-make-models/`.

### 3.2 Armas y escudos fusionados en los GLB (no son meshes primitivos)

Todos proceden de Grab3D, licencia **CC0 1.0 Universal** (`https://creativecommons.org/publicdomain/zero/1.0/`), origen **procedural en scripts Blender (Ruta B, sin geometría/texturas de IA generativa; código de scripts con asistencia IA)**.

| Slug de arma / escudo | Archivo fuente local (renombrado con prefijo `w-`) | URL directa GLB | Ficha canónica verificada | Usado en |
|---|---|---|---|---|
| `longsword` | `w-longsword.glb` | `https://grab3d.com/dl/longsword/longsword.glb` | `https://grab3d.com/models/weapons/longsword/` | `caballero.glb` |
| `kite-shield` | `w-kite-shield.glb` | `https://grab3d.com/dl/kite-shield/kite-shield.glb` | `https://grab3d.com/models/weapons/kite-shield/` | `caballero.glb` |
| `wizard-staff` | `w-wizard-staff.glb` | `https://grab3d.com/dl/wizard-staff/wizard-staff.glb` | `https://grab3d.com/models/weapons/wizard-staff/` | `arcanista.glb` |
| `longbow` (espejado a mano izq.) | `w-longbow.glb` | `https://grab3d.com/dl/longbow/longbow.glb` | `https://grab3d.com/models/weapons/longbow/` | `exploradora.glb` |
| `battle-axe` | `w-battle-axe.glb` | `https://grab3d.com/dl/battle-axe/battle-axe.glb` | `https://grab3d.com/models/weapons/battle-axe/` | `hibrido.glb` |
| `fantasy-sword` | `w-fantasy-sword.glb` | `https://grab3d.com/dl/fantasy-sword/fantasy-sword.glb` | `https://grab3d.com/models/weapons/fantasy-sword/` | `npc_elena.glb`, `skeleton_warrior.glb` |
| `mace` | `w-mace.glb` | `https://grab3d.com/dl/mace/mace.glb` | `https://grab3d.com/models/weapons/mace/` | `npc_dorn.glb` |
| `halberd` | `w-halberd.glb` | `https://grab3d.com/dl/halberd/halberd.glb` | `https://grab3d.com/models/weapons/halberd/` | `npc_roland.glb` |
| `round-shield` | `w-round-shield.glb` | `https://grab3d.com/dl/round-shield/round-shield.glb` | `https://grab3d.com/models/weapons/round-shield/` | `npc_roland.glb`, `skeleton_warrior.glb` |
| `dagger` | `w-dagger.glb` | `https://grab3d.com/dl/dagger/dagger.glb` | `https://grab3d.com/models/weapons/dagger/` | `goblin.glb` |
| `spear` | `w-spear.glb` | `https://grab3d.com/dl/spear/spear.glb` | `https://grab3d.com/models/weapons/spear/` | `centinela.glb` |
| `scythe` | `w-scythe.glb` | `https://grab3d.com/dl/scythe/scythe.glb` | `https://grab3d.com/models/weapons/scythe/` | `boss_umbral.glb` |

Los GLB fuente de armas se descargaron del endpoint público `https://grab3d.com/dl/<slug>/<slug>.glb` y se guardaron en local como `w-<slug>.glb`; por eso arriba se listan ambos nombres. Las armas se integran dentro de la malla/huesos del `.glb` final (`RightHand`/`LeftHand`) con su propio material PBR; **ningún arma final del juego se dibuja con primitivas de Babylon**.

### 3.3 Animaciones (Quaternius Universal Animation Library)

- Fuente original: **Quaternius — Universal Animation Library**, `https://quaternius.com/` — licencia **CC0 1.0** (`https://creativecommons.org/publicdomain/zero/1.0/`).
- Mirror del que se obtuvieron los archivos exactos:
  - Repositorio: `https://github.com/Dallolz/moorfall-assets`
  - `UAL1.glb`: `https://github.com/Dallolz/moorfall-assets/blob/main/animations/UAL1.glb` (7.618.436 bytes)
  - `UAL2.glb`: `https://github.com/Dallolz/moorfall-assets/blob/main/animations/UAL2.glb` (8.061.600 bytes)
  - `LICENSE.md` del mirror (leído y verificado): `https://raw.githubusercontent.com/Dallolz/moorfall-assets/main/LICENSE.md` — declara explícitamente que todos los modelos 3D del repositorio son **CC0 1.0 Universal** y atribuye a Quaternius `animations/`, `characters/` (`Universal Animation Library`, `Universal Base Characters`, `Modular Character Outfits`) y `weapons/` (`Modular Weapons Pack`).
- Uso en Aetheria: **solo clips de animación** retargetados en Blender al rig de cada cuerpo de Grab3D (selección de segmentos de `Idle_Loop`, `Walk_Formal_Loop`, `Jog_Fwd_Loop`, `Sword_Attack`, `Sword_Regular_C`, `Cast_*`, `Sword_Block`, `Hit_Chest`, `Death01`, etc., según perfil `knight`, `mage`, `archer`, `goblin`, `boss`, `npc_*` de `build_models.py`). **No se usan las mallas de personajes base ni de outfits de UAL en los GLB finales** (todas las mallas son de Grab3D; los recursos `characters/` y `weapons/` citados en el `LICENSE.md` del mirror solo aparecen aquí para describir íntegramente el alcance de su licencia).

---

## 4. Entorno de iluminación IBL (`game-client/public/env/environmentSpecular.env`)

- Archivo local: `game-client/public/env/environmentSpecular.env` (273.974 bytes).
- Fuente exacta verificada en el árbol git de `BabylonJS/Assets` (misma ruta, tamaño 273.974 bytes y SHA `33d339f14a3e16fcbd9c81c50b63a9785f2b7a2c`):
  - Ruta en el repo: `core/environments/environmentSpecular.env`
  - URL en GitHub: `https://github.com/BabylonJS/Assets/blob/master/core/environments/environmentSpecular.env`
  - URL raw: `https://raw.githubusercontent.com/BabylonJS/Assets/master/core/environments/environmentSpecular.env`
  - CDN oficial Babylon: `https://assets.babylonjs.com/environments/environmentSpecular.env`
- Licencia: **Creative Commons Attribution 4.0 International (CC BY 4.0)**, conforme al `README.md` de `BabylonJS/Assets` ("Unless specified otherwise in the asset folder"); se comprobó que `core/environments/` **no tiene `README.md` ni override de licencia propio** (devuelve 404).
- Texto de atribución a incluir en créditos del juego:
  > Environment texture `environmentSpecular.env` by **Babylon.js** (`https://www.babylonjs.com/`, `https://github.com/BabylonJS/Assets`), licensed under **CC BY 4.0** (`https://creativecommons.org/licenses/by/4.0/`). Used as prefiltered IBL environment map.
- Cambios realizados sobre el archivo: **ninguno** (se sirve tal cual desde `public/env/`; Babylon lo carga con `CubeTexture.CreateFromPrefilteredData`).

---

## 5. Renderizado en cliente: qué es GLB real y qué es VFX/UI permitido

- **100% GLB esqueletado + PBR**: los 4 personajes jugables, los 4 NPCs y las 6 especies normales de monstruos + 1 jefe (7 GLBs de monstruo). Sus armas, escudos y armaduras forman parte de esos `.glb` (mallas con esqueleto, `Skeleton` y texturas PBR empaquetadas en el archivo). En runtime se instancian con `instantiateModelsToScene(..., { doNotInstantiate: true })` para que **cada entidad tenga su propio `Skeleton` y sus propios huesos independientes**, compartiendo materiales/geometría de forma segura sin destruirlos al despawn.
- **Elementos en 2D que solo son HUD/información (no sustituyen cuerpos)**:
  - Plano de barra de vida y nombre sobre cada entidad (`DynamicTexture` de texto, `isPickable = false`, excluido del `GlowLayer`).
  - Panel de objetivo, barras de vida/maná/EXP, minimapa y iconos SVG de skills en el DOM React.
- **VFX que sí usan geometrías simples emisivas o `DynamicTexture` por diseño** (nunca cuerpos/armas/armaduras):
  - Anillos/arcos de slash (`CreateTorus`/cintas), círculos de invocación, proyectiles y estelas de fuego/rayo/físico, rayos/relámpagos (`CreateTube`/líneas emisivas), anillos de impacto, ondas expansivas, telegraphs rojos de jefe y de AoE, pilares de `Cataclismo del Umbral` y de renacimiento, burbujas esféricas translúcidas de shield mientras `shieldRatio > 0`, partículas (`ParticleSystem` con textura radial generada en canvas local) y números de daño (`DynamicTexture` en planos billboard).
  - Portales del mundo (`createPortalVisual`) y marcador de destino al hacer clic: indicadores de mundo tipo anillo/portal, no personajes ni armas.
  - Drops en el suelo: poliedro pequeño luminoso (`size: 0.35`) que representa el objeto caído a recoger (prohibido reemplazar cuerpos por poliedros; los drops no tienen cuerpo 3D dedicado).

---

## 6. Limitaciones conocidas y decisiones de alcance

1. **Número de modelos de monstruo: 6 especies normales + 1 jefe = 7 GLBs de monstruo únicos** (más 4 clases y 4 NPCs = **15 GLBs en total**). Aunque el planteamiento original mencionara "7 especies normales + 1 jefe", en `game-data` (`monsters.json`) existen **exactamente 6 especies normales** (`goblin_saqueador`, `lobo_sombra`, `guerrero_esqueleto`, `golem_musgo`, `centinela_runico`, `demonio_ceniza`) y **1 jefe** (`rey_umbral`). No se duplicó ni recoloreó otro cuerpo para fingir una séptima especie normal inexistente en los datos del servidor.
2. **Calidad de bases AI-assisted**: al proceder los cuerpos base de borradores Meshy retrabajados en Blender (Ruta A de Grab3D), pueden existir micro-imperfecciones residuales de malla, UV o pesado de huesos en poses extremas, típicas de modelos auto-riggeados de alta densidad reducida a ~30k–39k tris. Las armas están fusionadas rígidamente al hueso de mano; acciones de dos manos o de disparo de arco tienen limitaciones naturales de un rig simplificado de 24 huesos sin IK en runtime.
3. **Sin blendshapes faciales ni lip-sync**: los modelos no incluyen `morphTarget` de fonemas/expresiones faciales. La animación `talk` de NPC es **corporal/de gesto** (brazos, torso y cabeza) y se sincroniza por estado (`npc.anim === 'talk'`) para todos los clientes mientras dura el diálogo.
4. **Escalas y silueta**: los tamaños de juego se ajustan por `displayScale` del servidor (`game-data/monsters.json` y `state.displayScale`) — goblin más pequeño (`0.78`), lobo a escala propia (`1.18`), esqueleto humanoide (`1.06`), centinela (`1.28`), gólem grande (`2.05`), demonio (`1.85`) y jefe del umbral (`2.35`). Cada especie conserva su malla y textura PBR propias (en el lobo, paleta oscura derivada de su propia textura).
5. **Crédito en UI del juego**: los assets CC0 no obligan a atribuir, pero sí se recomienda incluir la nota de la sección 1 en los créditos; para el `.env` de Babylon (CC BY 4.0) la atribución a Babylon.js **sí es obligatoria** y debe conservarse en cualquier distribución del cliente o build de producción.
