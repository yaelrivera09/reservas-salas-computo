import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCorsOrigins, resolveJwtSecret } from './security.js';

// Carga backend/.env ANTES de leer la configuración. Prisma también lo carga, pero lo hace al iniciar db.ts,
// que se evalúa después de este archivo: sin esto, JWT_SECRET, PORT, APP_URL y SMTP_* del .env se ignoraban.
// No sobrescribe variables ya definidas (en producción mandan las del entorno) y se omite en los tests.
const envFile = fileURLToPath(new URL('../.env', import.meta.url)); // funciona desde src/ (tsx) y dist/ (node)
if (!process.env.VITEST && process.env.NODE_ENV !== 'test' && existsSync(envFile)) process.loadEnvFile(envFile);

export const config = {
  port: Number(process.env.PORT ?? 3000),
  // En producción el servidor no arranca sin un JWT_SECRET real (lanza al cargar este archivo).
  jwtSecret: resolveJwtSecret(process.env),
  // Orígenes del navegador autorizados por CORS (lista separada por comas). Por defecto, la interfaz de desarrollo.
  corsOrigins: parseCorsOrigins(process.env.CORS_ORIGIN ?? 'http://localhost:5173'),
  jwtExpiresIn: '8h',
  reservation: {
    // La duración mínima y máxima ya no son globales: las define cada sala (Room.minMinutes / maxMinutes).
    maxAdvanceDays: 90,
  },
  // Dirección pública de la interfaz: se usa para armar el enlace de restablecimiento de contraseña.
  appUrl: (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  passwordReset: {
    ttlMinutes: 30,
    // Máximo de solicitudes de recuperación por cuenta en una hora (frena el uso del correo para acosar a alguien).
    maxPerHour: 3,
  },
  // Correo saliente. Sin SMTP_HOST el correo se imprime en la consola de la API (modo desarrollo).
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM ?? 'Reservas de salas <no-reply@salas.local>',
  },
};
