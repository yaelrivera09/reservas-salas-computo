import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createUser, resetDb } from './helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;
let roomId: number;

const lunes = { dayOfWeek: 1, openTime: '08:00', closeTime: '20:00' };

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
  roomId = (await prisma.room.create({ data: { name: 'Lab', capacity: 10 } })).id;
});

const put = (body: unknown, who = admin) =>
  request(app).put(`/api/rooms/${roomId}/hours`).set(who.auth).send(body as object);

describe('PUT /api/rooms/:id/hours', () => {
  it('define el horario semanal y aparece al consultar la sala', async () => {
    const res = await put([lunes, { dayOfWeek: 2, openTime: '09:00', closeTime: '18:00' }]);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    const room = await request(app).get(`/api/rooms/${roomId}`).set(user.auth);
    expect(room.body.operatingHours.map((h: { dayOfWeek: number }) => h.dayOfWeek)).toEqual([1, 2]);
  });

  it('reemplaza el horario anterior; lista vacía cierra todos los días', async () => {
    await put([lunes]);
    await put([{ dayOfWeek: 3, openTime: '10:00', closeTime: '12:00' }]);
    expect((await prisma.operatingHour.findMany({ where: { roomId } })).map((h) => h.dayOfWeek)).toEqual([3]);
    expect((await put([])).body).toEqual([]);
  });

  it('rechaza apertura >= cierre, formato inválido y días repetidos (400)', async () => {
    expect((await put([{ ...lunes, openTime: '20:00', closeTime: '08:00' }])).status).toBe(400);
    expect((await put([{ ...lunes, openTime: '20:00', closeTime: '20:00' }])).status).toBe(400);
    expect((await put([{ ...lunes, openTime: '8:00' }])).status).toBe(400);
    expect((await put([{ ...lunes, closeTime: '24:00' }])).status).toBe(400);
    expect((await put([lunes, lunes])).status).toBe(400);
    expect((await put([{ ...lunes, dayOfWeek: 7 }])).status).toBe(400);
  });

  it('un horario inválido no borra el existente', async () => {
    await put([lunes]);
    await put([{ dayOfWeek: 1, openTime: '20:00', closeTime: '08:00' }]);
    expect(await prisma.operatingHour.count({ where: { roomId } })).toBe(1);
  });

  it('solo ADMIN (403) y 404 si la sala no existe', async () => {
    expect((await put([lunes], user)).status).toBe(403);
    const res = await request(app).put('/api/rooms/999/hours').set(admin.auth).send([lunes]);
    expect(res.status).toBe(404);
  });
});
