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

// Crea un usuario directamente en la BD y devuelve su token (para probar endpoints protegidos).
export async function createUser(role: Role = 'USER', email = `${role.toLowerCase()}@example.com`) {
  const user = await prisma.user.create({
    data: { name: `Test ${role}`, email, passwordHash: await bcrypt.hash('secreto123', 4), role },
  });
  return { user, token: signToken(user), auth: { Authorization: `Bearer ${signToken(user)}` } };
}
