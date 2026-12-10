# Reservas de Salas de Cómputo

API REST e interfaz web para gestionar la reserva de salas de cómputo y sus equipos: alta de salas con horario de operación, equipos por sala, y reservas con validación de horarios, solapamientos y permisos por rol.

**Stack:** Node.js · Express · Prisma · SQLite · TypeScript · React · Vite · Vitest/Supertest · GitHub Actions.

## Contenido

1. [Levantar el proyecto](#levantar-el-proyecto)
2. [Diagrama de flujo](#diagrama-de-flujo)
3. [Base de datos](#base-de-datos)
4. [Decisiones de diseño](#decisiones-de-diseño)
5. [API](#api)
6. [Reglas de las reservas y casos límite](#reglas-de-las-reservas-y-casos-límite)
7. [Interfaz](#interfaz)
8. [Pruebas](#pruebas)
9. [Cómo usé la IA](#cómo-usé-la-ia)
10. [Flujo de trabajo en GitHub](#flujo-de-trabajo-en-github)
11. [Limitaciones y mejoras futuras](#limitaciones-y-mejoras-futuras)

## Levantar el proyecto

Requisitos: **Node.js 22 o superior** y npm. No se necesita instalar ninguna base de datos (SQLite es un archivo local).

```bash
git clone https://github.com/yaelrivera09/reservas-salas-computo.git
cd reservas-salas-computo
npm install

# Configuración (en PowerShell: Copy-Item backend/.env.example backend/.env)
cp backend/.env.example backend/.env

# Base de datos: crea el archivo SQLite, aplica las migraciones y genera Prisma Client
npm run db:migrate -w backend

# Datos de demostración: 2 usuarios y 2 salas con equipos y horarios
npm run db:seed -w backend

# En dos terminales:
npm run dev:api   # API  → http://localhost:3000  (GET /api/health)
npm run dev:web   # UI   → http://localhost:5173  (Vite hace proxy de /api al puerto 3000)
```

Usuarios de demostración (solo para desarrollo; cámbialos fuera de él):

| Rol | Correo | Contraseña |
| --- | --- | --- |
| Administrador | `admin@salas.local` | `Admin1234` |
| Usuario | `usuario@salas.local` | `Usuario1234` |

Cualquiera puede además registrarse desde la pantalla de login; el registro público siempre crea rol `USER`.

Variables de `backend/.env`: `DATABASE_URL` (ruta SQLite), `JWT_SECRET` (**obligatorio en producción**: con `NODE_ENV=production` el servidor no arranca si falta o conserva el valor de ejemplo; **cámbialo** en cualquier entorno compartido), `CORS_ORIGIN` (orígenes del navegador permitidos, por defecto `http://localhost:5173`), `PORT`, `APP_URL` y las `SMTP_*` (correo, opcionales). Medidas de seguridad y estado de las dependencias: [docs/seguridad.md](docs/seguridad.md).

> **Recuperar la contraseña en desarrollo.** Sin `SMTP_HOST` configurado la aplicación **no envía correos**: el enlace de recuperación (con su código) **se imprime en la consola de la API**, la terminal donde corre `npm run dev:api`. Para recuperar una cuenta:
>
> 1. En el inicio de sesión pulsa **¿Olvidaste tu contraseña?** y escribe el correo de la cuenta.
> 2. Mira la consola de la API: aparece un bloque `CORREO (modo desarrollo…)` con una línea `http://localhost:5173/?reset=<código>`.
> 3. Abre ese enlace, o pega el enlace (o solo el código) en el formulario de **Nueva contraseña**, y elige la contraseña nueva.
>
> El enlace sirve una vez y vence a los 30 minutos. Si no tienes acceso a esa consola, un administrador puede generarlo desde *Usuarios → Restablecer contraseña*. Con `SMTP_HOST` definido, el mismo mensaje se envía por correo y ya no se imprime.

Otros comandos:

| Comando | Descripción |
| --- | --- |
| `npm test` | Tests del backend (usa una BD SQLite aislada que se recrea en cada corrida) |
| `npm run lint` | ESLint sobre backend y frontend |
| `npm run build` | Compila backend y frontend |

## Diagrama de flujo

Diagrama hecho a mano de la lógica principal del proceso de reserva:

![Diagrama de flujo del proceso de reserva](docs/diagrama-flujo.png)

En palabras, `POST /api/reservations` sigue este orden y se detiene en el primer fallo:

1. **Autenticación:** token válido y usuario existente (`401` si no).
2. **Forma de los datos:** fechas ISO con zona, ids enteros (`400`).
3. **Reglas de fecha:** fin > inicio, no en el pasado, hasta 90 días de anticipación (`422`). La duración mínima y máxima las define cada sala (se comprueban en el paso 4, cuando ya se conoce la sala).
4. **Sala y equipo:** sala activa; equipo de esa sala y `AVAILABLE` (`404`/`422`).
5. **Horario de operación** en la zona de la sala: día abierto, dentro de apertura–cierre, sin cruzar medianoche (`422`).
6. **Solapamiento** con reservas activas, dentro de una transacción con exclusión mutua (`409`).
7. **Se crea** la reserva `ACTIVE` (`201`).

## Base de datos

Seis tablas (`User`, `Room`, `Equipment`, `OperatingHour`, `Reservation` y `PasswordReset`) con diagrama ER, restricciones y razonamiento en **[docs/schema.md](docs/schema.md)**. La fuente de verdad es [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma); las migraciones están versionadas en `backend/prisma/migrations`.

## Decisiones de diseño

| Decisión | Por qué |
| --- | --- |
| **SQLite + Prisma** | Cero instalación para quien evalúe; Prisma da tipado, migraciones y transacciones. El costo es que SQLite no tiene *exclusion constraints* (ver abajo). |
| **Intervalos `[inicio, fin)`** | Dos reservas contiguas (10–12 y 12–13) no chocan; es la convención estándar y evita falsos conflictos. |
| **Sala completa y equipo en la misma tabla** (`equipmentId` nulo = sala completa) | Un solo modelo y una sola consulta de solapamiento. La regla es asimétrica: mientras la sala completa está reservada no se puede apartar ningún equipo, pero la sala completa sí se puede reservar aunque haya equipos apartados (esos equipos no estarán disponibles para quien la reserva y la interfaz se lo avisa). |
| **Fechas en UTC, horario en la zona de la sala** | Cada sala tiene su `timezone` IANA y el horario de apertura se evalúa en hora local con `Intl`, incluyendo horario de verano. La UI muestra también la hora de la sala, no la del navegador. |
| **Validar y escribir bajo un candado en proceso + transacción** | Evita que dos peticiones simultáneas pasen la validación a la vez. Un test lo demuestra (y falla si se quita el candado). |
| **Cancelación lógica** | Se conserva el historial; las canceladas no ocupan horario. No se borran salas/equipos con reservas: se desactivan o se dan de baja. |
| **Rol leído de la BD en cada petición, no del token** | Un cambio de rol o una baja de usuario aplican de inmediato. |
| **Registro público siempre `USER`** | El cliente no puede auto-asignarse `ADMIN`; los admins se asignan por otro admin o por el seed. |
| **`404` en reservas ajenas** | No se revela que existen. El `409` por solapamiento devuelve solo el rango en conflicto, sin datos de otros usuarios. |
| **Códigos HTTP con significado** | `400` formato · `422` regla de negocio · `409` conflicto de estado · `404` no existe · `403` sin permiso · `401` sin sesión. |
| **Validación con Zod** | Un único lugar por endpoint para forma y tipos; errores de campo legibles. |
| **El servidor decide; la UI solo ayuda** | La UI hace comprobaciones ligeras (solapamiento, ventana horaria) para no proponer ni enviar lo que se sabe inválido, pero la autoridad es el servidor y se muestran sus errores. |

Tres decisiones merecen más explicación, porque son las que más se discuten:

### Sala completa frente a equipo: una regla asimétrica

La regla es: **una reserva de sala completa choca solo con otra de sala completa; una reserva de equipo choca con la sala completa o con ese mismo equipo.** El conflicto va en un solo sentido.

- **Con la sala reservada no se puede apartar un equipo.** Ese equipo está dentro de un espacio ya comprometido con otra persona; permitirlo sería prometer dos veces el mismo recurso.
- **Con un equipo apartado, la sala completa sí se puede reservar.** Un equipo ocupado no impide usar el aula con los demás. La persona que reserva la sala ve qué equipos no estarán disponibles, tanto en la interfaz (antes de reservar y en el resumen) como en la API, y decide con esa información.
- **No fue la primera versión.** Empezó siendo simétrica (se bloqueaban mutuamente) y se cambió tras una revisión funcional. La simétrica es más simple y estricta; se eligió la asimétrica porque evita que un solo equipo apartado inutilice una sala entera.
- **El costo:** quien reserva la sala puede encontrarse con equipos usados por otra persona. Se mitiga avisando; no se impide. Si el negocio exigiera exclusividad total de la sala, en el servidor el cambio está concentrado en la cláusula `where` de `assertNoOverlap`; la interfaz replica la regla en sus comprobaciones previas y habría que ajustarla también. Los tests de `reservations.room-vs-equipment.test.ts` indican qué comportamientos cambian.

### Exclusión mutua en proceso, y su límite con varias instancias

Crear, editar y cancelar una reserva (y, desde el último cambio, desactivar una sala o reemplazar su horario) **validan y escriben bajo un mismo candado** dentro de una transacción de Prisma.

- **Por qué hace falta:** SQLite serializa las *escrituras*, pero «comprobar que no hay solapamiento y luego insertar» son dos pasos. Sin candado, dos peticiones simultáneas pueden pasar la comprobación a la vez y crear una doble reserva. Un test lanza 10 peticiones al mismo horario y exige exactamente 1 reserva y 9 `409`; al quitar el candado a propósito, falla.
- **El límite:** el candado vive **dentro de un proceso de Node** (una cadena de promesas en memoria). Con **dos o más instancias** del servidor (varios procesos, un clúster, réplicas detrás de un balanceador), cada una tiene su propio candado y dos peticiones en procesos distintos podrían volver a pasar la comprobación a la vez. Este proyecto se ejecuta como una sola instancia, y por eso es suficiente.
- **Cómo se reforzaría:** en PostgreSQL, con una restricción `EXCLUDE USING gist` sobre `tstzrange` (la propia base impide el solapamiento); o con transacciones serializables y reintento, o con un candado distribuido.
- **Otro costo:** el candado es global, así que serializa las reservas de *todas* las salas. A esta escala no se nota; un candado por sala sería el siguiente paso.

### Eliminación lógica de cuentas

Borrar una cuenta **no elimina la fila**: se anonimiza.

- **Por qué:** cada reserva pertenece a una persona (`Reservation.userId`) y el historial de las salas debe conservarse. Borrar la fila rompería esa relación o arrastraría las reservas pasadas.
- **Qué ocurre:** se cancelan sus reservas activas futuras (el horario queda libre); el nombre pasa a «Cuenta eliminada», el correo a una dirección inutilizable y la contraseña a un valor aleatorio; se marca `deletedAt`. Las reservas pasadas quedan como registro **anónimo**. El correo original queda libre para volver a registrarse.
- **Efectos inmediatos:** la cuenta no aparece en los listados, no puede iniciar sesión ni recuperar su contraseña, y su token deja de servir al instante (el rol y el estado se leen de la base en cada petición).
- **Protecciones:** la única persona administradora no se puede eliminar (`409`); eliminar la propia cuenta exige la contraseña (`403` si no coincide, para no cerrar la sesión por un error de tecleo); un administrador no se elimina a sí mismo desde *Usuarios* (`400`).
- **Lo que no hace:** no es reversible (no hay restaurar) y no borra copias de seguridad ni registros fuera de la base. Conservar datos anónimos de uso es una decisión deliberada para el historial.

## API

Autenticación con `Authorization: Bearer <token>` (JWT, 8 h). Todas las rutas, salvo `register`, `login`, `forgot` y `reset`, la requieren.

| Método | Ruta | Acceso |
| --- | --- | --- |
| POST | `/api/auth/register` | Público (crea rol `USER`) |
| POST | `/api/auth/login` | Público |
| POST | `/api/auth/forgot` | Público. Body `{ "email" }`. Responde siempre `200` con el mismo mensaje, exista o no la cuenta |
| POST | `/api/auth/reset` | Público. Body `{ "token", "password" }`. `400` si el enlace no es válido, ya se usó o venció |
| GET | `/api/users/me` | Autenticado |
| POST | `/api/users/me/password` | Autenticado. Body `{ "currentPassword", "newPassword" }`; `403` si la actual no coincide. Devuelve un token nuevo |
| POST | `/api/users/:id/reset-password` | `ADMIN`. Genera un enlace de restablecimiento para otra cuenta (no la propia: `400`) |
| GET | `/api/users` | `ADMIN` |
| PATCH | `/api/users/:id/role` | `ADMIN` (no puede quitarse su propio rol) |
| DELETE | `/api/users/me` | Autenticado (cualquier rol). Body `{ "password" }` como confirmación; `403` si no coincide. Elimina mi cuenta |
| DELETE | `/api/users/:id` | `ADMIN`. Elimina la cuenta de otra persona (no la propia: `400`) |

| GET | `/api/rooms`, `/api/rooms/:id` | Autenticado (USER solo ve salas activas) |
| POST | `/api/rooms` | `ADMIN`. Acepta `minMinutes`/`maxMinutes` (duración de las reservas) y `operatingHours` y `equipment` opcionales: sala, horario y equipos se crean juntos o no se crea nada |
| PATCH / DELETE | `/api/rooms/:id` | `ADMIN`. DELETE: con reservas (incluido historial) responde `409` con `{ reservations, active }`; sin reservas borra la sala junto con sus equipos y horario |
| PUT | `/api/rooms/:id/hours` | `ADMIN` (reemplaza el horario semanal; días omitidos = cerrado) |
| GET | `/api/rooms/:id/availability?from&to` | Autenticado. Horarios ocupados sin datos personales, máx. 31 días |
| GET | `/api/rooms/:roomId/equipment`, `/api/equipment/:id` | Autenticado (USER no ve equipos `RETIRED`) |
| POST | `/api/rooms/:roomId/equipment` | `ADMIN` |
| PATCH / DELETE | `/api/equipment/:id` | `ADMIN` (mantenimiento/baja bloqueados con reservas futuras; DELETE solo sin reservas) |
| POST | `/api/reservations` | Autenticado. Sala completa (`equipmentId` nulo) o un equipo |
| GET | `/api/reservations`, `/api/reservations/:id` | USER: solo las suyas. ADMIN: todas. Filtros: `roomId`, `equipmentId` (un id, o `room` = solo sala completa), `status`, `from`, `to` (`userId` solo ADMIN). Orden `sort`: `upcoming` (por defecto: las próximas a ocuparse primero, luego las pasadas), `created_desc` o `created_asc` (por fecha en que se hizo la reserva) |
| PATCH | `/api/reservations/:id` | Dueño o ADMIN. Cambia horario y/o notas |
| POST | `/api/reservations/:id/cancel` | Dueño o ADMIN. Cancelación lógica |

Eliminar una cuenta es **lógico**: se cancelan sus reservas activas futuras (el horario queda libre), la cuenta se anonimiza («Cuenta eliminada», correo y contraseña inutilizados) y se conserva el registro de sus reservas pasadas para el historial de las salas. El correo queda libre para volver a registrarse y el token anterior deja de funcionar al instante. Nunca se elimina a la única persona administradora (`409`).

### Contraseñas: cambio y recuperación

- **Cambiar** (*Mi cuenta*): se pide la contraseña actual. La nueva debe ser distinta y cumplir la misma regla que el registro (8 a 72 caracteres). Al cambiarla **se cierran las demás sesiones** (el token se compara con `passwordChangedAt`) y la sesión actual sigue con un token nuevo.
- **Olvidé mi contraseña** (pantalla de inicio de sesión): se envía un enlace por correo.
  - El token son 256 bits aleatorios, **solo se guarda su hash**, vence en 30 minutos y sirve **una vez**. Pedir otro enlace anula el anterior.
  - `forgot` responde igual exista o no el correo, para no revelar qué cuentas están registradas; también se calla si falla el envío. Máximo 3 solicitudes por hora y cuenta, y 50 peticiones por 15 min y IP a `/api/auth` (`429`).
- **Plan B sin correo** (*Usuarios*, solo administrador): *Restablecer contraseña* genera el mismo enlace y se muestra solo al administrador, que se lo entrega a la persona. Al usarlo se cierran sus sesiones.
- **Correo en desarrollo:** sin `SMTP_HOST` en `backend/.env`, el correo **se imprime en la consola de la API** (la terminal de `npm run dev:api`) y el enlace con el código se copia de ahí; los pasos están en [Levantar el proyecto](#levantar-el-proyecto). Para enviar correos de verdad define `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`, y `APP_URL` con la dirección pública de la interfaz.

Ejemplo:

```bash
TOKEN=$(curl -s localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"usuario@salas.local","password":"Usuario1234"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

curl -s localhost:3000/api/reservations -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"roomId":1,"startAt":"2027-03-01T16:00:00Z","endAt":"2027-03-01T17:00:00Z"}'
```

## Reglas de las reservas y casos límite

- Fechas ISO 8601 **con zona** (`2027-03-01T16:00:00Z`); se guardan en UTC.
- Fin posterior al inicio, no en el pasado, con hasta 90 días de anticipación.
- **Duración mínima y máxima por sala:** las define el administrador al crear o editar la sala (`minMinutes`/`maxMinutes`: múltiplos de 15 min, entre 15 min y 12 h, mínimo ≤ máximo; por defecto 15 min a 4 h). Aplican a reservas nuevas y a ediciones; cambiar los límites no invalida las reservas ya hechas. El error indica el límite de esa sala.
- Sala activa; equipo de esa sala y `AVAILABLE`.
- Dentro del horario de operación **en la zona de la sala**, el mismo día local. Se compara con segundos: terminar a las 20:00:30 con cierre a las 20:00 se rechaza.
- **Solapamiento:** una reserva de **sala completa** choca solo con otra de sala completa; una de **equipo** choca con la sala completa o con ese mismo equipo. Es decir: con la sala reservada no se puede apartar ningún equipo, pero si un equipo ya estaba apartado la sala sí se puede reservar (ese equipo no estará disponible para quien la reserva). Las canceladas no cuentan. Se aplica igual al editar una reserva.
- **Editar** una reserva no choca consigo misma; no se edita una reserva ya iniciada, cancelada o cuyo equipo pasó a mantenimiento.
- **Cancelar** dos veces o una reserva ya finalizada devuelve `409`.
- Un equipo no puede pasar a mantenimiento/baja con reservas futuras activas; una sala o equipo con historial no se borra.
- **Desactivar una sala** (`PATCH active=false`) con reservas `ACTIVE` futuras responde `409` con la cantidad y la lista. Las canceladas y las que ya terminaron no cuentan; una reserva en curso sí. Solo se comprueba al pasar de activa a inactiva: editar otros campos o reactivar no se bloquea, y si el `409` salta no se aplica ningún cambio de la petición.
- **Reemplazar el horario de operación** (`PUT /api/rooms/:id/hours`) responde `409` únicamente con las reservas futuras que **quedarían fuera** del nuevo horario, cada una con su motivo («cerrada ese día», «fuera del horario…»); el horario anterior no cambia. Usa la misma validación que al reservar (zona de la sala, mismo día local, `[apertura, cierre)`), de modo que no puede haber dos criterios distintos.
- Ese `409` trae `details: { count, timezone, reservations, truncated }`: cada elemento incluye `id`, `startAt`, `endAt`, `equipmentId`, `equipmentName`, `userName` y, en el horario, `reason`; la lista se recorta a 50 y `count` es siempre el total. La interfaz lo muestra con el sistema de alertas, con las horas en la zona de la sala.
- **Fuera de alcance:** cambiar la **zona horaria** de una sala reinterpreta su horario y podría dejar reservas fuera; esa comprobación no existe todavía.
- **Concurrencia:** 10 peticiones simultáneas al mismo horario producen exactamente 1 reserva y 9 respuestas `409`.

## Interfaz

React + Vite, sin librerías de UI ni router (para mantenerla ligera y explicable). Navegación según el rol:

- **Todos:** *Salas* (horario y equipos), *Reservar* (sala completa o un equipo, con línea de tiempo de ocupación del día) y *Mis reservas* (editar horario, cancelar).
- **ADMIN:** *Todas las reservas*, *Administrar salas* (datos, horario semanal, equipos y su estado) y *Usuarios* (cambiar rol).

**Diseño visual:** minimalista con *liquid glass* (superficies translúcidas con desenfoque, borde fino y reflejo superior) sobre fondos de manchas verdes, paleta **verde bosque + crema** y **modo día / noche** con un selector en la barra superior y en el login. El modo elegido se guarda en el navegador y, si no se eligió, se usa el del sistema; un pequeño script en `index.html` lo aplica antes de pintar para evitar parpadeos. Todo el estilo sale de *tokens* en `frontend/src/theme.css` (colores, cristal, radios): cambiar de modo es cambiar `data-theme` en `<html>`. Hay alternativas para navegadores sin `backdrop-filter` y para quien pide menos transparencia o menos movimiento. Los contrastes texto/fondo cumplen WCAG AA (≥ 4,5:1) en ambos modos (medido, no a ojo).

Token JWT en `localStorage`; un `401` cierra la sesión. Tema claro/oscuro según el sistema. Al iniciar sesión siempre se abre *Salas*, también si se cambia de usuario.

Pantalla *Reservar*:

- Por defecto propone **hoy** (si aún quedan horarios) y siempre el **hueco libre más cercano**: la apertura o, si es hoy, la próxima franja de 15 min. Mientras no se toquen las horas, la propuesta se recalcula sola al cambiar sala, fecha o equipo, y tras reservar salta al siguiente hueco.
- La barra de disponibilidad muestra **solo desde la hora actual en adelante** cuando la fecha es hoy.
- **Una sola barra de disponibilidad, la de lo que se elige** en «Qué reservar» (la sala completa o un equipo), más una pista aparte con **Tu selección**, para que nunca se tapen entre sí. En la barra de un equipo se ve lo que lo bloquea (sus reservas y las de la sala completa). En la barra de la sala completa, los equipos apartados aparecen en ámbar como aviso: no impiden reservarla. Los equipos en mantenimiento aparecen en la lista como no seleccionables.
- Al reservar la sala completa se avisa qué equipos **no estarán disponibles** en ese horario (reservados por otras personas o en mantenimiento), antes de reservar y de nuevo en el resumen.
- Una selección que choca se marca con trama roja y bloquea el botón; si se intenta apartar un equipo con la sala completa reservada, el mensaje lo dice con claridad.
- Al pasar el cursor (o enfocar con teclado) sobre un bloque se ve su horario; debajo hay también la lista en texto para pantallas táctiles.
- Al reservar aparece un **resumen** de la reserva y la barra se actualiza al instante.
- La sala y la fecha elegidas se recuerdan al cambiar de pestaña.
- Las fechas se escriben y se muestran en **DD/MM/AAAA** con un campo propio (máscara que inserta las diagonales, valida fechas reales como 31/02 o años bisiestos, y un botón de calendario), porque el `<input type="date">` nativo cambia de formato según el navegador.
- **Administrar salas** abre con la **lista de salas ya creadas** (con ubicación, capacidad y duración de reservas); el alta se hace con el botón flotante **«Crear sala»**, abajo a la derecha, que abre el formulario completo (datos, duración mínima y máxima de las reservas, horario semanal y equipos). Al crear la sala el formulario se cierra; si el servidor la rechaza, se conserva lo escrito.
- **Un solo estilo de alertas para todo el sistema** (`components/notify.tsx`): confirmaciones, éxitos y errores del servidor se muestran como la ventana de «borrar sala» (icono, título, mensaje y botones). El título sale del código HTTP, los mismos del diagrama de flujo (401 No autenticado, 400 Datos no válidos, 409 conflicto, 422 no se puede completar…), y los errores de validación listan los campos. Los avisos en vivo mientras se ajusta el horario (p. ej. «se solapa») siguen siendo en línea para no interrumpir.
- Al **borrar una sala** se pide confirmación; si tiene reservas la alerta explica cuántas tiene y ofrece **Desactivar sala**, y si se borra aparece una alerta de éxito con lo eliminado. Junto a «Borrar sala» hay también un botón **Desactivar/Activar sala**.
- **Mi cuenta** (todos los roles): datos básicos, **Cambiar contraseña** y **Borrar mi cuenta**, que avisa cuántas reservas activas se cancelarán y pide la contraseña. El administrador además puede **eliminar la cuenta de otras personas** desde *Usuarios*, con confirmación y el mismo aviso.
- En **Todas las reservas / Mis reservas** se puede **ordenar** (próximas a ocuparse, o por fecha de creación: más recientes / más antiguas) y **filtrar** por sala, por equipo (o solo sala completa) y por estado. El filtro de equipo depende de la sala elegida; la tabla muestra cuándo se creó cada reserva y un botón «Quitar filtros».
- Los **equipos se muestran como una matriz de recuadros** (verde = disponible, rojo = mantenimiento, gris rayado = de baja). Al pulsar uno, el administrador ve sus datos y las acciones: marcar disponible, poner en mantenimiento, dar de baja o borrar; los usuarios ven su estado y tipo.
- Al **crear una sala** (administración) se define de una vez el horario semanal y el número de equipos, con una cuadrícula verde/roja para marcar cuáles no están disponibles.

## Pruebas

```bash
npm test
```

Tests de integración del backend (Vitest + Supertest) sobre una BD SQLite aislada: autenticación y permisos, CRUD de salas/horarios/equipos, validación de reservas, solapamientos (incluidos contiguos y sala completa vs. equipo), edición y cancelación, zonas horarias y concurrencia. En el frontend, tests unitarios (Vitest) de la lógica pura de horarios (hueco libre más cercano, ventana desde la hora actual, validación de la selección, solapamientos) y de la conversión de zonas horarias con horario de verano. Las pantallas se verificaron manualmente en el navegador; no hay tests de componentes ni end-to-end.

## Cómo usé la IA

Usé Claude (Claude Code) como par de programación en todo el desarrollo, trabajando **una rama y un PR por funcionalidad**, con prompts acotados y revisando lo generado antes de aceptarlo. El registro completo, con el prompt, lo que generó y lo que corregí, está en **[docs/ia-prompts.md](docs/ia-prompts.md)**. Lo más relevante:

- **Definir antes de programar:** se acordaron el stack, el flujo de ramas y las reglas de negocio/casos límite (solapamiento, zona horaria, concurrencia) antes de escribir código.
- **Correcciones mías sobre lo generado:** el middleware de roles leía el rol del token (quedaba obsoleto tras un cambio de rol): ahora consulta la BD; el solapamiento y el horario se afinaron con casos límite (contiguos, segundos, medianoche, horario de verano); los números de serie vacíos chocaban con la restricción única.
- **Verificar que los tests tienen dientes:** quité el candado de concurrencia a propósito y comprobé que el test fallaba; verifiqué la conversión de zonas horarias del cliente con casos de horario de verano en un script aparte.
- **Errores propios, detectados y corregidos:** un commit mal etiquetado por un problema de comillas (se reescribió la rama antes de fusionar) y una restauración de archivo que corrompió acentos (se recuperó desde git). Quedaron anotados.
- **Verificación real:** además de los tests, probé en el navegador el flujo completo contra el servidor en ejecución.
- **Lo que se corrigió o se rechazó de lo generado:** la suposición de que `backend/.env` llegaba a la configuración (la IA incluso la había documentado; al comprobarla era falsa), `npm audit fix --force` (habría aplicado dos saltos de versión mayores de golpe), el primer punto de corte del menú móvil (al medirlo resultó corto) y un test antiguo que fijaba la regla anterior (se actualizó con una explicación, no se dejó fallar ni se borró). Los casos concretos y el porqué están en las entradas 19 a 22 de [docs/ia-prompts.md](docs/ia-prompts.md).

## Flujo de trabajo en GitHub

`main` está protegida: solo se integra vía Pull Request (squash merge), la regla vale también para administradores y no admite *force-push* ni borrado de la rama. Cada cambio se hace en su propia rama por funcionalidad (`chore/*`, `docs/*`, `feat/*`, `fix/*`), con commits pequeños en formato *Conventional Commits*, y cada PR corre lint, build y tests en GitHub Actions antes de integrarse.

**Una sola excepción, y es el inicio:** el único commit que entró directo a `main` es el **commit inicial** (`README.md` y `.gitignore`). Era inevitable: una rama protegida solo puede protegerse cuando ya existe, así que había que crear `main` y publicarla antes de activar la protección. Desde entonces, **todos los cambios entraron por PR**: más de 20 PRs fusionados con squash, sin commits de merge y sin ningún push directo. Se puede comprobar en el historial:

```bash
git log --first-parent --format="%h %s" main   # el único commit sin «(#N)» es el inicial
git rev-list --merges --count main             # 0: no hay commits de merge
```

La lista completa de ramas y PRs está en [Pull requests](https://github.com/yaelrivera09/reservas-salas-computo/pulls?q=is%3Apr+is%3Amerged). Hubo una única reescritura de historia, con permiso explícito y en una rama de funcionalidad **aún sin fusionar** (`feat/equipos`, para corregir un mensaje de commit mal etiquetado); nunca se reescribió `main`.

## Limitaciones y mejoras futuras

- **Concurrencia con varias instancias:** el candado es en proceso. Con más de una instancia del servidor habría que reforzarlo en BD; en PostgreSQL, con `EXCLUDE USING gist` sobre `tstzrange`.
- **Horarios:** un solo bloque por día y sin cruce de medianoche; los horarios partidos (p. ej. cierre a mediodía) o festivos quedan fuera.
- **Sin tests de componentes ni end-to-end del frontend** (solo de la lógica pura) y sin verificación de correo al registrarse. La recuperación de contraseña depende de un SMTP configurado (en desarrollo imprime el correo en consola) y su limitador de intentos es en memoria, por proceso.
- **Reservas recurrentes, notificaciones y reservar varios equipos a la vez** no están implementadas.
- El token vive en `localStorage`; en producción convendría una cookie `HttpOnly` y HTTPS.
