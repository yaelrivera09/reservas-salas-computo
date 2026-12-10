const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface LocalParts {
  /** Fecha local YYYY-MM-DD */
  date: string;
  /** Hora local HH:mm:ss */
  time: string;
  /** 0 = domingo ... 6 = sábado */
  dayOfWeek: number;
}

// Convierte un instante (UTC) a fecha/hora/día de la semana en la zona IANA indicada.
// Intl resuelve los cambios de horario de verano, por lo que no se calcula ningún offset a mano.
export function localParts(instant: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
    dayOfWeek: WEEKDAYS.indexOf(get('weekday')),
  };
}

export interface Hours {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
}

// Devuelve un mensaje de error si [start, end) no cabe en el horario de operación de la sala,
// o null si es válido. La reserva debe empezar y terminar el mismo día local.
export function checkOperatingHours(
  start: Date,
  end: Date,
  timeZone: string,
  hours: Hours[],
): string | null {
  const s = localParts(start, timeZone);
  const e = localParts(end, timeZone);
  if (s.date !== e.date) {
    return 'La reserva no puede cruzar la medianoche (hora local de la sala)';
  }
  const day = hours.find((h) => h.dayOfWeek === s.dayOfWeek);
  if (!day) return 'La sala está cerrada ese día';
  // Comparar "HH:mm:ss" como texto es correcto y evita que 20:00:30 pase por "20:00".
  if (s.time < `${day.openTime}:00` || e.time > `${day.closeTime}:00`) {
    return `Fuera del horario de operación (${day.openTime}–${day.closeTime})`;
  }
  return null;
}
