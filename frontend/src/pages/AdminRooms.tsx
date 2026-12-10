import { useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, type Equipment, type EquipmentStatus, type Hour, type Room } from '../api';
import { Alert, errorText, Field, Modal, useLoad } from '../components/ui';
import { DAY_NAMES } from '../time';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
type Msg = { kind: 'ok' | 'error'; text: string } | null;
interface Notice {
  tone: 'ok' | 'error';
  title: string;
  body: ReactNode;
  room?: Room;
}
type Run = (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;

interface DayRow {
  open: boolean;
  from: string;
  to: string;
}
type HoursState = Record<number, DayRow>;

// Por defecto: lunes a viernes 08:00-20:00, fin de semana cerrado.
function defaultHours(): HoursState {
  return Object.fromEntries(ORDER.map((d) => [d, { open: d >= 1 && d <= 5, from: '08:00', to: '20:00' }]));
}

function hoursFromRoom(room: Room): HoursState {
  return Object.fromEntries(
    ORDER.map((d) => {
      const h = room.operatingHours.find((x) => x.dayOfWeek === d);
      return [d, { open: !!h, from: h?.openTime ?? '08:00', to: h?.closeTime ?? '20:00' }];
    }),
  );
}

function hoursToBody(rows: HoursState): Hour[] {
  return ORDER.filter((d) => rows[d].open).map((d) => ({ dayOfWeek: d, openTime: rows[d].from, closeTime: rows[d].to }));
}

export default function AdminRooms() {
  const { data: rooms, error, loading, reload } = useLoad(() => api<Room[]>('/rooms'), []);
  const [msg, setMsg] = useState<Msg>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  const [confirmRoom, setConfirmRoom] = useState<Room | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const run: Run = async (fn, ok) => {
    let success = true;
    try {
      await fn();
      setMsg({ kind: 'ok', text: ok });
    } catch (e) {
      success = false;
      setMsg({ kind: 'error', text: errorText(e) });
    }
    reload();
    return success;
  };

  // Estas alertas viven aquí (y no en el panel de la sala) porque al borrarla el panel desaparece.
  async function deleteRoom(room: Room) {
    setDeleting(true);
    setMsg(null);
    try {
      const r = await api<{ equipmentDeleted: number }>(`/rooms/${room.id}`, { method: 'DELETE' });
      setOpenId(null);
      setNotice({
        tone: 'ok',
        title: 'Sala eliminada',
        body: (
          <p>
            La sala <strong>{room.name}</strong> se eliminó correctamente
            {r.equipmentDeleted > 0
              ? `, junto con sus ${r.equipmentDeleted} equipo${r.equipmentDeleted === 1 ? '' : 's'} y su horario.`
              : ' junto con su horario.'}
          </p>
        ),
      });
      reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const d = e.details as { reservations: number; active: number };
        setNotice({
          tone: 'error',
          title: 'No es posible borrar la sala',
          room,
          body: (
            <>
              <p>
                <strong>{room.name}</strong> tiene {d.reservations} reserva{d.reservations === 1 ? '' : 's'} registrada
                {d.reservations === 1 ? '' : 's'}
                {d.active > 0
                  ? `, ${d.active} de ellas activa${d.active === 1 ? '' : 's'} o próxima${d.active === 1 ? '' : 's'}.`
                  : ' (todas pasadas o canceladas).'}
              </p>
              <p className="muted">
                Para conservar el historial, una sala con reservas no se puede borrar. Puedes desactivarla: dejará de
                aparecer para reservar y sus reservas se conservan.
              </p>
            </>
          ),
        });
      } else {
        setNotice({ tone: 'error', title: 'No se pudo borrar la sala', body: <p>{errorText(e)}</p> });
      }
    } finally {
      setConfirmRoom(null);
      setDeleting(false);
    }
  }

  return (
    <>
      <section className="card">
        <h2>Nueva sala</h2>
        <NewRoomForm run={run} />
      </section>
      {confirmRoom && (
        <Modal title={`¿Borrar «${confirmRoom.name}»?`} tone="warn" onClose={() => !deleting && setConfirmRoom(null)}>
          <p>Se eliminarán también todos sus equipos y su horario. Esta acción no se puede deshacer.</p>
          <p className="muted">Si la sala tiene reservas no se borrará.</p>
          <div className="row">
            <button className="btn danger" disabled={deleting} onClick={() => deleteRoom(confirmRoom)}>
              {deleting ? 'Borrando…' : 'Sí, borrar'}
            </button>
            <button className="btn" disabled={deleting} autoFocus onClick={() => setConfirmRoom(null)}>
              Cancelar
            </button>
          </div>
        </Modal>
      )}
      {notice && (
        <Modal title={notice.title} tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.body}
          <div className="row">
            <button className="btn primary" autoFocus onClick={() => setNotice(null)}>
              {notice.tone === 'ok' ? 'Aceptar' : 'Entendido'}
            </button>
            {notice.room?.active && (
              <button
                className="btn"
                onClick={async () => {
                  const room = notice.room!;
                  setNotice(null);
                  await run(() => api(`/rooms/${room.id}`, { method: 'PATCH', body: { active: false } }), `Sala «${room.name}» desactivada.`);
                }}
              >
                Desactivar sala
              </button>
            )}
          </div>
        </Modal>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {error && <Alert>{error}</Alert>}
      {loading && !rooms && <p className="muted">Cargando…</p>}
      {rooms?.map((room) => (
        <section className="card" key={room.id}>
          <div className="row between">
            <h3>
              {room.name} {!room.active && <span className="badge bad">Inactiva</span>}
            </h3>
            <button className="btn small" onClick={() => setOpenId(openId === room.id ? null : room.id)}>
              {openId === room.id ? 'Cerrar' : 'Administrar'}
            </button>
          </div>
          {openId === room.id && <RoomPanel room={room} run={run} onDelete={() => setConfirmRoom(room)} />}
        </section>
      ))}
    </>
  );
}

/** Datos básicos de una sala. `extras` permite añadir secciones (horario, equipos) antes del botón. */
function RoomForm({
  room,
  submitLabel,
  extras,
  onSubmit,
}: {
  room?: Room;
  submitLabel: string;
  extras?: ReactNode;
  onSubmit: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const [name, setName] = useState(room?.name ?? '');
  const [location, setLocation] = useState(room?.location ?? '');
  const [capacity, setCapacity] = useState(String(room?.capacity ?? 20));
  const [timezone, setTimezone] = useState(room?.timezone ?? 'America/Mexico_City');
  const [description, setDescription] = useState(room?.description ?? '');
  const [active, setActive] = useState(room?.active ?? true);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await onSubmit({
      name,
      location: location || null,
      capacity: Number(capacity),
      timezone,
      description: description || null,
      active,
    });
    // Solo se limpia el formulario de alta si la sala se creó; si falló, se conserva lo escrito.
    if (ok && !room) {
      setName('');
      setLocation('');
      setDescription('');
    }
  }

  return (
    <form onSubmit={submit} className="grid-form">
      <div className="form-row">
        <Field label="Nombre">
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        </Field>
        <Field label="Ubicación">
          <input value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field label="Capacidad (personas)">
          <input type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(e.target.value)} required />
        </Field>
        <Field label="Zona horaria (IANA)">
          <input value={timezone} onChange={(e) => setTimezone(e.target.value)} required />
        </Field>
      </div>
      <Field label="Descripción">
        <input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <label className="row">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Activa (visible para reservar)
      </label>
      {extras}
      <div>
        <button className="btn primary">{submitLabel}</button>
      </div>
    </form>
  );
}

/** Alta de sala: datos, horario semanal y equipos en un solo paso. */
function NewRoomForm({ run }: { run: Run }) {
  const [hours, setHours] = useState<HoursState>(defaultHours());
  const [count, setCount] = useState('0');
  const [prefix, setPrefix] = useState('PC');
  const [type, setType] = useState('Computadora');
  const [unavailable, setUnavailable] = useState<Set<number>>(new Set());

  const n = Math.max(0, Math.min(100, Math.floor(Number(count) || 0)));
  const noDays = ORDER.every((d) => !hours[d].open);

  function toggle(i: number) {
    const next = new Set(unavailable);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setUnavailable(next);
  }

  async function create(base: Record<string, unknown>) {
    const pad = String(n).length;
    const equipment = Array.from({ length: n }, (_, i) => ({
      name: `${prefix.trim() || 'Equipo'}-${String(i + 1).padStart(Math.max(2, pad), '0')}`,
      type: type.trim() || 'Equipo',
      status: unavailable.has(i) ? 'MAINTENANCE' : 'AVAILABLE',
    }));
    const ok = await run(
      () => api('/rooms', { method: 'POST', body: { ...base, operatingHours: hoursToBody(hours), equipment } }),
      'Sala creada con su horario y sus equipos.',
    );
    if (ok) {
      setHours(defaultHours());
      setCount('0');
      setUnavailable(new Set());
    }
    return ok;
  }

  return (
    <RoomForm
      submitLabel="Crear sala"
      onSubmit={create}
      extras={
        <>
          <fieldset className="fieldset">
            <legend>Horario de operación</legend>
            <HoursFields rows={hours} onChange={setHours} />
            {noDays && <Alert>Sin ningún día abierto la sala no se podrá reservar.</Alert>}
          </fieldset>
          <fieldset className="fieldset">
            <legend>Equipos</legend>
            <div className="form-row">
              <Field label="Número de equipos">
                <input type="number" min={0} max={100} value={count} onChange={(e) => setCount(e.target.value)} />
              </Field>
              <Field label="Prefijo del nombre">
                <input value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={20} />
              </Field>
              <Field label="Tipo">
                <input value={type} onChange={(e) => setType(e.target.value)} maxLength={50} />
              </Field>
            </div>
            <EquipmentGrid count={n} unavailable={unavailable} onToggle={toggle} prefix={prefix.trim() || 'Equipo'} />
          </fieldset>
        </>
      }
    />
  );
}

/** Cuadrícula visual de equipos: verde = disponible; clic para marcarlo en rojo (no disponible). */
function EquipmentGrid({
  count,
  unavailable,
  onToggle,
  prefix,
}: {
  count: number;
  unavailable: Set<number>;
  onToggle: (i: number) => void;
  prefix: string;
}) {
  if (count === 0) return <p className="muted">Indica cuántos equipos tiene la sala para verlos aquí.</p>;
  const bad = [...unavailable].filter((i) => i < count).length;
  return (
    <div>
      <div className="eq-grid">
        {Array.from({ length: count }, (_, i) => {
          const off = unavailable.has(i);
          const label = `${prefix}-${String(i + 1).padStart(Math.max(2, String(count).length), '0')}`;
          return (
            <button
              key={i}
              type="button"
              className={off ? 'eq off' : 'eq ok'}
              aria-pressed={off}
              aria-label={`${label}: ${off ? 'no disponible' : 'disponible'}`}
              title={`${label} · ${off ? 'No disponible' : 'Disponible'} (clic para cambiar)`}
              onClick={() => onToggle(i)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="eq-caption muted">
        {bad} no disponible{bad === 1 ? '' : 's'} de {count} · clic en un equipo para marcarlo
      </p>
    </div>
  );
}

function RoomPanel({ room, run, onDelete }: { room: Room; run: Run; onDelete: () => void }) {
  return (
    <div className="page" style={{ margin: 0, padding: 0 }}>
      <div>
        <h3>Datos de la sala</h3>
        <RoomForm
          room={room}
          submitLabel="Guardar cambios"
          onSubmit={(body) => run(() => api(`/rooms/${room.id}`, { method: 'PATCH', body }), 'Sala actualizada.')}
        />
      </div>
      <HoursEditor room={room} run={run} />
      <EquipmentManager room={room} run={run} />
      <div>
        <button className="btn danger" onClick={onDelete}>
          Borrar sala
        </button>
      </div>
    </div>
  );
}

function HoursFields({ rows, onChange }: { rows: HoursState; onChange: (r: HoursState) => void }) {
  const set = (d: number, patch: Partial<DayRow>) => onChange({ ...rows, [d]: { ...rows[d], ...patch } });
  return (
    <>
      <table>
        <tbody>
          {ORDER.map((d) => (
            <tr key={d}>
              <td>
                <label className="row">
                  <input type="checkbox" checked={rows[d].open} onChange={(e) => set(d, { open: e.target.checked })} />
                  {DAY_NAMES[d]}
                </label>
              </td>
              <td>
                <input
                  type="time"
                  value={rows[d].from}
                  disabled={!rows[d].open}
                  aria-label={`Apertura ${DAY_NAMES[d]}`}
                  onChange={(e) => set(d, { from: e.target.value })}
                />
              </td>
              <td>
                <input
                  type="time"
                  value={rows[d].to}
                  disabled={!rows[d].open}
                  aria-label={`Cierre ${DAY_NAMES[d]}`}
                  onChange={(e) => set(d, { to: e.target.value })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">Los días sin marcar quedan cerrados. El cierre debe ser posterior a la apertura.</p>
    </>
  );
}

function HoursEditor({ room, run }: { room: Room; run: Run }) {
  const [rows, setRows] = useState<HoursState>(hoursFromRoom(room));

  function save(e: FormEvent) {
    e.preventDefault();
    run(() => api(`/rooms/${room.id}/hours`, { method: 'PUT', body: hoursToBody(rows) }), 'Horario guardado.');
  }

  return (
    <form onSubmit={save}>
      <h3>Horario de operación</h3>
      <HoursFields rows={rows} onChange={setRows} />
      <button className="btn primary">Guardar horario</button>
    </form>
  );
}

const STATUS_LABEL: Record<EquipmentStatus, string> = {
  AVAILABLE: 'Disponible',
  MAINTENANCE: 'Mantenimiento',
  RETIRED: 'Baja',
};

function EquipmentManager({ room, run }: { room: Room; run: Run }) {
  const { data: items, reload } = useLoad(() => api<Equipment[]>(`/rooms/${room.id}/equipment`), [room.id]);
  const [name, setName] = useState('');
  const [type, setType] = useState('Computadora');
  const [serial, setSerial] = useState('');

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    const success = await run(fn, ok);
    reload();
    return success;
  };

  return (
    <div>
      <h3>Equipos</h3>
      <form
        className="form-row"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(
            () => api(`/rooms/${room.id}/equipment`, { method: 'POST', body: { name, type, serialNumber: serial || null } }),
            'Equipo agregado.',
          );
          if (ok) {
            setName('');
            setSerial('');
          }
        }}
      >
        <Field label="Nombre">
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        </Field>
        <Field label="Tipo">
          <input value={type} onChange={(e) => setType(e.target.value)} required minLength={2} />
        </Field>
        <Field label="N.º de serie (opcional)">
          <input value={serial} onChange={(e) => setSerial(e.target.value)} />
        </Field>
        <div className="row" style={{ alignItems: 'end' }}>
          <button className="btn primary">Agregar</button>
        </div>
      </form>
      <div className="table-wrap">
        <table>
          <tbody>
            {items?.map((eq) => (
              <tr key={eq.id}>
                <td>
                  {eq.name}
                  <br />
                  <small className="muted">
                    {eq.type}
                    {eq.serialNumber ? ` · ${eq.serialNumber}` : ''}
                  </small>
                </td>
                <td>
                  <select
                    value={eq.status}
                    aria-label={`Estado de ${eq.name}`}
                    onChange={(e) =>
                      act(() => api(`/equipment/${eq.id}`, { method: 'PATCH', body: { status: e.target.value } }), 'Estado actualizado.')
                    }
                  >
                    {Object.entries(STATUS_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    className="btn small danger"
                    onClick={() => {
                      if (window.confirm(`¿Borrar ${eq.name}? Si tiene reservas, dalo de baja en su lugar.`)) {
                        act(() => api(`/equipment/${eq.id}`, { method: 'DELETE' }), 'Equipo eliminado.');
                      }
                    }}
                  >
                    Borrar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
