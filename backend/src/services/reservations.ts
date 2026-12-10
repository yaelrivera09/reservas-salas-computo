import type { Prisma } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { checkOperatingHours } from './time.js';

type Tx = Prisma.TransactionClient;

// Exclusión mutua en proceso: las reservas se validan y escriben de una en una.
// SQLite ya serializa las escrituras, pero una lectura-luego-escritura concurrente podría pasar
// la validación dos veces; este candado lo evita de forma determinista. Con varias instancias
// del servidor habría que reforzarlo en BD (p. ej. EXCLUDE USING gist en PostgreSQL).
let chain: Promise<unknown> = Promise.resolve();
export function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

const MIN = 60 * 1000;

// Reglas que solo dependen de las fechas (sin consultar la BD).
export function validateTimes(start: Date, end: Date, now = new Date()) {
  const { minMinutes, maxMinutes, maxAdvanceDays } = config.reservation;
  if (end <= start) throw new HttpError(422, 'El fin debe ser posterior al inicio');
  if (start <= now) throw new HttpError(422, 'No se puede reservar en el pasado');
  const minutes = (end.getTime() - start.getTime()) / MIN;
  if (minutes < minMinutes) throw new HttpError(422, `La duración mínima es de ${minMinutes} minutos`);
  if (minutes > maxMinutes) throw new HttpError(422, `La duración máxima es de ${maxMinutes / 60} horas`);
  if (start.getTime() - now.getTime() > maxAdvanceDays * 24 * 60 * MIN) {
    throw new HttpError(422, `Solo se puede reservar con hasta ${maxAdvanceDays} días de anticipación`);
  }
}

// Valida sala, equipo y horario de operación. Devuelve la sala.
export async function validateTarget(
  tx: Tx,
  roomId: number,
  equipmentId: number | null | undefined,
  start: Date,
  end: Date,
) {
  const room = await tx.room.findUnique({ where: { id: roomId }, include: { operatingHours: true } });
  if (!room || !room.active) throw new HttpError(404, 'Sala no encontrada o inactiva');

  if (equipmentId != null) {
    const equipment = await tx.equipment.findUnique({ where: { id: equipmentId } });
    if (!equipment || equipment.roomId !== roomId) {
      throw new HttpError(404, 'El equipo no existe en esa sala');
    }
    if (equipment.status !== 'AVAILABLE') {
      throw new HttpError(422, 'El equipo no está disponible (mantenimiento o baja)');
    }
  }

  const hoursError = checkOperatingHours(start, end, room.timezone, room.operatingHours);
  if (hoursError) throw new HttpError(422, hoursError);
  return room;
}

// Dos intervalos semiabiertos [a, b) y [c, d) se solapan si a < d y b > c (por eso 10-11 y 11-12 no chocan).
// Una reserva de sala completa choca con cualquier reserva de la sala; una de equipo, con la
// sala completa o con ese mismo equipo.
export async function assertNoOverlap(
  tx: Tx,
  roomId: number,
  equipmentId: number | null | undefined,
  start: Date,
  end: Date,
  excludeId?: number,
) {
  const where: Prisma.ReservationWhereInput = {
    roomId,
    status: 'ACTIVE',
    startAt: { lt: end },
    endAt: { gt: start },
    ...(excludeId ? { id: { not: excludeId } } : {}),
    ...(equipmentId != null ? { OR: [{ equipmentId: null }, { equipmentId }] } : {}),
  };
  const conflict = await tx.reservation.findFirst({ where, orderBy: { startAt: 'asc' } });
  if (conflict) {
    throw new HttpError(409, 'El horario se solapa con otra reserva', {
      startAt: conflict.startAt,
      endAt: conflict.endAt,
      equipmentId: conflict.equipmentId,
    });
  }
}

export interface NewReservation {
  userId: number;
  roomId: number;
  equipmentId?: number | null;
  startAt: Date;
  endAt: Date;
  notes?: string | null;
}

export function createReservation(input: NewReservation) {
  validateTimes(input.startAt, input.endAt);
  const equipmentId = input.equipmentId ?? null;
  return withLock(() =>
    prisma.$transaction(async (tx) => {
      await validateTarget(tx, input.roomId, equipmentId, input.startAt, input.endAt);
      await assertNoOverlap(tx, input.roomId, equipmentId, input.startAt, input.endAt);
      return tx.reservation.create({ data: { ...input, equipmentId } });
    }),
  );
}
