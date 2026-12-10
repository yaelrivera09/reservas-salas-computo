import bcrypt from 'bcryptjs';
import type { Role } from '@prisma/client';
import { signToken } from '../src/auth.js';
import { prisma } from '../src/db.js';

export async function resetDb() {
  await prisma.reservation.deleteMany();
  await prisma.operatingHour.deleteMany();
  await prisma.equipment.deleteMany();
  await prisma.room.deleteMany();
  await prisma.user.deleteMany();
}

// Sala en America/Mexico_City (UTC-6 fijo) abierta todos los días de 08:00 a 20:00 (hora local).
export async function createOpenRoom(name = 'Lab') {
  return prisma.room.create({
    data: {
      name,
      capacity: 20,
      operatingHours: {
        create: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openTime: '08:00', closeTime: '20:00' })),
      },
    },
  });
}

// Intervalo ISO (UTC) dentro de `daysAhead` días, de startHour a endHour en hora local de México.
// Admite decimales (10.5 = 10:30).
export function slot(daysAhead: number, startHour: number, endHour: number) {
  const now = new Date();
  const at = (h: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysAhead, 0, 0, 0) + (h + 6) * 3600 * 1000);
  return { startAt: at(startHour).toISOString(), endAt: at(endHour).toISOString() };
}

// Crea un usuario directamente en la BD y devuelve su token (para probar endpoints protegidos).
export async function createUser(role: Role = 'USER', email = `${role.toLowerCase()}@example.com`) {
  const user = await prisma.user.create({
    data: { name: `Test ${role}`, email, passwordHash: await bcrypt.hash('secreto123', 4), role },
  });
  return { user, token: signToken(user), auth: { Authorization: `Bearer ${signToken(user)}` } };
}
