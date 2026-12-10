import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { publicUser } from './auth.js';

export const usersRouter = Router();

usersRouter.use(requireAuth);

usersRouter.get('/me', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.auth!.sub } });
    if (!user) throw new HttpError(401, 'Usuario no encontrado');
    res.json(publicUser(user));
  } catch (e) {
    next(e);
  }
});

usersRouter.get('/', requireRole('ADMIN'), async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({ orderBy: { id: 'asc' } });
    res.json(users.map(publicUser));
  } catch (e) {
    next(e);
  }
});

const roleSchema = z.object({ role: z.enum(['ADMIN', 'USER']) });

usersRouter.patch('/:id/role', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const { role } = roleSchema.parse(req.body);
    if (id === req.auth!.sub && role !== 'ADMIN') {
      throw new HttpError(400, 'No puedes quitarte tu propio rol de administrador');
    }
    const exists = await prisma.user.findUnique({ where: { id } });
    if (!exists) throw new HttpError(404, 'Usuario no encontrado');
    const user = await prisma.user.update({ where: { id }, data: { role } });
    res.json(publicUser(user));
  } catch (e) {
    next(e);
  }
});
