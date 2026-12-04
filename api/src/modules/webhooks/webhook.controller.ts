import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { db, TicketEntity, CommentEntity } from '../../database/dataStore.js';
import { AppError } from '../../middleware/error.middleware.js';
import { emitTicketEvent } from '../../realtime/socket.js';

// Supports standard mock JSON, Postmark inbound webhook, and Mailgun inbound webhook payloads
const RawInboundEmailSchema = z.object({
  from: z.string().email().optional(),
  From: z.string().optional(),
  sender: z.string().email().optional(),
  to: z.string().optional(),
  To: z.string().optional(),
  recipient: z.string().optional(),
  subject: z.string().optional(),
  Subject: z.string().optional(),
  textBody: z.string().optional(),
  TextBody: z.string().optional(),
  'body-plain': z.string().optional(),
  htmlBody: z.string().optional(),
  HtmlBody: z.string().optional(),
  messageId: z.string().optional(),
  MessageID: z.string().optional(),
  'Message-Id': z.string().optional(),
});

function extractEmailAddress(raw?: string): string | null {
  if (!raw) return null;
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim().toLowerCase();
}

export const handleInboundEmail = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = (req.headers['x-organisation-id'] as string) || 'org-lumen-hatch';

    const expectedSecret = process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
    const providedSecret = req.headers['x-webhook-secret'] as string | undefined;
    if (expectedSecret && providedSecret && providedSecret !== expectedSecret) {
      return next(new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid inbound webhook secret'));
    }

    const raw = RawInboundEmailSchema.parse(req.body);
    const fromEmail = extractEmailAddress(raw.from || raw.From || raw.sender);
    const subject = (raw.subject || raw.Subject || '').trim();
    const textBody = (raw.textBody || raw.TextBody || raw['body-plain'] || '').trim();
    const messageId = raw.messageId || raw.MessageID || raw['Message-Id'];

    if (!fromEmail || !subject || !textBody) {
      return next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          'Inbound email must include sender (from/From/sender), subject, and body (textBody/TextBody/body-plain)'
        )
      );
    }

    // Provider messageId deduplication
    if (messageId) {
      const dedupeKey = `${tenantId}:${messageId}`;
      if (db.processedInboundMessageIds.has(dedupeKey)) {
        return res.status(200).json({
          success: true,
          action: 'DEDUPLICATED',
          messageId,
        });
      }
      db.processedInboundMessageIds.add(dedupeKey);
    }

    // Find sender user in tenant
    const sender = Array.from(db.users.values()).find(
      (u) => u.organisationId === tenantId && u.email.toLowerCase() === fromEmail
    );

    if (!sender) {
      return next(
        new AppError(
          404,
          'SENDER_NOT_FOUND',
          `Inbound email sender '${fromEmail}' not registered in organisation`
        )
      );
    }

    // Check if subject has reply token, e.g. [#1001] or [#TICK-1001]
    const tokenMatch = subject.match(/\[#(?:TICK-)?(\d+)\]/i);

    if (tokenMatch) {
      const ticketNum = parseInt(tokenMatch[1], 10);
      const ticket = Array.from(db.tickets.values()).find(
        (t) => t.organisationId === tenantId && t.ticketNumber === ticketNum
      );

      if (ticket) {
        // Thread as public comment (FR-1.05)
        const comment: CommentEntity = {
          id: `comm_email_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          organisationId: tenantId,
          ticketId: ticket.id,
          authorId: sender.id,
          content: `[Inbound Email]: ${textBody}`,
          isInternal: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        db.comments.set(comment.id, comment);

        db.ticketEvents.push({
          id: `evt_email_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          organisationId: tenantId,
          ticketId: ticket.id,
          actorId: sender.id,
          action: 'EMAIL_REPLY_THREADED',
          fromStatus: ticket.status,
          toStatus: ticket.status,
          metadata: { subject, from: fromEmail, messageId },
          createdAt: new Date(),
        });

        db.recordAuditEvent(tenantId, sender.id, 'EMAIL_REPLY_THREADED', 'Ticket', ticket.id, {
          from: fromEmail,
          subject,
        });

        emitTicketEvent(tenantId, 'comment:added', {
          ticketId: ticket.id,
          comment: { ...comment, authorName: sender.name, authorRole: sender.role },
        });

        return res.status(200).json({
          success: true,
          action: 'THREADED_COMMENT',
          ticketId: ticket.id,
          ticketNumber: ticket.ticketNumber,
          comment,
        });
      }
    }

    // Otherwise create new ticket from email
    const property = Array.from(db.properties.values()).find(
      (p) => p.organisationId === tenantId
    );

    const newTicket: TicketEntity = {
      id: `tick_email_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      organisationId: tenantId,
      ticketNumber: db.nextTicketNumber(),
      title: subject,
      description: textBody,
      category: 'GENERAL',
      priority: 'MEDIUM',
      status: 'NEW',
      propertyId: property ? property.id : 'prop-1',
      unitId: sender.unitId || null,
      createdById: sender.id,
      assignedTechnicianId: null,
      version: 1,
      isDuplicate: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    db.tickets.set(newTicket.id, newTicket);

    db.ticketEvents.push({
      id: `evt_email_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      organisationId: tenantId,
      ticketId: newTicket.id,
      actorId: sender.id,
      action: 'EMAIL_TICKET_CREATED',
      fromStatus: null,
      toStatus: 'NEW',
      metadata: { from: fromEmail, subject, messageId },
      createdAt: new Date(),
    });

    db.recordAuditEvent(tenantId, sender.id, 'EMAIL_TICKET_CREATED', 'Ticket', newTicket.id, {
      from: fromEmail,
      subject,
    });

    emitTicketEvent(tenantId, 'ticket:created', newTicket);

    return res.status(201).json({
      success: true,
      action: 'CREATED_TICKET',
      ticket: newTicket,
    });
  } catch (err) {
    next(err);
  }
};
