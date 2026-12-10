// Formato de fecha de la interfaz: DD/MM/AAAA (el valor interno sigue siendo ISO AAAA-MM-DD).

/** '2026-12-10' -> '10/12/2026' */
export function isoToDisplay(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** '10/12/2026' -> '2026-12-10', o null si no es una fecha real (31/02, mes 13, etc.). */
export function displayToIso(text: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  const d = Number(dd);
  const m = Number(mm);
  const y = Number(yyyy);
  const date = new Date(Date.UTC(y, m - 1, d));
  // Si el día "rebasa" el mes, Date lo corrige al siguiente: se detecta comparando de vuelta.
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (y < 1900) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/** Máscara mientras se escribe: deja solo dígitos e inserta las diagonales (DD/MM/AAAA). */
export function maskDate(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}
