import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createOpenRoom, createUser, resetDb } from './helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;
let roomA: number;
let roomB: number;
let pcA: number;

const hour = 3600 * 1000;
const day = 24 * hour;
const now = Date.now();

// Crea una reserva directamente en BD para controlar startAt y createdAt.
async function make(opts: { roomId: number; equipmentId?: number; startInDays: number; createdDaysAgo: number; userId?: number }) {
  const startAt = new Date(now + opts.startInDays * day);
  return prisma.reservation.create({
    data: {
      userId: opts.userId ?? user.user.id,
      roomId: opts.roomId,
      equipmentId: opts.equipmentId ?? null,
      startAt,
      endAt: new Date(startAt.getTime() + hour),
      createdAt: new Date(now - opts.createdDaysAgo * day),
    },
  });
}

const list = async (query: string, who = admin) => (await request(app).get(`/api/reservations${query}`).set(who.auth)).body as { id: number }[];

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
  roomA = (await createOpenRoom('A')).id;
  roomB = (await createOpenRoom('B')).id;
  pcA = (await prisma.equipment.create({ data: { roomId: roomA, name: 'PC-A1', type: 'PC' } })).id;
});

describe('ordenar las reservas', () => {
  it('por defecto: las próximas a ocuparse primero y después las pasadas, la más reciente primero', async () => {
    const lejana = await make({ roomId: roomA, startInDays: 10, createdDaysAgo: 1 });
    const cercana = await make({ roomId: roomA, startInDays: 1, createdDaysAgo: 5 });
    const pasadaVieja = await make({ roomId: roomA, startInDays: -10, createdDaysAgo: 20 });
    const pasadaReciente = await make({ roomId: roomA, startInDays: -2, createdDaysAgo: 9 });
    const ids = (await list('')).map((r) => r.id);
    expect(ids).toEqual([cercana.id, lejana.id, pasadaReciente.id, pasadaVieja.id]);
  });

  it('por fecha en que se hizo la reserva: más recientes primero o más antiguas primero', async () => {
    const a = await make({ roomId: roomA, startInDays: 5, createdDaysAgo: 3 });
    const b = await make({ roomId: roomA, startInDays: 1, createdDaysAgo: 1 });
    const c = await make({ roomId: roomA, startInDays: 9, createdDaysAgo: 7 });
    expect((await list('?sort=created_desc')).map((r) => r.id)).toEqual([b.id, a.id, c.id]);
    expect((await list('?sort=created_asc')).map((r) => r.id)).toEqual([c.id, a.id, b.id]);
  });

  it('rechaza un criterio de orden desconocido (400)', async () => {
    expect((await request(app).get('/api/reservations?sort=cualquiera').set(admin.auth)).status).toBe(400);
  });
});

describe('filtrar las reservas', () => {
  it('por sala', async () => {
    const a = await make({ roomId: roomA, startInDays: 1, createdDaysAgo: 1 });
    await make({ roomId: roomB, startInDays: 2, createdDaysAgo: 1 });
    expect((await list(`?roomId=${roomA}`)).map((r) => r.id)).toEqual([a.id]);
  });

  it('por equipo concreto y solo sala completa', async () => {
    const delEquipo = await make({ roomId: roomA, equipmentId: pcA, startInDays: 1, createdDaysAgo: 1 });
    const completa = await make({ roomId: roomA, startInDays: 2, createdDaysAgo: 1 });
    expect((await list(`?equipmentId=${pcA}`)).map((r) => r.id)).toEqual([delEquipo.id]);
    expect((await list('?equipmentId=room')).map((r) => r.id)).toEqual([completa.id]);
    expect((await list(`?roomId=${roomA}&equipmentId=room`)).map((r) => r.id)).toEqual([completa.id]);
  });

  it('combina sala, equipo, estado y orden', async () => {
    const a = await make({ roomId: roomA, equipmentId: pcA, startInDays: 3, createdDaysAgo: 2 });
    const b = await make({ roomId: roomA, equipmentId: pcA, startInDays: 1, createdDaysAgo: 8 });
    const cancelada = await make({ roomId: roomA, equipmentId: pcA, startInDays: 5, createdDaysAgo: 4 });
    await prisma.reservation.update({ where: { id: cancelada.id }, data: { status: 'CANCELLED' } });
    const ids = (await list(`?roomId=${roomA}&equipmentId=${pcA}&status=ACTIVE&sort=created_asc`)).map((r) => r.id);
    expect(ids).toEqual([b.id, a.id]);
  });

  it('un usuario normal solo ve las suyas aunque filtre', async () => {
    const mia = await make({ roomId: roomA, startInDays: 1, createdDaysAgo: 1 });
    await make({ roomId: roomA, startInDays: 2, createdDaysAgo: 1, userId: admin.user.id });
    expect((await list(`?roomId=${roomA}`, user)).map((r) => r.id)).toEqual([mia.id]);
  });

  it('equipmentId inválido da 400', async () => {
    expect((await request(app).get('/api/reservations?equipmentId=abc').set(admin.auth)).status).toBe(400);
  });

  it('la respuesta incluye createdAt (para mostrar cuándo se hizo)', async () => {
    await make({ roomId: roomA, startInDays: 1, createdDaysAgo: 2 });
    const res = await request(app).get('/api/reservations').set(admin.auth);
    expect(new Date(res.body[0].createdAt).getTime()).toBeLessThan(now - day);
  });
});
