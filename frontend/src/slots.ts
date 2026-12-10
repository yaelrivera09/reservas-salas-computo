// Lógica pura de horarios para la pantalla de reservar. Todo en minutos desde la medianoche
// LOCAL de la sala. El servidor sigue siendo la autoridad: esto solo evita proponer o enviar
// horarios que se sabe que serán rechazados.

export interface Interval {
  start: number;
  end: number;
}

export const STEP = 15;
/** Duración mínima y máxima de una reserva, en minutos. Cada sala define la suya (Room.minMinutes/maxMinutes). */
export interface Limits {
  min: number;
  max: number;
}
export const DEFAULT_LIMITS: Limits = { min: 15, max: 240 };

/** 90 -> "1 h 30 min", 45 -> "45 min", 120 -> "2 h" */
export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** Duración que se propone por defecto: 1 h, ajustada a los límites de la sala. */
export function defaultLength(limits: Limits): number {
  return Math.min(Math.max(60, limits.min), limits.max);
}

export function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

/** Siguiente múltiplo de 15 min estrictamente posterior a `nowMin` (nunca una hora ya pasada). */
export function nextSlot(nowMin: number): number {
  return (Math.floor(nowMin / STEP) + 1) * STEP;
}

function ceilStep(min: number): number {
  return Math.ceil(min / STEP) * STEP;
}

/** Inicio de la ventana reservable: la apertura, o la próxima franja si es hoy y ya abrió. */
export function windowStart(open: number, isToday: boolean, nowMin: number): number {
  return isToday ? Math.max(open, nextSlot(nowMin)) : open;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && a.end > b.start;
}

/** Recorta los bloques a [from, to] y descarta los que quedan fuera. */
export function clip<T extends Interval>(blocks: T[], from: number, to: number): T[] {
  return blocks
    .filter((b) => b.end > from && b.start < to)
    .map((b) => ({ ...b, start: Math.max(b.start, from), end: Math.min(b.end, to) }));
}

/**
 * Primer hueco libre más cercano a `from` (la apertura, o la hora actual si es hoy).
 * Dura `len` minutos, o menos si el hueco es más corto (mínimo `min`). Null si no queda ninguno.
 */
export function firstFreeSlot(from: number, to: number, busy: Interval[], len = 60, min = DEFAULT_LIMITS.min): Interval | null {
  const sorted = [...busy].sort((a, b) => a.start - b.start);
  let cursor = ceilStep(from);
  const fit = (gapEnd: number): Interval | null => {
    const gap = gapEnd - cursor;
    return gap >= min ? { start: cursor, end: cursor + Math.min(len, gap) } : null;
  };
  for (const b of sorted) {
    if (b.end <= cursor) continue;
    const found = fit(Math.min(b.start, to));
    if (found) return found;
    cursor = Math.max(cursor, ceilStep(b.end));
  }
  return fit(to);
}

export interface EquipmentLite {
  id: number;
  name: string;
  status: string;
}
export interface EquipmentBusy extends Interval {
  equipmentId: number | null;
}
export interface Unavailable {
  id: number;
  name: string;
  reason: 'maintenance' | 'reserved';
  interval?: Interval;
}

/**
 * Equipos que NO estarán disponibles para quien reserve la sala completa en `sel`:
 * los que están en mantenimiento y los que otra persona tiene apartados en ese horario.
 * (Los dados de baja no cuentan: ya no forman parte de la sala.)
 */
export function unavailableEquipment(equipment: EquipmentLite[], busy: EquipmentBusy[], sel: Interval): Unavailable[] {
  const out: Unavailable[] = [];
  for (const e of equipment) {
    if (e.status === 'RETIRED') continue;
    if (e.status === 'MAINTENANCE') {
      out.push({ id: e.id, name: e.name, reason: 'maintenance' });
      continue;
    }
    const clash = busy.find((b) => b.equipmentId === e.id && overlaps(sel, b));
    if (clash) out.push({ id: e.id, name: e.name, reason: 'reserved', interval: { start: clash.start, end: clash.end } });
  }
  return out;
}

export function describeUnavailable(u: Unavailable): string {
  return u.reason === 'maintenance'
    ? `${u.name} · en mantenimiento`
    : `${u.name} · reservado ${hhmm(u.interval!.start)} – ${hhmm(u.interval!.end)}`;
}

/** Motivo por el que la selección no es válida, o null si lo es. */
export function selectionError(sel: Interval, from: number, to: number, busy: Interval[], limits: Limits = DEFAULT_LIMITS): string | null {
  if (sel.end <= sel.start) return 'El fin debe ser posterior al inicio.';
  if (sel.start < from) return 'Esa hora ya pasó o la sala aún no abre.';
  if (sel.end > to) return 'Termina después del cierre de la sala.';
  const minutes = sel.end - sel.start;
  if (minutes < limits.min) return `La duración mínima en esta sala es de ${formatMinutes(limits.min)}.`;
  if (minutes > limits.max) return `La duración máxima en esta sala es de ${formatMinutes(limits.max)}.`;
  const clash = busy.find((b) => overlaps(sel, b));
  if (clash) return `Se solapa con una reserva existente (${hhmm(clash.start)} – ${hhmm(clash.end)}).`;
  return null;
}
