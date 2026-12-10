import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function resetLink(token: string) {
  return `${config.appUrl}/?reset=${token}`;
}

/**
 * Crea un token de un solo uso (256 bits aleatorios: no se puede adivinar) y guarda solo su hash.
 * Cualquier enlace anterior sin usar de esa cuenta deja de servir: se marca como usado (no se borra, para
 * que siga contando en el límite de solicitudes por hora).
 */
export async function createResetToken(userId: number) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.passwordReset.ttlMinutes * 60_000);
  await prisma.$transaction([
    prisma.passwordReset.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } }),
    prisma.passwordReset.create({ data: { userId, tokenHash: hashToken(token), expiresAt } }),
  ]);
  return { token, expiresAt };
}

/** ¿Ya se pidieron demasiados enlaces para esta cuenta en la última hora? */
export async function tooManyRequests(userId: number) {
  const since = new Date(Date.now() - 3600_000);
  const count = await prisma.passwordReset.count({ where: { userId, createdAt: { gte: since } } });
  return count >= config.passwordReset.maxPerHour;
}

/** Cambia la contraseña con un token válido. Devuelve el id de la cuenta. */
export async function consumeResetToken(token: string, newPassword: string): Promise<number> {
  const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!reset || reset.usedAt || reset.expiresAt <= new Date() || reset.user.deletedAt) {
    // Mismo mensaje para inexistente, usado, vencido o de cuenta eliminada: no revela cuál fue.
    throw new HttpError(400, 'El enlace no es válido o ya venció. Pide uno nuevo.');
  }
  const passwordHash = await bcrypt.hash(newPassword, 10);
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: reset.userId }, data: { passwordHash, passwordChangedAt: now } }),
    prisma.passwordReset.update({ where: { id: reset.id }, data: { usedAt: now } }),
    // Cualquier otro enlace pendiente de la cuenta deja de servir.
    prisma.passwordReset.updateMany({ where: { userId: reset.userId, usedAt: null, id: { not: reset.id } }, data: { usedAt: now } }),
  ]);
  return reset.userId;
}
