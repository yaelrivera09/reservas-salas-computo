# Reservas de Salas de Cómputo

API REST (Express + Prisma + SQLite) e interfaz (React + Vite) para gestionar reservas de salas de cómputo y sus equipos.

> Documentación en construcción: el esquema de BD, el diagrama de flujo y las decisiones de diseño se agregan en PRs posteriores.

## Estructura

```
backend/   API Express + TypeScript (Vitest + Supertest)
frontend/  React + Vite + TypeScript
docs/      Esquema de BD, diagrama de flujo, prompts de IA
```

## Base de datos

Esquema, diagrama ER y reglas de solapamiento en [docs/schema.md](docs/schema.md).

## Levantar el proyecto

Requisitos: Node.js 22+.

```bash
npm install
cp backend/.env.example backend/.env      # en PowerShell: Copy-Item backend/.env.example backend/.env
npm run db:migrate -w backend             # crea la BD SQLite y genera Prisma Client
npm run db:seed -w backend                # usuarios demo (admin@salas.local / Admin1234)
npm run dev:api   # API en http://localhost:3000  (GET /api/health)
npm run dev:web   # UI en http://localhost:5173 (proxy /api -> :3000)
```

## Scripts

| Comando         | Descripción                        |
| --------------- | ---------------------------------- |
| `npm run lint`  | ESLint sobre backend y frontend    |
| `npm run build` | Compila backend y frontend         |
| `npm test`      | Tests del backend                  |

## API

| Método | Ruta | Acceso |
| --- | --- | --- |
| POST | `/api/auth/register` | Público (crea rol `USER`) |
| POST | `/api/auth/login` | Público |
| GET | `/api/users/me` | Autenticado |
| GET | `/api/users` | `ADMIN` |
| PATCH | `/api/users/:id/role` | `ADMIN` |

| GET | `/api/rooms`, `/api/rooms/:id` | Autenticado (USER solo ve salas activas) |
| POST | `/api/rooms` | `ADMIN` |
| PATCH / DELETE | `/api/rooms/:id` | `ADMIN` (DELETE solo si no tiene equipos ni reservas) |
| PUT | `/api/rooms/:id/hours` | `ADMIN` (reemplaza el horario semanal; días omitidos = cerrado) |
| GET | `/api/rooms/:roomId/equipment`, `/api/equipment/:id` | Autenticado (USER no ve equipos `RETIRED`) |
| POST | `/api/rooms/:roomId/equipment` | `ADMIN` |
| PATCH / DELETE | `/api/equipment/:id` | `ADMIN` (mantenimiento/baja bloqueados con reservas futuras; DELETE solo sin reservas) |

Autenticación con `Authorization: Bearer <token>` (JWT). El rol se consulta en BD en cada petición.

## Flujo de trabajo

`main` está protegida: solo se integra vía Pull Request (squash) desde ramas `feat/*`, `chore/*` o `docs/*`. CI corre lint, build y tests en cada PR.
