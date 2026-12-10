import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Usuarios de demostración. Cambiar las contraseñas fuera de desarrollo.
async function main() {
  const users = [
    { name: 'Administrador', email: 'admin@salas.local', password: 'Admin1234', role: 'ADMIN' as const },
    { name: 'Usuario Demo', email: 'usuario@salas.local', password: 'Usuario1234', role: 'USER' as const },
  ];
  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        name: u.name,
        email: u.email,
        role: u.role,
        passwordHash: await bcrypt.hash(u.password, 10),
      },
    });
  }
  // Salas de ejemplo: lunes a viernes 08:00-20:00, sábado 09:00-14:00, domingo cerrado.
  const week = [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, openTime: '08:00', closeTime: '20:00' }));
  week.push({ dayOfWeek: 6, openTime: '09:00', closeTime: '14:00' });
  const rooms = [
    { name: 'Laboratorio A', location: 'Edificio 1, planta baja', capacity: 24, equipment: ['PC-A01', 'PC-A02', 'PC-A03'] },
    { name: 'Laboratorio B', location: 'Edificio 1, piso 2', capacity: 16, equipment: ['PC-B01', 'PC-B02'] },
  ];
  for (const r of rooms) {
    if (await prisma.room.findUnique({ where: { name: r.name } })) continue;
    await prisma.room.create({
      data: {
        name: r.name,
        location: r.location,
        capacity: r.capacity,
        operatingHours: { create: week },
        equipment: { create: r.equipment.map((name) => ({ name, type: 'Computadora', serialNumber: `SN-${name}` })) },
      },
    });
  }
  console.log('Seed listo: admin@salas.local / Admin1234, usuario@salas.local / Usuario1234');
}

main().finally(() => prisma.$disconnect());
