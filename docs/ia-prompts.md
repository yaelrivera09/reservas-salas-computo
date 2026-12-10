# Uso de IA: prompts clave y correcciones

Formato por entrada: **Prompt** → **Qué generó** → **Qué corregí/acepté y por qué**.

## 3. Auth y roles (feat/auth-usuarios)
- **Prompt:** implementar registro/login con JWT, roles ADMIN/USER y middleware de permisos, con commits por paso.
- **Generó:** primera versión del middleware que leía el rol directamente del token.
- **Corregí:** el rol del token queda obsoleto si un admin cambia el rol o borra al usuario. Se cambió `requireAuth` para consultar la BD en cada petición y se agregó un test que lo comprueba.
- **También:** el registro público ignora cualquier `role` enviado por el cliente (test incluido); el login devuelve el mismo 401 para correo inexistente y contraseña errónea.
- **Lint:** el primer commit dejó un error de `no-unused-vars` (`_next`); se corrigió en un commit aparte (`fix(lint)`).

## 4. Salas y horarios (feat/salas)
- **Prompt:** CRUD de salas con permisos por rol y horario semanal de operación, con commits por paso.
- **Decisiones mías sobre lo generado:** el horario se reemplaza completo con una transacción (borrar + crear) para que un payload inválido no deje la sala sin horario; se valida con Zod antes de tocar la BD y hay un test que lo comprueba. Se rechazan horarios que cruzan medianoche (apertura >= cierre) por simplicidad, documentado como limitación.
- **Borrado:** una sala con equipos o reservas no se borra (409); se desactiva.

## 5. Equipos (feat/equipos)
- **Prompt:** CRUD de equipos por sala, con estados AVAILABLE/MAINTENANCE/RETIRED, pensando en cómo interactuarán con las reservas.
- **Decisiones mías:** `serialNumber` es único pero opcional; una cadena vacía se normaliza a `null` porque, si no, dos equipos sin serie chocarían por la restricción única. Un equipo no puede pasar a mantenimiento/baja con reservas futuras activas (409) para no dejar reservas sobre un equipo inutilizable. No se borra un equipo con historial de reservas: se da de baja.
- **Pruebas:** como las reservas aún no tienen endpoint, los tests las crean directo con Prisma para validar estas reglas.

## 6. Reservas (feat/reservas)
- **Prompt:** implementar crear/consultar/editar/cancelar reservas con validación de solapamiento, horario de operación por zona horaria y concurrencia; probar edge cases y commits por paso.
- **Decisiones mías:**
  - Intervalos semiabiertos `[inicio, fin)` y test explícito de contiguos (10–12 y 12–13).
  - Sala completa vs equipo se bloquean mutuamente; las reservas canceladas no cuentan.
  - Horario evaluado en la zona de la sala con `Intl` (no offsets a mano) y comparando `HH:mm:ss`, para que 20:00:30 no pase como "20:00".
  - El 409 devuelve solo el rango en conflicto, sin datos de otros usuarios; reservas ajenas devuelven 404.
  - Al editar se excluye la propia reserva del chequeo de solapamiento.
- **Verificación crítica:** para comprobar que el test de concurrencia realmente detecta el problema, quité temporalmente el candado: el test falló (timeouts de SQLite y 500). Restauré el archivo y volvió a pasar.
- **Error propio:** al restaurar el archivo después de esa prueba lo leí con la codificación equivocada y corrompí los acentos; lo detecté en `git diff` y lo recuperé desde el commit.

## 7. Interfaz (feat/ui)
- **Prompt:** construir la UI en React/Vite con login, salas, reserva con disponibilidad, mis reservas y administración, con commits por pantalla y verificación en el navegador.
- **Decisiones mías:**
  - Horas en la zona de la sala y no en la del navegador; escribí `zonedToUtc` con `Intl` y la verifiqué con casos de horario de verano (NY marzo/noviembre, Kolkata) en un script aparte antes de confiar en ella.
  - La UI no replica reglas de negocio: muestra los errores del servidor.
  - Sin librerías de UI/router para mantenerla pequeña y explicable.
- **Corrección durante el desarrollo:** el compilador rechazó las *parameter properties* (`erasableSyntaxOnly` de la plantilla de Vite); las cambié por campos normales.
- **Verificación:** probé en el navegador el flujo real (login, reservar, solapamiento 409, error 422 al editar, edición válida, guardado de horario).

## 8. Revisión funcional: alta de sala completa (feat/salas-creacion-completa)
- **Pedido:** al crear una sala poder elegir ya el horario de operación y el número de equipos, con una cuadrícula visual (verde = disponible, clic = rojo) y el conteo de no disponibles.
- **Decisiones mías:**
  - Ampliar `POST /api/rooms` con `operatingHours` y `equipment` opcionales en una **escritura anidada**: si el horario o un equipo es inválido no queda una sala a medias (test que lo comprueba). Se mantiene compatible con crear solo la sala.
  - Equipos iniciales solo `AVAILABLE` o `MAINTENANCE` (el rojo de la cuadrícula es mantenimiento) y máximo 200.
  - El formulario ya no se limpia si el servidor rechaza la sala; antes se perdía lo escrito. Lo detecté al reescribir el formulario.
- **Verificado en el navegador** creando una sala con 8 equipos (2 en rojo); luego comprobé por API que quedaron con el horario y los estados correctos y borré la sala de prueba.

## 1. Definición del enfoque
- **Prompt:** revisar el PDF de la prueba y definir forma de trabajo y herramientas.
- **Generó:** propuesta de stack, flujo de ramas/PRs, reglas de negocio y edge cases.
- **Decisión:** stack acotado a Express + Prisma + SQLite + React/Vite; SQLite no tiene exclusion constraint, así que el solapamiento se valida en transacción.

## 22. Cierre: decisiones de diseño y documentación (docs/cierre)
- **Prompt (resumen):** leer `CLAUDE.md` y respetar sus reglas (nunca push directo a `main`, una rama por cambio, PR que aprueba la persona; la IA hace push a las ramas y abre los PR, no el merge). Rama `docs/cierre` *después* de que se integraran las dos anteriores: en el README, justificar la regla asimétrica sala completa/equipo, la exclusión mutua en proceso (y su límite con varias instancias) y la eliminación lógica de cuentas; añadir los nuevos `409` de sala; aclarar que el único commit directo a `main` es el inicial; y en este archivo, los prompts y los casos donde se corrigió o rechazó lo generado.
- **Verifiqué antes de escribir (en vez de repetir la cifra del pedido):** el pedido hablaba de «19+ cambios por PR». Lo comprobé en git: 23 commits en `main`, **1** directo (el inicial) y **22** por PR con squash, **0** commits de merge. En el README puse «más de 20» y el comando para comprobarlo.
- **Corregí el README, que ya estaba desactualizado:** decía «Cinco tablas» (desde la recuperación de contraseña son seis) y «Nunca hay push directo a `main`», que no es literal por el commit inicial.
- **Dos afirmaciones que ajusté al leer el código:** había escrito que volver a la regla simétrica era «un solo punto de cambio» en `assertNoOverlap`; al abrirlo vi que la regla vive ahí en el servidor, pero la interfaz la replica en sus comprobaciones previas, así que lo reescribí. Y comprobé en `users.ts` cómo se anonimiza una cuenta (nombre, correo `…@eliminada.invalid`, hash aleatorio, `deletedAt`) antes de describirlo.
- **La regla asimétrica no se presentó como obvia:** el README dice que fue un cambio posterior a una primera versión simétrica, qué se gana, qué cuesta y cómo revertirla. Mismo criterio con el candado: se documenta que es global y por proceso.
- **No empecé con una premisa falsa:** al decir «ya, empieza» los PR #21 y #22 seguían **abiertos** (lo consulté en GitHub antes de actuar), así que no creé la rama sobre un `main` sin esos cambios. Cuando se pidió integrarlos expresamente, los fusioné en orden y validé el `main` combinado (190 tests de backend y 42 de frontend, lint y build).

## 21. Menú lateral y diseño responsivo (feat/menu-lateral-movil)
- **Prompt:** «Falta hacerlo responsivo, el menú superior en vista móvil se ve amontonado, cámbialo por un menú lateral.»
- **Decisiones técnicas:** el panel se renderiza como **hermano** de la barra y no dentro de ella, porque la barra tiene `backdrop-filter` y eso hace que un hijo con `position: fixed` se coloque respecto a la barra y no a la pantalla; solo se monta mientras está abierto (sin trucos de visibilidad), se cierra con Esc, tocando el fondo o al elegir una opción, y devuelve el foco al botón. La detección del ancho usa `matchMedia` con `useSyncExternalStore`.
- **Corregí mi primer punto de corte midiendo, no suponiendo:** empecé con 760 px (la convención habitual). Al medir la barra del administrador: a 800 px ocupaba 130 px en **3 filas**, a 1100 px aún se partía en 2, y necesita unos **1146 px** en una fila. Lo subí a 1200 px (y recorté el nombre de usuario en la barra de escritorio para que un nombre largo no la ensanche).
- **Corregí mi primer arreglo del formulario de sala (dos intentos):** a 330 px la tabla del horario ensanchaba el formulario a 436 px dentro de una ventana de 298 px. Apilar los días lo dejó en 343 px, que seguía desbordándose; la causa era que las columnas `1fr` no pueden encoger por debajo del contenido mínimo de los selectores de hora. Con `minmax(0, 1fr)` quedó sin desplazamiento horizontal.
- **Límites que dejo dichos:** el panel del navegador solo mostraba una parte del viewport emulado, así que la parte visual la comprobé con **medidas** (posiciones, anchos, desbordamiento) y con capturas parciales; no lo probé en un teléfono real. No hay tests automáticos de componentes. Las tablas largas se desplazan dentro de su contenedor en lugar de reorganizarse en tarjetas (decisión de alcance).

## 20. Seguridad básica (fix/seguridad-basica)
- **Prompt:** si `NODE_ENV=production` y falta `JWT_SECRET`, que el servidor no arranque (fuera de producción, aviso); `helmet` y CORS limitado a un origen configurable (`CORS_ORIGIN`); actualizar Zod, correr `npm audit` y documentar lo que quede.
- **Corrección importante, de una suposición mía:** daba por hecho que `backend/.env` llegaba a la configuración. Lo **probé** con un script aparte y no era así: `config.jwtSecret` salía `dev-secret-cambiar` aunque el `.env` tuviera otro valor, porque Prisma carga el archivo al iniciar `db.ts` y `config.ts` se evalúa antes. Sin arreglarlo, la validación del secreto no habría servido, y además **mi propia documentación de SMTP en `.env` (entrada 18) era falsa**. Se corrigió cargando el `.env` al principio de `config.ts`, se documentó y se avisó de que las sesiones abiertas se cierran una vez.
- **Verificado de verdad, no solo con tests:** arranqué el servidor compilado con tres configuraciones: sin secreto (se detiene), con el valor de ejemplo `cambia-esto` (se detiene) y con un secreto real (arranca y responde con `nosniff` y sin `X-Powered-By`). Además, un test comprueba que `config.ts` lanza en producción sin secreto.
- **Amplié el alcance de forma declarada:** también se rechaza el valor de ejemplo de `.env.example` en producción, no solo la ausencia; si alguien copia el archivo tal cual, es el mismo problema. Está dicho en el PR.
- **Rechacé `npm audit fix --force`:** aplicaría de golpe Prisma 7 y Vitest 5, dos saltos de versión mayores y no pedidos. Se actualizó solo Zod (3.25 → 4.6; verificado con los tests, el formato de errores ya usaba `.issues`) y el resto quedó **documentado** en `docs/seguridad.md`: 10 hallazgos, 4 en el árbol de producción (todos del CLI de Prisma) y 6 de la cadena de Vitest 2. Tampoco moví `prisma` a `devDependencies`: dejaría sin él a `prisma migrate deploy` al desplegar.
- **Límite que dejo dicho:** que esos paquetes vulnerables no sean alcanzables desde la API se apoya en que pertenecen al CLI o al ejecutor de pruebas y en que el código de la aplicación no los importa; **no revisé su código interno**.

## 19. Reglas de sala con reservas futuras (feat/reglas-sala)
- **Prompt:** al desactivar una sala o reemplazar su horario, si hay reservas `ACTIVE` futuras afectadas (en el horario, solo las que quedarían fuera), responder `409` con la cantidad y la lista, como ya se hacía con los equipos en mantenimiento; mostrarlo en la interfaz con el sistema de alertas; tests para ambos casos.
- **Decisiones:** el horario se evalúa con **la misma función que al reservar** (`checkOperatingHours`) para no tener dos criterios; la comprobación y el cambio van bajo el candado de las reservas para que ninguna se cuele en medio; una reserva en curso cuenta como futura (igual que con los equipos); solo se comprueba al pasar de activa a inactiva; la lista se recorta a 50 pero el conteo es el total.
- **Desconfié de que pasaran a la primera:** los 16 tests nuevos salieron en verde sin fallar ni una vez, y eso por sí solo no prueba nada. Anulé temporalmente las dos comprobaciones y **fallaron 9 de 16** (los otros 7 son los casos que no deben bloquear); restauré el código y comprobé que no quedaba rastro.
- **Un test existente contradecía la regla nueva:** `rooms.test.ts` esperaba `200` al desactivar una sala con una reserva futura activa, que es justo lo que se pidió cambiar. No lo dejé fallando ni lo borré: cambié la expectativa para que use historial *pasado* (la salida legítima para una sala que no se puede borrar), añadí la comprobación de que borrar sigue dando `409`, lo hice en un commit aparte con su explicación y lo señalé en el PR.
- **Límite que dejo dicho:** cambiar la zona horaria de una sala reinterpreta su horario y también podría dejar reservas fuera; no está cubierto y se anotó como fuera de alcance. Probé en el navegador con una sala desechable (que quedó inactiva con dos reservas canceladas: la API no borra reservas y **no la borré directamente de la base** porque se pidió conservar los datos de prueba).

## 18. Cambiar y recuperar la contraseña (feat/contrasena)
- **Pedido:** poder modificar la contraseña y un método de recuperación si se olvida; dejar intactos los datos de prueba.
- **Decisiones de seguridad (las propuse yo y las revisé contra el código):**
  - **Sin enumeración de cuentas:** `POST /auth/forgot` responde igual exista o no el correo, y también calla si el envío falla (el error solo va al log del servidor).
  - **Token de 256 bits, solo se guarda su hash**, un solo uso, vence en 30 min y uno nuevo anula el anterior.
  - **Sesiones:** un JWT no se puede revocar uno por uno, así que `User.passwordChangedAt` invalida los emitidos antes (comparado en segundos con el `iat`). Cambiar la contraseña devuelve un token nuevo para que la sesión actual no se pierda.
  - **Contraseña actual mal escrita → 403, no 401:** un 401 haría que la interfaz cierre la sesión por un simple error de tecleo.
  - **Sin SMTP en desarrollo el correo se imprime en la consola de la API**, y el administrador puede generar el enlace a mano para quien no tenga acceso a su correo.
- **Corrección real (la detectó un test):** mi primera versión borraba los enlaces pendientes al pedir uno nuevo. Eso dejaba el conteo de solicitudes por hora siempre en 1, así que **el límite de 3 por hora nunca se alcanzaba** y el test enviaba 5 correos. Ahora los enlaces reemplazados se marcan como usados en lugar de borrarse y siguen contando.
- **Otra corrección:** `config.ts` había cambiado en disco desde que lo leí y mi escritura se rechazó; lo volví a leer antes de reaplicarlo en lugar de forzarlo.
- **Verificado en el navegador, con cuentas desechables:** pedir enlace, restablecer con el enlace pegado, el mismo enlace rechazado la segunda vez (400), contraseña vieja rechazada y nueva aceptada, cambio desde *Mi cuenta* con la actual mal escrita (aviso y sesión intacta) y bien escrita, y el enlace generado por el administrador. Las cuentas desechables se eliminaron al terminar; los datos de prueba existentes no se tocaron.
- **Tests:** 22 nuevos de backend (160 en total): cambio, olvido, restablecimiento, administrador y limitador.

## 17. Lista de salas, franja del fondo y duración por sala (feat/admin-salas-lista-y-duracion)
- **Pedido:** (1) en administrar salas ver primero la lista y un botón abajo a la derecha para crear; (2) una línea sin el tono del fondo al hacer scroll arriba; (3) que el administrador decida el tiempo mínimo y máximo de reserva.
- **Punto 2 — causa, no parche:** lo reproduje midiendo en el navegador antes de tocar el CSS. El margen superior de la barra flotante colapsaba con el del `body` y lo bajaba 12 px, dejando arriba una franja con el color plano del `html`. Solución: el fondo pasa al `html` (lienzo completo) y `body` usa `flow-root`. Comprobé después `body.top = 0`.
- **Punto 3 — ambigüedad resuelta con una decisión:** "el administrador decide el mínimo y máximo" podía ser global o por sala. Elegí **por sala** (`Room.minMinutes/maxMinutes`, migración): es un superconjunto, porque una política global se consigue poniendo el mismo valor en todas, y al revés no. Lo dejo explícito en el PR por si se prefería global.
  - Validación en el servidor: múltiplos de 15 (el paso de los selectores), 15 min a 12 h y mínimo ≤ máximo, **también en cambios parciales** (un PATCH que solo toca el mínimo se compara con el máximo guardado).
  - La duración se comprueba en `validateTarget` y no en `validateTimes`, porque ahí ya está cargada la sala.
  - Bajar el máximo **no invalida** reservas existentes, solo afecta a las nuevas y a las ediciones; hay un test.
  - Quité el límite global de `config`; la interfaz propone la duración por defecto (1 h) ajustada a los límites de la sala.
- **Punto 1:** el formulario va en una ventana ancha con desplazamiento; **no se cierra al pulsar fuera** (para no perder lo escrito) y, si el servidor rechaza la sala, conserva todo.
- **Verificado en el navegador:** lista primero y botón flotante, creación de una sala con 30 min–1 h, el mensaje de duración en reservar y el rechazo de una selección de 2 h; después borré la sala de prueba. Tests: 9 de backend y 8 de frontend nuevos.

## 16. Rediseño: liquid glass, verde bosque + crema, día/noche (feat/tema-liquid-glass)
- **Pedido:** diseño minimalista con *liquid glass*, verde bosque + crema, con elección de modo día o noche.
- **Decisiones mías:**
  - **Tokens, no reescritura pantalla por pantalla:** los componentes ya usaban variables (`--surface`, `--text`, …); redefiní esas variables y el cristal en `theme.css`, y el modo es un atributo `data-theme` en `<html>`. Así el rediseño no tocó la lógica de ninguna pantalla.
  - El cristal necesita algo que desenfocar: el fondo lleva manchas de color (verde/crema), y en noche son verdes profundas.
  - **Noche = crema sobre verde bosque** (el botón primario pasa a crema con texto verde) para conservar la paleta pedida en vez de un gris oscuro genérico.
  - El modo se aplica con un script en `index.html` **antes de pintar** (sin destello) y se guarda; si no hay elección, se usa el del sistema.
  - Alternativas: sin `backdrop-filter`, con `prefers-reduced-transparency` y con `prefers-reduced-motion`.
- **Verificación, no solo "se ve bien":** medí los contrastes con un cálculo WCAG y **un par no cumplía** (el ámbar de aviso en modo día, 4,39:1); lo oscurecí a 5,10:1. También comprobé en el navegador ambos modos (login, reservar, administración, modal) y que el modo elegido se recuerda al recargar.
- **Limitación honesta:** el contraste se midió sobre un color opaco representativo del cristal; con el fondo desenfocado detrás el valor real varía un poco.
- **Ajuste durante la revisión visual:** los párrafos conservaban márgenes propios y abrían huecos dentro de las tarjetas; los quité (el espaciado lo da el `gap`).

## 15. Eliminar cuenta (feat/cuentas)
- **Pedido:** que el usuario normal pueda borrar su cuenta y que el administrador tenga la opción de eliminar cuentas.
- **Decisión de diseño que el pedido no resolvía:** ¿qué pasa con las reservas de una cuenta borrada? Una reserva exige usuario y borrar en cascada rompería el historial de las salas (el mismo principio que ya apliqué al no borrar salas con reservas). Elegí **eliminación lógica**: se cancelan sus reservas futuras (liberan el horario), se anonimizan los datos personales y se conserva el historial pasado. Requirió una migración (`User.deletedAt`).
- **Detalles de seguridad que pensé:**
  - Borrar la propia cuenta pide la **contraseña**; si es incorrecta devuelvo **403 y no 401**, porque la interfaz cierra la sesión ante un 401 y un error al teclear no debería sacar a la persona.
  - Un token de una cuenta eliminada deja de servir al instante (se comprueba en cada petición, como el rol).
  - **Nunca se elimina a la única persona administradora** (409) y un administrador no se borra desde la tabla de usuarios (usa «Mi cuenta»), para que no pueda dejar el sistema sin administración por accidente.
  - El correo queda libre para volver a registrarse; la contraseña se reemplaza por un hash aleatorio.
- **Tests:** 17 nuevos (contraseña incorrecta o ausente, última administradora, token anulado, horario liberado, historial conservado como «Cuenta eliminada», correo reutilizable, permisos).
- **Verificado en el navegador** con cuentas desechables: eliminación por el administrador, borrado de mi propia cuenta con contraseña y alerta de error de inicio de sesión. Encontré un defecto menor: el botón «Entrar» quedaba en «Un momento…» mientras estaba abierta la alerta de error (esperaba la alerta antes de liberar el botón); lo corregí.

## 14. Filtros y orden de las reservas (feat/filtros-reservas)
- **Pedido:** en "todas las reservas", ordenar por fecha en que se hizo o por las próximas a ocuparse, y filtrar por sala y por equipo.
- **Decisiones mías:**
  - El filtrado y el orden se hacen **en el servidor** (`sort`, `roomId`, `equipmentId`) y no en el navegador, para que siga siendo correcto si hay muchas reservas y para poder probarlo con tests (9 nuevos).
  - "Próximas a ocuparse" no es solo ordenar por inicio: las que aún no terminaron van primero (por inicio ascendente) y después las pasadas, la más reciente primero; un orden simple por inicio dejaba el historial viejo arriba.
  - `equipmentId=room` para ver solo reservas de sala completa (un id numérico no puede expresar "ninguno").
  - El filtro de equipo depende de la sala (se desactiva sin sala) y se reinicia al cambiarla, para no quedar con una combinación imposible.
- **Verificado en el navegador:** filtrar por sala (9 → 4) y aparición de las opciones de equipo.

## 13. Alertas únicas, barra única y matriz de equipos (feat/alertas-modales)
- **Pedido:** que todas las alertas sean como la de «borrar sala» (también las del diagrama: 401, 400, 422, 409), botón «Desactivar sala» junto a «Borrar sala», una sola barra de disponibilidad según lo elegido, y los equipos como matriz de recuadros con acciones al pulsar.
- **Decisiones mías:**
  - En lugar de ir pantalla por pantalla con modales sueltos, un **proveedor único de alertas** (`notify`): `ok`, `error`, `confirm` y `show` con acciones extra. Así el estilo no puede divergir y el título de un error sale del código HTTP, como en el diagrama.
  - Los avisos **en vivo** al ajustar el horario (p. ej. «se solapa») los dejé en línea: abrir un modal por cada cambio de hora estorbaría. Lo dejo explícito porque el pedido decía "todas".
  - Reemplacé los `window.confirm` nativos (cancelar reserva, borrar equipo) por la confirmación propia, que además se puede probar en el navegador.
  - La matriz es un componente compartido: informativa para usuarios y con acciones para el administrador; el gris rayado marca los equipos de baja.
- **Tropiezo repetido:** el servidor de desarrollo (en una carpeta de OneDrive) volvió a servir módulos viejos tras ediciones consecutivas ("EquipmentMatrix is not defined"), aunque el código y el build estaban bien. Lo reconocí por el patrón anterior, reinicié el servidor y se resolvió; no cambié código por ese error.
- **Verificado en el navegador:** matriz de equipos, menú de acciones, poner en mantenimiento (con alerta de éxito), botón Desactivar sala y barra única. Revertí el equipo de prueba por API.

## 12. Diagrama de flujo (docs/diagrama)
- **Qué hizo la IA:** a partir de la lógica ya implementada en `POST /api/reservations` propuso el orden de las validaciones (sesión, formato, fechas, sala/equipo, horario, solapamiento) con su código de error, y un boceto de referencia para guiar el dibujo.
- **Qué hizo la persona:** dibujó el diagrama a mano ([docs/diagrama-flujo.png](diagrama-flujo.png)). El dibujo es suyo; la IA no lo generó.
- **Nota:** el diagrama muestra el solapamiento de forma general. Las reglas finas (la sala completa solo choca con otra sala completa; un equipo, con la sala completa o con ese equipo) están en el README y en `docs/schema.md`.

## 11. Revisión funcional: barras por equipo y regla sala/equipo (feat/barras-por-equipo)
- **Pedido:** una barra por equipo y por la sala completa; con la sala completa reservada no se puede apartar un equipo, pero si solo hay un equipo apartado la sala sí se puede reservar, avisando qué equipo no está disponible; mostrar también los equipos en mantenimiento.
- **Lo que detecté antes de programar:** el pedido **contradice la regla que yo había implementado y documentado** (sala completa y equipo se bloqueaban mutuamente). No lo traté como un detalle de interfaz: cambié la regla en el backend (asimétrica: la sala completa solo choca con otra sala completa; un equipo choca con la sala completa o con ese equipo), reescribí el test que fijaba la regla vieja, añadí tests de edición (mover una reserva respeta la misma regla) y actualicé README y `schema.md`. Lo dejé explícito en el PR para que se pueda discutir.
- **Decisiones mías:**
  - Los equipos apartados se muestran en ámbar dentro de la barra de la sala completa (aviso, no bloqueo) y rojo en su propia barra; el mantenimiento va rayado todo el día.
  - La lógica de "qué equipos no estarán disponibles" es una función pura con 4 tests; el aviso sale antes de reservar y de nuevo en el resumen.
  - Pulsar el nombre de una fila elige esa sala o equipo (menos clics y deja ver qué se reserva).
  - Las filas se desplazan dentro de un contenedor para que una sala con muchos equipos no alargue la página.
- **Verificado en el navegador** con un escenario armado por API (dos equipos reservados con horarios distintos y uno en mantenimiento): barras por equipo, aviso de no disponibles, reserva de la sala completa con resumen y rechazo al apartar un equipo dentro de la sala reservada. Después cancelé mis reservas de prueba y restauré el equipo.

## 10. Revisión funcional: fecha y borrado de salas (feat/fecha-y-borrado-salas)
- **Pedido:** fecha de la reserva en DD/MM/AAAA; alerta más visual al borrar una sala con reservas y otra distinta cuando sí se borró.
- **Decisiones mías:**
  - El `<input type="date">` nativo muestra el formato del navegador y no se puede forzar, así que hice un campo de texto con máscara (`dates.ts`, con 7 tests: 31/02, bisiestos, pegar fechas ya formateadas) y un botón que abre el calendario nativo.
  - Detecté un problema de diseño que el pedido no mencionaba: con la creación de salas con equipos, una sala sin ninguna reserva **no se podía borrar** si tenía equipos (yo mismo tuve que borrarlos uno por uno al limpiar pruebas). Ahora, sin reservas, se borra la sala con sus equipos y horario en una transacción; con reservas (incluido historial) responde 409 con cuántas tiene.
  - Las alertas viven en el componente padre y no en el panel de la sala, porque al borrarla el panel desaparece y se llevaría la alerta de éxito. La de error ofrece "Desactivar sala" como salida.
- **Tropiezo:** el servidor de desarrollo sirvió un módulo viejo ("Modal is not defined") aunque el código fuente y el build estaban bien; lo confirmé recargando y reiniciando el servidor antes de tocar nada.

## 9. Revisión funcional: reservar (feat/ui-reservar-mejoras)
- **Pedido:** 6 cambios sobre la pantalla de reservar y el inicio de sesión (alerta con resumen, barra desde la hora actual, tooltips, sin solapar selección y ocupado, hueco más cercano por defecto, empezar en Salas).
- **Reproducir antes de arreglar:** el "negro al iniciar sesión" lo reproduje primero: al cambiar de usuario quedaba activa la vista del anterior (p. ej. una de admin) que el nuevo usuario no puede ver. Se arregló reiniciando el estado de navegación por usuario y validando la vista según el rol.
- **Hallazgo propio (punto 6):** al editar una reserva, la API y la BD estaban bien; reproduje el flujo y el bloque sí aparecía al mirar la sala y fecha correctas. La causa real era de UI: *Reservar* volvía siempre a la primera sala y a mañana, y la selección morada tapaba el bloque ocupado. Se arregló recordando sala y fecha, y con dos pistas separadas.
- **Decisiones mías:** la propuesta es siempre el hueco libre más cercano (no el primero de ≥1 h); con un equipo elegido solo bloquean las reservas de la sala completa y de ese equipo; la lógica de horarios es pura y con tests (15 casos) porque es donde un error se nota más; la UI avisa pero el servidor sigue decidiendo.
- **Fallos y correcciones en el camino:** el tooltip se cortaba en pantallas angostas y las etiquetas de la escala se pegaban; los corregí tras verlo en el navegador. Un reformateo de `package.json` dejó el `package-lock.json` con otra sangría y un diff de 15 000 líneas; lo regeneré.
