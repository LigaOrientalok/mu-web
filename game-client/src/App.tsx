import { useCallback, useEffect, useRef, useState } from 'react';
import { Client, Room } from 'colyseus.js';
import { getClass, getMap, getItem, gameConfig } from '@aetheria/game-data';
import { EV, MSG, expForLevel, type InventoryItemDTO, type CombatEvent, type SkillElement } from '@aetheria/shared';
import { api, getToken, setToken, type CharacterDTO } from './api';
import { GameScene, type SceneSnapshot } from './scene';
import { Minimap } from './ui/Minimap';

const GAME_URL = (import.meta as any).env?.VITE_GAME_URL || 'ws://localhost:2567';

interface WelcomePayload {
  character: CharacterDTO;
  items: InventoryItemDTO[];
  map: { id: string; name: string; type: string };
  config: any;
  instanceId: string;
}

function buildSceneSnapshot(raw: unknown): SceneSnapshot {
  const state = raw as any;
  return {
    mapId: state.mapId,
    mapName: state.mapName,
    players: Array.from(state.players.values()).map((p: any) => ({
      id: p.id, name: p.name, classId: p.classId, level: p.level,
      x: p.x, z: p.z, rotation: p.rotation, anim: p.anim, moving: p.moving,
      hp: p.hp, maxHp: p.maxHp, dead: p.dead, shieldRatio: p.shieldRatio || 0,
      mp: p.mp, exp: p.exp, gold: p.gold,
    })),
    npcs: Array.from(state.npcs.values()).map((n: any) => ({
      id: n.id, name: n.name, type: n.type, x: n.x, z: n.z, rotation: n.rotation, anim: n.anim || 'idle',
    })),
    monsters: Array.from(state.monsters.values()).map((m: any) => ({
      id: m.id, name: m.name, defId: m.defId, level: m.level, hp: m.hp, maxHp: m.maxHp,
      x: m.x, z: m.z, rotation: m.rotation, dead: m.dead, anim: m.anim || 'idle',
      training: !!m.training, isBoss: !!m.isBoss, element: m.element, displayScale: m.displayScale,
    })),
    drops: Array.from(state.drops.values()).map((d: any) => ({
      id: d.id, itemId: d.itemId, x: d.x, z: d.z,
    })),
    portals: Array.from(state.portals.values()).map((p: any) => ({
      id: p.id, name: p.name, x: p.x, z: p.z, targetMap: p.targetMap,
    })),
  };
}

export default function App() {
  const [token, setJwt] = useState<string | null>(getToken());
  const [username, setUsername] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [userInput, setUserInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passInput, setPassInput] = useState('');
  const [chars, setChars] = useState<CharacterDTO[]>([]);
  const [selected, setSelected] = useState<CharacterDTO | null>(null);
  const [newName, setNewName] = useState('');
  const [newClass, setNewClass] = useState('caballero');
  const [error, setError] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const [chat, setChat] = useState('');
  const [showBag, setShowBag] = useState(false);
  const [welcome, setWelcome] = useState<WelcomePayload | null>(null);
  const [hud, setHud] = useState<Record<string, any>>({});
  const [inventory, setInventory] = useState<InventoryItemDTO[]>([]);
  const [mapInfo, setMapInfo] = useState<{ id: string; name: string; type: string } | null>(null);
  const [dialog, setDialog] = useState<{ name: string; lines: string[] } | null>(null);
  const [connected, setConnected] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [cooldowns, setCooldowns] = useState<Record<string, number>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [quality, setQuality] = useState<'low' | 'medium' | 'high'>('high');
  const [targetId, setTargetId] = useState<string | null>(null);
  const [targetInfo, setTargetInfo] = useState<{ id: string; name: string; level: number; hp: number; maxHp: number; isBoss: boolean; training: boolean; element?: string } | null>(null);
  const [shakeMode, setShakeMode] = useState<'media' | 'suave' | 'off'>('media');
  const [poisonUntil, setPoisonUntil] = useState(0);
  const [bossWindup, setBossWindup] = useState<{ bossId: string; name: string; startAt: number; endAt: number; x: number; z: number; radius: number } | null>(null);
  const cooldownsRef = useRef<Record<string, number>>({});
  const targetIdRef = useRef<string | null>(null);
  const selectedTargetIdRef = useRef<string | null>(null);
  const castSkillRef = useRef<(slot: number) => void>(() => {});
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef<Room | null>(null);
  const sceneRef = useRef<GameScene | null>(null);
  const clientRef = useRef(new Client(GAME_URL));
  const characterRef = useRef<CharacterDTO | null>(null);
  const myIdRef = useRef('');
  const lastLevelRef = useRef(1);
  const prevCoolingRef = useRef<Record<string, boolean>>({});
  const readyAtRef = useRef<Record<string, number>>({});

  const pushLog = useCallback((line: string) => {
    setLog(prev => [...prev.slice(-60), line]);
  }, []);

  const getMinimap = useCallback(() => sceneRef.current?.getMinimapData() ?? null, []);

  useEffect(() => {
    if (!welcome) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 80);
    return () => window.clearInterval(t);
  }, [welcome]);

  const updateTargetFromState = useCallback((state: any, id: string | null) => {
    if (!id || !state?.monsters) {
      setTargetInfo(null);
      return;
    }
    const m = state.monsters.get(id);
    if (!m || m.dead) {
      setTargetInfo(null);
      return;
    }
    setTargetInfo(prev => {
      const next = {
        id: m.id, name: m.name, level: m.level, hp: m.hp, maxHp: m.maxHp,
        isBoss: !!m.isBoss, training: !!m.training, element: m.element || undefined,
      };
      if (prev && prev.id === next.id && prev.name === next.name && prev.level === next.level &&
        prev.hp === next.hp && prev.maxHp === next.maxHp && prev.isBoss === next.isBoss && prev.training === next.training && prev.element === next.element) {
        return prev;
      }
      return next;
    });
  }, []);

  const refreshChars = useCallback(async () => {
    const data = await api<CharacterDTO[]>('/api/characters');
    setChars(data);
  }, []);

  useEffect(() => {
    if (token) {
      api<{ username: string }>('/api/me').then(d => setUsername(d.username)).catch(() => {});
      refreshChars().catch(() => {});
    }
  }, [token, refreshChars]);

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const path = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const data = await api<{ token: string; account: { username: string } }>(path, {
        method: 'POST',
        body: authMode === 'register'
          ? { username: userInput, email: emailInput, password: passInput }
          : { username: userInput, password: passInput },
        token: null,
      });
      setToken(data.token);
      setJwt(data.token);
      setUsername(data.account.username);
      await refreshChars();
    } catch (err: any) { setError(err.message); }
  }

  async function createChar(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/characters', { method: 'POST', body: { name: newName, class: newClass } });
      setNewName('');
      await refreshChars();
    } catch (err: any) { setError(err.message); }
  }

  async function deleteChar(id: string) {
    setError('');
    try {
      await api(`/api/characters/${id}`, { method: 'DELETE' });
      await refreshChars();
    } catch (err: any) { setError(err.message); }
  }

  function leaveRoom(): Promise<void> {
    sceneRef.current?.dispose();
    sceneRef.current = null;
    const prevRoom = roomRef.current;
    roomRef.current = null;
    const leaveDone: Promise<void> = prevRoom ? prevRoom.leave().then(() => undefined, () => undefined) : Promise.resolve();
    setWelcome(null);
    setMapInfo(null);
    setInventory([]);
    setHud({});
    setDialog(null);
    setConnected(false);
    cooldownsRef.current = {};
    setCooldowns({});
    targetIdRef.current = null;
    selectedTargetIdRef.current = null;
    setTargetId(null);
    setTargetInfo(null);
    setBossWindup(null);
    setPoisonUntil(0);
    prevCoolingRef.current = {};
    readyAtRef.current = {};
    return leaveDone;
  }

  useEffect(() => {
    const onErr = (e: ErrorEvent) => setRenderError(`Error JS: ${e.message}`);
    const onRej = (e: PromiseRejectionEvent) => setRenderError(`Promesa fallida: ${String(e.reason)}`);
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
      sceneRef.current?.dispose();
      roomRef.current?.leave();
    };
  }, []);

  async function joinWorld(char: CharacterDTO, targetMap?: string, targetX?: number, targetZ?: number) {
    if (!token) return;
    const leaveDone = leaveRoom();
    characterRef.current = char;
    setSelected(char);
    const mapId = targetMap || char.mapId || 'lorencia';
    try {
      await Promise.race([leaveDone, new Promise<void>(r => setTimeout(r, 2000))]);
      let room: any = null;
      const delays = [350, 700, 1200];
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
          room = await clientRef.current.joinOrCreate(`world_${mapId}`, {
            token,
            characterId: char.id,
            x: targetX,
            z: targetZ,
          });
          break;
        } catch (joinErr) {
          if (attempt >= delays.length) throw joinErr;
          await new Promise(r => setTimeout(r, delays[attempt]));
        }
      }
      roomRef.current = room;
      const applyHudFromState = (raw: unknown) => {
        const me = (raw as any)?.players?.get(myIdRef.current);
        if (me) setHud({
          id: me.id, name: me.name, classId: me.classId, level: me.level, exp: me.exp,
          hp: Math.ceil(me.hp), maxHp: me.maxHp, mp: Math.ceil(me.mp), maxMp: me.maxMp,
          gold: me.gold, statPoints: me.statPoints, str: me.str, agi: me.agi, vit: me.vit, ene: me.ene,
          shieldRatio: me.shieldRatio || 0,
          dead: me.dead,
        });
      };
      room.onMessage(EV.WELCOME, (data: WelcomePayload) => {
        myIdRef.current = data.character.id;
        lastLevelRef.current = data.character.level;
        setWelcome(data);
        setInventory(data.items);
        setMapInfo(data.map);
        pushLog(`Conectado a ${data.map.name} (instancia ${data.instanceId.slice(0, 8)})`);
        setTimeout(() => applyHudFromState(room.state), 0);
      });
      room.onMessage(EV.INVENTORY, (data: { items: InventoryItemDTO[] }) => setInventory(data.items));
      room.onMessage(EV.SYSTEM, (text: string) => pushLog(typeof text === 'string' ? text : JSON.stringify(text)));
      room.onMessage(EV.GAIN, (data: any) => {
        pushLog(`+${data.exp} EXP, +${data.gold} oro`);
        setHud(h => ({ ...h, level: data.level }));
        if (data.exp > 0 && data.level && data.level > lastLevelRef.current) {
          sceneRef.current?.playVictory();
        }
        if (data.level) lastLevelRef.current = data.level;
      });
      room.onMessage(EV.NPC_DIALOG, (data: { name: string; dialogue: string[] }) => {
        setDialog({ name: data.name, lines: data.dialogue });
        pushLog(`[${data.name}] ${data.dialogue[0] || ''}`);
      });
      room.onMessage(EV.CHAT, (data: any) => pushLog(`[${data.name}] ${data.text}`));
      room.onMessage(EV.COMBAT_EVENT, (ev: CombatEvent) => {
        sceneRef.current?.handleCombatEvent(ev);
        if (ev.element === 'poison' && (ev.hits || []).some(h => h.targetKind === 'player' && h.targetId === myIdRef.current)) {
          setPoisonUntil(Date.now() + 4500);
        }
        if (ev.type === 'boss_telegraph') {
          const t0 = Date.now();
          setBossWindup({
            bossId: ev.sourceId,
            name: ev.name || 'Ataque de jefe',
            startAt: t0,
            endAt: t0 + Math.max(300, ev.impactDelayMs || 1500),
            x: ev.toX, z: ev.toZ, radius: ev.radius || 5,
          });
        }
        if (ev.type === 'impact' && ev.sourceId === myIdRef.current) {
          const crits = (ev.hits || []).filter(h => h.crit);
          if (crits.length > 0) {
            const total = crits.reduce((a, h) => a + h.damage, 0);
            pushLog(`¡Crítico! ${ev.name || 'Habilidad'} · ${total} daño crítico`);
          }
        }
        if (ev.type === 'cast' && ev.skillId && (ev.sourceId === myIdRef.current || ev.sourceId === characterRef.current?.id)) {
          const cd = ev.cooldownMs || 0;
          if (cd > 0) {
            const next = { ...cooldownsRef.current, [ev.skillId]: Date.now() + cd };
            cooldownsRef.current = next;
            setCooldowns(next);
          }
        }
      });
      room.onMessage(EV.PLAYER_DIED, (data: any) => pushLog(`Has muerto ante ${data.killer}. -${data.lostGold} oro`));
      room.onMessage(EV.MAP_CHANGED, (data: any) => {
        pushLog(`Viajando a ${data.mapId}...`);
        const c = characterRef.current!;
        c.mapId = data.mapId; c.x = data.x; c.z = data.z;
        joinWorld(c, data.mapId, data.x, data.z);
      });
      room.onStateChange((raw: unknown) => {
        setConnected(true);
        const state = raw as any;
        applyHudFromState(state);
        updateTargetFromState(state, selectedTargetIdRef.current || targetIdRef.current);
        sceneRef.current?.sync(buildSceneSnapshot(state));
      });
      room.send(MSG.READY, {});
    } catch (err: any) {
      pushLog(`Error al entrar: ${err.message}`);
      setError(err.message);
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!welcome || !canvas) return;
    let raf = 0;
    try {
      const scene = new GameScene(canvas, getMap(welcome.map.id), {
        onMove: (x, z, run) => roomRef.current?.send(MSG.MOVE, { x, z, run }),
        onTarget: id => {
          roomRef.current?.send(MSG.TARGET, { targetId: id });
          roomRef.current?.send(MSG.ATTACK, { targetId: id });
        },
        onInteract: portalId => roomRef.current?.send(MSG.ENTER_PORTAL, { portalId }),
        onNpcInteract: npcId => roomRef.current?.send(MSG.INTERACT_NPC, { npcId }),
        onSkill: slot => castSkillRef.current(slot),
        onTargetSelect: id => {
          selectedTargetIdRef.current = id;
          targetIdRef.current = id;
          setTargetId(id);
          updateTargetFromState(roomRef.current?.state, id);
        },
        onFatalError: message => setRenderError(message),
      });
      scene.setMyId(welcome.character.id);
      myIdRef.current = welcome.character.id;
      sceneRef.current = scene;
      setRenderError('');
      let last = performance.now();
      const frame = () => {
        const now = performance.now();
        scene.update((now - last) / 1000);
        last = now;
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      const state = roomRef.current?.state as any;
      if (state) {
        scene.sync(buildSceneSnapshot(state));
        const me = state.players?.get(welcome.character.id);
        if (me) scene.snapTo(me.x, me.z);
      }
      return () => {
        cancelAnimationFrame(raf);
        scene.dispose();
        if (sceneRef.current === scene) sceneRef.current = null;
      };
    } catch (err: any) {
      const msg = `Error de render 3D: ${err?.message || err}`;
      pushLog(msg);
      setRenderError(msg);
    }
  }, [welcome, pushLog, updateTargetFromState]);

  castSkillRef.current = (slot: number) => {
    const room = roomRef.current;
    if (!room || !welcome) return;
    const cls = getClass(welcome.character.class);
    const skill = cls.skills.slice(0, 4)[slot];
    if (!skill) return;
    if ((cooldownsRef.current[skill.id] || 0) > Date.now()) return;
    room.send(MSG.CAST_SKILL, {
      skillId: skill.id,
      targetId: selectedTargetIdRef.current || targetIdRef.current || null,
    });
  };

  const clearTargetSelection = () => {
    selectedTargetIdRef.current = null;
    targetIdRef.current = null;
    setTargetId(null);
    setTargetInfo(null);
    sceneRef.current?.setSelectedTarget(null);
  };

  void targetId;

  if (!token) {
    return <div className="auth-screen">
      <h1>Aetheria</h1>
      <p className="sub">MMORPG 3D · Servidor autoritativo</p>
      <form onSubmit={submitAuth}>
        <h2>{authMode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}</h2>
        <input value={userInput} onChange={e => setUserInput(e.target.value)} placeholder="Usuario" required minLength={3} maxLength={24} />
        {authMode === 'register' && <input type="email" value={emailInput} onChange={e => setEmailInput(e.target.value)} placeholder="Email" required />}
        <input type="password" value={passInput} onChange={e => setPassInput(e.target.value)} placeholder="Contraseña" required minLength={8} />
        {error && <div className="err">{error}</div>}
        <button type="submit">{authMode === 'login' ? 'Entrar' : 'Registrar'}</button>
        <button type="button" className="link" onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}>
          {authMode === 'login' ? '¿Sin cuenta? Regístrate' : 'Ya tengo cuenta'}
        </button>
      </form>
    </div>;
  }

  if (!welcome) {
    const cls = getClass(newClass);
    return <div className="chars-screen">
      <header><h1>Aetheria</h1><span>{username}</span><button onClick={() => { setToken(null); setJwt(null); }}>Cerrar sesión</button></header>
      <div className="chars-grid">
        <section>
          <h2>Tus personajes ({chars.length}/5)</h2>
          {chars.map(c => <div className="char-card" key={c.id}>
            <div><b>{c.name}</b> · {getClass(c.class).name} · Nv {c.level} · {getMap(c.mapId).name}</div>
            <div className="row">
              <button onClick={() => joinWorld(c)}>Jugar</button>
              <button className="danger" onClick={() => deleteChar(c.id)}>Eliminar</button>
            </div>
          </div>)}
        </section>
        <section>
          <h2>Nuevo personaje</h2>
          <form onSubmit={createChar}>
            <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nombre" required minLength={3} maxLength={18} />
            <select value={newClass} onChange={e => setNewClass(e.target.value)}>
              {gameConfig.classes.filter(c => c.id !== 'hibrido').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <p className="hint">{cls.description}</p>
            <p className="hint">FUE {cls.base.str} · AGI {cls.base.agi} · VIT {cls.base.vit} · ENE {cls.base.ene}</p>
            {error && <div className="err">{error}</div>}
            <button type="submit">Crear personaje</button>
          </form>
        </section>
      </div>
    </div>;
  }

  const myClass = getClass(welcome.character.class);
  const shieldActive = (hud.shieldRatio || 0) > 0.01 && !hud.dead;
  const poisonActive = poisonUntil > nowMs && !hud.dead;
  const activeBossWindup = bossWindup && nowMs < bossWindup.endAt + 250 ? bossWindup : null;
  const windupPct = activeBossWindup
    ? Math.max(0, Math.min(100, 100 * (nowMs - activeBossWindup.startAt) / Math.max(1, activeBossWindup.endAt - activeBossWindup.startAt)))
    : 0;
  const cycleShakeMode = () => {
    const next = shakeMode === 'media' ? 'suave' : shakeMode === 'suave' ? 'off' : 'media';
    setShakeMode(next);
    const sc = sceneRef.current;
    if (sc) {
      sc.setCameraShakeEnabled(next !== 'off');
      sc.setCameraShakeScale(next === 'suave' ? 0.45 : next === 'media' ? 1 : 0);
    }
  };
  const elementLabels: Record<string, string> = { physical: 'Físico', fire: 'Fuego', lightning: 'Rayo', poison: 'Veneno', dark: 'Sombra', ice: 'Hielo', shield: 'Escudo' };
  return <div className="game-screen">
    <canvas ref={canvasRef} className="viewport" />
    {renderError && <div className="panel render-error"><b>Error de visualización</b><p>{renderError}</p></div>}
    <div className="hud-top">
      <div className="panel">
        <div className="title">{hud.name || welcome.character.name} <span>{myClass.name} · Nv {hud.level || 1}</span></div>
        <div className="bar hp"><div style={{ width: `${100 * (hud.hp || 0) / Math.max(1, hud.maxHp || 1)}%` }} /><span>HP {hud.hp || 0}/{hud.maxHp || 0}</span></div>
        <div className="bar mp"><div style={{ width: `${100 * (hud.mp || 0) / Math.max(1, hud.maxMp || 1)}%` }} /><span>MP {hud.mp || 0}/{hud.maxMp || 0}</span></div>
        <div className="bar exp"><div style={{ width: `${Math.min(100, 100 * (hud.exp || 0) / Math.max(1, expForLevel((hud.level || 1) + 1, welcome.config.expCurve)))}%` }} /><span>EXP {hud.exp || 0} / {expForLevel((hud.level || 1) + 1, welcome.config.expCurve)}</span></div>
        <div className="stats">Oro {hud.gold || 0} · FUE {hud.str || 0} AGI {hud.agi || 0} VIT {hud.vit || 0} ENE {hud.ene || 0} · Puntos {hud.statPoints || 0}</div>
        {hud.statPoints > 0 && <div className="row">
          {(['str', 'agi', 'vit', 'ene'] as const).map(s => <button key={s} onClick={() => roomRef.current?.send(MSG.ALLOCATE_STAT, { stat: s })}>+{s.toUpperCase()}</button>)}
        </div>}
        {(shieldActive || poisonActive || hud.dead) && <div className="status-chips" data-testid="status-chips">
          {shieldActive && <span className="chip buff-shield" title="Escudo activo: reduce daño recibido mientras dure el estado del servidor">Escudo</span>}
          {poisonActive && <span className="chip debuff-poison" title="Golpe de veneno recibido (sin daño continuo adicional)">Veneno reciente</span>}
          {hud.dead && <span className="chip debuff-dead">Caído</span>}
        </div>}
      </div>
      <div className="panel map-panel">
        <div className="conn"><span className={connected ? 'dot on' : 'dot'} /> {connected ? 'En línea' : 'Reconectando'}</div>
        <b>{mapInfo?.name}</b> · {mapInfo?.type === 'city' ? 'Zona segura' : 'Zona de combate'}
        <div>{Array.from((roomRef.current?.state?.players || new Map()).keys()).length} jugadores en sala</div>
        <div className="hint">Clic: mover · WASD: caminar · Shift: correr · 1-4: skills · Tab: objetivo</div>
        <Minimap getData={getMinimap} />
        <div className="view-controls">
          <button data-testid="zoom-out" title="Alejar cámara" onClick={() => sceneRef.current?.zoomOut()}>−</button>
          <button data-testid="zoom-in" title="Acercar cámara" onClick={() => sceneRef.current?.zoomIn()}>+</button>
          <button type="button" data-testid="camera-shake-toggle" title="Intensidad de vibración de cámara" onClick={cycleShakeMode}>
            {shakeMode === 'media' ? 'Sacudida: Media' : shakeMode === 'suave' ? 'Sacudida: Suave' : 'Sacudida: Off'}
          </button>
          <select
            data-testid="quality-select"
            aria-label="Calidad gráfica"
            value={quality}
            onChange={e => {
              const q = e.target.value as 'low' | 'medium' | 'high';
              setQuality(q);
              sceneRef.current?.setQuality(q);
            }}
          >
            <option value="low">Calidad baja</option>
            <option value="medium">Calidad media</option>
            <option value="high">Calidad alta</option>
          </select>
        </div>
        <button onClick={() => setShowBag(v => !v)}>Inventario ({inventory.length})</button>
      </div>
    </div>
    {targetInfo && <div className={`panel target-frame ${targetInfo.isBoss ? 'boss' : ''}`} data-testid="target-frame">
      <div className="target-head">
        <b>{targetInfo.name}</b>
        <span>Nv {targetInfo.level}{targetInfo.training ? ' · Entreno' : targetInfo.isBoss ? ' · JEFE' : ''}</span>
        <button aria-label="Cerrar objetivo" onClick={clearTargetSelection}>×</button>
      </div>
      <div className="bar hp target-hp">
        <div style={{ width: `${100 * Math.max(0, targetInfo.hp) / Math.max(1, targetInfo.maxHp)}%` }} />
        <span>{Math.ceil(targetInfo.hp)} / {targetInfo.maxHp}</span>
      </div>
      <div className="target-sub">
        {targetInfo.element && targetInfo.element !== 'physical' && <span className="target-elem">Elem. {elementLabels[targetInfo.element] || targetInfo.element}</span>}
        {targetInfo.isBoss && <span className="boss-phase-tag" data-testid="boss-phase-tag">{targetInfo.hp / Math.max(1, targetInfo.maxHp) <= 0.5 ? 'Fase II · Furia' : 'Fase I'}</span>}
      </div>
      {targetInfo.isBoss && activeBossWindup && activeBossWindup.bossId === targetInfo.id && <div className="bar boss-windup-bar" data-testid="boss-windup-bar">
        <div style={{ width: `${windupPct}%` }} />
        <span>{activeBossWindup.name} · {Math.max(0, (activeBossWindup.endAt - nowMs) / 1000).toFixed(1)}s</span>
      </div>}
    </div>}
    {activeBossWindup && <div className="boss-danger-banner" role="status">{activeBossWindup.name} — ¡Sal del círculo rojo!</div>}
    {dialog && <div className="panel dialog">
      <div className="dialog-head"><b>{dialog.name}</b><button onClick={() => setDialog(null)}>×</button></div>
      {dialog.lines.map((line, i) => <p key={i}>{line}</p>)}
    </div>}
    {showBag && <div className="panel bag">
      <h3>Inventario</h3>
      {inventory.length === 0 && <p>Vacío</p>}
      {inventory.map(it => <div className="bag-item" key={it.id}>
        <span>{getItem(it.itemId)?.name || it.itemId} x{it.quantity}</span>
        {getItem(it.itemId)?.kind === 'consumable' && <button onClick={() => roomRef.current?.send(MSG.USE_ITEM, { itemId: it.id })}>Usar</button>}
      </div>)}
    </div>}
    <div className="hud-bottom">
      <div className="panel skills" data-testid="skill-bar">
        {myClass.skills.slice(0, 4).map((s, i) => {
          const cdEnd = cooldowns[s.id] || 0;
          const cdLeft = Math.max(0, cdEnd - nowMs);
          const cdPct = cdLeft > 0 ? Math.min(100, (100 * cdLeft) / Math.max(1, s.cooldownMs)) : 0;
          const noMp = (hud.mp ?? welcome.character.mp ?? 0) < s.mpCost;
          if (cdLeft > 0) prevCoolingRef.current[s.id] = true;
          else if (prevCoolingRef.current[s.id]) {
            prevCoolingRef.current[s.id] = false;
            readyAtRef.current[s.id] = nowMs;
          }
          const readyFlash = cdLeft <= 0 && !!readyAtRef.current[s.id] && nowMs - readyAtRef.current[s.id] < 650;
          const cls = ['skill-btn', cdLeft > 0 ? 'cooling' : '', noMp ? 'no-mp' : '', readyFlash ? 'ready-flash' : '', s.element === 'shield' ? 'shield-skill' : ''].filter(Boolean).join(' ');
          return <button
            key={s.id}
            type="button"
            data-testid={`skill-btn-${i}`}
            data-skill-id={s.id}
            data-cooldown-left={Math.round(cdLeft)}
            className={cls}
            title={`${s.name} (${i + 1}) · ${s.mpCost} MP · CD ${(s.cooldownMs / 1000).toFixed(1)}s · ${s.damageMultiplier}× daño\n${s.description || ''}`}
            onClick={() => castSkillRef.current(i)}
          >
            <span className="skill-key">{i + 1}</span>
            <span className="skill-icon" style={{ color: s.element === 'fire' ? '#ff8a3d' : s.element === 'lightning' ? '#6ee7ff' : s.element === 'shield' ? '#6ef2d2' : s.element === 'poison' ? '#9be84f' : s.element === 'dark' ? '#c77dff' : s.element === 'ice' ? '#9be7ff' : '#ffd884' }}>
              <SkillIcon element={s.element} />
            </span>
            <span className="skill-name">{s.name}</span>
            <span className="skill-cost">{s.mpCost} MP</span>
            {cdLeft > 0 && <>
              <span className="cd-mask" style={{ height: `${cdPct}%` }} />
              <span className="cd-seconds">{(cdLeft / 1000).toFixed(1)}</span>
            </>}
          </button>;
        })}
        <button type="button" className="leave-btn" onClick={() => { leaveRoom(); setSelected(null); }}>Salir</button>
      </div>
      <div className="panel chat">
        <div className="log">{log.map((line, i) => <div key={i} className={line.startsWith('¡Crítico!') ? 'log-crit' : undefined}>{line}</div>)}</div>
        <form onSubmit={e => { e.preventDefault(); if (chat.trim()) { roomRef.current?.send(MSG.CHAT, { text: chat.trim() }); setChat(''); } }}>
          <input value={chat} onChange={e => setChat(e.target.value)} placeholder="Chat..." maxLength={200} />
          <button type="submit">Enviar</button>
        </form>
      </div>
    </div>
  </div>;
}

function SkillIcon({ element }: { element: SkillElement }) {
  if (element === 'fire') {
    return <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true">
      <path d="M12.2 2c.7 4.2 5.8 6.4 5.8 12a6 6 0 0 1-12 0c0-3.4 1.9-5.6 3.4-6.8-.1 2.2.8 3.5 2 3.8-.4-3.2-.9-5.8.8-9z" />
      <path d="M12 12.2c1.7 1.4 2.4 2.8 2.4 4.3a2.4 2.4 0 0 1-4.8 0c0-1.6.9-2.9 2.4-4.3z" fill="#fff4d6" />
    </svg>;
  }
  if (element === 'lightning') {
    return <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true">
      <path d="M14 1.5L3.5 14H11l-1.5 8.5L20.5 10H13l1-8.5z" />
    </svg>;
  }
  if (element === 'poison') {
    return <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true">
      <path d="M12 2C9 7 5.5 10.5 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10.5 15 7 12 2zm-2.3 13a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm4.6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM10 21h4v1.5h-4z" />
    </svg>;
  }
  if (element === 'dark') {
    return <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 1 0 10 10A7.5 7.5 0 0 1 12 2zm1.5 4.5a3 3 0 1 1-3 3 3 3 0 0 1 3-3z" />
    </svg>;
  }
  if (element === 'shield') {
    return <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true">
      <path d="M12 1.8l8.4 3.1v6.3c0 5.2-3.6 9.2-8.4 11.2-4.8-2-8.4-6-8.4-11.2V4.9L12 1.8zm0 2.5L5.5 6.7v4.5c0 4 2.6 7.3 6.5 9 3.9-1.7 6.5-5 6.5-9V6.7L12 4.3z" />
    </svg>;
  }
  return <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true">
    <path d="M19.6 2.4l2 2-10.8 10.8-2-2L19.6 2.4zM7.5 12.5l4 4-2 2-4-4 2-2zM3 19l2.5-2.5 2 2L5 21H3v-2z" />
  </svg>;
}
