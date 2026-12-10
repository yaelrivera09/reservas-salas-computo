import { useState, type FormEvent } from 'react';
import { api, type Reservation } from '../api';
import { useAuth } from '../auth';
import DateField from '../components/DateField';
import { useNotify } from '../components/notify';
import { Alert, Field, useLoad } from '../components/ui';
import { fmtDate, fmtTime, localDate, localTime, zonedToUtc } from '../time';

export default function MyReservations() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [status, setStatus] = useState<'' | 'ACTIVE' | 'CANCELLED'>('ACTIVE');
  const { data, error, loading, reload } = useLoad(
    () => api<Reservation[]>(`/reservations${status ? `?status=${status}` : ''}`),
    [status],
  );
  const [editing, setEditing] = useState<number | null>(null);
  const notify = useNotify();

  async function cancel(r: Reservation) {
    const tz = r.room?.timezone ?? 'UTC';
    const ok = await notify.confirm({
      title: '¿Cancelar la reserva?',
      body: (
        <p>
          {r.room?.name} · {r.equipment?.name ?? 'Sala completa'} · {fmtDate(r.startAt, tz)}, {fmtTime(r.startAt, tz)} – {fmtTime(r.endAt, tz)}. El
          horario quedará libre para otras personas.
        </p>
      ),
      confirmLabel: 'Sí, cancelar reserva',
      cancelLabel: 'Conservarla',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/reservations/${r.id}/cancel`, { method: 'POST' });
      reload();
      await notify.ok('Reserva cancelada', <p>La reserva de {r.room?.name} se canceló y el horario quedó libre.</p>);
    } catch (e) {
      reload();
      await notify.error(e, { title: 'No se pudo cancelar la reserva' });
    }
  }

  return (
    <section className="card">
      <div className="row between">
        <h2>{isAdmin ? 'Todas las reservas' : 'Mis reservas'}</h2>
        <Field label="Estado">
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="ACTIVE">Activas</option>
            <option value="CANCELLED">Canceladas</option>
            <option value="">Todas</option>
          </select>
        </Field>
      </div>
      {error && <Alert>{error}</Alert>}
      {loading && !data && <p className="muted">Cargando…</p>}
      {data && data.length === 0 && <p className="muted">No hay reservas para mostrar.</p>}
      {data && data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Sala / equipo</th>
                {isAdmin && <th>Usuario</th>}
                <th>Fecha</th>
                <th>Horario</th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => {
                const tz = r.room?.timezone ?? 'UTC';
                const upcoming = r.status === 'ACTIVE' && new Date(r.startAt) > new Date();
                const cancellable = r.status === 'ACTIVE' && new Date(r.endAt) > new Date();
                return (
                  <tr key={r.id}>
                    <td>
                      {r.room?.name}
                      <br />
                      <span className="muted">{r.equipment?.name ?? 'Sala completa'}</span>
                      {r.notes && (
                        <>
                          <br />
                          <small className="muted">“{r.notes}”</small>
                        </>
                      )}
                    </td>
                    {isAdmin && <td>{r.user?.name}</td>}
                    <td>{fmtDate(r.startAt, tz)}</td>
                    <td>
                      {editing === r.id ? (
                        <EditForm
                          r={r}
                          onDone={(ok) => {
                            setEditing(null);
                            reload();
                            if (ok) void notify.ok('Reserva actualizada', <p>El nuevo horario de la reserva quedó guardado.</p>);
                          }}
                        />
                      ) : (
                        `${fmtTime(r.startAt, tz)} – ${fmtTime(r.endAt, tz)}`
                      )}
                    </td>
                    <td>
                      <span className={r.status === 'ACTIVE' ? 'badge ok' : 'badge bad'}>
                        {r.status === 'ACTIVE' ? 'Activa' : 'Cancelada'}
                      </span>
                    </td>
                    <td>
                      <div className="row">
                        {upcoming && editing !== r.id && (
                          <button className="btn small" onClick={() => setEditing(r.id)}>
                            Editar
                          </button>
                        )}
                        {cancellable && (
                          <button className="btn small danger" onClick={() => cancel(r)}>
                            Cancelar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function EditForm({ r, onDone }: { r: Reservation; onDone: (ok: boolean) => void }) {
  const tz = r.room?.timezone ?? 'UTC';
  const [date, setDate] = useState(localDate(r.startAt, tz));
  const [start, setStart] = useState(localTime(r.startAt, tz));
  const [end, setEnd] = useState(localTime(r.endAt, tz));
  const [busy, setBusy] = useState(false);
  const notify = useNotify();

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/reservations/${r.id}`, {
        method: 'PATCH',
        body: { startAt: zonedToUtc(date, start, tz).toISOString(), endAt: zonedToUtc(date, end, tz).toISOString() },
      });
      onDone(true);
    } catch (err) {
      setBusy(false);
      await notify.error(err, { title: 'No se pudo cambiar el horario' });
    }
  }

  return (
    <form onSubmit={save} className="grid-form">
      <div className="row">
        <DateField value={date} onChange={setDate} />
        <input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} required aria-label="Inicio" />
        <input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} required aria-label="Fin" />
      </div>
      <div className="row">
        <button className="btn small primary" disabled={busy}>
          Guardar
        </button>
        <button type="button" className="btn small" onClick={() => onDone(false)}>
          Descartar
        </button>
      </div>
    </form>
  );
}
