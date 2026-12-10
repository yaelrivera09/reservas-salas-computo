import type { Role } from '@prisma/client';
import type { RequestHandler } from 'express';
import { verifyToken, type TokenPayload } from '../auth.js';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: TokenPayload;
  }
}

// El rol se toma de la BD y no del token: un cambio de rol o una baja aplican de inmediato.
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(new HttpError(401, 'Token requerido'));
  }
  let sub: number;
  let iat = 0;
  try {
    const payload = verifyToken(header.slice(7));
    sub = payload.sub;
    iat = payload.iat ?? 0;
  } catch {
    return next(new HttpError(401, 'Token inválido o expirado'));
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: sub } });
    // Cambiar o restablecer la contraseña cierra las sesiones anteriores (se compara en segundos, como el iat).
    if (user?.passwordChangedAt && iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
      return next(new HttpError(401, 'Tu sesión terminó porque se cambió la contraseña. Inicia sesión de nuevo'));
    }
    // Una cuenta eliminada deja de funcionar al instante, aunque su token siga vigente.
    if (!user || user.deletedAt) return next(new HttpError(401, 'Usuario no encontrado'));
    req.auth = { sub: user.id, role: user.role };
    next();
  } catch (e) {
    next(e);
  }
};

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return next(new HttpError(403, 'No tienes permiso para esta acción'));
    }
    next();
  };
