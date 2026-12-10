import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { signToken } from '../auth.js';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { mailer } from '../services/mailer.js';
import { consumeResetToken, createResetToken, resetLink, tooManyRequests } from '../services/passwordReset.js';

// Una sola regla de contraseña para registro, cambio y restablecimiento. 72 es el límite de bcrypt (más bytes se ignoran).
export const passwordSchema = z.string().min(8, 'Mínimo 8 caracteres').max(72, 'Máximo 72 caracteres');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(100),
  email: z.string().trim().toLowerCase().email('Correo inválido'),
  password: passwordSchema,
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

// ───── Recuperar la contraseña olvidada ─────
// 1) POST /forgot {email}: si la cuenta existe, se envía un enlace de un solo uso (vence en 30 min).
//    La respuesta es SIEMPRE la misma exista o no la cuenta, para no revelar qué correos están registrados.
// 2) POST /reset {token, password}: con el enlace se define la nueva contraseña.
const FORGOT_MESSAGE = 'Si el correo está registrado, enviamos las instrucciones para restablecer la contraseña. Revisa tu bandeja de entrada.';

authRouter.post('/forgot', async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().toLowerCase().email('Correo inválido') }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    if (user && !user.deletedAt && !(await tooManyRequests(user.id))) {
      const { token } = await createResetToken(user.id);
      try {
        await mailer.send({
          to: user.email,
          subject: 'Restablece tu contraseña',
          text:
            `Hola ${user.name},\n\n` +
            `Recibimos una solicitud para restablecer la contraseña de tu cuenta. Abre este enlace para elegir una nueva ` +
            `(vence en ${config.passwordReset.ttlMinutes} minutos y solo sirve una vez):\n\n${resetLink(token)}\n\n` +
            `Si no fuiste tú, ignora este mensaje: tu contraseña no cambiará.`,
        });
      } catch (err) {
        // Un fallo del correo no debe delatar si la cuenta existe: se registra en el servidor y se responde igual.
        console.error('No se pudo enviar el correo de recuperación:', err);
      }
    }
    res.json({ message: FORGOT_MESSAGE });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/reset', async (req, res, next) => {
  try {
    const { token, password } = z.object({ token: z.string().min(20).max(200), password: passwordSchema }).parse(req.body);
    await consumeResetToken(token, password);
    res.json({ message: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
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
