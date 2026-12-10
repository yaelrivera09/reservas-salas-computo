import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { errorHandler } from '../src/middleware/error.js';
import { rateLimit } from '../src/middleware/rateLimit.js';
import { setMailer, type Mail } from '../src/services/mailer.js';
import { createUser, resetDb } from './helpers.js';

const app = createApp();
let sent: Mail[] = [];
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;

// createUser crea a todos con la contraseña "secreto123".
const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });
const tokenFromMail = (mail: Mail) => /\?reset=([\w-]+)/.exec(mail.text)![1];

// Un token como el que tendría una sesión abierta antes del cambio de contraseña (emitido hace 100 s).
const oldSession = (id: number) => ({
  Authorization: `Bearer ${jwt.sign({ role: 'USER', iat: Math.floor(Date.now() / 1000) - 100 }, 'test-secret', { subject: String(id), expiresIn: '8h' })}`,
});

beforeEach(async () => {
  await resetDb();
  sent = [];
  setMailer({ send: async (m) => void sent.push(m) });
  admin = await createUser('ADMIN');
  user = await createUser('USER');
});

describe('cambiar mi contraseña', () => {
  const change = (who: typeof user, body: object) => request(app).post('/api/users/me/password').set(who.auth).send(body);

  it('con la actual correcta: la nueva funciona y la vieja ya no', async () => {
    const res = await change(user, { currentPassword: 'secreto123', newPassword: 'nuevaClave456' });
    expect(res.status).toBe(200);
    expect((await login('user@example.com', 'nuevaClave456')).status).toBe(200);
    expect((await login('user@example.com', 'secreto123')).status).toBe(401);
  });

  it('devuelve un token nuevo que sigue funcionando', async () => {
    const res = await change(user, { currentPassword: 'secreto123', newPassword: 'nuevaClave456' });
    const me = await request(app).get('/api/users/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);
  });

  it('cierra las demás sesiones: un token anterior al cambio da 401', async () => {
    await change(user, { currentPassword: 'secreto123', newPassword: 'nuevaClave456' });
    const old = await request(app).get('/api/users/me').set(oldSession(user.user.id));
    expect(old.status).toBe(401);
    expect(old.body.error).toMatch(/contraseña/);
  });

  it('contraseña actual incorrecta: 403 y no cambia nada', async () => {
    const res = await change(user, { currentPassword: 'incorrecta1', newPassword: 'nuevaClave456' });
    expect(res.status).toBe(403);
    expect((await login('user@example.com', 'secreto123')).status).toBe(200);
  });

  it('la nueva debe ser distinta de la actual y cumplir la regla (400)', async () => {
    expect((await change(user, { currentPassword: 'secreto123', newPassword: 'secreto123' })).status).toBe(400);
    expect((await change(user, { currentPassword: 'secreto123', newPassword: 'corta' })).status).toBe(400);
    expect((await change(user, { currentPassword: 'secreto123', newPassword: 'x'.repeat(73) })).status).toBe(400);
    expect((await change(user, { newPassword: 'nuevaClave456' })).status).toBe(400);
  });

  it('exige sesión (401)', async () => {
    const res = await request(app).post('/api/users/me/password').send({ currentPassword: 'a', newPassword: 'nuevaClave456' });
    expect(res.status).toBe(401);
  });
});

describe('olvidé mi contraseña', () => {
  const forgot = (email: string) => request(app).post('/api/auth/forgot').send({ email });
  const reset = (token: string, password = 'nuevaClave456') => request(app).post('/api/auth/reset').send({ token, password });

  it('responde igual exista o no el correo (no revela qué cuentas hay)', async () => {
    const real = await forgot('user@example.com');
    const falso = await forgot('nadie@example.com');
    expect(real.status).toBe(200);
    expect(falso.status).toBe(200);
    expect(real.body).toEqual(falso.body);
  });

  it('envía un correo solo si la cuenta existe, con un enlace al sitio', async () => {
    await forgot('nadie@example.com');
    expect(sent).toHaveLength(0);
    await forgot('USER@example.com'); // el correo se normaliza
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('user@example.com');
    expect(sent[0].text).toMatch(/http:\/\/localhost:5173\/\?reset=/);
  });

  it('no envía correo a una cuenta eliminada', async () => {
    await prisma.user.update({ where: { id: user.user.id }, data: { deletedAt: new Date() } });
    await forgot('user@example.com');
    expect(sent).toHaveLength(0);
  });

  it('un fallo del correo no se nota desde fuera (misma respuesta 200)', async () => {
    setMailer({
      send: async () => {
        throw new Error('SMTP caído');
      },
    });
    expect((await forgot('user@example.com')).status).toBe(200);
  });

  it('máximo 3 solicitudes por hora y cuenta; las demás responden igual pero no envían', async () => {
    for (let i = 0; i < 5; i++) expect((await forgot('user@example.com')).status).toBe(200);
    expect(sent).toHaveLength(3);
  });

  it('el enlace restablece la contraseña: la nueva funciona y la vieja no', async () => {
    await forgot('user@example.com');
    const res = await reset(tokenFromMail(sent[0]));
    expect(res.status).toBe(200);
    expect((await login('user@example.com', 'nuevaClave456')).status).toBe(200);
    expect((await login('user@example.com', 'secreto123')).status).toBe(401);
  });

  it('el enlace sirve una sola vez', async () => {
    await forgot('user@example.com');
    const token = tokenFromMail(sent[0]);
    expect((await reset(token)).status).toBe(200);
    const again = await reset(token, 'otraClave789');
    expect(again.status).toBe(400);
    expect((await login('user@example.com', 'nuevaClave456')).status).toBe(200); // no se cambió otra vez
  });

  it('un enlace nuevo anula el anterior', async () => {
    await forgot('user@example.com');
    await forgot('user@example.com');
    expect((await reset(tokenFromMail(sent[0]))).status).toBe(400);
    expect((await reset(tokenFromMail(sent[1]))).status).toBe(200);
  });

  it('vencido o inexistente: 400 con el mismo mensaje', async () => {
    await forgot('user@example.com');
    const token = tokenFromMail(sent[0]);
    await prisma.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const vencido = await reset(token);
    const falso = await reset('x'.repeat(43));
    expect(vencido.status).toBe(400);
    expect(falso.status).toBe(400);
    expect(vencido.body.error).toBe(falso.body.error);
  });

  it('valida la nueva contraseña (400) y no gasta el enlace', async () => {
    await forgot('user@example.com');
    const token = tokenFromMail(sent[0]);
    expect((await reset(token, 'corta')).status).toBe(400);
    expect((await reset(token)).status).toBe(200); // el enlace sigue vigente
  });

  it('cierra las sesiones abiertas de esa cuenta', async () => {
    await forgot('user@example.com');
    await reset(tokenFromMail(sent[0]));
    const old = await request(app).get('/api/users/me').set(oldSession(user.user.id));
    expect(old.status).toBe(401);
  });

  it('en la base solo se guarda el hash del token', async () => {
    await forgot('user@example.com');
    const token = tokenFromMail(sent[0]);
    const row = await prisma.passwordReset.findFirst();
    expect(row?.tokenHash).toBeTruthy();
    expect(row?.tokenHash).not.toContain(token);
    expect(token.length).toBeGreaterThanOrEqual(40);
  });

  it('correo inválido: 400', async () => {
    expect((await forgot('no-es-correo')).status).toBe(400);
  });
});

describe('un administrador genera el enlace para otra persona', () => {
  const adminReset = (who: typeof admin, id: number) => request(app).post(`/api/users/${id}/reset-password`).set(who.auth);

  it('devuelve el enlace y la persona puede usarlo', async () => {
    const res = await adminReset(admin, user.user.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Test USER', email: 'user@example.com' });
    expect(res.body.link).toMatch(/\?reset=/);
    const token = /\?reset=([\w-]+)/.exec(res.body.link)![1];
    expect((await request(app).post('/api/auth/reset').send({ token, password: 'nuevaClave456' })).status).toBe(200);
    expect((await login('user@example.com', 'nuevaClave456')).status).toBe(200);
  });

  it('un USER no puede (403); sobre sí mismo 400; inexistente o eliminada 404', async () => {
    expect((await adminReset(user, admin.user.id)).status).toBe(403);
    expect((await adminReset(admin, admin.user.id)).status).toBe(400);
    expect((await adminReset(admin, 9999)).status).toBe(404);
    await prisma.user.update({ where: { id: user.user.id }, data: { deletedAt: new Date() } });
    expect((await adminReset(admin, user.user.id)).status).toBe(404);
  });
});

describe('limitador de intentos', () => {
  it('después del máximo responde 429 con el tiempo de espera', async () => {
    const small = express();
    small.use(rateLimit({ windowMs: 60_000, max: 2, force: true }));
    small.get('/x', (_req, res) => void res.json({ ok: true }));
    small.use(errorHandler);
    expect((await request(small).get('/x')).status).toBe(200);
    expect((await request(small).get('/x')).status).toBe(200);
    const blocked = await request(small).get('/x');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/minuto/);
  });
});
