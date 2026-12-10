import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createOpenRoom, createUser, resetDb, slot } from './helpers.js';

// La regla (asimétrica) también se aplica al editar una reserva.
const app = createApp();
let a: Awaited<ReturnType<typeof createUser>>;
let b: Awaited<ReturnType<typeof createUser>>;
let roomId: number;
let pcId: number;

const book = (body: object, who = a) => request(app).post('/api/reservations').set(who.auth).send(body);
const move = (id: number, body: object, who = a) => request(app).patch(`/api/reservations/${id}`).set(who.auth).send(body);

beforeEach(async () => {
  await resetDb();
  a = await createUser('USER', 'a@example.com');
  b = await createUser('USER', 'b@example.com');
  roomId = (await createOpenRoom()).id;
  pcId = (await prisma.equipment.create({ data: { roomId, name: 'PC-1', type: 'PC' } })).id;
});

describe('editar respeta la regla sala completa / equipo', () => {
  it('mover una reserva de equipo sobre una sala completa ajena da 409', async () => {
    await book({ roomId, ...slot(3, 10, 12) }, b); // sala completa de b
    const mine = await book({ roomId, equipmentId: pcId, ...slot(3, 14, 15) });
    expect((await move(mine.body.id, slot(3, 11, 12))).status).toBe(409);
    expect((await move(mine.body.id, slot(3, 12, 13))).status).toBe(200); // contiguo, libre
  });

  it('mover una sala completa sobre un equipo reservado por otra persona está permitido', async () => {
    await book({ roomId, equipmentId: pcId, ...slot(3, 10, 12) }, b);
    const mine = await book({ roomId, ...slot(3, 14, 15) });
    expect((await move(mine.body.id, slot(3, 11, 12))).status).toBe(200);
  });

  it('mover una sala completa sobre otra sala completa sigue dando 409', async () => {
    await book({ roomId, ...slot(3, 10, 12) }, b);
    const mine = await book({ roomId, ...slot(3, 14, 15) });
    expect((await move(mine.body.id, slot(3, 11, 12))).status).toBe(409);
  });
});
