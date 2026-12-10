import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { withLock } from '../services/reservations.js';
import { assertCanDeactivate, assertHoursKeepReservations } from '../services/roomRules.js';

export const idParam = z.coerce.number().int().positive();

function isValidTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:mm (00:00-23:59)');

const hoursSchema = z
  .array(
    z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      openTime: timeSchema,
      closeTime: timeSchema,
    }),
  )
  .max(7)
  .superRefine((hours, ctx) => {
    const seen = new Set<number>();
    hours.forEach((h, i) => {
      if (seen.has(h.dayOfWeek)) {
        ctx.addIssue({ code: 'custom', path: [i, 'dayOfWeek'], message: 'Día repetido' });
      }
      seen.add(h.dayOfWeek);
      // HH:mm compara bien como texto. Se exige apertura < cierre (sin horarios que crucen medianoche).
      if (h.openTime >= h.closeTime) {
        ctx.addIssue({ code: 'custom', path: [i, 'closeTime'], message: 'El cierre debe ser posterior a la apertura' });
      }
    });
  });

// Equipos iniciales de una sala nueva. RETIRED no tiene sentido al crear.
const initialEquipmentSchema = z
  .array(
    z.object({
      name: z.string().trim().min(2).max(100),
      type: z.string().trim().min(2).max(50),
      status: z.enum(['AVAILABLE', 'MAINTENANCE']).default('AVAILABLE'),
    }),
  )
  .max(200);

const roomFields = {
  name: z.string().trim().min(2).max(100),
  location: z.string().trim().max(200).nullish(),
  capacity: z.number().int().min(1, 'La capacidad debe ser al menos 1').max(1000),
  description: z.string().trim().max(500).nullish(),
  timezone: z.string().refine(isValidTimezone, 'Zona horaria IANA inválida'),
  active: z.boolean(),
  // Duración de una reserva en esta sala: múltiplos de 15 min (el paso de los selectores de hora), hasta 12 h.
  minMinutes: z.number().int().min(15, 'Mínimo 15 minutos').max(720, 'Máximo 12 horas').multipleOf(15, 'Debe ser múltiplo de 15 minutos'),
  maxMinutes: z.number().int().min(15, 'Mínimo 15 minutos').max(720, 'Máximo 12 horas').multipleOf(15, 'Debe ser múltiplo de 15 minutos'),
};

const MIN_GT_MAX = 'La duración mínima no puede ser mayor que la máxima';

// La sala puede crearse ya con su horario semanal y sus equipos, todo en una sola operación.
const createSchema = z
  .object({
    ...roomFields,
    timezone: roomFields.timezone.default('America/Mexico_City'),
    active: roomFields.active.default(true),
    minMinutes: roomFields.minMinutes.default(15),
    maxMinutes: roomFields.maxMinutes.default(240),
    operatingHours: hoursSchema.optional(),
    equipment: initialEquipmentSchema.optional(),
  })
  .refine((v) => v.minMinutes <= v.maxMinutes, { message: MIN_GT_MAX, path: ['minMinutes'] });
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
    const { operatingHours, equipment, ...data } = createSchema.parse(req.body);
    if (await prisma.room.findUnique({ where: { name: data.name } })) {
      throw new HttpError(409, 'Ya existe una sala con ese nombre');
    }
    // Una sola escritura anidada: si algo falla no queda una sala a medias.
    const room = await prisma.room.create({
      data: {
        ...data,
        ...(operatingHours?.length ? { operatingHours: { create: operatingHours } } : {}),
        ...(equipment?.length ? { equipment: { create: equipment } } : {}),
      },
      include: { ...include, equipment: { orderBy: { id: 'asc' as const } } },
    });
    res.status(201).json(room);
  } catch (e) {
    next(e);
  }
});

roomsRouter.patch('/:id', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const data = updateSchema.parse(req.body);
    const current = await prisma.room.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'Sala no encontrada');
    // Con una actualización parcial, el mínimo y el máximo se comprueban contra los valores resultantes.
    const min = data.minMinutes ?? current.minMinutes;
    const max = data.maxMinutes ?? current.maxMinutes;
    if (min > max) throw new HttpError(400, 'Datos inválidos', [{ campo: 'minMinutes', mensaje: MIN_GT_MAX }]);
    if (data.name) {
      const dup = await prisma.room.findUnique({ where: { name: data.name } });
      if (dup && dup.id !== id) throw new HttpError(409, 'Ya existe una sala con ese nombre');
    }
    const update = () => prisma.room.update({ where: { id }, data, include });
    if (data.active === false && current.active) {
      // Desactivar: no puede haber reservas futuras. La comprobación y el cambio van bajo el mismo candado
      // que las reservas, para que ninguna se cuele entre las dos.
      res.json(
        await withLock(async () => {
          await assertCanDeactivate(current);
          return update();
        }),
      );
    } else {
      res.json(await update());
    }
  } catch (e) {
    next(e);
  }
});

// Reemplaza el horario semanal completo. Los días omitidos quedan cerrados.
roomsRouter.put('/:id/hours', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const hours = hoursSchema.parse(req.body);
    const room = await prisma.room.findUnique({ where: { id } });
    if (!room) throw new HttpError(404, 'Sala no encontrada');
    // El nuevo horario no puede dejar fuera reservas futuras. Se comprueba y se escribe bajo el candado de reservas.
    await withLock(async () => {
      await assertHoursKeepReservations(room, hours);
      await prisma.$transaction([
        prisma.operatingHour.deleteMany({ where: { roomId: id } }),
        prisma.operatingHour.createMany({ data: hours.map((h) => ({ ...h, roomId: id })) }),
      ]);
    });
    res.json(await prisma.operatingHour.findMany({ where: { roomId: id }, orderBy: { dayOfWeek: 'asc' } }));
  } catch (e) {
    next(e);
  }
});

// Una sala con reservas no se borra (se desactiva con active=false); sin reservas se borra con sus equipos.
roomsRouter.delete('/:id', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const room = await prisma.room.findUnique({
      where: { id },
      include: { _count: { select: { equipment: true, reservations: true } } },
    });
    if (!room) throw new HttpError(404, 'Sala no encontrada');
    // Cualquier reserva (también cancelada o pasada) bloquea el borrado para conservar el historial.
    if (room._count.reservations > 0) {
      const active = await prisma.reservation.count({
        where: { roomId: id, status: 'ACTIVE', endAt: { gt: new Date() } },
      });
      throw new HttpError(409, 'La sala tiene reservas y no se puede borrar', {
        reservations: room._count.reservations,
        active,
      });
    }
    // Sin reservas, sus equipos y su horario no tienen historial que proteger: se borran con la sala.
    await prisma.$transaction([
      prisma.equipment.deleteMany({ where: { roomId: id } }),
      prisma.room.delete({ where: { id } }),
    ]);
    res.json({ id, name: room.name, equipmentDeleted: room._count.equipment });
  } catch (e) {
    next(e);
  }
});
