import { describe, expect, it } from 'vitest';
import { displayToIso, isoToDisplay, maskDate } from './dates';

describe('isoToDisplay / displayToIso', () => {
  it('convierte entre AAAA-MM-DD y DD/MM/AAAA', () => {
    expect(isoToDisplay('2026-12-10')).toBe('10/12/2026');
    expect(displayToIso('10/12/2026')).toBe('2026-12-10');
    expect(displayToIso(isoToDisplay('2027-03-01'))).toBe('2027-03-01');
  });

  it('rechaza fechas que no existen', () => {
    expect(displayToIso('31/02/2026')).toBeNull();
    expect(displayToIso('00/12/2026')).toBeNull();
    expect(displayToIso('10/13/2026')).toBeNull();
    expect(displayToIso('32/01/2026')).toBeNull();
    expect(displayToIso('31/04/2026')).toBeNull();
  });

  it('respeta los años bisiestos', () => {
    expect(displayToIso('29/02/2028')).toBe('2028-02-29');
    expect(displayToIso('29/02/2027')).toBeNull();
  });

  it('rechaza formatos incompletos o distintos', () => {
    expect(displayToIso('1/2/2026')).toBeNull();
    expect(displayToIso('2026-12-10')).toBeNull();
    expect(displayToIso('10/12/26')).toBeNull();
    expect(displayToIso('')).toBeNull();
  });
});

describe('maskDate', () => {
  it('inserta las diagonales mientras se escribe', () => {
    expect(maskDate('1')).toBe('1');
    expect(maskDate('10')).toBe('10');
    expect(maskDate('101')).toBe('10/1');
    expect(maskDate('1012')).toBe('10/12');
    expect(maskDate('10122')).toBe('10/12/2');
    expect(maskDate('10122026')).toBe('10/12/2026');
  });

  it('ignora letras y trunca lo que sobra', () => {
    expect(maskDate('10a/1b2/2026999')).toBe('10/12/2026');
    expect(maskDate('')).toBe('');
  });

  it('acepta que se pegue una fecha ya formateada', () => {
    expect(maskDate('10/12/2026')).toBe('10/12/2026');
  });
});
