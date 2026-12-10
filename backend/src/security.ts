/** Valor de desarrollo cuando no hay JWT_SECRET. NUNCA debe usarse en producción: cualquiera podría firmar tokens. */
export const DEV_JWT_SECRET = 'dev-secret-cambiar';

// Valores de ejemplo que se copian tal cual desde .env.example: tampoco son secretos.
const PLACEHOLDER_SECRETS = new Set([DEV_JWT_SECRET, 'cambia-esto']);

/**
 * Secreto para firmar los JWT (sesiones y también la verificación de roles).
 * - En producción es obligatorio: si falta, está vacío o es un valor de ejemplo, el servidor NO arranca.
 *   Con un secreto conocido se podrían falsificar tokens de cualquier usuario, incluido el administrador.
 * - Fuera de producción se usa un valor de desarrollo y se avisa (salvo en tests).
 */
export function resolveJwtSecret(env: NodeJS.ProcessEnv, warn: (msg: string) => void = console.warn): string {
  const secret = env.JWT_SECRET?.trim();
  if (env.NODE_ENV === 'production') {
    if (!secret || PLACEHOLDER_SECRETS.has(secret)) {
      throw new Error(
        'JWT_SECRET es obligatorio en producción y no puede estar vacío ni ser un valor de ejemplo. ' +
          'Define una cadena larga y aleatoria, por ejemplo: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))"',
      );
    }
    return secret;
  }
  if (!secret) {
    if (env.NODE_ENV !== 'test') {
      warn('⚠️  JWT_SECRET no está definido: se usa un secreto de desarrollo. Defínelo en backend/.env (es obligatorio en producción).');
    }
    return DEV_JWT_SECRET;
  }
  return secret;
}

/** Orígenes permitidos por CORS: lista separada por comas, sin barra final. «*» no se admite a propósito. */
export function parseCorsOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o !== '' && o !== '*');
}
