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
  console.log('Seed listo: admin@salas.local / Admin1234, usuario@salas.local / Usuario1234');
}

main().finally(() => prisma.$disconnect());
