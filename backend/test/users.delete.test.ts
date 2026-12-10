import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createOpenRoom, createUser, resetDb, slot } from './helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;
let roomId: number;

// createUser crea a todos con la contraseña "secreto123".
const del = (who: typeof admin, password = 'secreto123') => request(app).delete('/api/users/me').set(who.auth).send({ password });
const book = (who: typeof admin, body: object) => request(app).post('/api/reservations').set(who.auth).send({ roomId, ...body });

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
  roomId = (await createOpenRoom()).id;
});

describe('borrar mi propia cuenta', () => {
  it('con la contraseña correcta: elimina la cuenta, cancela las reservas futuras y devuelve cuántas', async () => {
    await book(user, slot(3, 10, 11));
    await book(user, slot(4, 10, 11));
    const res = await del(user);
    expect(res.status).toBe(200);
    expect(res.body.cancelledReservations).toBe(2);
    expect(await prisma.reservation.count({ where: { userId: user.user.id, status: 'ACTIVE' } })).toBe(0);
  });

  it('el horario liberado queda disponible para otras personas', async () => {
    await book(user, slot(3, 10, 11));
    await del(user);
    expect((await book(admin, slot(3, 10, 11))).status).toBe(201);
  });

  it('la cuenta deja de funcionar: el token anterior da 401 y no se puede iniciar sesión', async () => {
    await del(user);
    expect((await request(app).get('/api/users/me').set(user.auth)).status).toBe(401);
    const login = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'secreto123' });
    expect(login.status).toBe(401);
  });

  it('el correo queda libre para volver a registrarse', async () => {
    await del(user);
    const res = await request(app).post('/api/auth/register').send({ name: 'Nueva', email: 'user@example.com', password: 'otraclave123' });
    expect(res.status).toBe(201);
  });

  it('se conserva el historial: las reservas pasadas siguen y el admin las ve como "Cuenta eliminada"', async () => {
    await prisma.reservation.create({
      data: {
        userId: user.user.id,
        roomId,
        startAt: new Date('2020-01-01T10:00:00Z'),
        endAt: new Date('2020-01-01T11:00:00Z'),
      },
    });
    await del(user);
    const list = await request(app).get('/api/reservations').set(admin.auth);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].user.name).toBe('Cuenta eliminada');
    expect(list.body[0].user.email).not.toBe('user@example.com');
  });

  it('contraseña incorrecta: 403 y la cuenta sigue activa', async () => {
    const res = await del(user, 'incorrecta1');
    expect(res.status).toBe(403);
    expect((await request(app).get('/api/users/me').set(user.auth)).status).toBe(200);
  });

  it('sin contraseña: 400', async () => {
    const res = await request(app).delete('/api/users/me').set(user.auth).send({});
    expect(res.status).toBe(400);
  });

  it('la única persona administradora no puede borrar su cuenta (409)', async () => {
    const res = await del(admin);
    expect(res.status).toBe(409);
    expect((await request(app).get('/api/users/me').set(admin.auth)).status).toBe(200);
  });

  it('un administrador sí puede borrar su cuenta si hay otro', async () => {
    await createUser('ADMIN', 'otro-admin@example.com');
    expect((await del(admin)).status).toBe(200);
  });

  it('sin sesión: 401', async () => {
    expect((await request(app).delete('/api/users/me').send({ password: 'x' })).status).toBe(401);
  });
});

describe('un administrador elimina la cuenta de otra persona', () => {
  it('elimina la cuenta y cancela sus reservas futuras', async () => {
    await book(user, slot(3, 10, 11));
    const res = await request(app).delete(`/api/users/${user.user.id}`).set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: user.user.id, name: 'Test USER', cancelledReservations: 1 });
    expect((await request(app).get('/api/users/me').set(user.auth)).status).toBe(401);
  });

  it('las cuentas eliminadas ya no aparecen en el listado de usuarios', async () => {
    await request(app).delete(`/api/users/${user.user.id}`).set(admin.auth);
    const list = await request(app).get('/api/users').set(admin.auth);
    expect(list.body.map((u: { email: string }) => u.email)).toEqual(['admin@example.com']);
  });

  it('un USER no puede borrar a otras personas (403)', async () => {
    const other = await createUser('USER', 'otro@example.com');
    expect((await request(app).delete(`/api/users/${other.user.id}`).set(user.auth)).status).toBe(403);
  });

  it('no puede borrarse a sí mismo por esta vía (400): debe usar «Mi cuenta»', async () => {
    expect((await request(app).delete(`/api/users/${admin.user.id}`).set(admin.auth)).status).toBe(400);
  });

  it('404 si no existe o ya estaba eliminada', async () => {
    expect((await request(app).delete('/api/users/9999').set(admin.auth)).status).toBe(404);
    await request(app).delete(`/api/users/${user.user.id}`).set(admin.auth);
    expect((await request(app).delete(`/api/users/${user.user.id}`).set(admin.auth)).status).toBe(404);
  });

  it('puede borrar a otro administrador (queda quien lo borra)', async () => {
    const otherAdmin = await createUser('ADMIN', 'otro-admin@example.com');
    expect((await request(app).delete(`/api/users/${otherAdmin.user.id}`).set(admin.auth)).status).toBe(200);
  });

  it('no se puede cambiar el rol de una cuenta eliminada (404)', async () => {
    await request(app).delete(`/api/users/${user.user.id}`).set(admin.auth);
    const res = await request(app).patch(`/api/users/${user.user.id}/role`).set(admin.auth).send({ role: 'ADMIN' });
    expect(res.status).toBe(404);
  });
});
