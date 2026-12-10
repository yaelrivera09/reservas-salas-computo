import type { Role } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { config } from './config.js';

export interface TokenPayload {
  sub: number;
  role: Role;
  /** Segundo (Unix) en que se emitió el token; sirve para anularlo si la contraseña cambió después. */
  iat?: number;
}

export function signToken(user: { id: number; role: Role }): string {
  return jwt.sign({ role: user.role }, config.jwtSecret, {
    subject: String(user.id),
    expiresIn: config.jwtExpiresIn,
  } as jwt.SignOptions);
}

export function verifyToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
  return { sub: Number(decoded.sub), role: decoded.role as Role, iat: decoded.iat };
}
