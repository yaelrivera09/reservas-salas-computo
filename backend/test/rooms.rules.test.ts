import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { localParts } from '../src/services/time.js';
import { createOpenRoom, createUser, resetDb, slot } from './helpers.js';

const app = createApp();
const TZ = 'America/Mexico_City';
let admin: Awaited<ReturnType<typeof createUser>>;
let user: Awaited<ReturnType<typeof createUser>>;
let room: Awaited<ReturnType<typeof createOpenRoom>>;

beforeEach(async () => {
  await resetDb();
  admin = await createUser('ADMIN');
  user = await createUser('USER');
  room = await createOpenRoom('Lab reglas');
});

// Inserta la reserva directamente (el solapamiento no importa aquí) para controlar fechas y estado.
const reserve = (daysAhead: number, from: number, to: number, extra: Partial<{ status: 'ACTIVE' | 'CANCELLED'; equipmentId: number }> = {}) =>
  prisma.reservation.create({ data: { userId: user.user.id, roomId: room.id, ...slot(daysAhead, from, to), ...extra } });

const deactivate = (id = room.id) => request(app).patch(`/api/rooms/${id}`).set(admin.auth).send({ active: false });
const putHours = (hours: unknown, id = room.id) => request(app).put(`/api/rooms/${id}/hours`).set(admin.auth).send(hours);
const allDays = (openTime: string, closeTime: string) => [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openTime, closeTime }));
const isActive = async () => (await prisma.room.findUnique({ where: { id: room.id } }))!.active;

describe('desactivar una sala con reservas futuras', () => {
  it('409 con la cantidad y la lista, y la sala sigue activa', async () => {
    const eq = await prisma.equipment.create({ data: { roomId: room.id, name: 'PC-01', type: 'PC' } });
    const a = await reserve(2, 9, 10);
    const b = await reserve(3, 11, 12, { equipmentId: eq.id });

    const res = await deactivate();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/2 reserva\(s\)/);
    expect(res.body.details.count).toBe(2);
    expect(res.body.details.timezone).toBe(TZ);
    expect(res.body.details.reservations.map((r: { id: number }) => r.id)).toEqual([a.id, b.id]); // por fecha
    expect(res.body.details.reservations[0]).toMatchObject({ equipmentName: null, userName: 'Test USER' });
    expect(res.body.details.reservations[1]).toMatchObject({ equipmentId: eq.id, equipmentName: 'PC-01' });
    expect(await isActive()).toBe(true);
  });

  it('las canceladas y las que ya terminaron no bloquean', async () => {
    await reserve(2, 9, 10, { status: 'CANCELLED' });
    await reserve(-2, 9, 10); // ACTIVE pero en el pasado
    const res = await deactivate();
    expect(res.status).toBe(200);
    expect(res.body.active).toBe(false);
  });

  it('una sala sin reservas se desactiva', async () => {
    expect((await deactivate()).status).toBe(200);
    expect(await isActive()).toBe(false);
  });

  it('solo se comprueba al pasar de activa a inactiva: editar otros campos o reactivar no se bloquea', async () => {
    await reserve(2, 9, 10);
    const rename = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ name: 'Otro nombre' });
    expect(rename.status).toBe(200);
    const stillActive = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ active: true });
    expect(stillActive.status).toBe(200);
    await prisma.room.update({ where: { id: room.id }, data: { active: false } });
    const again = await deactivate(); // ya estaba inactiva: no hay nada que bloquear
    expect(again.status).toBe(200);
    const reactivate = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ active: true });
    expect(reactivate.status).toBe(200);
  });

  it('con active=false junto con otros cambios, un 409 no aplica ninguno', async () => {
    await reserve(2, 9, 10);
    const res = await request(app).patch(`/api/rooms/${room.id}`).set(admin.auth).send({ active: false, name: 'Nuevo nombre' });
    expect(res.status).toBe(409);
    expect((await prisma.room.findUnique({ where: { id: room.id } }))!.name).toBe('Lab reglas');
  });

  it('cancelar la reserva libera la desactivación', async () => {
    const r = await reserve(2, 9, 10);
    expect((await deactivate()).status).toBe(409);
    await prisma.reservation.update({ where: { id: r.id }, data: { status: 'CANCELLED' } });
    expect((await deactivate()).status).toBe(200);
  });

  it('el conteo es el total aunque la lista se recorte a 50', async () => {
    await prisma.reservation.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({ userId: user.user.id, roomId: room.id, ...slot(2 + i, 9, 10) })),
    });
    const res = await deactivate();
    expect(res.status).toBe(409);
    expect(res.body.details.count).toBe(55);
    expect(res.body.details.reservations).toHaveLength(50);
    expect(res.body.details.truncated).toBe(true);
  });

  it('un USER no puede (403)', async () => {
    const res = await request(app).patch(`/api/rooms/${room.id}`).set(user.auth).send({ active: false });
    expect(res.status).toBe(403);
  });
});

describe('reemplazar el horario con reservas futuras', () => {
  const hoursOf = async () => prisma.operatingHour.findMany({ where: { roomId: room.id } });

  it('409 solo con las que quedarían fuera, con el motivo; el horario no cambia', async () => {
    const dentro = await reserve(2, 9, 10); // cabe en 08:00-12:00
    const fuera = await reserve(3, 18, 19); // 18:00 queda después del cierre
    const res = await putHours(allDays('08:00', '12:00'));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/deja fuera 1 reserva\(s\)/);
    expect(res.body.details.count).toBe(1);
    expect(res.body.details.reservations.map((r: { id: number }) => r.id)).toEqual([fuera.id]);
    expect(res.body.details.reservations[0].reason).toMatch(/Fuera del horario de operación \(08:00–12:00\)/);
    expect(res.body.details.reservations.some((r: { id: number }) => r.id === dentro.id)).toBe(false);
    // El horario anterior sigue intacto (7 días 08:00-20:00).
    const after = await hoursOf();
    expect(after).toHaveLength(7);
    expect(after.every((h) => h.closeTime === '20:00')).toBe(true);
  });

  it('si todas siguen cabiendo, se guarda (200)', async () => {
    await reserve(2, 9, 10);
    await reserve(3, 10, 11);
    const res = await putHours(allDays('09:00', '11:00'));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(7);
  });

  it('el límite es semiabierto: terminar justo al cierre cabe, un minuto después no', async () => {
    await reserve(2, 10, 12);
    expect((await putHours(allDays('08:00', '12:00'))).status).toBe(200);
    expect((await putHours(allDays('08:00', '11:59'))).status).toBe(409);
  });

  it('cerrar el día de una reserva (o dejar la sala sin horario) la deja fuera: "cerrada ese día"', async () => {
    const r = await reserve(2, 9, 10);
    const weekday = localParts(r.startAt, TZ).dayOfWeek;
    const withoutThatDay = allDays('08:00', '20:00').filter((h) => h.dayOfWeek !== weekday);
    const res = await putHours(withoutThatDay);
    expect(res.status).toBe(409);
    expect(res.body.details.reservations[0].reason).toMatch(/cerrada ese día/);

    const empty = await putHours([]);
    expect(empty.status).toBe(409);
    expect(empty.body.details.count).toBe(1);
  });

  it('ignora las canceladas y las pasadas', async () => {
    await reserve(2, 18, 19, { status: 'CANCELLED' });
    await reserve(-2, 18, 19);
    expect((await putHours(allDays('08:00', '12:00'))).status).toBe(200);
  });

  it('lista también las reservas de equipos', async () => {
    const eq = await prisma.equipment.create({ data: { roomId: room.id, name: 'PC-07', type: 'PC' } });
    await reserve(2, 18, 19, { equipmentId: eq.id });
    const res = await putHours(allDays('08:00', '12:00'));
    expect(res.status).toBe(409);
    expect(res.body.details.reservations[0]).toMatchObject({ equipmentName: 'PC-07' });
  });

  it('el horario se interpreta en la zona de la sala', async () => {
    // Una sala en Tokio (UTC+9): 09:00-10:00 de México es 00:00-01:00 del día siguiente en Tokio.
    const tokyo = await prisma.room.create({
      data: { name: 'Tokyo', capacity: 5, timezone: 'Asia/Tokyo', operatingHours: { create: allDays('00:00', '23:59') } },
    });
    const start = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    start.setUTCHours(1, 0, 0, 0); // 10:00 en Tokio
    await prisma.reservation.create({
      data: { userId: user.user.id, roomId: tokyo.id, startAt: start, endAt: new Date(start.getTime() + 3600 * 1000) },
    });
    // Abierta de 08:00 a 12:00 hora de Tokio: la reserva (10:00-11:00 allí) cabe.
    expect((await putHours(allDays('08:00', '12:00'), tokyo.id)).status).toBe(200);
    // Abierta de 12:00 a 20:00 hora de Tokio: queda fuera.
    expect((await putHours(allDays('12:00', '20:00'), tokyo.id)).status).toBe(409);
  });

  it('sin sesión de administrador: 403, y sala inexistente: 404', async () => {
    expect((await request(app).put(`/api/rooms/${room.id}/hours`).set(user.auth).send(allDays('08:00', '20:00'))).status).toBe(403);
    expect((await putHours(allDays('08:00', '20:00'), 99999)).status).toBe(404);
  });
});
