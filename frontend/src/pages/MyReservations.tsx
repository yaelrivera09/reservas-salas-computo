import { useState, type FormEvent } from 'react';
import { api, type Equipment, type Reservation, type Room } from '../api';
import { useAuth } from '../auth';
import DateField from '../components/DateField';
import { useNotify } from '../components/notify';
import { Alert, Field, useLoad } from '../components/ui';
import { fmtDate, fmtTime, localDate, localTime, zonedToUtc } from '../time';

type Sort = 'upcoming' | 'created_desc' | 'created_asc';

const SORT_LABEL: Record<Sort, string> = {
  upcoming: 'Próximas a ocuparse',
  created_desc: 'Fecha de creación: más recientes',
  created_asc: 'Fecha de creación: más antiguas',
};

export default function MyReservations() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [status, setStatus] = useState<'' | 'ACTIVE' | 'CANCELLED'>('ACTIVE');
  const [roomId, setRoomId] = useState('');
  // '' = todos · 'room' = solo sala completa · número = ese equipo
  const [equipmentId, setEquipmentId] = useState('');
  const [sort, setSort] = useState<Sort>('upcoming');

  const { data: rooms } = useLoad(() => api<Room[]>('/rooms'), []);
  const { data: equipment } = useLoad(
    () => (roomId ? api<Equipment[]>(`/rooms/${roomId}/equipment`) : Promise.resolve([] as Equipment[])),
    [roomId],
  );

  const { data, error, loading, reload } = useLoad(() => {
    const q = new URLSearchParams({ sort });
    if (status) q.set('status', status);
    if (roomId) q.set('roomId', roomId);
    if (equipmentId) q.set('equipmentId', equipmentId);
    return api<Reservation[]>(`/reservations?${q}`);
  }, [status, roomId, equipmentId, sort]);

  const [editing, setEditing] = useState<number | null>(null);
  const notify = useNotify();
  const filtered = status !== 'ACTIVE' || !!roomId || !!equipmentId;

  function changeRoom(value: string) {
    setRoomId(value);
    setEquipmentId(''); // el equipo depende de la sala
  }

  function clearFilters() {
    setStatus('ACTIVE');
    setRoomId('');
    setEquipmentId('');
    setSort('upcoming');
  }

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
      <h2>{isAdmin ? 'Todas las reservas' : 'Mis reservas'}</h2>

      <div className="filters" role="search" aria-label="Filtros de reservas">
        <Field label="Ordenar por">
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {(Object.keys(SORT_LABEL) as Sort[]).map((s) => (
              <option key={s} value={s}>
                {SORT_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sala">
          <select value={roomId} onChange={(e) => changeRoom(e.target.value)}>
            <option value="">Todas las salas</option>
            {rooms?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Equipo">
          <select value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)} disabled={!roomId} title={roomId ? undefined : 'Elige primero una sala'}>
            <option value="">{roomId ? 'Todos' : 'Elige una sala'}</option>
            {roomId && <option value="room">Solo sala completa</option>}
            {equipment?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Estado">
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="ACTIVE">Activas</option>
            <option value="CANCELLED">Canceladas</option>
            <option value="">Todas</option>
          </select>
        </Field>
        {filtered && (
          <div className="filters-clear">
            <button type="button" className="btn small" onClick={clearFilters}>
              Quitar filtros
            </button>
          </div>
        )}
      </div>

      {error && <Alert>{error}</Alert>}
      {loading && !data && <p className="muted">Cargando…</p>}
      {data && data.length === 0 && <p className="muted">No hay reservas con esos filtros.</p>}
      {data && data.length > 0 && (
        <>
          <p className="muted result-count">
            {data.length} reserva{data.length === 1 ? '' : 's'}
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Sala / equipo</th>
                  {isAdmin && <th>Usuario</th>}
                  <th>Fecha</th>
                  <th>Horario</th>
                  <th>Creada</th>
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
                        {fmtDate(r.createdAt, tz)}
                        <br />
                        <small className="muted">{fmtTime(r.createdAt, tz)}</small>
                      </td>
                      <td>
                        <span className={r.status === 'ACTIVE' ? 'badge ok' : 'badge bad'}>{r.status === 'ACTIVE' ? 'Activa' : 'Cancelada'}</span>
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
        </>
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
