import { useEffect, useState } from 'react';

interface Overview {
  accounts: { id: string; username: string; email: string; createdAt: string; bannedAt: string | null }[];
  characters: { id: string; accountId: string; name: string; class: string; level: number; gold: number; mapId: string }[];
  instances: { roomId: string; mapId: string; nodeId: string; players: number; maxPlayers: number }[];
}

export default function App() {
  const [apiBase, setApiBase] = useState('/api');
  const [adminKey, setAdminKey] = useState('');
  const [jwt, setJwt] = useState(localStorage.getItem('aetheria.jwt') || '');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true); setError('');
    try {
      const res = await fetch(`${apiBase}/admin/overview`, {
        headers: { Authorization: `Bearer ${jwt}`, 'X-Admin-Key': adminKey },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setData(body);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { if (jwt && adminKey) load(); }, []);

  return <div className="wrap">
    <h1>Aetheria · Administración</h1>
    <div className="bar">
      <input value={apiBase} onChange={e => setApiBase(e.target.value)} placeholder="API base" />
      <input value={jwt} onChange={e => setJwt(e.target.value)} placeholder="JWT de administrador" />
      <input value={adminKey} onChange={e => setAdminKey(e.target.value)} placeholder="ADMIN_API_KEY" type="password" />
      <button onClick={load} disabled={loading}>{loading ? 'Cargando...' : 'Actualizar'}</button>
    </div>
    {error && <div className="err">{error}</div>}
    {data && <>
      <div className="cards">
        <div className="card"><span>Cuentas</span><b>{data.accounts.length}</b></div>
        <div className="card"><span>Personajes</span><b>{data.characters.length}</b></div>
        <div className="card"><span>Instancias</span><b>{data.instances.length}</b></div>
      </div>
      <h2>Instancias activas</h2>
      <table><thead><tr><th>Sala</th><th>Mapa</th><th>Nodo</th><th>Jugadores</th></tr></thead>
        <tbody>{data.instances.map(i => <tr key={i.roomId}><td>{i.roomId.slice(0, 14)}</td><td>{i.mapId}</td><td>{i.nodeId}</td><td>{i.players}/{i.maxPlayers}</td></tr>)}</tbody>
      </table>
      <h2>Personajes</h2>
      <table><thead><tr><th>Nombre</th><th>Clase</th><th>Nv</th><th>Oro</th><th>Mapa</th><th>Cuenta</th></tr></thead>
        <tbody>{data.characters.map(c => <tr key={c.id}><td>{c.name}</td><td>{c.class}</td><td>{c.level}</td><td>{c.gold}</td><td>{c.mapId}</td><td>{c.accountId.slice(0, 8)}</td></tr>)}</tbody>
      </table>
      <h2>Cuentas</h2>
      <table><thead><tr><th>Usuario</th><th>Email</th><th>Creada</th><th>Baneada</th></tr></thead>
        <tbody>{data.accounts.map(a => <tr key={a.id}><td>{a.username}</td><td>{a.email}</td><td>{a.createdAt}</td><td>{a.bannedAt || '—'}</td></tr>)}</tbody>
      </table>
    </>}
  </div>;
}
