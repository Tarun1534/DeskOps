import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/database/dataStore.js';

describe('NFR-07 & NFR-04: Auth Refresh Token Rotation & OpenAPI /docs', () => {
  const app = createApp();

  beforeEach(() => {
    db.reset();
  });

  it('rotates refresh tokens on /auth/refresh and rejects reuse of old refresh token', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'staff@lumenhatch.com', password: 'Password@123' });

    expect(loginRes.status).toBe(200);
    const oldRefresh = loginRes.body.data.refreshToken;

    // 1. Rotate refresh token
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: oldRefresh });

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeDefined();
    expect(refreshRes.body.data.refreshToken).toBeDefined();
    expect(refreshRes.body.data.refreshToken).not.toBe(oldRefresh);

    // 2. Reusing old refresh token must be rejected
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(reuseRes.status).toBe(401);
  });

  it('publishes OpenAPI specification at /docs and /docs.json', async () => {
    const docsJsonRes = await request(app).get('/docs.json');
    expect(docsJsonRes.status).toBe(200);
    expect(docsJsonRes.body.openapi).toBe('3.0.3');
    expect(docsJsonRes.body.paths['/tickets']).toBeDefined();
    expect(docsJsonRes.body.paths['/webhooks/email/inbound']).toBeDefined();

    const docsUiRes = await request(app).get('/docs/');
    expect(docsUiRes.status).toBe(200);
    expect(docsUiRes.text).toContain('Swagger UI');
  });
});
