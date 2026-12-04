import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/database/dataStore.js';

describe('FR-1.05: Inbound Email to Ticket Webhook', () => {
  const app = createApp();

  beforeEach(() => {
    db.reset();
  });

  it('creates a new ticket when email has no ticket token in subject', async () => {
    const emailRes = await request(app)
      .post('/api/v1/webhooks/email/inbound')
      .set('x-organisation-id', 'org-lumen-hatch')
      .send({
        from: 'resident@lumenhatch.com',
        subject: 'Heater not working in room',
        textBody: 'It is quite cold today and the heating switch does not turn on.',
      });

    expect(emailRes.status).toBe(201);
    expect(emailRes.body.success).toBe(true);
    expect(emailRes.body.action).toBe('CREATED_TICKET');
    expect(emailRes.body.ticket.title).toBe('Heater not working in room');
  });

  it('threads email onto existing ticket when subject contains [#ticketNumber]', async () => {
    const existingTicket = db.tickets.get('tick-1001');
    expect(existingTicket).toBeDefined();

    const threadRes = await request(app)
      .post('/api/v1/webhooks/email/inbound')
      .set('x-organisation-id', 'org-lumen-hatch')
      .send({
        from: 'resident@lumenhatch.com',
        subject: `Re: [#${existingTicket?.ticketNumber}] AC leaking update`,
        textBody: 'Technician can come between 2pm and 4pm today.',
      });

    expect(threadRes.status).toBe(200);
    expect(threadRes.body.success).toBe(true);
    expect(threadRes.body.action).toBe('THREADED_COMMENT');
    expect(threadRes.body.ticketId).toBe(existingTicket?.id);

    const comments = Array.from(db.comments.values()).filter(
      (c) => c.ticketId === existingTicket?.id
    );
    const hasThreaded = comments.some((c) =>
      c.content.includes('Technician can come between 2pm and 4pm today.')
    );
    expect(hasThreaded).toBe(true);
  });

  it('accepts Postmark-style payload (From, Subject, TextBody, MessageID) and deduplicates repeats', async () => {
    const postmarkPayload = {
      From: 'Rohan Member <resident@lumenhatch.com>',
      Subject: 'Postmark: Elevator button stuck',
      TextBody: 'Floor 3 button stays lit after pressing.',
      MessageID: 'pm-msg-8821',
    };

    const firstRes = await request(app)
      .post('/api/v1/webhooks/email/inbound')
      .set('x-organisation-id', 'org-lumen-hatch')
      .send(postmarkPayload);

    expect(firstRes.status).toBe(201);
    expect(firstRes.body.action).toBe('CREATED_TICKET');

    // Duplicate delivery with same MessageID
    const repeatRes = await request(app)
      .post('/api/v1/webhooks/email/inbound')
      .set('x-organisation-id', 'org-lumen-hatch')
      .send(postmarkPayload);

    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.action).toBe('DEDUPLICATED');
  });
});
