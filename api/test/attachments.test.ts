import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/database/dataStore.js';
import { ThumbnailWorker } from '../src/workers/bullmq.worker.js';

describe('FR-1.04 & NFR-06: Attachments, Presigned Uploads, & BullMQ Retries/DLQ', () => {
  const app = createApp();
  let staffToken: string;

  beforeEach(async () => {
    db.reset();

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'staff@lumenhatch.com', password: 'Password@123' });
    staffToken = loginRes.body.data.accessToken;
  });

  it('1. Generates presigned upload URL for valid image/pdf file under 10MB', async () => {
    const presignRes = await request(app)
      .post('/api/v1/tickets/tick-1001/attachments/presign')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        filename: 'ac_leak_photo.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 2 * 1024 * 1024, // 2MB
      });

    expect(presignRes.status).toBe(200);
    expect(presignRes.body.success).toBe(true);
    expect(presignRes.body.data.uploadUrl).toBeDefined();
    expect(presignRes.body.data.attachmentId).toBeDefined();
    expect(presignRes.body.data.expiresInSeconds).toBe(900);
  });

  it('2. Rejects files exceeding the 10MB size limit with HTTP 400 FILE_TOO_LARGE', async () => {
    const tooLargeRes = await request(app)
      .post('/api/v1/tickets/tick-1001/attachments/presign')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        filename: 'huge_archive.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 15 * 1024 * 1024, // 15MB (> 10MB)
      });

    expect(tooLargeRes.status).toBe(400);
    expect(tooLargeRes.body.success).toBe(false);
    expect(tooLargeRes.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('3. Rejects illegal server-side file types (e.g. .exe / executable) with HTTP 400 INVALID_FILE_TYPE', async () => {
    const illegalTypeRes = await request(app)
      .post('/api/v1/tickets/tick-1001/attachments/presign')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        filename: 'malicious.exe',
        mimeType: 'application/x-msdownload',
        sizeBytes: 50000,
      });

    expect(illegalTypeRes.status).toBe(400);
    expect(illegalTypeRes.body.success).toBe(false);
    expect(illegalTypeRes.body.error.code).toBe('INVALID_FILE_TYPE');
  });

  it('4. Verification endpoint marks status VERIFIED and queues BullMQ thumbnail worker', async () => {
    // 1. Presign
    const presignRes = await request(app)
      .post('/api/v1/tickets/tick-1001/attachments/presign')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        filename: 'pipe_crack.png',
        mimeType: 'image/png',
        sizeBytes: 1024 * 500,
      });
    const attachmentId = presignRes.body.data.attachmentId;

    // 2. Verify upload completed
    const verifyRes = await request(app)
      .post(`/api/v1/tickets/tick-1001/attachments/${attachmentId}/verify`)
      .set('Authorization', `Bearer ${staffToken}`);

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.status).toBe('VERIFIED');

    // Process job
    await ThumbnailWorker.processJob({
      tenantId: 'org-lumen-hatch',
      attachmentId,
      ticketId: 'tick-1001',
      filename: 'pipe_crack.png',
    });

    const attachment = db.attachments.get(attachmentId);
    expect(attachment?.thumbnailUrl).toContain('thumbnail=true');
  });

  it('5. BullMQ worker retries with backoff up to 3 times, moves unrecoverable jobs to DLQ, and allows admin replay', async () => {
    // Presign an attachment
    const presignRes = await request(app)
      .post('/api/v1/tickets/tick-1001/attachments/presign')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        filename: 'corrupted_sample.png',
        mimeType: 'image/png',
        sizeBytes: 1024 * 100,
      });
    const attachmentId = presignRes.body.data.attachmentId;

    // Execute job configured to fail across all 3 retries
    await ThumbnailWorker.executeJobWithRetries({
      tenantId: 'org-lumen-hatch',
      attachmentId,
      ticketId: 'tick-1001',
      filename: 'corrupted_sample.png',
      shouldFail: true,
    });

    // Check Dead-Letter Queue (DLQ)
    const dlqJobs = Array.from(db.deadLetterJobs.values()).filter(
      (j) => j.payload.attachmentId === attachmentId
    );
    expect(dlqJobs.length).toBe(1);
    expect(dlqJobs[0].queueName).toBe('thumbnail-generation');
    expect(dlqJobs[0].errorReason).toContain('Corrupted header');

    // Admin replays the dead-letter job
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@lumenhatch.com', password: 'Password@123' });
    const adminToken = adminLogin.body.data.accessToken;

    const replayRes = await request(app)
      .post(`/api/v1/admin/dlq/${dlqJobs[0].id}/replay`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.replayedAt).toBeDefined();

    // Verify thumbnail is now generated after replay
    const attachment = db.attachments.get(attachmentId);
    expect(attachment?.thumbnailUrl).toBeDefined();
  });
});
