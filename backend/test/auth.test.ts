import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers.js';

const app = createApp();
const valid = { name: 'Ana Pérez', email: 'ana@example.com', password: 'secreto123' };

beforeEach(resetDb);

describe('POST /api/auth/register', () => {
  it('registra un usuario con rol USER y devuelve token', async () => {
    const res = await request(app).post('/api/auth/register').send(valid);
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'ana@example.com', role: 'USER' });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.token).toBeTruthy();
  });

  it('ignora un rol enviado por el cliente (no permite auto-promoverse a ADMIN)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...valid, role: 'ADMIN' });
    expect(res.body.user.role).toBe('USER');
  });

  it('normaliza el correo a minúsculas y rechaza duplicados con 409', async () => {
    await request(app).post('/api/auth/register').send(valid);
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...valid, email: 'ANA@Example.com' });
    expect(res.status).toBe(409);
  });

  it('valida los datos con 400', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'A', email: 'no-es-correo', password: '123' });
    expect(res.status).toBe(400);
    expect(res.body.details.length).toBe(3);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await request(app).post('/api/auth/register').send(valid);
  });

  it('inicia sesión con credenciales correctas', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: valid.email, password: valid.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });

  it('responde 401 igual para contraseña errónea y correo inexistente', async () => {
    const a = await request(app)
      .post('/api/auth/login')
      .send({ email: valid.email, password: 'incorrecta1' });
    const b = await request(app)
      .post('/api/auth/login')
      .send({ email: 'otro@example.com', password: 'incorrecta1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error).toBe(b.body.error);
  });
});
