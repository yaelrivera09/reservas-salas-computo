import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { idParam } from './rooms.js';

// "" se trata como "sin número de serie" para no chocar con la restricción de unicidad.
const serial = z
  .string()
  .trim()
  .max(100)
  .nullish()
  .transform((v) => (v ? v : null));

const fields = {
  name: z.string().trim().min(2).max(100),
  type: z.string().trim().min(2).max(50),
  serialNumber: serial,
  status: z.enum(['AVAILABLE', 'MAINTENANCE', 'RETIRED']),
};
const createSchema = z.object({ ...fields, status: fields.status.default('AVAILABLE') });
const updateSchema = z.object(fields).partial();

export const equipmentRouter = Router();

async function loadRoom(id: number) {
  const room = await prisma.room.findUnique({ where: { id } });
  if (!room) throw new HttpError(404, 'Sala no encontrada');
  return room;
}

async function ensureSerialFree(serialNumber: string | null | undefined, exceptId?: number) {
  if (!serialNumber) return;
  const dup = await prisma.equipment.findUnique({ where: { serialNumber } });
  if (dup && dup.id !== exceptId) throw new HttpError(409, 'Ya existe un equipo con ese número de serie');
}

// Los usuarios no ven equipos dados de baja (RETIRED); el ADMIN ve todos.
equipmentRouter.get('/rooms/:roomId/equipment', requireAuth, async (req, res, next) => {
  try {
    const room = await loadRoom(idParam.parse(req.params.roomId));
    const isAdmin = req.auth!.role === 'ADMIN';
    if (!room.active && !isAdmin) throw new HttpError(404, 'Sala no encontrada');
    const where: Prisma.EquipmentWhereInput = {
      roomId: room.id,
      ...(isAdmin ? {} : { status: { not: 'RETIRED' } }),
    };
    res.json(await prisma.equipment.findMany({ where, orderBy: { name: 'asc' } }));
  } catch (e) {
    next(e);
  }
});

equipmentRouter.post('/rooms/:roomId/equipment', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const room = await loadRoom(idParam.parse(req.params.roomId));
    const data = createSchema.parse(req.body);
    await ensureSerialFree(data.serialNumber);
    res.status(201).json(await prisma.equipment.create({ data: { ...data, roomId: room.id } }));
  } catch (e) {
    next(e);
  }
});

equipmentRouter.get('/equipment/:id', requireAuth, async (req, res, next) => {
  try {
    const item = await prisma.equipment.findUnique({ where: { id: idParam.parse(req.params.id) } });
    if (!item || (item.status === 'RETIRED' && req.auth!.role !== 'ADMIN')) {
      throw new HttpError(404, 'Equipo no encontrado');
    }
    res.json(item);
  } catch (e) {
    next(e);
  }
});

// Un equipo no puede pasar a mantenimiento o baja mientras tenga reservas futuras activas.
async function assertNoFutureReservations(equipmentId: number) {
  const count = await prisma.reservation.count({
    where: { equipmentId, status: 'ACTIVE', endAt: { gt: new Date() } },
  });
  if (count > 0) {
    throw new HttpError(409, `El equipo tiene ${count} reserva(s) activa(s) futuras; cancélalas primero`);
  }
}

equipmentRouter.patch('/equipment/:id', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const data = updateSchema.parse(req.body);
    const current = await prisma.equipment.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'Equipo no encontrado');
    await ensureSerialFree(data.serialNumber, id);
    if (data.status && data.status !== 'AVAILABLE' && data.status !== current.status) {
      await assertNoFutureReservations(id);
    }
    res.json(await prisma.equipment.update({ where: { id }, data }));
  } catch (e) {
    next(e);
  }
});

// Con reservas (aunque sean pasadas o canceladas) no se borra: se da de baja (status RETIRED).
equipmentRouter.delete('/equipment/:id', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const item = await prisma.equipment.findUnique({
      where: { id },
      include: { _count: { select: { reservations: true } } },
    });
    if (!item) throw new HttpError(404, 'Equipo no encontrado');
    if (item._count.reservations > 0) {
      throw new HttpError(409, 'El equipo tiene reservas; dalo de baja (status RETIRED) en lugar de borrarlo');
    }
    await prisma.equipment.delete({ where: { id } });
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});
