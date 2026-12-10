import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createUser, resetDb } from './helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;

const hours = [
  { dayOfWeek: 1, openTime: '08:00', closeTime: '20:00' },
  { dayOfWeek: 6, openTime: '09:00', closeTime: '14:00' },
];
const sala = { name: 'Lab Nuevo', capacity: 20 };
const post = (body: object, who = admin) => request(app).post('/api/rooms').set(who.auth).send(body);

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
});

describe('crear sala con horario y equipos desde el inicio', () => {
  it('crea sala, horario y equipos en una sola petición', async () => {
    const res = await post({
      ...sala,
      operatingHours: hours,
      equipment: [
        { name: 'PC-01', type: 'Computadora' },
        { name: 'PC-02', type: 'Computadora', status: 'MAINTENANCE' },
      ],
    });
    expect(res.status).toBe(201);
    expect(res.body.operatingHours.map((h: { dayOfWeek: number }) => h.dayOfWeek)).toEqual([1, 6]);
    expect(res.body.equipment).toHaveLength(2);
    expect(res.body.equipment.map((e: { status: string }) => e.status)).toEqual(['AVAILABLE', 'MAINTENANCE']);

    const stored = await prisma.room.findUnique({
      where: { id: res.body.id },
      include: { operatingHours: true, equipment: true },
    });
    expect(stored?.operatingHours).toHaveLength(2);
    expect(stored?.equipment).toHaveLength(2);
  });

  it('sigue funcionando sin horario ni equipos (compatibilidad)', async () => {
    const res = await post(sala);
    expect(res.status).toBe(201);
    expect(res.body.operatingHours).toEqual([]);
    expect(res.body.equipment ?? []).toEqual([]);
  });

  it('un horario inválido rechaza todo y no deja la sala creada (400)', async () => {
    const res = await post({
      ...sala,
      operatingHours: [{ dayOfWeek: 1, openTime: '20:00', closeTime: '08:00' }],
      equipment: [{ name: 'PC-01', type: 'Computadora' }],
    });
    expect(res.status).toBe(400);
    expect(await prisma.room.count()).toBe(0);
    expect(await prisma.equipment.count()).toBe(0);
  });

  it('un equipo inválido rechaza todo (400); RETIRED no se permite al crear', async () => {
    expect((await post({ ...sala, equipment: [{ name: 'x', type: 'PC' }] })).status).toBe(400);
    const retired = await post({ ...sala, equipment: [{ name: 'PC-01', type: 'PC', status: 'RETIRED' }] });
    expect(retired.status).toBe(400);
    expect(await prisma.room.count()).toBe(0);
  });

  it('limita la cantidad de equipos iniciales a 200', async () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ name: `PC-${i}`, type: 'PC' }));
    expect((await post({ ...sala, equipment: many })).status).toBe(400);
    const ok = Array.from({ length: 200 }, (_, i) => ({ name: `PC-${i}`, type: 'PC' }));
    expect((await post({ ...sala, name: 'Grande', equipment: ok })).status).toBe(201);
  });

  it('nombre duplicado sigue dando 409 y un USER no puede crear (403)', async () => {
    await post(sala);
    expect((await post({ ...sala, operatingHours: hours })).status).toBe(409);
    expect((await post({ ...sala, name: 'Otro' }, user)).status).toBe(403);
  });

  it('la sala creada con horario ya se puede reservar', async () => {
    const created = await post({
      ...sala,
      timezone: 'America/Mexico_City',
      operatingHours: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openTime: '08:00', closeTime: '20:00' })),
    });
    const start = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    start.setUTCHours(16, 0, 0, 0);
    const end = new Date(start.getTime() + 3600 * 1000);
    const res = await request(app)
      .post('/api/reservations')
      .set(user.auth)
      .send({ roomId: created.body.id, startAt: start.toISOString(), endAt: end.toISOString() });
    expect(res.status).toBe(201);
  });
});
