export const config = {
  port: Number(process.env.PORT ?? 3000),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-cambiar',
  jwtExpiresIn: '8h',
  reservation: {
    minMinutes: 15,
    maxMinutes: 240,
    maxAdvanceDays: 90,
  },
};
