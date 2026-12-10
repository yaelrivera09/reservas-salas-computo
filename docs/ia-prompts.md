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

## 1. Definición del enfoque
- **Prompt:** revisar el PDF de la prueba y definir forma de trabajo y herramientas.
- **Generó:** propuesta de stack, flujo de ramas/PRs, reglas de negocio y edge cases.
- **Decisión:** stack acotado a Express + Prisma + SQLite + React/Vite; SQLite no tiene exclusion constraint, así que el solapamiento se valida en transacción.
