import { describe, expect, it } from 'vitest';
import { checkOperatingHours, localParts } from '../src/services/time.js';

const MX = 'America/Mexico_City'; // UTC-6 todo el año (sin horario de verano desde 2022)
const NY = 'America/New_York'; // UTC-5 en invierno, UTC-4 en verano
const todos = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openTime: '08:00', closeTime: '20:00' }));
const d = (s: string) => new Date(s);

describe('localParts', () => {
  it('convierte UTC a hora local y cambia de día cuando corresponde', () => {
    expect(localParts(d('2027-03-01T16:00:00Z'), MX)).toEqual({ date: '2027-03-01', time: '10:00:00', dayOfWeek: 1 });
    // 03:00Z del martes es lunes 21:00 en México
    expect(localParts(d('2027-03-02T03:00:00Z'), MX)).toMatchObject({ date: '2027-03-01', time: '21:00:00', dayOfWeek: 1 });
  });

  it('respeta el horario de verano de la zona', () => {
    expect(localParts(d('2027-01-15T15:00:00Z'), NY).time).toBe('10:00:00'); // UTC-5
    expect(localParts(d('2027-07-15T14:00:00Z'), NY).time).toBe('10:00:00'); // UTC-4
  });

  it('la medianoche local es 00:00:00 y no 24:00:00', () => {
    expect(localParts(d('2027-03-01T06:00:00Z'), MX).time).toBe('00:00:00');
  });
});

describe('checkOperatingHours', () => {
  it('acepta una reserva dentro del horario, incluido terminar justo al cierre', () => {
    expect(checkOperatingHours(d('2027-03-01T16:00:00Z'), d('2027-03-01T17:00:00Z'), MX, todos)).toBeNull();
    // 19:00-20:00 local
    expect(checkOperatingHours(d('2027-03-02T01:00:00Z'), d('2027-03-02T02:00:00Z'), MX, todos)).toBeNull();
  });

  it('rechaza empezar antes de abrir o terminar después de cerrar (incluso por segundos)', () => {
    expect(checkOperatingHours(d('2027-03-01T13:59:00Z'), d('2027-03-01T15:00:00Z'), MX, todos)).toMatch(/Fuera/);
    expect(checkOperatingHours(d('2027-03-02T01:00:00Z'), d('2027-03-02T02:00:30Z'), MX, todos)).toMatch(/Fuera/);
  });

  it('rechaza días cerrados y reservas que cruzan la medianoche', () => {
    const sinLunes = todos.filter((h) => h.dayOfWeek !== 1);
    expect(checkOperatingHours(d('2027-03-01T16:00:00Z'), d('2027-03-01T17:00:00Z'), MX, sinLunes)).toMatch(/cerrada/);
    expect(checkOperatingHours(d('2027-03-02T05:00:00Z'), d('2027-03-02T07:00:00Z'), MX, todos)).toMatch(/medianoche/);
  });

  it('evalúa el horario en la zona de la sala, no en UTC', () => {
    const start = d('2027-03-01T12:00:00Z'); // 06:00 en México, 07:00 en Nueva York
    const end = d('2027-03-01T13:00:00Z');
    expect(checkOperatingHours(start, end, MX, todos)).toMatch(/Fuera/);
    expect(checkOperatingHours(start, end, NY, todos)).toMatch(/Fuera/);
    expect(checkOperatingHours(d('2027-03-01T13:00:00Z'), d('2027-03-01T14:00:00Z'), NY, todos)).toBeNull(); // 08:00 NY
  });
});
