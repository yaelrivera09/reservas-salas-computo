# Diseño de base de datos

Motor: SQLite (vía Prisma). Fuente de verdad: [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma). Migraciones en `backend/prisma/migrations`.

## Diagrama entidad-relación

```mermaid
erDiagram
    User ||--o{ Reservation : realiza
    Room ||--o{ Equipment : contiene
    Room ||--o{ OperatingHour : "abre en"
    User ||--o{ PasswordReset : "solicita"
    Room ||--o{ Reservation : recibe
    Equipment |o--o{ Reservation : "reservado en"

    User {
        int id PK
        string name
        string email UK
        string passwordHash
        enum role "ADMIN | USER"
        datetime createdAt
        datetime deletedAt "nulo = cuenta activa"
        datetime passwordChangedAt "anula los tokens emitidos antes"
    }
    PasswordReset {
        int id PK
        int userId FK
        string tokenHash UK "SHA-256; el token nunca se guarda"
        datetime expiresAt "30 min"
        datetime usedAt "nulo = pendiente"
        datetime createdAt
    }
    Room {
        int id PK
        string name UK
        string location
        int capacity
        string description
        string timezone "IANA, default America/Mexico_City"
        int minMinutes "duracion minima de una reserva, default 15"
        int maxMinutes "duracion maxima de una reserva, default 240"
        boolean active
        datetime createdAt
    }
    Equipment {
        int id PK
        int roomId FK
        string name
        string type
        string serialNumber UK
        enum status "AVAILABLE | MAINTENANCE | RETIRED"
        datetime createdAt
    }
    OperatingHour {
        int id PK
        int roomId FK
        int dayOfWeek "0=domingo..6=sabado"
        string openTime "HH:mm local"
        string closeTime "HH:mm local"
    }
    Reservation {
        int id PK
        int userId FK
        int roomId FK
        int equipmentId FK "nulo = sala completa"
        datetime startAt "UTC"
        datetime endAt "UTC"
        enum status "ACTIVE | CANCELLED"
        string notes
        datetime createdAt
        datetime cancelledAt
    }
```

## Tablas

| Tabla | Propósito | Restricciones clave |
| --- | --- | --- |
| `User` | Usuarios y rol básico (`ADMIN` administra salas/equipos; `USER` reserva). | `email` único. |
| `PasswordReset` | Enlaces de recuperación de contraseña. | `tokenHash` único; se borra en cascada con la cuenta; índice `(userId, createdAt)` para limitar solicitudes por hora. |
| `Room` | Sala de cómputo. | `name` único; `timezone` para interpretar horarios; `minMinutes`/`maxMinutes` (múltiplos de 15, mínimo ≤ máximo) limitan la duración de sus reservas. |
| `Equipment` | Equipo dentro de una sala. | FK a `Room`; `serialNumber` único; `status` controla si es reservable. |
| `OperatingHour` | Horario de apertura por día de la semana. | Único `(roomId, dayOfWeek)`; sin fila = cerrado ese día. |
| `Reservation` | Reserva de una sala completa o de un equipo. | Índices por `(roomId, startAt, endAt)` y `(equipmentId, startAt, endAt)` para la consulta de solapamiento. |

## Decisiones

- **Sala completa vs. equipo:** `equipmentId` nulo reserva toda la sala; con valor reserva solo ese equipo. `roomId` se guarda siempre, lo que simplifica consultar la ocupación de una sala.
- **Regla de solapamiento:** dos reservas `ACTIVE` chocan si `a.startAt < b.endAt AND a.endAt > b.startAt` (intervalos semiabiertos `[inicio, fin)`; 10–11 y 11–12 no chocan) y además:
  - la nueva es de sala completa y existe otra **de sala completa** (las reservas de equipos no la bloquean: esos equipos simplemente no estarán disponibles para quien reserva la sala), o
  - la nueva es de un equipo y existe una de sala completa o del mismo equipo (con la sala reservada no se puede apartar ningún equipo).

  La regla es asimétrica a propósito y se aplica igual al editar una reserva.
- **SQLite sin exclusion constraint:** la validación se hace en código dentro de una transacción. SQLite serializa las escrituras, lo que evita la condición de carrera entre dos reservas simultáneas. En PostgreSQL se reforzaría con `EXCLUDE USING gist` sobre `tstzrange`.
- **Fechas en UTC:** `startAt`/`endAt` se guardan en UTC. Los horarios de operación son hora local de la sala (`Room.timezone`), por lo que al validar se convierte la reserva a esa zona (incluye cambios de horario de verano).
- **Cancelación lógica:** cancelar cambia `status` a `CANCELLED` y registra `cancelledAt`; se conserva el historial y el slot queda libre.
- **Contraseñas: tokens de un solo uso y sesiones revocables:** el enlace de recuperación lleva 256 bits aleatorios y en la base solo se guarda su hash, así que una copia de la base no permite restablecer cuentas. Un enlace usado o reemplazado se marca con `usedAt` (no se borra) para que siga contando en el límite de 3 solicitudes por hora. Los JWT no se pueden invalidar uno por uno, por eso `User.passwordChangedAt` cierra todas las sesiones emitidas antes del cambio (se compara en segundos con el `iat` del token).
- **Cuentas: eliminación lógica (`User.deletedAt`):** `Reservation.userId` es obligatorio y se protege el historial, así que una cuenta no se borra de la tabla: se cancelan sus reservas activas futuras y se anonimiza (nombre «Cuenta eliminada», correo y contraseña inutilizados, `deletedAt` con la fecha). Se conservan las reservas pasadas y canceladas. Las cuentas eliminadas no aparecen en listados ni pueden iniciar sesión, y su correo queda libre.
- **Borrado restringido:** no se puede borrar una sala, equipo o usuario con reservas (`onDelete: Restrict`); se desactiva (`active`, `status = RETIRED`). Los horarios sí se eliminan en cascada con la sala. Una sala **sin reservas** sí se puede borrar: la API borra en una transacción sus equipos, su horario y la sala (sin reservas no hay historial que proteger).
- **Enums nativos de Prisma** para `Role`, `EquipmentStatus` y `ReservationStatus`.
- **Un bloque por día** en `OperatingHour`: suficiente para el alcance; horarios partidos (p. ej. cerrar a mediodía) quedan como mejora futura.
