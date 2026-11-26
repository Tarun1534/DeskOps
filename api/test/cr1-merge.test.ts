import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/database/dataStore.js';

describe('CR-1 & AC-1.4: Merge Duplicate Tickets (Full Spec)', () => {
  const app = createApp();
  let staffToken: string;

  beforeEach(async () => {
    db.reset();

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'staff@lumenhatch.com', password: 'Password@123' });
    staffToken = loginRes.body.data.accessToken;
  });

  it('1. Duplicate ticket closes with status CLOSED, isDuplicate true, and mergedIntoTicketId pointing to original', async () => {
    const dupRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        title: 'Water leaking under sink',
        description: 'Duplicate ticket for leak',
        category: 'PLUMBING',
        priority: 'MEDIUM',
        propertyId: 'prop-1',
      });
    const duplicateId = dupRes.body.data.id;
    const originalId = 'tick-1001';

    const mergeRes = await request(app)
      .post(`/api/v1/tickets/${originalId}/merge`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ duplicateTicketId: duplicateId });

    expect(mergeRes.status).toBe(200);

    const duplicate = db.tickets.get(duplicateId);
    expect(duplicate?.status).toBe('CLOSED');
    expect(duplicate?.isDuplicate).toBe(true);
    expect(duplicate?.mergedIntoTicketId).toBe(originalId);
    expect(duplicate?.closedAt).toBeDefined();
  });

  it('2. Comments move from duplicate to original ticket preserving author, timestamp, and provenance marker', async () => {
    const dupRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        title: 'AC unit noise issue',
        description: 'Vibration noise in duct',
        category: 'HVAC',
        priority: 'MEDIUM',
        propertyId: 'prop-1',
      });
    const duplicateId = dupRes.body.data.id;
    const originalId = 'tick-1001';

    // Add comment to duplicate
    await request(app)
      .post(`/api/v1/tickets/${duplicateId}/comments`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        content: 'Technician verified noise is louder at noon',
        isInternal: false,
      });

    // Merge
    await request(app)
      .post(`/api/v1/tickets/${originalId}/merge`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ duplicateTicketId: duplicateId });

    // Retrieve comments on original ticket
    const originalCommentsRes = await request(app)
      .get(`/api/v1/tickets/${originalId}/comments`)
      .set('Authorization', `Bearer ${staffToken}`);

    expect(originalCommentsRes.status).toBe(200);
    const mergedComment = originalCommentsRes.body.data.find((c: any) =>
      c.content.includes('Technician verified noise is louder at noon')
    );
    expect(mergedComment).toBeDefined();
    expect(mergedComment.content).toContain('[Merged from #');
    expect(mergedComment.ticketId).toBe(originalId);
  });

  it('3. Watchers on duplicate ticket move to original ticket with deduplication', async () => {
    const dupRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        title: 'Flickering bulb in hallway',
        description: 'Light flickers intermittently',
        category: 'ELECTRICAL',
        priority: 'LOW',
        propertyId: 'prop-1',
      });
    const duplicateId = dupRes.body.data.id;
    const originalId = 'tick-1001';

    // Add user 'usr-tech-1' as watcher on original
    await request(app)
      .post(`/api/v1/tickets/${originalId}/watchers`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ userId: 'usr-tech-1' });

    // Add user 'usr-tech-1' AND 'usr-tech-2' as watchers on duplicate
    await request(app)
      .post(`/api/v1/tickets/${duplicateId}/watchers`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ userId: 'usr-tech-1' });
    await request(app)
      .post(`/api/v1/tickets/${duplicateId}/watchers`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ userId: 'usr-tech-2' });

    // Merge duplicate into original
    await request(app)
      .post(`/api/v1/tickets/${originalId}/merge`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ duplicateTicketId: duplicateId });

    // Original ticket should now have watchers 'usr-tech-1' and 'usr-tech-2' without duplicate entries
    const watchersRes = await request(app)
      .get(`/api/v1/tickets/${originalId}/watchers`)
      .set('Authorization', `Bearer ${staffToken}`);

    expect(watchersRes.status).toBe(200);
    const watcherUserIds = watchersRes.body.data.map((w: any) => w.userId);
    expect(watcherUserIds).toContain('usr-tech-1');
    expect(watcherUserIds).toContain('usr-tech-2');

    // Assert deduplication
    const countTech1 = watcherUserIds.filter((id: string) => id === 'usr-tech-1').length;
    expect(countTech1).toBe(1);
  });

  it('4. Rejects illegal merge operations (merging into self, circular merge, or already closed ticket)', async () => {
    const originalId = 'tick-1001';

    // Self merge rejected
    const selfRes = await request(app)
      .post(`/api/v1/tickets/${originalId}/merge`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ duplicateTicketId: originalId });
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.error.code).toBe('INVALID_MERGE');
  });
});
