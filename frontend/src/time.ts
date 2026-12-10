// Todas las horas se muestran y capturan en la zona horaria de la SALA (no en la del navegador),
// que es la misma en la que el servidor valida el horario de operación.

function parts(ts: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ts));
  const g = (t: string) => Number(f.find((p) => p.type === t)!.value);
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour'), mi: g('minute'), s: g('second') };
}

function offsetMs(ts: number, tz: string) {
  const p = parts(ts, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000;
}

/** Convierte una fecha (YYYY-MM-DD) y hora (HH:mm) locales de la zona `tz` a un instante UTC. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  // Dos pasadas para acertar el offset también alrededor de un cambio de horario de verano.
  const first = naive - offsetMs(naive, tz);
  return new Date(naive - offsetMs(first, tz));
}

export function fmtTime(iso: string, tz: string) {
  return new Intl.DateTimeFormat('es-MX', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(iso),
  );
}

export function fmtDate(iso: string, tz: string) {
  return new Intl.DateTimeFormat('es-MX', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(iso),
  );
}

/** Fecha local YYYY-MM-DD de un instante en la zona `tz`. */
export function localDate(iso: string | Date, tz: string) {
  const p = parts(new Date(iso).getTime(), tz);
  return `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

export function localTime(iso: string, tz: string) {
  const p = parts(new Date(iso).getTime(), tz);
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

/** Día de la semana (0 = domingo) de una fecha YYYY-MM-DD; no depende de la zona. */
export function weekdayOf(date: string) {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

export const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
