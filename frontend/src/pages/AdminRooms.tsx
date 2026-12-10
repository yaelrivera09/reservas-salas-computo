import { useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, type Equipment, type EquipmentStatus, type Hour, type Room } from '../api';
import EquipmentMatrix, { STATUS_LABEL } from '../components/EquipmentMatrix';
import { useNotify } from '../components/notify';
import { Alert, Field, useLoad } from '../components/ui';
import { DAY_NAMES } from '../time';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
type Run = (fn: () => Promise<unknown>, okTitle: string, okBody?: ReactNode) => Promise<boolean>;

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
  const [openId, setOpenId] = useState<number | null>(null);
  const notify = useNotify();

  /** Ejecuta una acción y la comunica con la alerta de éxito o de error. Devuelve si salió bien. */
  const run: Run = async (fn, okTitle, okBody) => {
    try {
      await fn();
      reload();
      await notify.ok(okTitle, okBody);
      return true;
    } catch (e) {
      reload();
      await notify.error(e, { title: `No se pudo completar: ${okTitle.charAt(0).toLowerCase()}${okTitle.slice(1)}` });
      return false;
    }
  };

  const setActive = (room: Room, active: boolean) =>
    run(
      () => api(`/rooms/${room.id}`, { method: 'PATCH', body: { active } }),
      active ? 'Sala activada' : 'Sala desactivada',
      <p>
        <strong>{room.name}</strong> {active ? 'ya está visible para reservar.' : 'dejó de aparecer para reservar; sus reservas se conservan.'}
      </p>,
    );

  // La confirmación y los resultados viven aquí (y no en el panel de la sala) porque al borrarla el panel desaparece.
  async function deleteRoom(room: Room) {
    const accepted = await notify.confirm({
      title: `¿Borrar «${room.name}»?`,
      body: (
        <>
          <p>Se eliminarán también todos sus equipos y su horario. Esta acción no se puede deshacer.</p>
          <p className="muted">Si la sala tiene reservas no se borrará.</p>
        </>
      ),
      confirmLabel: 'Sí, borrar',
      danger: true,
    });
    if (!accepted) return;
    try {
      const r = await api<{ equipmentDeleted: number }>(`/rooms/${room.id}`, { method: 'DELETE' });
      setOpenId(null);
      reload();
      await notify.ok(
        'Sala eliminada',
        <p>
          La sala <strong>{room.name}</strong> se eliminó correctamente
          {r.equipmentDeleted > 0
            ? `, junto con sus ${r.equipmentDeleted} equipo${r.equipmentDeleted === 1 ? '' : 's'} y su horario.`
            : ' junto con su horario.'}
        </p>,
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const d = e.details as { reservations: number; active: number };
        await notify.error(e, {
          title: 'No es posible borrar la sala',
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
                Para conservar el historial, una sala con reservas no se puede borrar. Puedes desactivarla: dejará de aparecer para reservar y sus
                reservas se conservan.
              </p>
            </>
          ),
          actions: room.active ? [{ label: 'Desactivar sala', onClick: () => void setActive(room, false) }] : undefined,
        });
      } else {
        await notify.error(e, { title: 'No se pudo borrar la sala' });
      }
    }
  }

  return (
    <>
      <section className="card">
        <h2>Nueva sala</h2>
        <NewRoomForm run={run} />
      </section>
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
          {openId === room.id && (
            <RoomPanel room={room} run={run} onDelete={() => void deleteRoom(room)} onToggleActive={() => void setActive(room, !room.active)} />
          )}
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
      'Sala creada',
      <p>
        La sala <strong>{String(base.name)}</strong> se creó con su horario y {n} equipo{n === 1 ? '' : 's'}.
      </p>,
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

function RoomPanel({
  room,
  run,
  onDelete,
  onToggleActive,
}: {
  room: Room;
  run: Run;
  onDelete: () => void;
  onToggleActive: () => void;
}) {
  return (
    <div className="page" style={{ margin: 0, padding: 0 }}>
      <div>
        <h3>Datos de la sala</h3>
        <RoomForm
          room={room}
          submitLabel="Guardar cambios"
          onSubmit={(body) => run(() => api(`/rooms/${room.id}`, { method: 'PATCH', body }), 'Sala actualizada', <p>Los cambios de la sala quedaron guardados.</p>)}
        />
      </div>
      <HoursEditor room={room} run={run} />
      <EquipmentManager room={room} run={run} />
      <div className="row">
        <button className="btn danger" onClick={onDelete}>
          Borrar sala
        </button>
        <button className="btn" onClick={onToggleActive} title={room.active ? 'Deja de aparecer para reservar; se conservan sus reservas' : 'Vuelve a aparecer para reservar'}>
          {room.active ? 'Desactivar sala' : 'Activar sala'}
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
    run(() => api(`/rooms/${room.id}/hours`, { method: 'PUT', body: hoursToBody(rows) }), 'Horario guardado', <p>El horario de operación de la sala quedó actualizado.</p>);
  }

  return (
    <form onSubmit={save}>
      <h3>Horario de operación</h3>
      <HoursFields rows={rows} onChange={setRows} />
      <button className="btn primary">Guardar horario</button>
    </form>
  );
}

function EquipmentManager({ room, run }: { room: Room; run: Run }) {
  const { data: items, reload } = useLoad(() => api<Equipment[]>(`/rooms/${room.id}/equipment`), [room.id]);
  const [name, setName] = useState('');
  const [type, setType] = useState('Computadora');
  const [serial, setSerial] = useState('');
  const notify = useNotify();

  const act = async (fn: () => Promise<unknown>, okTitle: string, okBody?: ReactNode) => {
    const success = await run(fn, okTitle, okBody);
    reload();
    return success;
  };

  const setStatus = (eq: Equipment, status: EquipmentStatus) =>
    act(
      () => api(`/equipment/${eq.id}`, { method: 'PATCH', body: { status } }),
      'Estado actualizado',
      <p>
        <strong>{eq.name}</strong> ahora está: {STATUS_LABEL[status].toLowerCase()}.
      </p>,
    );

  async function removeEquipment(eq: Equipment) {
    const accepted = await notify.confirm({
      title: `¿Borrar ${eq.name}?`,
      body: <p>Se elimina de la sala y no se puede deshacer. Si tiene reservas no se borrará: dalo de baja en su lugar.</p>,
      confirmLabel: 'Sí, borrar',
      danger: true,
    });
    if (!accepted) return;
    try {
      await api(`/equipment/${eq.id}`, { method: 'DELETE' });
      reload();
      await notify.ok('Equipo eliminado', <p>{eq.name} se eliminó de la sala.</p>);
    } catch (e) {
      await notify.error(e, {
        title: 'No es posible borrar el equipo',
        actions: eq.status !== 'RETIRED' ? [{ label: 'Dar de baja', onClick: () => void setStatus(eq, 'RETIRED') }] : undefined,
      });
    }
  }

  // Al pulsar un recuadro se muestran sus datos y las acciones posibles según su estado.
  function openActions(eq: Equipment) {
    const actions = [
      ...(eq.status !== 'AVAILABLE' ? [{ label: 'Marcar disponible', onClick: () => void setStatus(eq, 'AVAILABLE') }] : []),
      ...(eq.status !== 'MAINTENANCE' ? [{ label: 'Poner en mantenimiento', onClick: () => void setStatus(eq, 'MAINTENANCE') }] : []),
      ...(eq.status !== 'RETIRED' ? [{ label: 'Dar de baja', onClick: () => void setStatus(eq, 'RETIRED') }] : []),
      { label: 'Borrar equipo', onClick: () => void removeEquipment(eq) },
    ];
    void notify.show({
      title: eq.name,
      tone: eq.status === 'AVAILABLE' ? 'ok' : eq.status === 'MAINTENANCE' ? 'error' : 'info',
      body: (
        <dl className="eq-details">
          <dt>Estado</dt>
          <dd>{STATUS_LABEL[eq.status]}</dd>
          <dt>Tipo</dt>
          <dd>{eq.type}</dd>
          <dt>N.º de serie</dt>
          <dd>{eq.serialNumber ?? '—'}</dd>
        </dl>
      ),
      actions,
      closeLabel: 'Cerrar',
    });
  }

  const maintenance = items?.filter((e) => e.status === 'MAINTENANCE').length ?? 0;
  const retired = items?.filter((e) => e.status === 'RETIRED').length ?? 0;

  return (
    <div>
      <h3>Equipos</h3>
      <form
        className="form-row"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(
            () => api(`/rooms/${room.id}/equipment`, { method: 'POST', body: { name, type, serialNumber: serial || null } }),
            'Equipo agregado',
            <p>
              <strong>{name}</strong> se agregó a la sala.
            </p>,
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
      {items && items.length === 0 && <p className="muted">Esta sala todavía no tiene equipos.</p>}
      {items && items.length > 0 && (
        <>
          <EquipmentMatrix items={items} onPick={openActions} />
          <p className="eq-caption muted">
            {items.length} equipo{items.length === 1 ? '' : 's'} · {maintenance} en mantenimiento
            {retired > 0 ? ` · ${retired} de baja` : ''} · pulsa un recuadro para ver sus acciones
          </p>
        </>
      )}
    </div>
  );
}

