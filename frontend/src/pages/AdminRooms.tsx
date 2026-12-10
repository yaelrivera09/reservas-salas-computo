import { useState, type FormEvent } from 'react';
import { api, type Equipment, type EquipmentStatus, type Hour, type Room } from '../api';
import { Alert, errorText, Field, useLoad } from '../components/ui';
import { DAY_NAMES } from '../time';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
type Msg = { kind: 'ok' | 'error'; text: string } | null;

export default function AdminRooms() {
  const { data: rooms, error, loading, reload } = useLoad(() => api<Room[]>('/rooms'), []);
  const [msg, setMsg] = useState<Msg>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg({ kind: 'ok', text: ok });
    } catch (e) {
      setMsg({ kind: 'error', text: errorText(e) });
    }
    reload();
  };

  return (
    <>
      <section className="card">
        <h2>Nueva sala</h2>
        <RoomForm
          submitLabel="Crear sala"
          onSubmit={(body) => run(() => api('/rooms', { method: 'POST', body }), 'Sala creada. Define su horario en el panel de la sala.')}
        />
      </section>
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
          {openId === room.id && (
            <RoomPanel room={room} run={run} onDeleted={() => setOpenId(null)} />
          )}
        </section>
      ))}
    </>
  );
}

function RoomForm({
  room,
  submitLabel,
  onSubmit,
}: {
  room?: Room;
  submitLabel: string;
  onSubmit: (body: Record<string, unknown>) => Promise<void> | void;
}) {
  const [name, setName] = useState(room?.name ?? '');
  const [location, setLocation] = useState(room?.location ?? '');
  const [capacity, setCapacity] = useState(String(room?.capacity ?? 20));
  const [timezone, setTimezone] = useState(room?.timezone ?? 'America/Mexico_City');
  const [description, setDescription] = useState(room?.description ?? '');
  const [active, setActive] = useState(room?.active ?? true);

  async function submit(e: FormEvent) {
    e.preventDefault();
    await onSubmit({
      name,
      location: location || null,
      capacity: Number(capacity),
      timezone,
      description: description || null,
      active,
    });
    if (!room) {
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
        <Field label="Capacidad">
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
      <div>
        <button className="btn primary">{submitLabel}</button>
      </div>
    </form>
  );
}

function RoomPanel({
  room,
  run,
  onDeleted,
}: {
  room: Room;
  run: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
  onDeleted: () => void;
}) {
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
        <button
          className="btn danger"
          onClick={async () => {
            if (!window.confirm(`¿Borrar la sala ${room.name}? Solo es posible si no tiene equipos ni reservas.`)) return;
            await run(() => api(`/rooms/${room.id}`, { method: 'DELETE' }), 'Sala eliminada.');
            onDeleted();
          }}
        >
          Borrar sala
        </button>
      </div>
    </div>
  );
}

function HoursEditor({ room, run }: { room: Room; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const initial = Object.fromEntries(
    ORDER.map((d) => {
      const h = room.operatingHours.find((x) => x.dayOfWeek === d);
      return [d, { open: !!h, from: h?.openTime ?? '08:00', to: h?.closeTime ?? '20:00' }];
    }),
  );
  const [rows, setRows] = useState(initial);

  function save(e: FormEvent) {
    e.preventDefault();
    const body: Hour[] = ORDER.filter((d) => rows[d].open).map((d) => ({
      dayOfWeek: d,
      openTime: rows[d].from,
      closeTime: rows[d].to,
    }));
    run(() => api(`/rooms/${room.id}/hours`, { method: 'PUT', body }), 'Horario guardado.');
  }

  return (
    <form onSubmit={save}>
      <h3>Horario de operación</h3>
      <table>
        <tbody>
          {ORDER.map((d) => (
            <tr key={d}>
              <td>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={rows[d].open}
                    onChange={(e) => setRows({ ...rows, [d]: { ...rows[d], open: e.target.checked } })}
                  />
                  {DAY_NAMES[d]}
                </label>
              </td>
              <td>
                <input
                  type="time"
                  value={rows[d].from}
                  disabled={!rows[d].open}
                  aria-label={`Apertura ${DAY_NAMES[d]}`}
                  onChange={(e) => setRows({ ...rows, [d]: { ...rows[d], from: e.target.value } })}
                />
              </td>
              <td>
                <input
                  type="time"
                  value={rows[d].to}
                  disabled={!rows[d].open}
                  aria-label={`Cierre ${DAY_NAMES[d]}`}
                  onChange={(e) => setRows({ ...rows, [d]: { ...rows[d], to: e.target.value } })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">Los días sin marcar quedan cerrados. El cierre debe ser posterior a la apertura.</p>
      <button className="btn primary">Guardar horario</button>
    </form>
  );
}

const STATUS_LABEL: Record<EquipmentStatus, string> = {
  AVAILABLE: 'Disponible',
  MAINTENANCE: 'Mantenimiento',
  RETIRED: 'Baja',
};

function EquipmentManager({ room, run }: { room: Room; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const { data: items, reload } = useLoad(() => api<Equipment[]>(`/rooms/${room.id}/equipment`), [room.id]);
  const [name, setName] = useState('');
  const [type, setType] = useState('Computadora');
  const [serial, setSerial] = useState('');

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    await run(fn, ok);
    reload();
  };

  return (
    <div>
      <h3>Equipos</h3>
      <form
        className="form-row"
        onSubmit={async (e) => {
          e.preventDefault();
          await act(
            () => api(`/rooms/${room.id}/equipment`, { method: 'POST', body: { name, type, serialNumber: serial || null } }),
            'Equipo agregado.',
          );
          setName('');
          setSerial('');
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
