import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { DEV_JWT_SECRET, parseCorsOrigins, resolveJwtSecret } from '../src/security.js';

describe('resolveJwtSecret', () => {
  const warnings: string[] = [];
  const warn = (m: string) => void warnings.push(m);
  afterEach(() => void (warnings.length = 0));

  it('en producción sin JWT_SECRET el servidor no arranca', () => {
    expect(() => resolveJwtSecret({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET es obligatorio/);
  });

  it('en producción rechaza vacío, solo espacios y los valores de ejemplo', () => {
    for (const bad of ['', '   ', 'cambia-esto', DEV_JWT_SECRET]) {
      expect(() => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: bad })).toThrow(/JWT_SECRET/);
    }
  });

  it('en producción acepta un secreto real', () => {
    expect(resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(48) })).toBe('x'.repeat(48));
  });

  it('fuera de producción sin JWT_SECRET usa el de desarrollo y avisa', () => {
    expect(resolveJwtSecret({ NODE_ENV: 'development' }, warn)).toBe(DEV_JWT_SECRET);
    expect(resolveJwtSecret({}, warn)).toBe(DEV_JWT_SECRET); // NODE_ENV sin definir cuenta como desarrollo
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/JWT_SECRET no está definido/);
  });

  it('en tests no avisa, y con un secreto definido no avisa nunca', () => {
    expect(resolveJwtSecret({ NODE_ENV: 'test' }, warn)).toBe(DEV_JWT_SECRET);
    expect(resolveJwtSecret({ NODE_ENV: 'development', JWT_SECRET: 'mi-secreto' }, warn)).toBe('mi-secreto');
    expect(warnings).toHaveLength(0);
  });
});

describe('la configuración real al arrancar', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('config.ts lanza en producción sin JWT_SECRET (el servidor importa config al arrancar)', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', '');
    await expect(import('../src/config.js')).rejects.toThrow(/JWT_SECRET es obligatorio/);
  });

  it('config.ts carga con un JWT_SECRET real en producción', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', 'un-secreto-largo-y-aleatorio-para-produccion');
    const { config } = await import('../src/config.js');
    expect(config.jwtSecret).toBe('un-secreto-largo-y-aleatorio-para-produccion');
  });
});

describe('parseCorsOrigins', () => {
  it('separa por comas, recorta y quita la barra final', () => {
    expect(parseCorsOrigins(' https://app.example.com/ , http://localhost:5173 ')).toEqual(['https://app.example.com', 'http://localhost:5173']);
  });

  it('ignora vacíos y no admite el comodín *', () => {
    expect(parseCorsOrigins('')).toEqual([]);
    expect(parseCorsOrigins(undefined)).toEqual([]);
    expect(parseCorsOrigins('*, https://a.example')).toEqual(['https://a.example']);
  });
});

describe('cabeceras HTTP de seguridad y CORS', () => {
  const app = createApp();

  it('helmet: nosniff, sin X-Powered-By y sin sniffing de tipo', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  it('un origen permitido recibe Access-Control-Allow-Origin con su propio valor (no *)', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('un origen no permitido no recibe cabeceras CORS: el navegador bloquea la lectura', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('preflight: el origen permitido recibe métodos y cabeceras; el no permitido, nada', async () => {
    const ok = await request(app)
      .options('/api/rooms')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'PATCH')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-methods']).toMatch(/PATCH/);
    expect(ok.headers['access-control-allow-headers']).toMatch(/Authorization/i);

    const bad = await request(app)
      .options('/api/rooms')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'PATCH');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sin cabecera Origin (curl, otros servidores) la API responde normal', async () => {
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});
