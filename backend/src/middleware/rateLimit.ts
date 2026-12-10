import type { RequestHandler } from 'express';
import { HttpError } from '../errors.js';

/**
 * Limitador simple en memoria: máximo `max` peticiones por IP en cada ventana de `windowMs`.
 * Con varias instancias del servidor habría que compartir el contador (p. ej. en Redis).
 * Desactivado en tests (NODE_ENV=test) salvo que se pida con `force`.
 */
export function rateLimit(opts: { windowMs: number; max: number; force?: boolean }): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req, _res, next) => {
    if (process.env.NODE_ENV === 'test' && !opts.force) return next();
    const now = Date.now();
    const key = req.ip ?? 'desconocida';
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    // Limpieza ocasional para que el mapa no crezca sin límite.
    if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    if (entry.count > opts.max) {
      const minutes = Math.ceil((entry.resetAt - now) / 60_000);
      return next(new HttpError(429, `Demasiados intentos. Vuelve a intentarlo en ${minutes} minuto${minutes === 1 ? '' : 's'}`));
    }
    next();
  };
}
