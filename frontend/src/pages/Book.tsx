import { useMemo, useState, type FormEvent } from 'react';
import { api, type Busy, type Equipment, type Reservation, type Room } from '../api';
import { Alert, errorText, Field, useLoad } from '../components/ui';
import { fmtTime, localDate, toMinutes, weekdayOf, zonedToUtc } from '../time';

function addDays(date: string, n: number) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export default function Book({ initialRoomId }: { initialRoomId?: number }) {
  const { data: rooms, error: roomsError } = useLoad(() => api<Room[]>('/rooms'), []);
  const [roomId, setRoomId] = useState<number | undefined>(initialRoomId);
  const activeRooms = rooms?.filter((r) => r.active) ?? [];
  const selected = activeRooms.find((r) => r.id === roomId) ?? activeRooms[0];

  if (roomsError) return <Alert>{roomsError}</Alert>;
  if (!rooms) return <p className="muted">Cargando…</p>;
  if (!selected) return <p className="muted">No hay salas activas para reservar.</p>;

  return <BookForm key={selected.id} rooms={activeRooms} room={selected} onRoom={setRoomId} />;
}

function BookForm({ rooms, room, onRoom }: { rooms: Room[]; room: Room; onRoom: (id: number) => void }) {
  const tz = room.timezone;
  const today = localDate(new Date(), tz);
  const [date, setDate] = useState(addDays(today, 1));
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('11:00');
  const [equipmentId, setEquipmentId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: equipment } = useLoad(() => api<Equipment[]>(`/rooms/${room.id}/equipment`), [room.id]);
  const bookable = equipment?.filter((e) => e.status === 'AVAILABLE') ?? [];

  const from = zonedToUtc(date, '00:00', tz);
  const to = zonedToUtc(addDays(date, 1), '00:00', tz);
  const { data: availability, reload } = useLoad(
    () => api<{ busy: Busy[] }>(`/rooms/${room.id}/availability?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`),
    [room.id, date],
  );

  const hours = room.operatingHours.find((h) => h.dayOfWeek === weekdayOf(date));
  const eqName = (id: number | null) => (id == null ? 'Sala completa' : (equipment?.find((e) => e.id === id)?.name ?? 'Equipo'));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOkMsg(null);
    try {
      await api<Reservation>('/reservations', {
        method: 'POST',
        body: {
          roomId: room.id,
          equipmentId: equipmentId ? Number(equipmentId) : null,
          startAt: zonedToUtc(date, start, tz).toISOString(),
          endAt: zonedToUtc(date, end, tz).toISOString(),
          notes: notes || null,
        },
      });
      setOkMsg(`Reserva creada: ${room.name}, ${date} de ${start} a ${end}.`);
      setNotes('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      reload();
    }
  }

  return (
    <section className="card">
      <h2>Reservar</h2>
      <form onSubmit={submit} className="grid-form">
        <div className="form-row">
          <Field label="Sala">
            <select value={room.id} onChange={(e) => onRoom(Number(e.target.value))}>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Qué reservar">
            <select value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
              <option value="">Sala completa</option>
              {bookable.map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fecha">
            <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Inicio">
            <input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} required />
          </Field>
          <Field label="Fin">
            <input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} required />
          </Field>
        </div>
        <Field label="Notas (opcional)">
          <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        </Field>

        <Availability
          open={hours?.openTime}
          close={hours?.closeTime}
          busy={availability?.busy ?? []}
          tz={tz}
          pick={{ start, end }}
          eqName={eqName}
        />

        <p className="muted">Las horas son en la zona horaria de la sala ({tz}). Duración de 15 min a 4 h.</p>
        {error && <Alert>{error}</Alert>}
        {okMsg && <Alert kind="ok">{okMsg}</Alert>}
        <div>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Reservando…' : 'Reservar'}
          </button>
        </div>
      </form>
    </section>
  );
}

function Availability({
  open,
  close,
  busy,
  tz,
  pick,
  eqName,
}: {
  open?: string;
  close?: string;
  busy: Busy[];
  tz: string;
  pick: { start: string; end: string };
  eqName: (id: number | null) => string;
}) {
  const geom = useMemo(() => {
    if (!open || !close) return null;
    const o = toMinutes(open);
    const span = toMinutes(close) - o;
    const pct = (min: number) => Math.max(0, Math.min(100, ((min - o) / span) * 100));
    const bar = (a: string, b: string) => {
      const l = pct(toMinutes(a));
      return { left: `${l}%`, width: `${Math.max(0, pct(toMinutes(b)) - l)}%` };
    };
    return { bar };
  }, [open, close]);

  if (!geom) return <Alert>La sala está cerrada ese día.</Alert>;

  return (
    <div>
      <h3>
        Disponibilidad ({open} – {close})
      </h3>
      <div className="timeline" role="img" aria-label="Línea de tiempo de ocupación">
        {busy.map((b, i) => (
          <div key={i} className="busy" style={geom.bar(fmtTime(b.startAt, tz), fmtTime(b.endAt, tz))} title={eqName(b.equipmentId)} />
        ))}
        {pick.start < pick.end && <div className="pick" style={geom.bar(pick.start, pick.end)} title="Tu selección" />}
      </div>
      <div className="scale">
        <span>{open}</span>
        <span>{close}</span>
      </div>
      <p className="legend row muted">
        <span style={{ ['--c' as string]: 'var(--free)' }}>Libre</span>
        <span style={{ ['--c' as string]: 'var(--busy)' }}>Ocupado</span>
        <span style={{ ['--c' as string]: 'var(--primary)' }}>Tu selección</span>
      </p>
      {busy.length > 0 && (
        <ul>
          {busy.map((b, i) => (
            <li key={i}>
              {fmtTime(b.startAt, tz)} – {fmtTime(b.endAt, tz)} · {eqName(b.equipmentId)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
