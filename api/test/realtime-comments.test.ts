import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'http';
import request from 'supertest';
import { io as Client, Socket } from 'socket.io-client';
import { createApp } from '../src/app.js';
import { initSocket } from '../src/realtime/socket.js';
import { db } from '../src/database/dataStore.js';

describe('FR-1.06 & FR-1.07: Real-Time Updates & Public vs Internal Comments', () => {
  const app = createApp();
  let server: http.Server;
  let port: number;
  let staffToken: string;
  let residentToken: string;
  let staffSocket: Socket;
  let residentSocket: Socket;

  beforeEach(async () => {
    db.reset();
    server = http.createServer(app);
    initSocket(server);
    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    const staffLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'staff@lumenhatch.com', password: 'Password@123' });
    staffToken = staffLogin.body.data.accessToken;

    const residentLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'resident@lumenhatch.com', password: 'Password@123' });
    residentToken = residentLogin.body.data.accessToken;

    staffSocket = Client(`http://localhost:${port}`, { transports: ['websocket'] });
    residentSocket = Client(`http://localhost:${port}`, { transports: ['websocket'] });

    await Promise.all([
      new Promise<void>((resolve) => {
        staffSocket.on('connect', () => {
          staffSocket.emit('join:tenant', { tenantId: 'org-lumen-hatch', role: 'DESK_STAFF' });
          resolve();
        });
      }),
      new Promise<void>((resolve) => {
        residentSocket.on('connect', () => {
          residentSocket.emit('join:tenant', { tenantId: 'org-lumen-hatch', role: 'RESIDENT' });
          resolve();
        });
      }),
    ]);

    // Give rooms a brief moment to register on server
    await new Promise((r) => setTimeout(r, 40));
  });

  afterEach(async () => {
    staffSocket?.disconnect();
    residentSocket?.disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('broadcasts public comments to both staff and resident, and hides internal comments from residents in API and real-time socket', async () => {
    const staffReceived: any[] = [];
    const residentReceived: any[] = [];

    staffSocket.on('comment:added', (data) => staffReceived.push(data.comment));
    residentSocket.on('comment:added', (data) => residentReceived.push(data.comment));

    // 1. Staff posts an INTERNAL comment
    const internalRes = await request(app)
      .post('/api/v1/tickets/tick-1001/comments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ content: 'Internal note: check master breaker panel', isInternal: true });
    expect(internalRes.status).toBe(201);

    // 2. Staff posts a PUBLIC comment
    const publicRes = await request(app)
      .post('/api/v1/tickets/tick-1001/comments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ content: 'Public update: technician arrives at 2pm', isInternal: false });
    expect(publicRes.status).toBe(201);

    await new Promise((r) => setTimeout(r, 80));

    // Staff socket received BOTH comments
    expect(staffReceived.length).toBe(2);
    // Resident socket received ONLY the public comment (never internal!)
    expect(residentReceived.length).toBe(1);
    expect(residentReceived[0].content).toBe('Public update: technician arrives at 2pm');
    expect(residentReceived[0].isInternal).toBe(false);

    // Verify GET comments filters internal comments for resident
    const residentListRes = await request(app)
      .get('/api/v1/tickets/tick-1001/comments')
      .set('Authorization', `Bearer ${residentToken}`);
    expect(residentListRes.status).toBe(200);
    expect(residentListRes.body.data.every((c: any) => !c.isInternal)).toBe(true);
    expect(residentListRes.body.data.length).toBe(1);

    // Verify GET comments returns both for staff
    const staffListRes = await request(app)
      .get('/api/v1/tickets/tick-1001/comments')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffListRes.status).toBe(200);
    expect(staffListRes.body.data.length).toBe(2);
  });

  it('pushes real-time ticket:created and ticket:updated events to connected users without page reload', async () => {
    const createdEvents: any[] = [];
    const updatedEvents: any[] = [];

    residentSocket.on('ticket:created', (ticket) => createdEvents.push(ticket));
    residentSocket.on('ticket:updated', (ticket) => updatedEvents.push(ticket));

    // Inbound email creates a ticket -> should push ticket:created
    const emailRes = await request(app)
      .post('/api/v1/webhooks/email/inbound')
      .set('x-organisation-id', 'org-lumen-hatch')
      .send({
        from: 'resident@lumenhatch.com',
        subject: 'Live socket test ticket',
        textBody: 'Testing real-time push on ticket creation.',
      });
    expect(emailRes.status).toBe(201);
    const createdId = emailRes.body.ticket.id;

    // Staff triages the ticket -> should push ticket:updated
    const triageRes = await request(app)
      .post(`/api/v1/tickets/${createdId}/triage`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ priority: 'HIGH' });
    expect(triageRes.status).toBe(200);

    await new Promise((r) => setTimeout(r, 80));

    expect(createdEvents.some((t) => t.id === createdId)).toBe(true);
    expect(updatedEvents.some((t) => t.id === createdId && t.status === 'TRIAGED')).toBe(true);
  });
});
