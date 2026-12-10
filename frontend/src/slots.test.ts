import { describe, expect, it } from 'vitest';
import {
  clip,
  defaultLength,
  describeUnavailable,
  firstFreeSlot,
  formatMinutes,
  hhmm,
  nextSlot,
  overlaps,
  selectionError,
  unavailableEquipment,
  windowStart,
} from './slots';

const h = (s: string) => {
  const [a, b] = s.split(':').map(Number);
  return a * 60 + b;
};
const iv = (a: string, b: string) => ({ start: h(a), end: h(b) });

describe('nextSlot / windowStart', () => {
  it('la siguiente franja es siempre posterior a la hora actual', () => {
    expect(hhmm(nextSlot(h('10:07')))).toBe('10:15');
    expect(hhmm(nextSlot(h('10:15')))).toBe('10:30');
    expect(hhmm(nextSlot(h('10:59')))).toBe('11:00');
  });

  it('otro día empieza a la apertura; hoy, no antes de la próxima franja', () => {
    expect(windowStart(h('08:00'), false, h('15:00'))).toBe(h('08:00'));
    expect(windowStart(h('08:00'), true, h('15:07'))).toBe(h('15:15'));
    expect(windowStart(h('08:00'), true, h('06:00'))).toBe(h('08:00')); // aún no abre
  });
});

describe('firstFreeSlot', () => {
  const open = h('08:00');
  const close = h('20:00');

  it('sin reservas propone la apertura durante 1 hora', () => {
    expect(firstFreeSlot(open, close, [])).toEqual(iv('08:00', '09:00'));
  });

  it('salta la reserva que ocupa la apertura y propone justo al terminar', () => {
    expect(firstFreeSlot(open, close, [iv('08:00', '10:00')])).toEqual(iv('10:00', '11:00'));
  });

  it('usa el primer hueco aunque sea más corto que una hora', () => {
    const busy = [iv('08:00', '09:00'), iv('09:30', '12:00')];
    expect(firstFreeSlot(open, close, busy)).toEqual(iv('09:00', '09:30'));
  });

  it('ignora huecos menores a 15 minutos y busca el siguiente', () => {
    const busy = [iv('08:00', '09:00'), iv('09:10', '10:00')];
    expect(firstFreeSlot(open, close, busy)).toEqual(iv('10:00', '11:00'));
  });

  it('acepta bloques desordenados y solapados entre sí', () => {
    const busy = [iv('10:00', '12:00'), iv('08:00', '10:30'), iv('09:00', '09:30')];
    expect(firstFreeSlot(open, close, busy)).toEqual(iv('12:00', '13:00'));
  });

  it('respeta el cierre: el último hueco se recorta y sin hueco devuelve null', () => {
    expect(firstFreeSlot(open, close, [iv('08:00', '19:30')])).toEqual(iv('19:30', '20:00'));
    expect(firstFreeSlot(open, close, [iv('08:00', '20:00')])).toBeNull();
    expect(firstFreeSlot(open, close, [iv('08:00', '19:50')])).toBeNull();
  });

  it('hoy parte de la hora actual y no de la apertura', () => {
    const from = windowStart(open, true, h('15:07'));
    expect(firstFreeSlot(from, close, [])).toEqual(iv('15:15', '16:15'));
    expect(firstFreeSlot(from, close, [iv('15:00', '16:00')])).toEqual(iv('16:00', '17:00'));
  });

  it('alinea al paso de 15 min si una reserva termina en un minuto raro', () => {
    expect(firstFreeSlot(open, close, [iv('08:00', '09:07')])).toEqual(iv('09:15', '10:15'));
  });
});

describe('selectionError', () => {
  const from = h('08:00');
  const to = h('20:00');
  const busy = [iv('10:00', '12:00')];

  it('acepta una selección libre y contigua a una reserva', () => {
    expect(selectionError(iv('12:00', '13:00'), from, to, busy)).toBeNull();
    expect(selectionError(iv('09:00', '10:00'), from, to, busy)).toBeNull();
  });

  it('detecta solapamiento total, parcial y contenido', () => {
    for (const [a, b] of [['10:00', '12:00'], ['09:30', '10:30'], ['11:30', '12:30'], ['10:30', '11:00'], ['09:00', '13:00']]) {
      expect(selectionError(iv(a, b), from, to, busy), `${a}-${b}`).toMatch(/solapa/);
    }
  });

  it('valida orden, ventana y duración', () => {
    expect(selectionError(iv('11:00', '11:00'), from, to, [])).toMatch(/posterior/);
    expect(selectionError(iv('07:00', '08:30'), from, to, [])).toMatch(/pasó|abre/);
    expect(selectionError(iv('19:30', '20:30'), from, to, [])).toMatch(/cierre/);
    expect(selectionError(iv('09:00', '14:15'), from, to, [])).toMatch(/máxima/);
  });
});

describe('límites de duración por sala', () => {
  const from = h('08:00');
  const to = h('20:00');

  it('formatMinutes y defaultLength', () => {
    expect(formatMinutes(15)).toBe('15 min');
    expect(formatMinutes(90)).toBe('1 h 30 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(defaultLength({ min: 15, max: 240 })).toBe(60);
    expect(defaultLength({ min: 90, max: 240 })).toBe(90); // no baja del mínimo
    expect(defaultLength({ min: 15, max: 30 })).toBe(30); // no pasa del máximo
  });

  it('selectionError usa los límites de la sala y los dice en el mensaje', () => {
    const lim = { min: 30, max: 120 };
    expect(selectionError(iv('10:00', '10:15'), from, to, [], lim)).toMatch(/mínima.*30 min/);
    expect(selectionError(iv('10:00', '12:30'), from, to, [], lim)).toMatch(/máxima.*2 h/);
    expect(selectionError(iv('10:00', '10:30'), from, to, [], lim)).toBeNull();
    expect(selectionError(iv('10:00', '12:00'), from, to, [], lim)).toBeNull();
  });

  it('sin límites explícitos se usan los de por defecto (15 min a 4 h)', () => {
    expect(selectionError(iv('10:00', '10:15'), from, to, [])).toBeNull();
    expect(selectionError(iv('09:00', '13:15'), from, to, [])).toMatch(/máxima.*4 h/);
  });

  it('firstFreeSlot respeta un mínimo mayor: ignora huecos más cortos', () => {
    const busy = [iv('08:00', '09:00'), iv('09:30', '10:00')];
    expect(firstFreeSlot(from, to, busy, 60, 15)).toEqual(iv('09:00', '09:30'));
    expect(firstFreeSlot(from, to, busy, 60, 45)).toEqual(iv('10:00', '11:00'));
  });
});

describe('unavailableEquipment (sala completa)', () => {
  const eq = [
    { id: 1, name: 'PC-01', status: 'AVAILABLE' },
    { id: 2, name: 'PC-02', status: 'AVAILABLE' },
    { id: 3, name: 'PC-03', status: 'MAINTENANCE' },
    { id: 4, name: 'PC-04', status: 'RETIRED' },
  ];
  const b = (id: number | null, s: string, e: string) => ({ equipmentId: id, ...iv(s, e) });

  it('incluye los que están en mantenimiento y omite los dados de baja', () => {
    const out = unavailableEquipment(eq, [], iv('10:00', '11:00'));
    expect(out.map((u) => [u.name, u.reason])).toEqual([['PC-03', 'maintenance']]);
  });

  it('incluye los equipos reservados que se solapan con la selección, con su horario', () => {
    const out = unavailableEquipment(eq, [b(2, '10:30', '11:30')], iv('10:00', '11:00'));
    expect(out.map((u) => u.name)).toEqual(['PC-02', 'PC-03']);
    expect(describeUnavailable(out[0])).toBe('PC-02 · reservado 10:30 – 11:30');
    expect(describeUnavailable(out[1])).toBe('PC-03 · en mantenimiento');
  });

  it('un equipo reservado justo antes o después no cuenta (intervalos contiguos)', () => {
    const out = unavailableEquipment(eq, [b(1, '09:00', '10:00'), b(2, '11:00', '12:00')], iv('10:00', '11:00'));
    expect(out.map((u) => u.name)).toEqual(['PC-03']);
  });

  it('ignora las reservas de sala completa y las de otros equipos fuera de la lista', () => {
    const out = unavailableEquipment(eq, [b(null, '10:00', '11:00'), b(99, '10:00', '11:00')], iv('10:00', '11:00'));
    expect(out.map((u) => u.name)).toEqual(['PC-03']);
  });
});

describe('overlaps / clip', () => {
  it('intervalos contiguos no se solapan', () => {
    expect(overlaps(iv('10:00', '11:00'), iv('11:00', '12:00'))).toBe(false);
    expect(overlaps(iv('10:00', '11:01'), iv('11:00', '12:00'))).toBe(true);
  });

  it('recorta a la ventana y descarta lo que queda fuera', () => {
    const out = clip([iv('08:00', '09:00'), iv('09:30', '11:00'), iv('12:00', '13:00')], h('10:00'), h('12:00'));
    expect(out).toEqual([iv('10:00', '11:00')]);
  });
});
