import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createOpenRoom, createUser, resetDb, slot } from './helpers.js';

const app = createApp();
let roomId: number;

beforeEach(async () => {
  await resetDb();
  roomId = (await createOpenRoom()).id;
});

describe('concurrencia', () => {
  it('10 peticiones simultáneas al mismo horario: exactamente 1 se crea y 9 reciben 409', async () => {
    const users = await Promise.all(
      Array.from({ length: 10 }, (_, i) => createUser('USER', `u${i}@example.com`)),
    );
    const results = await Promise.all(
      users.map((u) =>
        request(app).post('/api/reservations').set(u.auth).send({ roomId, ...slot(3, 10, 11) }),
      ),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);
    expect(await prisma.reservation.count({ where: { roomId, status: 'ACTIVE' } })).toBe(1);
  });

  it('peticiones simultáneas con horarios solapados en cadena: nunca quedan dos activas solapadas', async () => {
    const users = await Promise.all(
      Array.from({ length: 6 }, (_, i) => createUser('USER', `c${i}@example.com`)),
    );
    // 9-11, 10-12, 11-13, 12-14, 13-15, 14-16: cada una choca con sus vecinas.
    await Promise.all(
      users.map((u, i) =>
        request(app)
          .post('/api/reservations')
          .set(u.auth)
          .send({ roomId, ...slot(3, 9 + i, 11 + i) }),
      ),
    );
    const activas = await prisma.reservation.findMany({
      where: { roomId, status: 'ACTIVE' },
      orderBy: { startAt: 'asc' },
    });
    expect(activas.length).toBeGreaterThan(0);
    for (let i = 1; i < activas.length; i++) {
      expect(activas[i].startAt.getTime()).toBeGreaterThanOrEqual(activas[i - 1].endAt.getTime());
    }
  });

  it('crear y cancelar a la vez no deja la BD inconsistente', async () => {
    const [a, b] = await Promise.all([createUser('USER', 'a@example.com'), createUser('USER', 'b@example.com')]);
    const first = await request(app).post('/api/reservations').set(a.auth).send({ roomId, ...slot(3, 10, 11) });
    const [cancelRes, bookRes] = await Promise.all([
      request(app).post(`/api/reservations/${first.body.id}/cancel`).set(a.auth),
      request(app).post('/api/reservations').set(b.auth).send({ roomId, ...slot(3, 10, 11) }),
    ]);
    expect(cancelRes.status).toBe(200);
    expect([201, 409]).toContain(bookRes.status);
    expect(await prisma.reservation.count({ where: { roomId, status: 'ACTIVE' } })).toBe(
      bookRes.status === 201 ? 1 : 0,
    );
  });
});
