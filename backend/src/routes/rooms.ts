import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const idParam = z.coerce.number().int().positive();

function isValidTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const roomFields = {
  name: z.string().trim().min(2).max(100),
  location: z.string().trim().max(200).nullish(),
  capacity: z.number().int().min(1, 'La capacidad debe ser al menos 1').max(1000),
  description: z.string().trim().max(500).nullish(),
  timezone: z.string().refine(isValidTimezone, 'Zona horaria IANA inválida'),
  active: z.boolean(),
};

const createSchema = z.object({
  ...roomFields,
  timezone: roomFields.timezone.default('America/Mexico_City'),
  active: roomFields.active.default(true),
});
const updateSchema = z.object(roomFields).partial();

export const roomsRouter = Router();
roomsRouter.use(requireAuth);

const include = { operatingHours: { orderBy: { dayOfWeek: 'asc' as const } } };

// Los usuarios solo ven salas activas; el ADMIN ve todas.
roomsRouter.get('/', async (req, res, next) => {
  try {
    const where = req.auth!.role === 'ADMIN' ? {} : { active: true };
    res.json(await prisma.room.findMany({ where, include, orderBy: { name: 'asc' } }));
  } catch (e) {
    next(e);
  }
});

roomsRouter.get('/:id', async (req, res, next) => {
  try {
    const room = await prisma.room.findUnique({
      where: { id: idParam.parse(req.params.id) },
      include: { ...include, equipment: true },
    });
    if (!room || (!room.active && req.auth!.role !== 'ADMIN')) {
      throw new HttpError(404, 'Sala no encontrada');
    }
    res.json(room);
  } catch (e) {
    next(e);
  }
});

roomsRouter.post('/', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    if (await prisma.room.findUnique({ where: { name: data.name } })) {
      throw new HttpError(409, 'Ya existe una sala con ese nombre');
    }
    res.status(201).json(await prisma.room.create({ data, include }));
  } catch (e) {
    next(e);
  }
});

roomsRouter.patch('/:id', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const data = updateSchema.parse(req.body);
    if (!(await prisma.room.findUnique({ where: { id } }))) {
      throw new HttpError(404, 'Sala no encontrada');
    }
    if (data.name) {
      const dup = await prisma.room.findUnique({ where: { name: data.name } });
      if (dup && dup.id !== id) throw new HttpError(409, 'Ya existe una sala con ese nombre');
    }
    res.json(await prisma.room.update({ where: { id }, data, include }));
  } catch (e) {
    next(e);
  }
});

// Solo se borra una sala sin equipos ni reservas; en otro caso se debe desactivar (active=false).
roomsRouter.delete('/:id', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const room = await prisma.room.findUnique({
      where: { id },
      include: { _count: { select: { equipment: true, reservations: true } } },
    });
    if (!room) throw new HttpError(404, 'Sala no encontrada');
    if (room._count.equipment > 0 || room._count.reservations > 0) {
      throw new HttpError(409, 'La sala tiene equipos o reservas; desactívala en lugar de borrarla');
    }
    await prisma.room.delete({ where: { id } });
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});
