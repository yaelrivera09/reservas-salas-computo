import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createUser, resetDb } from './helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;
let roomId: number;

const pc = { name: 'PC-01', type: 'Computadora', serialNumber: 'SN-001' };
const post = (body: unknown, who = admin) =>
  request(app).post(`/api/rooms/${roomId}/equipment`).set(who.auth).send(body as object);

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
  roomId = (await prisma.room.create({ data: { name: 'Lab', capacity: 10 } })).id;
});

describe('crear equipos', () => {
  it('un ADMIN crea un equipo en una sala (status AVAILABLE por defecto)', async () => {
    const res = await post(pc);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'PC-01', roomId, status: 'AVAILABLE' });
  });

  it('un USER no puede crear (403); sala inexistente es 404', async () => {
    expect((await post(pc, user)).status).toBe(403);
    const res = await request(app).post('/api/rooms/999/equipment').set(admin.auth).send(pc);
    expect(res.status).toBe(404);
  });

  it('valida los datos (400) y rechaza número de serie duplicado (409)', async () => {
    expect((await post({ name: 'x', type: '' })).status).toBe(400);
    await post(pc);
    expect((await post({ ...pc, name: 'PC-02' })).status).toBe(409);
  });

  it('varios equipos sin número de serie no chocan entre sí', async () => {
    expect((await post({ name: 'Proyector', type: 'Proyector', serialNumber: '' })).status).toBe(201);
    expect((await post({ name: 'Pizarra', type: 'Pizarra' })).status).toBe(201);
  });
});

describe('consultar equipos', () => {
  it('USER no ve equipos RETIRED ni de salas inactivas; ADMIN ve todos', async () => {
    await post(pc);
    await post({ name: 'PC-02', type: 'Computadora', status: 'RETIRED' });
    const maint = await post({ name: 'PC-03', type: 'Computadora', status: 'MAINTENANCE' });

    const u = await request(app).get(`/api/rooms/${roomId}/equipment`).set(user.auth);
    expect(u.body.map((e: { name: string }) => e.name)).toEqual(['PC-01', 'PC-03']);
    const a = await request(app).get(`/api/rooms/${roomId}/equipment`).set(admin.auth);
    expect(a.body).toHaveLength(3);

    expect((await request(app).get(`/api/equipment/${maint.body.id}`).set(user.auth)).status).toBe(200);

    await prisma.room.update({ where: { id: roomId }, data: { active: false } });
    expect((await request(app).get(`/api/rooms/${roomId}/equipment`).set(user.auth)).status).toBe(404);
  });

  it('404 si el equipo no existe', async () => {
    expect((await request(app).get('/api/equipment/999').set(user.auth)).status).toBe(404);
  });
});

describe('actualizar y borrar equipos', () => {
  it('actualiza parcialmente y cambia el estado', async () => {
    const { body } = await post(pc);
    const res = await request(app)
      .patch(`/api/equipment/${body.id}`)
      .set(admin.auth)
      .send({ status: 'MAINTENANCE', name: 'PC-01 (revisión)' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'MAINTENANCE', name: 'PC-01 (revisión)' });
  });

  it('puede conservar su propio número de serie pero no tomar el de otro (409)', async () => {
    const a = await post(pc);
    await post({ name: 'PC-02', type: 'Computadora', serialNumber: 'SN-002' });
    const same = await request(app).patch(`/api/equipment/${a.body.id}`).set(admin.auth).send({ serialNumber: 'SN-001' });
    expect(same.status).toBe(200);
    const dup = await request(app).patch(`/api/equipment/${a.body.id}`).set(admin.auth).send({ serialNumber: 'SN-002' });
    expect(dup.status).toBe(409);
  });

  it('no permite mantenimiento/baja con reservas futuras activas (409)', async () => {
    const { body } = await post(pc);
    const mañana = new Date(Date.now() + 24 * 3600 * 1000);
    await prisma.reservation.create({
      data: {
        userId: user.user.id,
        roomId,
        equipmentId: body.id,
        startAt: mañana,
        endAt: new Date(mañana.getTime() + 3600 * 1000),
      },
    });
    const res = await request(app).patch(`/api/equipment/${body.id}`).set(admin.auth).send({ status: 'RETIRED' });
    expect(res.status).toBe(409);

    // Cancelada la reserva, ya se puede dar de baja.
    await prisma.reservation.updateMany({ where: { equipmentId: body.id }, data: { status: 'CANCELLED' } });
    const ok = await request(app).patch(`/api/equipment/${body.id}`).set(admin.auth).send({ status: 'RETIRED' });
    expect(ok.status).toBe(200);
  });

  it('borra un equipo sin reservas (204) pero no uno con historial (409)', async () => {
    const libre = await post(pc);
    expect((await request(app).delete(`/api/equipment/${libre.body.id}`).set(admin.auth)).status).toBe(204);

    const usado = await post({ name: 'PC-02', type: 'Computadora' });
    await prisma.reservation.create({
      data: {
        userId: user.user.id,
        roomId,
        equipmentId: usado.body.id,
        startAt: new Date('2020-01-01T10:00:00Z'),
        endAt: new Date('2020-01-01T11:00:00Z'),
      },
    });
    expect((await request(app).delete(`/api/equipment/${usado.body.id}`).set(admin.auth)).status).toBe(409);
  });

  it('un USER no puede editar ni borrar (403)', async () => {
    const { body } = await post(pc);
    expect((await request(app).patch(`/api/equipment/${body.id}`).set(user.auth).send({})).status).toBe(403);
    expect((await request(app).delete(`/api/equipment/${body.id}`).set(user.auth)).status).toBe(403);
  });
});
