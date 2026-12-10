import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import {
  cancelReservation,
  createReservation,
  getReservation,
  updateReservation,
} from '../services/reservations.js';
import { idParam } from './rooms.js';

// Se exige offset (Z o ±hh:mm) para que el instante nunca sea ambiguo.
const instant = z
  .string()
  .datetime({ offset: true, message: 'Fecha ISO 8601 con zona (ej. 2027-03-01T16:00:00Z)' })
  .transform((s) => new Date(s));

const createSchema = z.object({
  roomId: z.number().int().positive(),
  equipmentId: z.number().int().positive().nullish(),
  startAt: instant,
  endAt: instant,
  notes: z.string().trim().max(500).nullish(),
});

// Solo se puede cambiar el horario y las notas; para otra sala/equipo se cancela y se vuelve a reservar.
const updateSchema = z
  .object({ startAt: instant, endAt: instant, notes: z.string().trim().max(500).nullable() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Envía al menos un campo');

const listSchema = z.object({
  roomId: z.coerce.number().int().positive().optional(),
  // Un id de equipo, o la palabra "room" para ver solo las reservas de sala completa.
  equipmentId: z.union([z.literal('room'), z.coerce.number().int().positive()]).optional(),
  userId: z.coerce.number().int().positive().optional(),
  status: z.enum(['ACTIVE', 'CANCELLED']).optional(),
  from: instant.optional(),
  to: instant.optional(),
  // upcoming: las próximas a ocuparse primero (luego las pasadas, de la más reciente a la más antigua)
  // created_desc / created_asc: por fecha en que se hizo la reserva
  sort: z.enum(['upcoming', 'created_desc', 'created_asc']).default('upcoming'),
});

const availabilitySchema = z.object({ from: instant, to: instant });
const MAX_RANGE_MS = 31 * 24 * 3600 * 1000;

export const reservationsRouter = Router();

reservationsRouter.post('/reservations', requireAuth, async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    res.status(201).json(await createReservation({ ...data, userId: req.auth!.sub }));
  } catch (e) {
    next(e);
  }
});

// USER: solo las suyas. ADMIN: todas (y puede filtrar por usuario).
reservationsRouter.get('/reservations', requireAuth, async (req, res, next) => {
  try {
    const q = listSchema.parse(req.query);
    const isAdmin = req.auth!.role === 'ADMIN';
    const where: Prisma.ReservationWhereInput = {
      userId: isAdmin ? q.userId : req.auth!.sub,
      roomId: q.roomId,
      equipmentId: q.equipmentId === 'room' ? null : q.equipmentId,
      status: q.status,
      // Se devuelven las que intersectan el rango [from, to)
      ...(q.from ? { endAt: { gt: q.from } } : {}),
      ...(q.to ? { startAt: { lt: q.to } } : {}),
    };
    const list = await prisma.reservation.findMany({
      where,
      orderBy: q.sort === 'created_desc' ? { createdAt: 'desc' } : q.sort === 'created_asc' ? { createdAt: 'asc' } : { startAt: 'asc' },
      include: {
        room: { select: { id: true, name: true, timezone: true } },
        equipment: { select: { id: true, name: true } },
        ...(isAdmin ? { user: { select: { id: true, name: true, email: true } } } : {}),
      },
    });
    if (q.sort === 'upcoming') {
      // Las que aún no terminaron van primero (por inicio ascendente); después las pasadas, la más reciente primero.
      const now = Date.now();
      const ahead = list.filter((r) => r.endAt.getTime() > now);
      const past = list.filter((r) => r.endAt.getTime() <= now).reverse();
      res.json([...ahead, ...past]);
      return;
    }
    res.json(list);
  } catch (e) {
    next(e);
  }
});

reservationsRouter.get('/reservations/:id', requireAuth, async (req, res, next) => {
  try {
    res.json(await getReservation(idParam.parse(req.params.id), req.auth!));
  } catch (e) {
    next(e);
  }
});

reservationsRouter.patch('/reservations/:id', requireAuth, async (req, res, next) => {
  try {
    const patch = updateSchema.parse(req.body);
    res.json(await updateReservation(idParam.parse(req.params.id), req.auth!, patch));
  } catch (e) {
    next(e);
  }
});

reservationsRouter.post('/reservations/:id/cancel', requireAuth, async (req, res, next) => {
  try {
    res.json(await cancelReservation(idParam.parse(req.params.id), req.auth!));
  } catch (e) {
    next(e);
  }
});

// Horarios ocupados de una sala (sin datos personales) para pintar el calendario de disponibilidad.
reservationsRouter.get('/rooms/:id/availability', requireAuth, async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const { from, to } = availabilitySchema.parse(req.query);
    if (to <= from) throw new HttpError(400, 'El rango es inválido: to debe ser posterior a from');
    if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
      throw new HttpError(400, 'El rango máximo es de 31 días');
    }
    const room = await prisma.room.findUnique({ where: { id } });
    if (!room || (!room.active && req.auth!.role !== 'ADMIN')) {
      throw new HttpError(404, 'Sala no encontrada');
    }
    const busy = await prisma.reservation.findMany({
      where: { roomId: id, status: 'ACTIVE', startAt: { lt: to }, endAt: { gt: from } },
      orderBy: { startAt: 'asc' },
      select: { equipmentId: true, startAt: true, endAt: true },
    });
    res.json({ roomId: id, from, to, busy });
  } catch (e) {
    next(e);
  }
});
