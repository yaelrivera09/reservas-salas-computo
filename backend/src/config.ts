export const config = {
  port: Number(process.env.PORT ?? 3000),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-cambiar',
  jwtExpiresIn: '8h',
  reservation: {
    // La duración mínima y máxima ya no son globales: las define cada sala (Room.minMinutes / maxMinutes).
    maxAdvanceDays: 90,
  },
};
