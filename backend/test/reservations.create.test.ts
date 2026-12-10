import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createOpenRoom, createUser, resetDb, slot } from './helpers.js';

const app = createApp();
let user: Awaited<ReturnType<typeof createUser>>;
let other: Awaited<ReturnType<typeof createUser>>;
let roomId: number;

const book = (body: object, who = user) => request(app).post('/api/reservations').set(who.auth).send(body);

beforeEach(async () => {
  await resetDb();
  user = await createUser('USER');
  other = await createUser('USER', 'otro@example.com');
  roomId = (await createOpenRoom()).id;
});

describe('crear reserva: caso feliz', () => {
  it('reserva una sala completa', async () => {
    const res = await book({ roomId, ...slot(3, 10, 11), notes: 'Clase de redes' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ roomId, equipmentId: null, status: 'ACTIVE', userId: user.user.id });
  });

  it('reserva un equipo concreto', async () => {
    const eq = await prisma.equipment.create({ data: { roomId, name: 'PC-1', type: 'PC' } });
    const res = await book({ roomId, equipmentId: eq.id, ...slot(3, 10, 11) });
    expect(res.status).toBe(201);
    expect(res.body.equipmentId).toBe(eq.id);
  });

  it('exige autenticación (401)', async () => {
    expect((await request(app).post('/api/reservations').send({ roomId, ...slot(3, 10, 11) })).status).toBe(401);
  });
});

describe('crear reserva: validación de datos y fechas', () => {
  it('400 con fechas sin zona horaria o malformadas', async () => {
    expect((await book({ roomId, startAt: '2027-03-01T10:00:00', endAt: '2027-03-01T11:00:00' })).status).toBe(400);
    expect((await book({ roomId, startAt: 'mañana', endAt: 'pasado' })).status).toBe(400);
    expect((await book({ startAt: slot(3, 10, 11).startAt })).status).toBe(400);
  });

  it('422 si fin <= inicio', async () => {
    const { startAt } = slot(3, 10, 11);
    expect((await book({ roomId, startAt, endAt: startAt })).status).toBe(422);
    expect((await book({ roomId, startAt: slot(3, 11, 12).startAt, endAt: slot(3, 10, 11).startAt })).status).toBe(422);
  });

  it('422 en el pasado', async () => {
    expect((await book({ roomId, ...slot(-1, 10, 11) })).status).toBe(422);
  });

  it('422 por duración menor a 15 min o mayor a 4 h', async () => {
    expect((await book({ roomId, ...slot(3, 10, 10.1) })).status).toBe(422);
    expect((await book({ roomId, ...slot(3, 10, 10.25) })).status).toBe(201);
    expect((await book({ roomId, ...slot(4, 9, 14) })).status).toBe(422);
    expect((await book({ roomId, ...slot(4, 9, 13) })).status).toBe(201);
  });

  it('422 con más de 90 días de anticipación', async () => {
    expect((await book({ roomId, ...slot(120, 10, 11) })).status).toBe(422);
  });
});

describe('crear reserva: sala, equipo y horario de operación', () => {
  it('404 si la sala no existe o está inactiva', async () => {
    expect((await book({ roomId: 9999, ...slot(3, 10, 11) })).status).toBe(404);
    await prisma.room.update({ where: { id: roomId }, data: { active: false } });
    expect((await book({ roomId, ...slot(3, 10, 11) })).status).toBe(404);
  });

  it('404 si el equipo es de otra sala; 422 si está en mantenimiento o de baja', async () => {
    const otra = await createOpenRoom('Otra');
    const ajeno = await prisma.equipment.create({ data: { roomId: otra.id, name: 'X', type: 'PC' } });
    expect((await book({ roomId, equipmentId: ajeno.id, ...slot(3, 10, 11) })).status).toBe(404);

    for (const status of ['MAINTENANCE', 'RETIRED'] as const) {
      const eq = await prisma.equipment.create({ data: { roomId, name: status, type: 'PC', status } });
      expect((await book({ roomId, equipmentId: eq.id, ...slot(3, 10, 11) })).status).toBe(422);
    }
  });

  it('422 fuera de horario, cruzando medianoche o en día cerrado', async () => {
    expect((await book({ roomId, ...slot(3, 7, 9) })).status).toBe(422); // antes de abrir
    expect((await book({ roomId, ...slot(3, 19, 21) })).status).toBe(422); // después de cerrar
    expect((await book({ roomId, ...slot(3, 19, 20) })).status).toBe(201); // justo hasta el cierre

    await prisma.operatingHour.deleteMany({ where: { roomId } });
    const res = await book({ roomId, ...slot(5, 10, 11) });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/cerrada/);
  });
});

describe('crear reserva: solapamiento', () => {
  it('409 si se solapa total o parcialmente con otra reserva de la misma sala', async () => {
    await book({ roomId, ...slot(3, 10, 12) });
    for (const [a, b] of [[10, 12], [11, 13], [9, 11], [10.5, 11.5], [9, 13]]) {
      const res = await book({ roomId, ...slot(3, a, b) }, other);
      expect(res.status, `${a}-${b}`).toBe(409);
      expect(res.body.details.startAt).toBeTruthy();
    }
  });

  it('los intervalos contiguos NO se solapan: 10-12 y 12-13, y 9-10', async () => {
    await book({ roomId, ...slot(3, 10, 12) });
    expect((await book({ roomId, ...slot(3, 12, 13) }, other)).status).toBe(201);
    expect((await book({ roomId, ...slot(3, 9, 10) }, other)).status).toBe(201);
  });

  it('el conflicto no revela datos del otro usuario', async () => {
    await book({ roomId, ...slot(3, 10, 12), notes: 'privado' });
    const res = await book({ roomId, ...slot(3, 11, 13) }, other);
    expect(JSON.stringify(res.body)).not.toMatch(/privado|userId|ana|user@/);
  });

  it('distintos días o salas no chocan', async () => {
    const otra = await createOpenRoom('Otra');
    await book({ roomId, ...slot(3, 10, 12) });
    expect((await book({ roomId, ...slot(4, 10, 12) }, other)).status).toBe(201);
    expect((await book({ roomId: otra.id, ...slot(3, 10, 12) }, other)).status).toBe(201);
  });

  it('una reserva cancelada libera el horario', async () => {
    const { body } = await book({ roomId, ...slot(3, 10, 12) });
    await prisma.reservation.update({ where: { id: body.id }, data: { status: 'CANCELLED' } });
    expect((await book({ roomId, ...slot(3, 10, 12) }, other)).status).toBe(201);
  });

  it('equipo reservado: la sala completa SÍ se puede reservar, el mismo equipo no y otro equipo sí', async () => {
    const [pc1, pc2] = await Promise.all(
      ['PC-1', 'PC-2'].map((name) => prisma.equipment.create({ data: { roomId, name, type: 'PC' } })),
    );
    await book({ roomId, equipmentId: pc1.id, ...slot(3, 10, 12) });
    // La sala completa se puede apartar aunque PC-1 esté reservado (PC-1 no estará disponible para quien la reserva).
    expect((await book({ roomId, ...slot(3, 11, 13) }, other)).status).toBe(201);
    expect((await book({ roomId, equipmentId: pc1.id, ...slot(3, 11, 13) }, other)).status).toBe(409);
    // Otro equipo: la sala completa ya está reservada en 11-13, así que choca ahí pero no en 9-10.
    expect((await book({ roomId, equipmentId: pc2.id, ...slot(3, 9, 10) }, other)).status).toBe(201);
    expect((await book({ roomId, equipmentId: pc2.id, ...slot(3, 12, 13) }, other)).status).toBe(409);
  });

  it('sala completa reservada: no se puede apartar ningún equipo ni otra sala completa', async () => {
    const pc = await prisma.equipment.create({ data: { roomId, name: 'PC-1', type: 'PC' } });
    await book({ roomId, ...slot(4, 10, 12) });
    expect((await book({ roomId, equipmentId: pc.id, ...slot(4, 11, 12) }, other)).status).toBe(409);
    expect((await book({ roomId, ...slot(4, 11, 12) }, other)).status).toBe(409);
    // Fuera de ese horario el equipo sí está libre.
    expect((await book({ roomId, equipmentId: pc.id, ...slot(4, 12, 13) }, other)).status).toBe(201);
  });

  it('dos reservas de equipos distintos y luego la sala completa en el mismo horario conviven', async () => {
    const [pc1, pc2] = await Promise.all(
      ['PC-1', 'PC-2'].map((name) => prisma.equipment.create({ data: { roomId, name, type: 'PC' } })),
    );
    expect((await book({ roomId, equipmentId: pc1.id, ...slot(3, 10, 11) })).status).toBe(201);
    expect((await book({ roomId, equipmentId: pc2.id, ...slot(3, 10, 11) }, other)).status).toBe(201);
    expect((await book({ roomId, ...slot(3, 10, 11) }, other)).status).toBe(201);
  });
});
