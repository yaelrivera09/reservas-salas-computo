import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler } from './middleware/error.js';
import { rateLimit } from './middleware/rateLimit.js';
import { authRouter } from './routes/auth.js';
import { equipmentRouter } from './routes/equipment.js';
import { reservationsRouter } from './routes/reservations.js';
import { roomsRouter } from './routes/rooms.js';
import { usersRouter } from './routes/users.js';

export function createApp() {
  const app = express();
  // Cabeceras de seguridad (nosniff, HSTS, sin X-Powered-By, etc.).
  app.use(helmet());
  // Solo los orígenes de CORS_ORIGIN pueden llamar a la API desde un navegador. La autenticación va en la
  // cabecera Authorization (no en cookies), así que no se habilitan credenciales.
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Frena la fuerza bruta contra el login y el uso abusivo de la recuperación de contraseña.
  app.use('/api/auth', rateLimit({ windowMs: 15 * 60_000, max: 50 }), authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/rooms', roomsRouter);
  app.use('/api', equipmentRouter);
  app.use('/api', reservationsRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Ruta no encontrada' });
  });

  app.use(errorHandler);
  return app;
}
