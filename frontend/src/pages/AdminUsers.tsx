import { useState } from 'react';
import { api, type Role, type User } from '../api';
import { useAuth } from '../auth';
import { Alert, errorText, useLoad } from '../components/ui';

export default function AdminUsers() {
  const { user: me } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api<User[]>('/users'), []);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function setRole(u: User, role: Role) {
    try {
      await api(`/users/${u.id}/role`, { method: 'PATCH', body: { role } });
      setMsg({ kind: 'ok', text: `${u.name} ahora es ${role === 'ADMIN' ? 'administrador' : 'usuario'}.` });
    } catch (e) {
      setMsg({ kind: 'error', text: errorText(e) });
    }
    reload();
  }

  return (
    <section className="card">
      <h2>Usuarios</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {error && <Alert>{error}</Alert>}
      {loading && !data && <p className="muted">Cargando…</p>}
      {data && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Correo</th>
                <th>Rol</th>
              </tr>
            </thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <select
                      value={u.role}
                      onChange={(e) => setRole(u, e.target.value as Role)}
                      disabled={u.id === me?.id}
                      aria-label={`Rol de ${u.name}`}
                      title={u.id === me?.id ? 'No puedes cambiar tu propio rol' : undefined}
                    >
                      <option value="USER">Usuario</option>
                      <option value="ADMIN">Administrador</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
