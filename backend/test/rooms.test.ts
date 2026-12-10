import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createUser, resetDb } from './helpers.js';

const app = createApp();
const sala = { name: 'Laboratorio A', capacity: 20, location: 'Edificio 1' };

let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
});

describe('crear salas', () => {
  it('un ADMIN crea una sala con valores por defecto', async () => {
    const res = await request(app).post('/api/rooms').set(admin.auth).send(sala);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Laboratorio A', active: true, timezone: 'America/Mexico_City' });
    expect(res.body.operatingHours).toEqual([]);
  });

  it('un USER no puede crear salas (403) y sin token es 401', async () => {
    expect((await request(app).post('/api/rooms').set(user.auth).send(sala)).status).toBe(403);
    expect((await request(app).post('/api/rooms').send(sala)).status).toBe(401);
  });

  it('valida capacidad, nombre y zona horaria (400)', async () => {
    const res = await request(app)
      .post('/api/rooms')
      .set(admin.auth)
      .send({ name: 'x', capacity: 0, timezone: 'Marte/Olimpo' });
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveLength(3);
  });

  it('rechaza nombres duplicados con 409', async () => {
    await request(app).post('/api/rooms').set(admin.auth).send(sala);
    expect((await request(app).post('/api/rooms').set(admin.auth).send(sala)).status).toBe(409);
  });
});

describe('consultar salas', () => {
  it('un USER solo ve salas activas; el ADMIN ve todas', async () => {
    await prisma.room.create({ data: { name: 'Activa', capacity: 5 } });
    const inactiva = await prisma.room.create({ data: { name: 'Inactiva', capacity: 5, active: false } });

    const u = await request(app).get('/api/rooms').set(user.auth);
    expect(u.body.map((r: { name: string }) => r.name)).toEqual(['Activa']);
    const a = await request(app).get('/api/rooms').set(admin.auth);
    expect(a.body).toHaveLength(2);

    expect((await request(app).get(`/api/rooms/${inactiva.id}`).set(user.auth)).status).toBe(404);
    expect((await request(app).get(`/api/rooms/${inactiva.id}`).set(admin.auth)).status).toBe(200);
  });

  it('404 si no existe y 400 con id inválido', async () => {
    expect((await request(app).get('/api/rooms/999').set(user.auth)).status).toBe(404);
    expect((await request(app).get('/api/rooms/abc').set(user.auth)).status).toBe(400);
  });
});

describe('actualizar y borrar salas', () => {
  it('actualiza parcialmente y desactiva una sala', async () => {
    const { body } = await request(app).post('/api/rooms').set(admin.auth).send(sala);
    const res = await request(app)
      .patch(`/api/rooms/${body.id}`)
      .set(admin.auth)
      .send({ capacity: 30, active: false });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ capacity: 30, active: false, name: 'Laboratorio A' });
  });

  it('no permite renombrar a un nombre existente (409)', async () => {
    await request(app).post('/api/rooms').set(admin.auth).send(sala);
    const { body } = await request(app)
      .post('/api/rooms')
      .set(admin.auth)
      .send({ ...sala, name: 'Laboratorio B' });
    const res = await request(app)
      .patch(`/api/rooms/${body.id}`)
      .set(admin.auth)
      .send({ name: 'Laboratorio A' });
    expect(res.status).toBe(409);
  });

  it('borra una sala vacía e informa qué se eliminó', async () => {
    const vacia = await prisma.room.create({ data: { name: 'Vacía', capacity: 5 } });
    const res = await request(app).delete(`/api/rooms/${vacia.id}`).set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: vacia.id, name: 'Vacía', equipmentDeleted: 0 });
    expect(await prisma.room.count()).toBe(0);
  });

  it('una sala sin reservas se borra junto con sus equipos y su horario', async () => {
    const room = await prisma.room.create({
      data: {
        name: 'Con equipos',
        capacity: 5,
        equipment: { create: [{ name: 'PC-1', type: 'PC' }, { name: 'PC-2', type: 'PC' }] },
        operatingHours: { create: [{ dayOfWeek: 1, openTime: '08:00', closeTime: '20:00' }] },
      },
    });
    const res = await request(app).delete(`/api/rooms/${room.id}`).set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.equipmentDeleted).toBe(2);
    expect(await prisma.equipment.count()).toBe(0);
    expect(await prisma.operatingHour.count()).toBe(0);
  });

  it('una sala con reservas no se borra (409) y el error trae cuántas tiene', async () => {
    const room = await prisma.room.create({
      data: { name: 'Ocupada', capacity: 5, equipment: { create: { name: 'PC-1', type: 'PC' } } },
    });
    const future = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    const base = { userId: user.user.id, roomId: room.id };
    await prisma.reservation.create({ data: { ...base, startAt: future, endAt: new Date(future.getTime() + 3600_000) } });
    await prisma.reservation.create({
      data: { ...base, startAt: new Date('2020-01-01T10:00:00Z'), endAt: new Date('2020-01-01T11:00:00Z') },
    });

    const res = await request(app).delete(`/api/rooms/${room.id}`).set(admin.auth);
    expect(res.status).toBe(409);
    expect(res.body.details).toEqual({ reservations: 2, active: 1 });
    // No se borró nada: ni la sala ni su equipo.
    expect(await prisma.room.count()).toBe(1);
    expect(await prisma.equipment.count()).toBe(1);
  });

  it('el historial también bloquea: solo reservas canceladas o pasadas (activas = 0)', async () => {
    const room = await prisma.room.create({ data: { name: 'Historial', capacity: 5 } });
    await prisma.reservation.create({
      data: {
        userId: user.user.id,
        roomId: room.id,
        status: 'CANCELLED',
        startAt: new Date(Date.now() + 86400_000),
        endAt: new Date(Date.now() + 90000_000),
      },
    });
    const res = await request(app).delete(`/api/rooms/${room.id}`).set(admin.auth);
    expect(res.status).toBe(409);
    expect(res.body.details).toEqual({ reservations: 1, active: 0 });
  });

  // Una sala con historial no se borra: la salida es desactivarla, siempre que ya no tenga reservas FUTURAS
  // (con reservas futuras activas, desactivar responde 409; ver rooms.rules.test.ts).
  it('desactivar es la salida para una sala con historial de reservas', async () => {
    const room = await prisma.room.create({ data: { name: 'Se desactiva', capacity: 5 } });
    await prisma.reservation.create({
      data: { userId: user.user.id, roomId: room.id, startAt: new Date(Date.now() - 2 * 86400_000), endAt: new Date(Date.now() - 86400_000) },
    });
    expect((await request(app).delete(`/api/rooms/${room.id}`).set(admin.auth)).status).toBe(409);
    const res = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ active: false });
    expect(res.status).toBe(200);
    expect(res.body.active).toBe(false);
  });

  it('borrar una sala inexistente da 404', async () => {
    expect((await request(app).delete('/api/rooms/9999').set(admin.auth)).status).toBe(404);
  });

  it('un USER no puede borrar ni editar (403)', async () => {
    const room = await prisma.room.create({ data: { name: 'S', capacity: 5 } });
    expect((await request(app).delete(`/api/rooms/${room.id}`).set(user.auth)).status).toBe(403);
    expect((await request(app).patch(`/api/rooms/${room.id}`).set(user.auth).send({})).status).toBe(403);
  });
});
