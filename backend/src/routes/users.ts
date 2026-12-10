import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { signToken } from '../auth.js';
import { createResetToken, resetLink } from '../services/passwordReset.js';
import { passwordSchema, publicUser } from './auth.js';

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
    const users = await prisma.user.findMany({ where: { deletedAt: null }, orderBy: { id: 'asc' } });
    res.json(users.map(publicUser));
  } catch (e) {
    next(e);
  }
});

// Elimina una cuenta de forma lógica: se cancelan sus reservas activas futuras (el horario queda libre)
// y la cuenta se anonimiza. Se conservan las reservas pasadas y canceladas para no romper el historial
// de las salas. El correo queda libre para volver a registrarse.
async function deleteAccount(id: number): Promise<number> {
  const randomHash = await bcrypt.hash(randomBytes(16).toString('hex'), 4);
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const cancelled = await tx.reservation.updateMany({
      where: { userId: id, status: 'ACTIVE', endAt: { gt: now } },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    await tx.user.update({
      where: { id },
      data: {
        name: 'Cuenta eliminada',
        email: `eliminada-${id}-${now.getTime()}@eliminada.invalid`,
        passwordHash: randomHash,
        role: 'USER',
        deletedAt: now,
      },
    });
    return cancelled.count;
  });
}

// Nunca se deja el sistema sin administradores.
async function assertNotLastAdmin(target: { id: number; role: string }) {
  if (target.role !== 'ADMIN') return;
  const admins = await prisma.user.count({ where: { role: 'ADMIN', deletedAt: null } });
  if (admins <= 1) {
    throw new HttpError(409, 'Es la única cuenta de administrador: nombra a otra persona administradora antes de eliminarla');
  }
}

// Cambiar mi contraseña (conociendo la actual). Cierra las demás sesiones y devuelve un token nuevo
// para que la sesión actual siga funcionando.
usersRouter.post('/me/password', async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = z
      .object({ currentPassword: z.string().min(1, 'Escribe tu contraseña actual'), newPassword: passwordSchema })
      .parse(req.body);
    const me = await prisma.user.findUnique({ where: { id: req.auth!.sub } });
    if (!me) throw new HttpError(401, 'Usuario no encontrado');
    // 403 (y no 401): un 401 haría que la interfaz cierre la sesión por una contraseña mal escrita.
    if (!(await bcrypt.compare(currentPassword, me.passwordHash))) throw new HttpError(403, 'La contraseña actual no es correcta');
    if (currentPassword === newPassword) throw new HttpError(400, 'La nueva contraseña debe ser distinta de la actual');
    const user = await prisma.user.update({
      where: { id: me.id },
      data: { passwordHash: await bcrypt.hash(newPassword, 10), passwordChangedAt: new Date() },
    });
    res.json({ token: signToken(user) });
  } catch (e) {
    next(e);
  }
});

// Un administrador genera un enlace de restablecimiento para otra persona (por si no tiene acceso a su correo).
// El enlace se muestra solo al administrador, que se lo entrega; vence en 30 minutos y sirve una vez.
usersRouter.post('/:id/reset-password', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    if (id === req.auth!.sub) throw new HttpError(400, 'Para cambiar tu propia contraseña usa «Mi cuenta»');
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.deletedAt) throw new HttpError(404, 'Usuario no encontrado');
    const { token, expiresAt } = await createResetToken(id);
    res.json({ name: target.name, email: target.email, link: resetLink(token), expiresAt });
  } catch (e) {
    next(e);
  }
});

// Borrar mi propia cuenta (cualquier rol). Pide la contraseña como confirmación.
usersRouter.delete('/me', async (req, res, next) => {
  try {
    const { password } = z.object({ password: z.string().min(1, 'Escribe tu contraseña para confirmar') }).parse(req.body);
    const me = await prisma.user.findUnique({ where: { id: req.auth!.sub } });
    if (!me) throw new HttpError(401, 'Usuario no encontrado');
    // 403 (y no 401): un 401 haría que la interfaz cierre la sesión por una contraseña mal escrita.
    if (!(await bcrypt.compare(password, me.passwordHash))) throw new HttpError(403, 'La contraseña no es correcta');
    await assertNotLastAdmin(me);
    res.json({ cancelledReservations: await deleteAccount(me.id) });
  } catch (e) {
    next(e);
  }
});

// Un administrador elimina la cuenta de otra persona.
usersRouter.delete('/:id', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    if (id === req.auth!.sub) throw new HttpError(400, 'Para borrar tu propia cuenta usa «Mi cuenta»');
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.deletedAt) throw new HttpError(404, 'Usuario no encontrado');
    await assertNotLastAdmin(target);
    res.json({ id, name: target.name, cancelledReservations: await deleteAccount(id) });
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
    if (!exists || exists.deletedAt) throw new HttpError(404, 'Usuario no encontrado');
    const user = await prisma.user.update({ where: { id }, data: { role } });
    res.json(publicUser(user));
  } catch (e) {
    next(e);
  }
});
