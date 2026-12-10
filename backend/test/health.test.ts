import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('GET /api/health', () => {
  it('responde 200 con status ok', async () => {
    const res = await request(createApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('responde 404 en rutas desconocidas', async () => {
    const res = await request(createApp()).get('/api/nada');
    expect(res.status).toBe(404);
  });
});
