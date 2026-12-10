import { describe, expect, it } from 'vitest';
import { localDate, localTime, weekdayOf, zonedToUtc } from './time';

describe('zonedToUtc', () => {
  const cases: [string, string, string, string][] = [
    ['2027-03-01', '10:00', 'America/Mexico_City', '2027-03-01T16:00:00.000Z'],
    ['2027-01-15', '10:00', 'America/New_York', '2027-01-15T15:00:00.000Z'],
    ['2027-07-15', '10:00', 'America/New_York', '2027-07-15T14:00:00.000Z'],
    ['2027-03-14', '03:00', 'America/New_York', '2027-03-14T07:00:00.000Z'],
    ['2027-11-07', '00:30', 'America/New_York', '2027-11-07T04:30:00.000Z'],
    ['2027-03-01', '10:00', 'Asia/Kolkata', '2027-03-01T04:30:00.000Z'],
  ];
  for (const [date, time, tz, want] of cases) {
    it(`${date} ${time} en ${tz}`, () => {
      expect(zonedToUtc(date, time, tz).toISOString()).toBe(want);
    });
  }

  it('ida y vuelta con la zona de la sala', () => {
    const iso = zonedToUtc('2027-07-15', '10:00', 'America/New_York').toISOString();
    expect(localDate(iso, 'America/New_York')).toBe('2027-07-15');
    expect(localTime(iso, 'America/New_York')).toBe('10:00');
  });
});

describe('weekdayOf', () => {
  it('no depende de la zona del navegador', () => {
    expect(weekdayOf('2026-12-11')).toBe(5); // viernes
    expect(weekdayOf('2026-12-13')).toBe(0); // domingo
  });
});
