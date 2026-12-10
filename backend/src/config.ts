export const config = {
  port: Number(process.env.PORT ?? 3000),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-cambiar',
  jwtExpiresIn: '8h',
  reservation: {
    // La duración mínima y máxima ya no son globales: las define cada sala (Room.minMinutes / maxMinutes).
    maxAdvanceDays: 90,
  },
  // Dirección pública de la interfaz: se usa para armar el enlace de restablecimiento de contraseña.
  appUrl: (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  passwordReset: {
    ttlMinutes: 30,
    // Máximo de solicitudes de recuperación por cuenta en una hora (frena el uso del correo para acosar a alguien).
    maxPerHour: 3,
  },
  // Correo saliente. Sin SMTP_HOST el correo se imprime en la consola de la API (modo desarrollo).
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM ?? 'Reservas de salas <no-reply@salas.local>',
  },
};
