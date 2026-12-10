import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { signToken } from '../auth.js';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(100),
  email: z.string().trim().toLowerCase().email('Correo inválido'),
  password: z.string().min(8, 'Mínimo 8 caracteres').max(72),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export function publicUser(u: { id: number; name: string; email: string; role: string }) {
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

export const authRouter = Router();

// El registro público siempre crea usuarios con rol USER (los ADMIN los asigna otro admin o el seed).
authRouter.post('/register', async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const exists = await prisma.user.findUnique({ where: { email: data.email } });
    if (exists) throw new HttpError(409, 'El correo ya está registrado');
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: await bcrypt.hash(data.password, 10),
      },
    });
    res.status(201).json({ user: publicUser(user), token: signToken(user) });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    // Mismo mensaje para correo inexistente y contraseña errónea (no revela qué cuentas existen).
    if (!user || user.deletedAt || !(await bcrypt.compare(data.password, user.passwordHash))) {
      throw new HttpError(401, 'Credenciales inválidas');
    }
    res.json({ user: publicUser(user), token: signToken(user) });
  } catch (e) {
    next(e);
  }
});
