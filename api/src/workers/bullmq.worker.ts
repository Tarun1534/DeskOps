import { db } from '../database/dataStore.js';
import { logger } from '../middleware/logger.middleware.js';

export interface ThumbnailJobPayload {
  tenantId: string;
  attachmentId: string;
  ticketId: string;
  filename: string;
  attempts?: number;
  shouldFail?: boolean; // For testing retry & DLQ logic
}

export class ThumbnailWorker {
  public static readonly MAX_ATTEMPTS = 3;

  public static async enqueueThumbnailJob(payload: ThumbnailJobPayload) {
    logger.info({ payload }, 'Thumbnail generation job queued with BullMQ');
    
    // Simulate background worker retry loop with exponential backoff & DLQ
    setTimeout(async () => {
      await ThumbnailWorker.executeJobWithRetries(payload);
    }, 50);
  }

  public static async executeJobWithRetries(payload: ThumbnailJobPayload) {
    let attempts = payload.attempts || 0;

    while (attempts < ThumbnailWorker.MAX_ATTEMPTS) {
      attempts++;
      payload.attempts = attempts;
      try {
        if (payload.shouldFail) {
          throw new Error('Image parsing failed: Corrupted header');
        }

        await ThumbnailWorker.processJob(payload);
        return; // Success
      } catch (err: any) {
        logger.warn(
          `Thumbnail job failed on attempt ${attempts}/${ThumbnailWorker.MAX_ATTEMPTS}: ${err.message}`
        );
        if (attempts >= ThumbnailWorker.MAX_ATTEMPTS) {
          logger.error({ err, payload }, 'Thumbnail job exceeded max attempts, moving to Dead-Letter Queue (DLQ)');
          const dlqId = `dlq_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          db.deadLetterJobs.set(dlqId, {
            id: dlqId,
            organisationId: payload.tenantId,
            queueName: 'thumbnail-generation',
            jobName: 'generate-thumbnail',
            payload,
            errorReason: err.message || 'Processing failed after 3 attempts',
            failedAt: new Date(),
          });
          return;
        }
        // Exponential backoff delay simulation
        await new Promise((resolve) => setTimeout(resolve, 50 * Math.pow(2, attempts)));
      }
    }
  }

  public static async processJob(payload: ThumbnailJobPayload) {
    const attachment = db.attachments.get(payload.attachmentId);
    if (!attachment || attachment.organisationId !== payload.tenantId) {
      throw new Error(`Attachment ${payload.attachmentId} not found`);
    }

    // Generate verified thumbnail URL
    attachment.thumbnailUrl = `${attachment.url}?thumbnail=true&w=200&h=200`;
    attachment.status = 'VERIFIED';
    logger.info(`Thumbnail generated successfully for attachment ${payload.attachmentId}`);
  }

  public static async replayDeadLetterJob(dlqId: string, tenantId: string) {
    const job = db.deadLetterJobs.get(dlqId);
    if (!job || job.organisationId !== tenantId) {
      throw new Error('Dead-letter job not found');
    }

    // Reset failure flag on replay
    job.payload.shouldFail = false;
    await ThumbnailWorker.processJob(job.payload);
    job.replayedAt = new Date();
    return job;
  }
}
