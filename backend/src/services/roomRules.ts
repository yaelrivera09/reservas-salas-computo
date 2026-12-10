import type { Room } from '@prisma/client';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { checkOperatingHours, type Hours } from './time.js';

/** Cuántas reservas se listan en el 409 (el conteo siempre es el total). */
const LIST_LIMIT = 50;

export interface BlockingReservation {
  id: number;
  startAt: Date;
  endAt: Date;
  equipmentId: number | null;
  equipmentName: string | null;
  userName: string;
  /** Solo al cambiar el horario: por qué la reserva quedaría fuera. */
  reason?: string;
}

// Reservas ACTIVE que todavía no terminan (incluye la que está en curso): las mismas que bloquean
// poner un equipo en mantenimiento. Las canceladas y las pasadas no cuentan.
async function futureActive(roomId: number) {
  const rows = await prisma.reservation.findMany({
    where: { roomId, status: 'ACTIVE', endAt: { gt: new Date() } },
    orderBy: { startAt: 'asc' },
    include: { user: { select: { name: true } }, equipment: { select: { name: true } } },
  });
  return rows.map(
    (r): BlockingReservation => ({
      id: r.id,
      startAt: r.startAt,
      endAt: r.endAt,
      equipmentId: r.equipmentId,
      equipmentName: r.equipment?.name ?? null,
      userName: r.user.name,
    }),
  );
}

function conflict(message: string, room: Pick<Room, 'timezone'>, rows: BlockingReservation[]) {
  return new HttpError(409, message, {
    count: rows.length,
    // La interfaz muestra las horas en la zona de la sala, que es la que se usa para validar el horario.
    timezone: room.timezone,
    reservations: rows.slice(0, LIST_LIMIT),
    truncated: rows.length > LIST_LIMIT,
  });
}

/** Una sala no se desactiva mientras tenga reservas activas futuras. */
export async function assertCanDeactivate(room: Pick<Room, 'id' | 'timezone'>) {
  const rows = await futureActive(room.id);
  if (rows.length > 0) {
    throw conflict(`La sala tiene ${rows.length} reserva(s) activa(s) futuras; cancélalas antes de desactivarla`, room, rows);
  }
}

/**
 * Al reemplazar el horario, solo cuentan las reservas futuras que quedarían FUERA del nuevo horario
 * (con la misma regla que al reservar: mismo día local, dentro de apertura y cierre, día abierto).
 */
export async function assertHoursKeepReservations(room: Pick<Room, 'id' | 'timezone'>, hours: Hours[]) {
  const outside: BlockingReservation[] = [];
  for (const r of await futureActive(room.id)) {
    const reason = checkOperatingHours(r.startAt, r.endAt, room.timezone, hours);
    if (reason) outside.push({ ...r, reason });
  }
  if (outside.length > 0) {
    throw conflict(
      `El nuevo horario deja fuera ${outside.length} reserva(s) activa(s) futuras; cancélalas o ajusta el horario`,
      room,
      outside,
    );
  }
}
