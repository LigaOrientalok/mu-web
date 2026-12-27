import { useCallback, useEffect, useRef, useState } from 'react';
import { Client, Room } from 'colyseus.js';
import { getClass, getMap, getItem, gameConfig } from '@aetheria/game-data';
import { EV, MSG, expForLevel, type InventoryItemDTO } from '@aetheria/shared';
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
      hp: p.hp, maxHp: p.maxHp, dead: p.dead,
    })),
    npcs: Array.from(state.npcs.values()).map((n: any) => ({
      id: n.id, name: n.name, type: n.type, x: n.x, z: n.z, rotation: n.rotation,
    })),
    monsters: Array.from(state.monsters.values()).map((m: any) => ({
      id: m.id, name: m.name, level: m.level, hp: m.hp, maxHp: m.maxHp,
      x: m.x, z: m.z, rotation: m.rotation, dead: m.dead,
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef<Room | null>(null);
  const sceneRef = useRef<GameScene | null>(null);
  const clientRef = useRef(new Client(GAME_URL));
  const characterRef = useRef<CharacterDTO | null>(null);
  const myIdRef = useRef('');

  const pushLog = useCallback((line: string) => {
    setLog(prev => [...prev.slice(-60), line]);
  }, []);

  const getMinimap = useCallback(() => sceneRef.current?.getMinimapData() ?? null, []);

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

  function leaveRoom() {
    sceneRef.current?.dispose();
    sceneRef.current = null;
    roomRef.current?.leave();
    roomRef.current = null;
    setWelcome(null);
    setMapInfo(null);
    setInventory([]);
    setHud({});
    setDialog(null);
    setConnected(false);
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
    leaveRoom();
    characterRef.current = char;
    setSelected(char);
    const mapId = targetMap || char.mapId || 'lorencia';
    try {
      const room = await clientRef.current.joinOrCreate(`world_${mapId}`, {
        token,
        characterId: char.id,
        x: targetX,
        z: targetZ,
      });
      roomRef.current = room;
      const applyHudFromState = (raw: unknown) => {
        const me = (raw as any)?.players?.get(myIdRef.current);
        if (me) setHud({
          id: me.id, name: me.name, classId: me.classId, level: me.level, exp: me.exp,
          hp: Math.ceil(me.hp), maxHp: me.maxHp, mp: Math.ceil(me.mp), maxMp: me.maxMp,
          gold: me.gold, statPoints: me.statPoints, str: me.str, agi: me.agi, vit: me.vit, ene: me.ene,
          dead: me.dead,
        });
      };
      room.onMessage(EV.WELCOME, (data: WelcomePayload) => {
        myIdRef.current = data.character.id;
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
        setHud(h => ({ ...h, exp: data.exp, gold: data.gold, level: data.level }));
      });
      room.onMessage(EV.NPC_DIALOG, (data: { name: string; dialogue: string[] }) => {
        setDialog({ name: data.name, lines: data.dialogue });
        pushLog(`[${data.name}] ${data.dialogue[0] || ''}`);
      });
      room.onMessage(EV.CHAT, (data: any) => pushLog(`[${data.name}] ${data.text}`));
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
  }, [welcome, pushLog]);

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
      </div>
      <div className="panel map-panel">
        <div className="conn"><span className={connected ? 'dot on' : 'dot'} /> {connected ? 'En línea' : 'Reconectando'}</div>
        <b>{mapInfo?.name}</b> · {mapInfo?.type === 'city' ? 'Zona segura' : 'Zona de combate'}
        <div>{Array.from((roomRef.current?.state?.players || new Map()).keys()).length} jugadores en sala</div>
        <div className="hint">Clic: mover · WASD: caminar · Shift: correr</div>
        <Minimap getData={getMinimap} />
        <button onClick={() => setShowBag(v => !v)}>Inventario ({inventory.length})</button>
      </div>
    </div>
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
      <div className="panel skills">
        {myClass.skills.map((s: any) => <button key={s.id} title={`${s.mpCost} MP · Nv ${s.unlockLevel}`} onClick={() => roomRef.current?.send(MSG.CAST_SKILL, { skillId: s.id, targetId: null })}>{s.name}</button>)}
        <button onClick={() => { leaveRoom(); setSelected(null); }}>Salir</button>
      </div>
      <div className="panel chat">
        <div className="log">{log.map((line, i) => <div key={i}>{line}</div>)}</div>
        <form onSubmit={e => { e.preventDefault(); if (chat.trim()) { roomRef.current?.send(MSG.CHAT, { text: chat.trim() }); setChat(''); } }}>
          <input value={chat} onChange={e => setChat(e.target.value)} placeholder="Chat..." maxLength={200} />
          <button type="submit">Enviar</button>
        </form>
      </div>
    </div>
  </div>;
}
