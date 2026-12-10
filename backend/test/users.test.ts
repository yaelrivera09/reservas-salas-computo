import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createUser, resetDb } from './helpers.js';

const app = createApp();

beforeEach(resetDb);

describe('autenticación en rutas protegidas', () => {
  it('401 sin token y con token inválido', async () => {
    expect((await request(app).get('/api/users/me')).status).toBe(401);
    const res = await request(app).get('/api/users/me').set('Authorization', 'Bearer basura');
    expect(res.status).toBe(401);
  });

  it('401 si el usuario del token ya no existe', async () => {
    const { user, auth } = await createUser('USER');
    await prisma.user.delete({ where: { id: user.id } });
    expect((await request(app).get('/api/users/me').set(auth)).status).toBe(401);
  });

  it('GET /me devuelve el usuario autenticado', async () => {
    const { auth } = await createUser('USER');
    const res = await request(app).get('/api/users/me').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: 'user@example.com', role: 'USER' });
  });
});

describe('administración de usuarios', () => {
  it('un USER no puede listar usuarios (403)', async () => {
    const { auth } = await createUser('USER');
    expect((await request(app).get('/api/users').set(auth)).status).toBe(403);
  });

  it('un ADMIN lista usuarios sin exponer el hash', async () => {
    const { auth } = await createUser('ADMIN');
    await createUser('USER');
    const res = await request(app).get('/api/users').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].passwordHash).toBeUndefined();
  });

  it('un ADMIN cambia el rol de otro usuario y aplica de inmediato', async () => {
    const admin = await createUser('ADMIN');
    const target = await createUser('USER');
    const res = await request(app)
      .patch(`/api/users/${target.user.id}/role`)
      .set(admin.auth)
      .send({ role: 'ADMIN' });
    expect(res.status).toBe(200);
    // El token viejo del usuario ya tiene permisos de admin: el rol viene de la BD.
    expect((await request(app).get('/api/users').set(target.auth)).status).toBe(200);
  });

  it('un USER no puede cambiar roles (403)', async () => {
    const user = await createUser('USER');
    const res = await request(app)
      .patch(`/api/users/${user.user.id}/role`)
      .set(user.auth)
      .send({ role: 'ADMIN' });
    expect(res.status).toBe(403);
  });

  it('un ADMIN no puede quitarse su propio rol (400)', async () => {
    const admin = await createUser('ADMIN');
    const res = await request(app)
      .patch(`/api/users/${admin.user.id}/role`)
      .set(admin.auth)
      .send({ role: 'USER' });
    expect(res.status).toBe(400);
  });

  it('404 si el usuario no existe y 400 con rol inválido', async () => {
    const admin = await createUser('ADMIN');
    expect(
      (await request(app).patch('/api/users/9999/role').set(admin.auth).send({ role: 'USER' }))
        .status,
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/users/${admin.user.id}/role`).set(admin.auth).send({ role: 'ROOT' }))
        .status,
    ).toBe(400);
  });
});
