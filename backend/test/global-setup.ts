import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';

// BD SQLite aislada para tests: se recrea desde las migraciones en cada corrida.
export default function setup() {
  for (const f of ['test.db', 'test.db-journal']) {
    rmSync(new URL(`../prisma/${f}`, import.meta.url), { force: true });
  }
  execSync('npx prisma migrate deploy', {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    stdio: 'pipe',
  });
}
