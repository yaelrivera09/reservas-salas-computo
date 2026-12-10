import { useState, type FormEvent } from 'react';
import { api, session, type Reservation } from '../api';
import { useAuth } from '../auth';
import { useNotify } from '../components/notify';
import { Field, Modal, useLoad } from '../components/ui';

/** Cambiar la contraseña conociendo la actual. Las demás sesiones se cierran; esta continúa con un token nuevo. */
function ChangePassword() {
  const notify = useNotify();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      void notify.show({ tone: 'error', title: 'Las contraseñas no coinciden', body: <p>Escribe la misma contraseña nueva en los dos campos.</p> });
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ token: string }>('/users/me/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      session.set(r.token); // la sesión actual sigue; las demás quedaron cerradas
      setCurrent('');
      setNext('');
      setConfirm('');
      void notify.ok('Contraseña actualizada', <p>Tu contraseña cambió. Las demás sesiones abiertas con la contraseña anterior se cerraron.</p>);
    } catch (err) {
      void notify.error(err, { title: 'No se pudo cambiar la contraseña' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h3>Cambiar contraseña</h3>
      <form onSubmit={submit} className="grid-form">
        <div className="form-row">
          <Field label="Contraseña actual">
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
          </Field>
          <Field label="Contraseña nueva">
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} autoComplete="new-password" />
          </Field>
          <Field label="Repite la nueva">
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} autoComplete="new-password" />
          </Field>
        </div>
        <p className="muted pw-hint">Mínimo 8 caracteres y distinta de la actual. Si la olvidas, puedes recuperarla desde la pantalla de inicio de sesión.</p>
        <div>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Guardando…' : 'Cambiar contraseña'}
          </button>
        </div>
      </form>
    </section>
  );
}

/** Mi cuenta: datos básicos, cambio de contraseña y borrado de la propia cuenta (cualquier rol). */
export default function Account() {
  const { user, logout } = useAuth();
  const notify = useNotify();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  // Cuántas reservas activas futuras se cancelarían: se muestra antes de confirmar.
  const { data: active } = useLoad(() => api<Reservation[]>('/reservations?status=ACTIVE'), []);
  const pending = active?.filter((r) => new Date(r.endAt) > new Date()).length ?? 0;

  if (!user) return null;

  async function remove(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ cancelledReservations: number }>('/users/me', { method: 'DELETE', body: { password } });
      setAsking(false);
      logout();
      await notify.ok(
        'Tu cuenta fue eliminada',
        <>
          <p>Tu cuenta se eliminó correctamente y tus datos personales se borraron.</p>
          {r.cancelledReservations > 0 && (
            <p className="muted">
              Se cancelaron {r.cancelledReservations} reserva{r.cancelledReservations === 1 ? '' : 's'} activa{r.cancelledReservations === 1 ? '' : 's'} y sus
              horarios quedaron libres.
            </p>
          )}
        </>,
      );
    } catch (err) {
      setBusy(false);
      await notify.error(err, { title: 'No se pudo eliminar la cuenta' });
    }
  }

  return (
    <>
      <section className="card">
        <h2>Mi cuenta</h2>
        <dl className="eq-details">
          <dt>Nombre</dt>
          <dd>{user.name}</dd>
          <dt>Correo</dt>
          <dd>{user.email}</dd>
          <dt>Rol</dt>
          <dd>{user.role === 'ADMIN' ? 'Administrador' : 'Usuario'}</dd>
        </dl>
      </section>

      <ChangePassword />

      <section className="card danger-zone">
        <h3>Eliminar mi cuenta</h3>
        <p className="muted">
          Se eliminan tus datos personales (nombre, correo y contraseña) y se cancelan tus reservas activas. Se conserva el registro anónimo de las
          reservas pasadas para el historial de las salas. No se puede deshacer.
        </p>
        <div>
          <button className="btn danger" onClick={() => setAsking(true)}>
            Borrar mi cuenta
          </button>
        </div>
      </section>

      {asking && (
        <Modal title="¿Borrar tu cuenta?" tone="warn" onClose={() => !busy && setAsking(false)}>
          <form onSubmit={remove} className="grid-form">
            <p>
              Esta acción no se puede deshacer.
              {pending > 0 ? ` Se cancelarán tus ${pending} reserva${pending === 1 ? '' : 's'} activa${pending === 1 ? '' : 's'}.` : ' No tienes reservas activas.'}
            </p>
            <Field label="Escribe tu contraseña para confirmar">
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="current-password" />
            </Field>
            <div className="row">
              <button className="btn danger" disabled={busy || !password}>
                {busy ? 'Eliminando…' : 'Sí, borrar mi cuenta'}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => setAsking(false)}>
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
