import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createUser, resetDb, slot } from './helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;

const allDays = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openTime: '08:00', closeTime: '20:00' }));
const createRoom = (extra: object = {}, name = 'Lab') =>
  request(app).post('/api/rooms').set(admin.auth).send({ name, capacity: 10, operatingHours: allDays, ...extra });
const book = (roomId: number, body: object) => request(app).post('/api/reservations').set(user.auth).send({ roomId, ...body });

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
});

describe('duración mínima y máxima por sala', () => {
  it('por defecto: 15 min a 4 h', async () => {
    const res = await createRoom();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ minMinutes: 15, maxMinutes: 240 });
  });

  it('el administrador la define al crear la sala y se respeta al reservar', async () => {
    const { body: room } = await createRoom({ minMinutes: 30, maxMinutes: 120 });
    expect(room).toMatchObject({ minMinutes: 30, maxMinutes: 120 });

    const corta = await book(room.id, slot(3, 10, 10.25)); // 15 min
    expect(corta.status).toBe(422);
    expect(corta.body.error).toMatch(/mínima.*30 min/);

    const larga = await book(room.id, slot(3, 10, 12.5)); // 2 h 30
    expect(larga.status).toBe(422);
    expect(larga.body.error).toMatch(/máxima.*2 h/);

    expect((await book(room.id, slot(3, 10, 10.5))).status).toBe(201); // justo el mínimo
    expect((await book(room.id, slot(3, 12, 14))).status).toBe(201); // justo el máximo
  });

  it('cada sala tiene sus propios límites', async () => {
    const { body: estricta } = await createRoom({ minMinutes: 60, maxMinutes: 60 }, 'Estricta');
    const { body: libre } = await createRoom({ minMinutes: 15, maxMinutes: 480 }, 'Libre');
    expect((await book(estricta.id, slot(3, 10, 11.5))).status).toBe(422);
    expect((await book(libre.id, slot(3, 9, 17))).status).toBe(201); // 8 h
  });

  it('se puede cambiar después con PATCH y aplica a las reservas nuevas', async () => {
    const { body: room } = await createRoom();
    expect((await book(room.id, slot(3, 9, 13))).status).toBe(201); // 4 h: permitido por defecto

    const upd = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ maxMinutes: 60 });
    expect(upd.status).toBe(200);
    expect(upd.body.maxMinutes).toBe(60);
    expect((await book(room.id, slot(4, 9, 11))).status).toBe(422);
    expect((await book(room.id, slot(4, 9, 10))).status).toBe(201);
  });

  it('bajar el máximo no invalida las reservas que ya existían', async () => {
    const { body: room } = await createRoom();
    await book(room.id, slot(3, 9, 13)); // 4 h
    await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ maxMinutes: 60 });
    expect(await prisma.reservation.count({ where: { roomId: room.id, status: 'ACTIVE' } })).toBe(1);
  });

  it('al editar una reserva se aplican los límites actuales de la sala', async () => {
    const { body: room } = await createRoom({ minMinutes: 30, maxMinutes: 120 });
    const r = await book(room.id, slot(3, 10, 11));
    const patch = (body: object) => request(app).patch(`/api/reservations/${r.body.id}`).set(user.auth).send(body);
    expect((await patch(slot(3, 10, 10.25))).status).toBe(422);
    expect((await patch(slot(3, 10, 13))).status).toBe(422);
    expect((await patch(slot(3, 10, 12))).status).toBe(200);
  });

  it('validación: múltiplos de 15, entre 15 min y 12 h, y mínimo <= máximo (400)', async () => {
    for (const bad of [
      { minMinutes: 20 },
      { minMinutes: 0 },
      { maxMinutes: 735 },
      { maxMinutes: 10 },
      { minMinutes: 120, maxMinutes: 60 },
    ]) {
      expect((await createRoom(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await prisma.room.count()).toBe(0);
  });

  it('PATCH: el mínimo no puede superar al máximo, ni siquiera con un cambio parcial', async () => {
    const { body: room } = await createRoom({ minMinutes: 30, maxMinutes: 60 });
    const a = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ minMinutes: 90 });
    expect(a.status).toBe(400);
    expect(a.body.details[0].mensaje).toMatch(/mínima/);
    const b = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ maxMinutes: 15 });
    expect(b.status).toBe(400);
    const ok = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ minMinutes: 15, maxMinutes: 45 });
    expect(ok.status).toBe(200);
  });

  it('un USER no puede cambiar los límites (403) pero los ve al consultar la sala', async () => {
    const { body: room } = await createRoom({ minMinutes: 30, maxMinutes: 90 });
    expect((await request(app).patch(`/api/rooms/${room.id}`).set(user.auth).send({ maxMinutes: 15 })).status).toBe(403);
    const seen = await request(app).get(`/api/rooms/${room.id}`).set(user.auth);
    expect(seen.body).toMatchObject({ minMinutes: 30, maxMinutes: 90 });
  });
});
