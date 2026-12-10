import { fmtDate, fmtTime } from './time';

/** Reserva que impide desactivar una sala o cambiar su horario (detalle del 409 del servidor). */
export interface BlockingReservation {
  id: number;
  startAt: string;
  endAt: string;
  equipmentName: string | null;
  userName: string;
  /** Solo al cambiar el horario: por qué quedaría fuera. */
  reason?: string;
}

export interface Blocking {
  count: number;
  timezone: string;
  reservations: BlockingReservation[];
  truncated: boolean;
}

/** Reconoce el detalle de un 409 de sala; devuelve null si el servidor mandó otra cosa. */
export function parseBlocking(details: unknown): Blocking | null {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null;
  const d = details as Partial<Blocking>;
  if (typeof d.count !== 'number' || typeof d.timezone !== 'string' || !Array.isArray(d.reservations)) return null;
  const valid = d.reservations.filter(
    (r): r is BlockingReservation => !!r && typeof r.id === 'number' && typeof r.startAt === 'string' && typeof r.endAt === 'string',
  );
  return { count: d.count, timezone: d.timezone, reservations: valid, truncated: !!d.truncated };
}

/** Una línea legible: «15/03/2027 · 09:00–10:00 · PC-01 · Ana». Las horas van en la zona de la sala. */
export function describeReservation(r: BlockingReservation, timezone: string): string {
  const when = `${fmtDate(r.startAt, timezone)} · ${fmtTime(r.startAt, timezone)}–${fmtTime(r.endAt, timezone)}`;
  return [when, r.equipmentName ?? 'Sala completa', r.userName].join(' · ');
}
