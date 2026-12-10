import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, type Busy, type Equipment, type Reservation, type Room } from '../api';
import Timeline, { type Block, type Row } from '../components/Timeline';
import { useNotify } from '../components/notify';
import { Alert, Field, Modal, useLoad } from '../components/ui';
import {
  clip,
  describeUnavailable,
  firstFreeSlot,
  defaultLength,
  formatMinutes,
  hhmm,
  overlaps,
  selectionError,
  unavailableEquipment,
  windowStart,
  type EquipmentBusy,
  type Interval,
} from '../slots';
import DateField from '../components/DateField';
import { isoToDisplay } from '../dates';
import { DAY_NAMES, fmtDate, fmtTime, localDate, localTime, toMinutes, weekdayOf, zonedToUtc } from '../time';

/** Sala y fecha elegidas; viven en App para no perderse al cambiar de pestaña. */
export interface BookPrefs {
  roomId?: number;
  date?: string;
}

function addDays(date: string, n: number) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const minutesOf = (iso: string, tz: string) => toMinutes(localTime(iso, tz));

/** Primer día reservable: hoy si aún queda un hueco; si no, el próximo día abierto. */
function firstBookableDate(room: Room, now: Date): string {
  const tz = room.timezone;
  const today = localDate(now, tz);
  const nowMin = minutesOf(now.toISOString(), tz);
  for (let i = 0; i < 8; i++) {
    const date = addDays(today, i);
    const h = room.operatingHours.find((x) => x.dayOfWeek === weekdayOf(date));
    if (!h) continue;
    if (windowStart(toMinutes(h.openTime), i === 0, nowMin) + room.minMinutes <= toMinutes(h.closeTime)) return date;
  }
  return today;
}

function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

export default function Book({
  prefs,
  onPrefs,
  onGoReservations,
}: {
  prefs: BookPrefs;
  onPrefs: (p: BookPrefs) => void;
  onGoReservations: () => void;
}) {
  const { data: rooms, error } = useLoad(() => api<Room[]>('/rooms'), []);
  const active = rooms?.filter((r) => r.active) ?? [];
  const selected = active.find((r) => r.id === prefs.roomId) ?? active[0];

  if (error) return <Alert>{error}</Alert>;
  if (!rooms) return <p className="muted">Cargando…</p>;
  if (!selected) return <p className="muted">No hay salas activas para reservar.</p>;

  return (
    <BookForm
      key={selected.id}
      rooms={active}
      room={selected}
      prefs={prefs}
      onRoom={(id) => onPrefs({ ...prefs, roomId: id })}
      onDate={(date) => onPrefs({ roomId: selected.id, date })}
      onGoReservations={onGoReservations}
    />
  );
}

function BookForm({
  rooms,
  room,
  prefs,
  onRoom,
  onDate,
  onGoReservations,
}: {
  rooms: Room[];
  room: Room;
  prefs: BookPrefs;
  onRoom: (id: number) => void;
  onDate: (date: string) => void;
  onGoReservations: () => void;
}) {
  const tz = room.timezone;

  // Reloj propio: la ventana "desde ahora" avanza sola mientras la pantalla está abierta.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const today = localDate(now, tz);

  const [date, setDate] = useState(() => (prefs.date && prefs.date >= today ? prefs.date : firstBookableDate(room, new Date())));
  const [equipmentId, setEquipmentId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  // Mientras el usuario no toque las horas, se propone siempre el hueco libre más cercano.
  const [touched, setTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const notify = useNotify();
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<{ r: Reservation; unavailable: string[] } | null>(null);

  const { data: equipment } = useLoad(() => api<Equipment[]>(`/rooms/${room.id}/equipment`), [room.id]);

  const from0 = zonedToUtc(date, '00:00', tz).toISOString();
  const to0 = zonedToUtc(addDays(date, 1), '00:00', tz).toISOString();
  const {
    data: availability,
    reload,
    setData: setAvailability,
  } = useLoad(
    () => api<{ busy: Busy[] }>(`/rooms/${room.id}/availability?from=${encodeURIComponent(from0)}&to=${encodeURIComponent(to0)}`),
    [room.id, date],
  );

  const hours = room.operatingHours.find((h) => h.dayOfWeek === weekdayOf(date));
  const open = hours ? toMinutes(hours.openTime) : null;
  const close = hours ? toMinutes(hours.closeTime) : null;
  const isToday = date === today;
  const nowMin = minutesOf(now.toISOString(), tz);
  const from = open != null ? windowStart(open, isToday, nowMin) : null;
  // Duración permitida en esta sala (la define el administrador).
  const limits = useMemo(() => ({ min: room.minMinutes, max: room.maxMinutes }), [room.minMinutes, room.maxMinutes]);
  const windowOpen = from != null && close != null && from + limits.min <= close;

  const eqName = (id: number | null) => (id == null ? 'Sala completa' : (equipment?.find((e) => e.id === id)?.name ?? 'Equipo'));
  const range = (b: Interval) => `${hhmm(b.start)} – ${hhmm(b.end)}`;

  // Equipos que forman parte de la sala (los dados de baja ya no).
  const targets = useMemo(() => (equipment ?? []).filter((e) => e.status !== 'RETIRED'), [equipment]);

  // Reservas del día en minutos locales de la sala.
  const intervals = useMemo<EquipmentBusy[]>(
    () => (availability?.busy ?? []).map((b) => ({ equipmentId: b.equipmentId, start: minutesOf(b.startAt, tz), end: minutesOf(b.endAt, tz) })),
    [availability, tz],
  );

  // Regla: la sala completa solo choca con otra sala completa; un equipo choca con la sala completa
  // o con ese mismo equipo. Lo que bloquea lo elegido es lo que se usa para proponer y validar.
  const blocking = useMemo<EquipmentBusy[]>(
    () => intervals.filter((b) => (equipmentId ? b.equipmentId == null || String(b.equipmentId) === equipmentId : b.equipmentId == null)),
    [intervals, equipmentId],
  );

  const freeSlot = useMemo(
    () => (windowOpen ? firstFreeSlot(from!, close!, blocking, defaultLength(limits), limits.min) : null),
    [windowOpen, from, close, blocking, limits],
  );

  useEffect(() => {
    if (touched || !availability || !windowOpen) return;
    setStart(freeSlot ? hhmm(freeSlot.start) : '');
    setEnd(freeSlot ? hhmm(freeSlot.end) : '');
  }, [touched, availability, windowOpen, freeSlot]);

  const sel = start && end ? { start: toMinutes(start), end: toMinutes(end) } : null;
  const rawErr = sel && windowOpen ? selectionError(sel, from!, close!, blocking, limits) : null;
  // Mensaje más claro cuando se intenta apartar un equipo con la sala completa reservada.
  const roomClash = sel && equipmentId ? blocking.find((b) => b.equipmentId == null && overlaps(sel, b)) : undefined;
  const selErr =
    rawErr && roomClash && rawErr.startsWith('Se solapa')
      ? `La sala completa está reservada de ${range(roomClash)}: mientras tanto no se puede apartar este equipo.`
      : rawErr;
  const canSubmit = !!sel && windowOpen && !selErr && !submitting;

  // Al reservar la sala completa, los equipos apartados por otras personas o en mantenimiento no estarán disponibles.
  const unavailable = useMemo(
    () => (!equipmentId && sel && sel.end > sel.start ? unavailableEquipment(targets, intervals, sel) : []),
    [equipmentId, sel?.start, sel?.end, targets, intervals],
  );

  function pickTarget(id: string) {
    setEquipmentId(id);
    setTouched(false);
  }

  function changeDate(value: string) {
    if (!value) return;
    setDate(value);
    setTouched(false);
    onDate(value);
  }

  function changeStart(v: string) {
    setTouched(true);
    setStart(v);
    if (v && (!end || toMinutes(end) <= toMinutes(v))) {
      const e = toMinutes(v) + defaultLength(limits);
      setEnd(hhmm(close != null ? Math.min(e, close) : e));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const r = await api<Reservation>('/reservations', {
        method: 'POST',
        body: {
          roomId: room.id,
          equipmentId: equipmentId ? Number(equipmentId) : null,
          startAt: zonedToUtc(date, start, tz).toISOString(),
          endAt: zonedToUtc(date, end, tz).toISOString(),
          notes: notes || null,
        },
      });
      setCreated({
        r,
        unavailable:
          r.equipmentId == null ? unavailableEquipment(targets, intervals, { start: toMinutes(start), end: toMinutes(end) }).map(describeUnavailable) : [],
      });
      setNotes('');
      // La barra se actualiza al instante con la reserva recién creada, sin esperar al servidor...
      setAvailability((prev) => (prev ? { ...prev, busy: [...prev.busy, { equipmentId: r.equipmentId, startAt: r.startAt, endAt: r.endAt }] } : prev));
      setTouched(false); // ...y la nueva propuesta salta al siguiente hueco libre.
    } catch (err) {
      const d = err instanceof ApiError && err.status === 409 ? (err.details as { startAt?: string; endAt?: string; equipmentId?: number | null } | undefined) : undefined;
      if (d?.startAt && d.endAt) {
        // Solapamiento (409 del diagrama de flujo): se indica con qué reserva choca, en hora de la sala.
        void notify.error(err, {
          title: 'Horario ya ocupado',
          body: (
            <p>
              Ese horario se cruza con una reserva de <strong>{eqName(d.equipmentId ?? null)}</strong> de {fmtTime(d.startAt, tz)} a {fmtTime(d.endAt, tz)}.
              Elige otro horario.
            </p>
          ),
        });
      } else {
        void notify.error(err, { title: 'No se pudo crear la reserva' });
      }
    } finally {
      setSubmitting(false);
      reload(); // confirma contra el servidor (también si alguien más reservó en el entretiempo)
    }
  }

  // Barra de lo elegido: sala completa (con los equipos apartados como aviso) o el equipo.
  const rows = useMemo<Row[]>(() => {
    if (!windowOpen) return [];
    const wholeRoom = intervals.filter((b) => b.equipmentId == null);
    const equipmentBusy = intervals.filter((b) => b.equipmentId != null);
    const name = (id: number | null) => (id == null ? 'Sala completa' : (equipment?.find((e) => e.id === id)?.name ?? 'Equipo'));
    const roomRow: Row = {
      key: 'room',
      name: 'Sala completa',
      active: equipmentId === '',
      blocks: clip<Block>(
        [
          ...wholeRoom.map((b) => ({ ...b, kind: 'busy' as const, label: `${range(b)} · Sala completa reservada` })),
          // Un equipo apartado NO impide reservar la sala completa: se muestra como aviso (ámbar).
          ...equipmentBusy.map((b) => ({ ...b, kind: 'info' as const, label: `${range(b)} · ${name(b.equipmentId)} reservado (la sala sí se puede reservar)` })),
        ],
        from!,
        close!,
      ),
    };
    const equipmentRows = targets.map<Row>((e) => ({
      key: `e${e.id}`,
      name: e.name,
      active: String(e.id) === equipmentId,
      blocks:
        e.status === 'MAINTENANCE'
          ? [{ start: from!, end: close!, kind: 'off', label: `${e.name} · No disponible: en mantenimiento` }]
          : clip<Block>(
              intervals
                .filter((b) => b.equipmentId == null || b.equipmentId === e.id)
                .map((b) => ({ ...b, kind: 'busy' as const, label: `${range(b)} · ${b.equipmentId == null ? 'Sala completa reservada' : 'Reservado'}` })),
              from!,
              close!,
            ),
    }));
    // Solo se muestra la barra de lo que se eligió (la sala completa o ese equipo).
    return [roomRow, ...equipmentRows].filter((r) => r.active);
  }, [windowOpen, intervals, targets, equipment, equipmentId, from, close]);

  const maintenanceNames = targets.filter((e) => e.status === 'MAINTENANCE').map((e) => e.name);
  const selectionBlock =
    windowOpen && sel && sel.end > sel.start ? clip([{ ...sel, label: `Tu selección: ${range(sel)}` }], from!, close!)[0] : undefined;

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
            <select value={equipmentId} onChange={(e) => pickTarget(e.target.value)}>
              <option value="">Sala completa</option>
              {targets.map((eq) => (
                <option key={eq.id} value={eq.id} disabled={eq.status !== 'AVAILABLE'}>
                  {eq.name}
                  {eq.status === 'MAINTENANCE' ? ' (mantenimiento)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fecha (DD/MM/AAAA)">
            <DateField value={date} min={today} onChange={changeDate} />
          </Field>
          <Field label="Inicio">
            <input type="time" step={900} value={start} onChange={(e) => changeStart(e.target.value)} required disabled={!windowOpen} />
          </Field>
          <Field label="Fin">
            <input
              type="time"
              step={900}
              value={end}
              onChange={(e) => {
                setTouched(true);
                setEnd(e.target.value);
              }}
              required
              disabled={!windowOpen}
            />
          </Field>
        </div>
        <Field label="Notas (opcional)">
          <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        </Field>

        <div>
          <h3>
            {DAY_NAMES[weekdayOf(date)]} {isoToDisplay(date)}
            {windowOpen && (
              <span className="muted">
                {' '}
                · {hhmm(from!)} – {hhmm(close!)}
              </span>
            )}
          </h3>
          {isToday && windowOpen && from! > open! && <p className="muted tl-note">Hoy solo se muestran los horarios a partir de ahora.</p>}

          {!hours && <Alert>La sala está cerrada ese día.</Alert>}
          {hours && !windowOpen && <Alert>Ya no quedan horarios para reservar hoy en esta sala.</Alert>}
          {(!hours || !windowOpen) && (
            <p>
              <button type="button" className="btn small" onClick={() => changeDate(firstBookableDate(room, new Date()))}>
                Ir al próximo día con horarios
              </button>
            </p>
          )}

          {windowOpen && (
            <>
              <Timeline from={from!} to={close!} rows={rows} selection={selectionBlock ?? null} selectionInvalid={!!selErr} />
              <p className="legend row muted">
                <span style={{ ['--c' as string]: 'var(--free)' }}>Libre</span>
                <span style={{ ['--c' as string]: 'var(--busy)' }}>Ocupado</span>
                <span style={{ ['--c' as string]: 'var(--info)' }}>Equipo reservado (la sala sí se puede reservar)</span>
                <span style={{ ['--c' as string]: 'var(--muted)' }}>Mantenimiento</span>
                <span style={{ ['--c' as string]: 'var(--primary)' }}>Tu selección</span>
              </p>
              {blocking.length > 0 && (
                <ul className="tl-note">
                  {blocking.map((b, i) => (
                    <li key={i}>
                      {range(b)} · {b.equipmentId == null ? 'Sala completa' : eqName(b.equipmentId)}
                    </li>
                  ))}
                </ul>
              )}
              {maintenanceNames.length > 0 && <p className="muted tl-note">En mantenimiento: {maintenanceNames.join(', ')}.</p>}
              {!freeSlot && <Alert>No quedan horarios libres este día para lo que elegiste.</Alert>}
            </>
          )}
        </div>

        {unavailable.length > 0 && !selErr && (
          <Alert kind="warn">
            Al reservar la sala completa en este horario, estos equipos no estarán disponibles:
            <ul>
              {unavailable.map((u) => (
                <li key={u.id}>{describeUnavailable(u)}</li>
              ))}
            </ul>
          </Alert>
        )}
        {selErr && freeSlot && <Alert>{selErr}</Alert>}
        <p className="muted">Las horas son en la zona horaria de la sala ({tz}). Cada reserva en esta sala dura de {formatMinutes(limits.min)} a {formatMinutes(limits.max)}.</p>
        <div>
          <button className="btn primary" disabled={!canSubmit}>
            {submitting ? 'Reservando…' : 'Reservar'}
          </button>
        </div>
      </form>

      {created && (
        <Modal title="Reserva creada" tone="ok" onClose={() => setCreated(null)}>
          <dl>
            <dt>Número</dt>
            <dd>#{created.r.id}</dd>
            <dt>Sala</dt>
            <dd>{room.name}</dd>
            <dt>Reservado</dt>
            <dd>{eqName(created.r.equipmentId)}</dd>
            <dt>Fecha</dt>
            <dd>{fmtDate(created.r.startAt, tz)}</dd>
            <dt>Horario</dt>
            <dd>
              {fmtTime(created.r.startAt, tz)} – {fmtTime(created.r.endAt, tz)} (
              {duration((new Date(created.r.endAt).getTime() - new Date(created.r.startAt).getTime()) / 60000)})
            </dd>
            {created.r.notes && (
              <>
                <dt>Notas</dt>
                <dd>{created.r.notes}</dd>
              </>
            )}
          </dl>
          {created.unavailable.length > 0 && (
            <Alert kind="warn">
              Equipos no disponibles en este horario:
              <ul>
                {created.unavailable.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </Alert>
          )}
          <div className="row">
            <button className="btn primary" autoFocus onClick={() => setCreated(null)}>
              Aceptar
            </button>
            <button className="btn" onClick={onGoReservations}>
              Ver mis reservas
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
