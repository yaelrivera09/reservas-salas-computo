import { describe, expect, it } from 'vitest';
import { describeReservation, parseBlocking } from './blocking';

const reservation = { id: 7, startAt: '2027-03-15T15:00:00.000Z', endAt: '2027-03-15T16:00:00.000Z', equipmentName: null, userName: 'Ana' };

describe('parseBlocking', () => {
  it('reconoce el detalle del 409 de sala', () => {
    const b = parseBlocking({ count: 3, timezone: 'America/Mexico_City', reservations: [reservation], truncated: false });
    expect(b?.count).toBe(3);
    expect(b?.reservations).toHaveLength(1);
  });

  it('ignora otros detalles del servidor (errores de validación, el 409 de borrar sala)', () => {
    expect(parseBlocking(undefined)).toBeNull();
    expect(parseBlocking([{ campo: 'name', mensaje: 'Requerido' }])).toBeNull();
    expect(parseBlocking({ reservations: 4, active: 1 })).toBeNull();
    expect(parseBlocking('texto')).toBeNull();
  });

  it('descarta entradas mal formadas sin romper la alerta', () => {
    const b = parseBlocking({ count: 2, timezone: 'UTC', reservations: [reservation, { id: 'x' }, null] });
    expect(b?.reservations).toHaveLength(1);
    expect(b?.truncated).toBe(false);
  });
});

describe('describeReservation', () => {
  it('muestra fecha y horas en la zona de la sala, qué se reservó y quién', () => {
    // 15:00Z es 09:00 en México (UTC-6 en marzo, antes del cambio de horario)
    expect(describeReservation(reservation, 'UTC')).toBe('15/03/2027 · 15:00–16:00 · Sala completa · Ana');
    expect(describeReservation({ ...reservation, equipmentName: 'PC-01' }, 'Asia/Tokyo')).toBe('16/03/2027 · 00:00–01:00 · PC-01 · Ana');
  });
});
