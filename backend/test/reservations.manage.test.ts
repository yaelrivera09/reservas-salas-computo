import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createOpenRoom, createUser, resetDb, slot } from './helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;
let other: Awaited<ReturnType<typeof createUser>>;
let roomId: number;

const book = (body: object, who = user) => request(app).post('/api/reservations').set(who.auth).send(body);
const patch = (id: number, body: object, who = user) =>
  request(app).patch(`/api/reservations/${id}`).set(who.auth).send(body);
const cancel = (id: number, who = user) => request(app).post(`/api/reservations/${id}/cancel`).set(who.auth);

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
  other = await createUser('USER', 'otro@example.com');
  roomId = (await createOpenRoom()).id;
});

describe('consultar reservas', () => {
  it('un USER solo ve las suyas; el ADMIN ve todas con datos del usuario', async () => {
    await book({ roomId, ...slot(3, 10, 11) });
    await book({ roomId, ...slot(3, 12, 13) }, other);

    const mine = await request(app).get('/api/reservations').set(user.auth);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].user).toBeUndefined();
    expect(mine.body[0].room).toMatchObject({ name: 'Lab', timezone: 'America/Mexico_City' });

    const all = await request(app).get('/api/reservations').set(admin.auth);
    expect(all.body).toHaveLength(2);
    expect(all.body[0].user.email).toBeTruthy();
    expect(all.body[0].user.passwordHash).toBeUndefined();
  });

  it('un USER no puede ver las de otro usando el filtro userId', async () => {
    await book({ roomId, ...slot(3, 12, 13) }, other);
    const res = await request(app).get(`/api/reservations?userId=${other.user.id}`).set(user.auth);
    expect(res.body).toHaveLength(0);
  });

  it('filtra por estado y por rango de fechas', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11) });
    await book({ roomId, ...slot(6, 10, 11) });
    await cancel(a.body.id);

    const activas = await request(app).get('/api/reservations?status=ACTIVE').set(user.auth);
    expect(activas.body).toHaveLength(1);

    const { startAt } = slot(5, 0, 1);
    const { endAt } = slot(7, 0, 1);
    const rango = await request(app)
      .get('/api/reservations')
      .query({ from: startAt, to: endAt })
      .set(user.auth);
    expect(rango.body).toHaveLength(1);
  });

  it('GET /:id: dueño y admin sí; otro usuario recibe 404', async () => {
    const { body } = await book({ roomId, ...slot(3, 10, 11) });
    expect((await request(app).get(`/api/reservations/${body.id}`).set(user.auth)).status).toBe(200);
    expect((await request(app).get(`/api/reservations/${body.id}`).set(admin.auth)).status).toBe(200);
    expect((await request(app).get(`/api/reservations/${body.id}`).set(other.auth)).status).toBe(404);
  });
});

describe('disponibilidad de una sala', () => {
  it('lista los horarios ocupados sin datos personales y omite canceladas', async () => {
    await book({ roomId, ...slot(3, 10, 11), notes: 'secreto' });
    const b = await book({ roomId, ...slot(3, 12, 13) });
    await cancel(b.body.id);

    const res = await request(app)
      .get(`/api/rooms/${roomId}/availability`)
      .query({ from: slot(3, 0, 1).startAt, to: slot(4, 0, 1).startAt })
      .set(other.auth);
    expect(res.status).toBe(200);
    expect(res.body.busy).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(/secreto|userId|notes/);
  });

  it('400 con rango inválido o mayor a 31 días; 404 si la sala no existe', async () => {
    const { startAt: from } = slot(3, 0, 1);
    const q = (id: number, to: string) =>
      request(app).get(`/api/rooms/${id}/availability`).query({ from, to }).set(user.auth);
    expect((await q(roomId, from)).status).toBe(400);
    expect((await q(roomId, slot(60, 0, 1).startAt)).status).toBe(400);
    expect((await q(9999, slot(4, 0, 1).startAt)).status).toBe(404);
  });
});

describe('modificar reservas', () => {
  it('el dueño cambia el horario; el nuevo horario se valida igual que al crear', async () => {
    const { body } = await book({ roomId, ...slot(3, 10, 11) });
    const ok = await patch(body.id, slot(3, 14, 15));
    expect(ok.status).toBe(200);
    expect(ok.body.startAt).toBe(slot(3, 14, 15).startAt);

    expect((await patch(body.id, slot(3, 6, 7))).status).toBe(422); // fuera de horario
    expect((await patch(body.id, slot(-1, 10, 11))).status).toBe(422); // pasado
  });

  it('no choca consigo misma al moverse un poco, pero sí con otra reserva (409)', async () => {
    const a = await book({ roomId, ...slot(3, 10, 12) });
    await book({ roomId, ...slot(3, 13, 14) }, other);
    expect((await patch(a.body.id, slot(3, 11, 12.5))).status).toBe(200);
    expect((await patch(a.body.id, slot(3, 11, 13.5))).status).toBe(409);
  });

  it('cambiar solo el fin respeta el inicio existente', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11) });
    const res = await patch(a.body.id, { endAt: slot(3, 10, 12).endAt });
    expect(res.status).toBe(200);
    expect(res.body.startAt).toBe(slot(3, 10, 11).startAt);
  });

  it('se pueden editar solo las notas, y se pueden vaciar', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11), notes: 'x' });
    expect((await patch(a.body.id, { notes: 'nueva' })).body.notes).toBe('nueva');
    expect((await patch(a.body.id, { notes: null })).body.notes).toBeNull();
  });

  it('400 con cuerpo vacío; 404 para otro usuario; el ADMIN sí puede', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11) });
    expect((await patch(a.body.id, {})).status).toBe(400);
    expect((await patch(a.body.id, { notes: 'x' }, other)).status).toBe(404);
    expect((await patch(a.body.id, { notes: 'del admin' }, admin)).status).toBe(200);
  });

  it('409 si está cancelada o ya comenzó', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11) });
    await cancel(a.body.id);
    expect((await patch(a.body.id, { notes: 'x' })).status).toBe(409);

    const pasada = await prisma.reservation.create({
      data: {
        userId: user.user.id,
        roomId,
        startAt: new Date(Date.now() - 3600 * 1000),
        endAt: new Date(Date.now() + 3600 * 1000),
      },
    });
    expect((await patch(pasada.id, { notes: 'x' })).status).toBe(409);
  });

  it('si el equipo pasó a mantenimiento no se puede reprogramar (422)', async () => {
    const eq = await prisma.equipment.create({ data: { roomId, name: 'PC', type: 'PC' } });
    const a = await book({ roomId, equipmentId: eq.id, ...slot(3, 10, 11) });
    await prisma.equipment.update({ where: { id: eq.id }, data: { status: 'MAINTENANCE' } });
    expect((await patch(a.body.id, slot(3, 12, 13))).status).toBe(422);
  });
});

describe('cancelar reservas', () => {
  it('cancela, registra la fecha y libera el horario', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11) });
    const res = await cancel(a.body.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CANCELLED' });
    expect(res.body.cancelledAt).toBeTruthy();
    expect((await book({ roomId, ...slot(3, 10, 11) }, other)).status).toBe(201);
  });

  it('409 al cancelar dos veces o una ya finalizada', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11) });
    await cancel(a.body.id);
    expect((await cancel(a.body.id)).status).toBe(409);

    const vieja = await prisma.reservation.create({
      data: {
        userId: user.user.id,
        roomId,
        startAt: new Date(Date.now() - 7200 * 1000),
        endAt: new Date(Date.now() - 3600 * 1000),
      },
    });
    expect((await cancel(vieja.id)).status).toBe(409);
  });

  it('un USER no cancela las de otro (404); el ADMIN sí', async () => {
    const a = await book({ roomId, ...slot(3, 10, 11) });
    expect((await cancel(a.body.id, other)).status).toBe(404);
    expect((await cancel(a.body.id, admin)).status).toBe(200);
  });
});
