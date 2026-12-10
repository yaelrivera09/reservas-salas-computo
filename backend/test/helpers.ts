import { prisma } from '../src/db.js';

export async function resetDb() {
  await prisma.reservation.deleteMany();
  await prisma.operatingHour.deleteMany();
  await prisma.equipment.deleteMany();
  await prisma.room.deleteMany();
  await prisma.user.deleteMany();
}
