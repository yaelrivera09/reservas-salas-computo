# Seguridad básica y dependencias

## Medidas aplicadas en el servidor

| Medida | Qué hace | Dónde |
| --- | --- | --- |
| **`JWT_SECRET` obligatorio en producción** | Con `NODE_ENV=production`, si falta, está vacío o es un valor de ejemplo (`cambia-esto`, el de desarrollo), **el servidor no arranca**. Con un secreto conocido cualquiera podría firmar tokens de cualquier usuario (incluido el administrador) y los enlaces de recuperación de contraseña. Fuera de producción usa un valor de desarrollo y **avisa** en consola. | `backend/src/security.ts`, `config.ts` |
| **`helmet`** | Cabeceras de seguridad: `X-Content-Type-Options: nosniff`, HSTS, `X-Frame-Options`, sin `X-Powered-By`, etc. | `backend/src/app.ts` |
| **CORS restringido** | Solo los orígenes de `CORS_ORIGIN` (lista separada por comas, sin barra final) reciben cabeceras CORS. No se admite `*`. Por defecto, `http://localhost:5173`. No se habilitan credenciales: la sesión va en `Authorization`, no en cookies. | `app.ts`, `.env.example` |
| **Carga explícita de `backend/.env`** | `config.ts` lee el archivo antes de calcular la configuración. No sobrescribe variables ya definidas en el entorno (en producción mandan las del entorno) y se omite en los tests. | `config.ts` |
| Limitador de intentos | 50 peticiones por 15 min y IP a `/api/auth`; además, 3 solicitudes de recuperación por hora y cuenta. En memoria, por proceso. | `middleware/rateLimit.ts` |

### Un fallo que se encontró al hacer esto

`backend/.env` **no llegaba a la configuración**: Prisma carga ese archivo al iniciar `db.ts`, pero `config.ts` se evalúa antes, así que `JWT_SECRET`, `PORT`, `APP_URL` y `SMTP_*` del `.env` se ignoraban y el servidor usaba los valores por defecto. Se corrigió con la carga explícita de la tabla anterior. Consecuencias:

- En desarrollo, el secreto pasa del valor por defecto al de `backend/.env`: **las sesiones abiertas se cierran una vez** y hay que volver a iniciar sesión.
- La configuración SMTP del `.env` ahora sí se aplica.

### Cómo comprobarlo

```bash
# Debe terminar con "JWT_SECRET es obligatorio en producción…"
NODE_ENV=production JWT_SECRET= node backend/dist/server.js
```

Los tests (`backend/test/security.test.ts`) cubren la resolución del secreto, que `config.ts` lance en producción sin secreto, el análisis de `CORS_ORIGIN`, las cabeceras de helmet y el comportamiento de CORS con orígenes permitidos y no permitidos (incluido el *preflight*).

## Dependencias: `npm audit`

**Zod se actualizó de 3.25 a 4.6** sin cambios de código: la validación y el formato de los errores no cambiaron, y los tests siguen pasando.

Estado de `npm audit` (10 de diciembre de 2026): **10 hallazgos** (3 moderados, 5 altos, 2 críticos), todos en herramientas de línea de comandos o de desarrollo. Ninguna de estas librerías se importa desde `backend/src`.

### En el árbol de producción: 4 altos, todos por el CLI de Prisma

`npm audit --omit=dev` marca `prisma` → `@prisma/config` → `deepmerge-ts` (< 8.0.0) y `effect` (<= 3.22.0).

| Paquete | Problema | Por qué queda |
| --- | --- | --- |
| `deepmerge-ts` | Agotamiento de pila al mezclar grafos de objetos recursivos | Lo usa el **CLI** (`prisma migrate`, `prisma generate`) al leer su configuración, no el servidor en marcha ni ninguna entrada HTTP. |
| `effect` | ReDoS en `Schema.TemplateLiteral` | Dependencia transitiva del mismo CLI; el código de la API no la usa. |

El servidor solo usa `@prisma/client`. La corrección disponible es **Prisma 7**, un salto de versión mayor con cambios incompatibles (adaptadores de base de datos, configuración y ESM), que queda como mejora futura. `prisma` está en `dependencies` (no en `devDependencies`) a propósito, para poder ejecutar `prisma migrate deploy` al desplegar; por eso `--omit=dev` lo sigue mostrando.

### Solo desarrollo: 6 hallazgos, todos de la cadena de Vitest 2

`vitest`, `tinypool` (crítico), `@vitest/mocker`, `vite-node`, `vite` y `esbuild` anidados dentro de Vitest. Solo existen al ejecutar `npm test` (en un equipo de desarrollo o en el CI) y **no forman parte de lo que se despliega**. Los avisos de `vite`/`esbuild` se refieren a su servidor de desarrollo, que los tests no levantan. La corrección es **Vitest 5**, otro salto mayor.

### Pendiente

1. Subir **Prisma a 7** y volver a ejecutar `npm audit --omit=dev` (debe quedar en cero).
2. Subir **Vitest a 5** y volver a ejecutar `npm audit`.
3. No ejecutar `npm audit fix --force` sin revisar: aplicaría ambos saltos a la vez.

La conclusión de que estos paquetes no son alcanzables desde la API se apoya en que el código de la aplicación no los importa y en que pertenecen al CLI o al ejecutor de pruebas. No se revisó su código interno.
