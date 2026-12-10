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

/** 90 -> "1 h 30 min", 45 -> "45 min", 120 -> "2 h" */
export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

// Reglas que solo dependen de las fechas (sin consultar la BD). La duración mínima y máxima las define
// cada sala, así que se comprueban en validateTarget, que ya tiene la sala cargada.
export function validateTimes(start: Date, end: Date, now = new Date()) {
  const { maxAdvanceDays } = config.reservation;
  if (end <= start) throw new HttpError(422, 'El fin debe ser posterior al inicio');
  if (start <= now) throw new HttpError(422, 'No se puede reservar en el pasado');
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

  // Duración permitida en esta sala. Cambiar los límites no afecta a las reservas ya hechas, solo a las nuevas y a las ediciones.
  const minutes = (end.getTime() - start.getTime()) / MIN;
  if (minutes < room.minMinutes) {
    throw new HttpError(422, `La duración mínima en esta sala es de ${formatMinutes(room.minMinutes)}`);
  }
  if (minutes > room.maxMinutes) {
    throw new HttpError(422, `La duración máxima en esta sala es de ${formatMinutes(room.maxMinutes)}`);
  }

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
// La regla es asimétrica a propósito:
//  - una reserva de sala completa choca SOLO con otra de sala completa. Los equipos que otra persona
//    tenga apartados en ese horario simplemente no estarán disponibles para quien reserva la sala
//    (la interfaz se lo avisa);
//  - una reserva de equipo choca con la sala completa o con ese mismo equipo: mientras la sala
//    está reservada no se puede apartar ninguno de sus equipos.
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
    ...(equipmentId != null ? { OR: [{ equipmentId: null }, { equipmentId }] } : { equipmentId: null }),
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

interface Actor {
  sub: number;
  role: 'ADMIN' | 'USER';
}

// Un usuario solo accede a sus reservas; el ADMIN a todas. Para el resto responde 404 (no revela existencia).
async function loadOwned(tx: Tx, id: number, actor: Actor) {
  const r = await tx.reservation.findUnique({ where: { id } });
  if (!r || (actor.role !== 'ADMIN' && r.userId !== actor.sub)) {
    throw new HttpError(404, 'Reserva no encontrada');
  }
  return r;
}

export function updateReservation(
  id: number,
  actor: Actor,
  patch: { startAt?: Date; endAt?: Date; notes?: string | null },
) {
  return withLock(() =>
    prisma.$transaction(async (tx) => {
      const r = await loadOwned(tx, id, actor);
      if (r.status !== 'ACTIVE') throw new HttpError(409, 'La reserva está cancelada');
      if (r.startAt <= new Date()) {
        throw new HttpError(409, 'La reserva ya comenzó o finalizó y no se puede modificar');
      }
      const startAt = patch.startAt ?? r.startAt;
      const endAt = patch.endAt ?? r.endAt;
      if (patch.startAt || patch.endAt) {
        validateTimes(startAt, endAt);
        await validateTarget(tx, r.roomId, r.equipmentId, startAt, endAt);
        await assertNoOverlap(tx, r.roomId, r.equipmentId, startAt, endAt, r.id);
      }
      return tx.reservation.update({
        where: { id },
        data: { startAt, endAt, ...(patch.notes !== undefined ? { notes: patch.notes } : {}) },
      });
    }),
  );
}

// Cancelación lógica: se conserva el historial y el horario queda libre.
export function cancelReservation(id: number, actor: Actor) {
  return withLock(() =>
    prisma.$transaction(async (tx) => {
      const r = await loadOwned(tx, id, actor);
      if (r.status === 'CANCELLED') throw new HttpError(409, 'La reserva ya está cancelada');
      if (r.endAt <= new Date()) throw new HttpError(409, 'La reserva ya finalizó');
      return tx.reservation.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
    }),
  );
}

export async function getReservation(id: number, actor: Actor) {
  return loadOwned(prisma, id, actor);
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
