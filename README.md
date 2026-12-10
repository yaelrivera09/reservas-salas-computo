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

## Interfaz

React + Vite (sin librerías de UI ni router, para mantenerla ligera). Navegación según el rol:

- **Todos:** *Salas* (horario y equipos), *Reservar* (sala completa o un equipo, con línea de tiempo de ocupación del día) y *Mis reservas* (editar horario, cancelar).
- **ADMIN:** *Todas las reservas*, *Administrar salas* (datos, horario semanal, equipos y su estado) y *Usuarios* (cambiar rol).

Decisiones de la UI:

- Las horas se capturan y muestran en la **zona horaria de la sala**, no en la del navegador, porque es la zona en la que el servidor valida el horario de operación. La conversión usa `Intl` (probada con horario de verano).
- Las reglas de negocio las decide el servidor; la UI solo muestra sus mensajes (409 solapamiento, 422 reglas), así no hay dos fuentes de verdad.
- En desarrollo Vite hace proxy de `/api` al puerto 3000. Token JWT en `localStorage`; un 401 cierra la sesión.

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
| POST | `/api/reservations` | Autenticado. Sala completa (`equipmentId` nulo) o un equipo |
| GET | `/api/reservations`, `/api/reservations/:id` | USER: solo las suyas. ADMIN: todas. Filtros: `roomId`, `equipmentId`, `status`, `from`, `to` (`userId` solo ADMIN) |
| PATCH | `/api/reservations/:id` | Dueño o ADMIN. Cambia horario y/o notas |
| POST | `/api/reservations/:id/cancel` | Dueño o ADMIN. Cancelación lógica |
| GET | `/api/rooms/:id/availability?from&to` | Autenticado. Horarios ocupados (sin datos personales), máx. 31 días |

### Reglas de las reservas

Códigos: `400` datos mal formados · `422` regla de negocio incumplida · `409` solapamiento o estado incompatible · `404` no existe (o no es tuya).

- Fechas ISO 8601 **con zona** (`2027-03-01T16:00:00Z`); se guardan en UTC.
- Fin posterior al inicio, no en el pasado, de 15 min a 4 h, con hasta 90 días de anticipación.
- Sala activa; equipo de esa sala y `AVAILABLE`.
- Dentro del horario de operación **en la zona horaria de la sala**, el mismo día local (no cruza medianoche).
- **Solapamiento:** intervalos `[inicio, fin)`, así que 10–12 y 12–13 no chocan. Una reserva de sala completa choca con cualquier reserva de la sala; una de equipo, con la sala completa o con ese equipo. Las canceladas no cuentan.
- **Concurrencia:** validar y escribir ocurre dentro de una transacción con exclusión mutua en proceso; un test lanza 10 peticiones simultáneas al mismo horario y exactamente una se crea. Con varias instancias del servidor habría que reforzarlo en BD (en PostgreSQL, `EXCLUDE USING gist`).

Autenticación con `Authorization: Bearer <token>` (JWT). El rol se consulta en BD en cada petición.

## Flujo de trabajo

`main` está protegida: solo se integra vía Pull Request (squash) desde ramas `feat/*`, `chore/*` o `docs/*`. CI corre lint, build y tests en cada PR.
