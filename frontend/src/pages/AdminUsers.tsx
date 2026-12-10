import { api, type Reservation, type Role, type User } from '../api';
import { useAuth } from '../auth';
import { useNotify } from '../components/notify';
import { Alert, useLoad } from '../components/ui';

export default function AdminUsers() {
  const { user: me } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api<User[]>('/users'), []);
  const notify = useNotify();

  async function setRole(u: User, role: Role) {
    try {
      await api(`/users/${u.id}/role`, { method: 'PATCH', body: { role } });
      reload();
      await notify.ok('Rol actualizado', <p>{u.name} ahora es {role === 'ADMIN' ? 'administrador' : 'usuario'}.</p>);
    } catch (e) {
      reload();
      await notify.error(e, { title: 'No se pudo cambiar el rol' });
    }
  }

  // Para quien no puede recibir el correo: se genera un enlace (vence en 30 min, sirve una vez) y el
  // administrador se lo entrega. El enlace solo se ve aquí, no se envía a ningún lado.
  async function resetPassword(u: User) {
    const accepted = await notify.confirm({
      title: `¿Restablecer la contraseña de ${u.name}?`,
      body: <p>Se genera un enlace de un solo uso. Quien lo abra podrá elegir una contraseña nueva para esta cuenta, así que entrégalo solo a {u.name}.</p>,
      confirmLabel: 'Generar enlace',
    });
    if (!accepted) return;
    try {
      const r = await api<{ link: string; expiresAt: string }>(`/users/${u.id}/reset-password`, { method: 'POST' });
      const minutes = Math.max(1, Math.round((new Date(r.expiresAt).getTime() - Date.now()) / 60000));
      void notify.show({
        tone: 'ok',
        title: 'Enlace generado',
        body: (
          <>
            <p>
              Entrégalo a <strong>{u.name}</strong>. Vence en {minutes} minutos y solo sirve una vez; al usarlo se cierran sus sesiones abiertas.
            </p>
            <input readOnly value={r.link} onFocus={(e) => e.currentTarget.select()} aria-label="Enlace de restablecimiento" />
          </>
        ),
        actions: [{ label: 'Copiar enlace', onClick: () => void navigator.clipboard?.writeText(r.link) }],
        closeLabel: 'Cerrar',
      });
    } catch (e) {
      await notify.error(e, { title: 'No se pudo generar el enlace' });
    }
  }

  async function removeAccount(u: User) {
    // Se avisa de cuántas reservas activas futuras se cancelarían antes de pedir la confirmación.
    let pending = 0;
    try {
      const active = await api<Reservation[]>(`/reservations?userId=${u.id}&status=ACTIVE`);
      pending = active.filter((r) => new Date(r.endAt) > new Date()).length;
    } catch {
      /* si falla el conteo, la confirmación se muestra igual sin la cifra */
    }
    const accepted = await notify.confirm({
      title: `¿Eliminar la cuenta de ${u.name}?`,
      body: (
        <>
          <p>
            Se borrarán sus datos personales ({u.email}) y no podrá iniciar sesión.
            {pending > 0 ? ` Se cancelarán sus ${pending} reserva${pending === 1 ? '' : 's'} activa${pending === 1 ? '' : 's'}.` : ' No tiene reservas activas.'}
          </p>
          <p className="muted">Se conserva el registro anónimo de sus reservas pasadas. Esta acción no se puede deshacer.</p>
        </>
      ),
      confirmLabel: 'Sí, eliminar cuenta',
      danger: true,
    });
    if (!accepted) return;
    try {
      const r = await api<{ cancelledReservations: number }>(`/users/${u.id}`, { method: 'DELETE' });
      reload();
      await notify.ok(
        'Cuenta eliminada',
        <p>
          La cuenta de <strong>{u.name}</strong> se eliminó correctamente
          {r.cancelledReservations > 0 ? ` y se cancelaron ${r.cancelledReservations} reserva${r.cancelledReservations === 1 ? '' : 's'} activa${r.cancelledReservations === 1 ? '' : 's'}.` : '.'}
        </p>,
      );
    } catch (e) {
      reload();
      await notify.error(e, { title: 'No se pudo eliminar la cuenta' });
    }
  }

  return (
    <section className="card">
      <h2>Usuarios</h2>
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
                <th></th>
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
                  <td>
                    <div className="row">
                      <button
                        className="btn small"
                        onClick={() => resetPassword(u)}
                        disabled={u.id === me?.id}
                        title={u.id === me?.id ? 'Para cambiar tu contraseña usa «Mi cuenta»' : `Generar un enlace para que ${u.name} elija una contraseña nueva`}
                      >
                        Restablecer contraseña
                      </button>
                      <button
                        className="btn small danger"
                        onClick={() => removeAccount(u)}
                        disabled={u.id === me?.id}
                        title={u.id === me?.id ? 'Para borrar tu cuenta usa «Mi cuenta»' : `Eliminar la cuenta de ${u.name}`}
                      >
                        Eliminar cuenta
                      </button>
                    </div>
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
