import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createReservation } from '../services/reservations.js';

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

export const reservationsRouter = Router();

reservationsRouter.post('/reservations', requireAuth, async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    const reservation = await createReservation({ ...data, userId: req.auth!.sub });
    res.status(201).json(reservation);
  } catch (e) {
    next(e);
  }
});
