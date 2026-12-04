export const swaggerDocument = {
  openapi: '3.0.3',
  info: {
    title: 'DeskOps Phase 1: Ticketing Core API',
    version: '1.0.0',
    description:
      'Multi-tenant service desk platform with strict ticket state machine, concurrent atomic assignment, immutable ticket history, email-to-ticket webhooks, presigned attachments with BullMQ thumbnail workers, real-time Socket.io updates, CR-1 duplicate merge, and Lumen Hatch Workspaces client rule enforcement.',
    contact: {
      name: 'LogicVeda Batch 1.1 Team 2',
      email: 'team2@logicveda.internal',
    },
  },
  servers: [
    {
      url: '/api/v1',
      description: 'API v1 root',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      tenantHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'x-organisation-id',
      },
    },
  },
  security: [
    {
      bearerAuth: [],
      tenantHeader: [],
    },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Operations'],
        summary: 'Health check probe',
        security: [],
        responses: { '200': { description: 'Server healthy' } },
      },
    },
    '/ready': {
      get: {
        tags: ['Operations'],
        summary: 'Readiness check probe',
        security: [],
        responses: { '200': { description: 'Dependencies ready' } },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate user and obtain JWT access & rotated refresh tokens',
        security: [],
        responses: { '200': { description: 'Authentication successful' }, '401': { description: 'Invalid credentials' } },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue new access/refresh token pair',
        security: [],
        responses: { '200': { description: 'Tokens rotated' }, '401': { description: 'Invalid or revoked refresh token' } },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke refresh session token',
        responses: { '200': { description: 'Logged out' } },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get current user profile and tenant information',
        responses: { '200': { description: 'Profile retrieved' } },
      },
    },
    '/tickets': {
      get: {
        tags: ['Tickets'],
        summary: 'List tickets with cursor pagination and role filtering',
        responses: { '200': { description: 'List of tickets' } },
      },
      post: {
        tags: ['Tickets'],
        summary: 'Create a new ticket (validates Lumen Hatch room gaps if room scheduled; supports Idempotency-Key)',
        responses: { '201': { description: 'Ticket created' }, '409': { description: 'Booking conflict' } },
      },
    },
    '/tickets/{id}': {
      get: {
        tags: ['Tickets'],
        summary: 'Get ticket detail by ID (tenant scoped, returns 404 across tenants)',
        responses: { '200': { description: 'Ticket details' }, '404': { description: 'Not found' } },
      },
    },
    '/tickets/{id}/triage': {
      post: {
        tags: ['Tickets'],
        summary: 'Triage ticket (NEW -> TRIAGED; staff/admin only)',
        responses: { '200': { description: 'Ticket triaged' }, '403': { description: 'Forbidden' } },
      },
    },
    '/tickets/{id}/assign': {
      post: {
        tags: ['Tickets'],
        summary: 'Assign technician (atomic concurrency safe; rejects racing assigns with 409)',
        responses: { '200': { description: 'Assigned successfully' }, '409': { description: 'Assignment conflict' } },
      },
    },
    '/tickets/{id}/transitions': {
      post: {
        tags: ['Tickets'],
        summary: 'Strict state transition (rejects illegal transitions with 400)',
        responses: { '200': { description: 'Transition successful' }, '400': { description: 'Illegal transition' } },
      },
    },
    '/tickets/{id}/merge': {
      post: {
        tags: ['Tickets'],
        summary: 'CR-1: Merge duplicate ticket into this ticket (closes duplicate, moves comments and watchers)',
        responses: { '200': { description: 'Merged successfully' }, '400': { description: 'Invalid merge' } },
      },
    },
    '/tickets/{id}/events': {
      get: {
        tags: ['Tickets'],
        summary: 'Immutable ticket event history timeline',
        responses: { '200': { description: 'Event timeline' } },
      },
    },
    '/tickets/{id}/watchers': {
      get: {
        tags: ['Tickets'],
        summary: 'List ticket watchers',
        responses: { '200': { description: 'Watchers list' } },
      },
      post: {
        tags: ['Tickets'],
        summary: 'Add watcher to ticket (idempotent)',
        responses: { '201': { description: 'Watcher added' } },
      },
    },
    '/tickets/{id}/comments': {
      get: {
        tags: ['Comments'],
        summary: 'List ticket comments (filters internal comments for residents)',
        responses: { '200': { description: 'Comments list' } },
      },
      post: {
        tags: ['Comments'],
        summary: 'Add a comment (public or internal staff-only)',
        responses: { '201': { description: 'Comment created' }, '403': { description: 'Resident cannot post internal comment' } },
      },
    },
    '/tickets/{id}/attachments': {
      get: {
        tags: ['Attachments'],
        summary: 'List ticket attachments with verification and thumbnail status',
        responses: { '200': { description: 'Attachments list' } },
      },
    },
    '/tickets/{id}/attachments/presign': {
      post: {
        tags: ['Attachments'],
        summary: 'Generate presigned S3/R2 upload URL (validates 10MB size limit and JPEG/PNG/PDF MIME type)',
        responses: { '200': { description: 'Presigned URL generated' }, '400': { description: 'Size limit or type error' } },
      },
    },
    '/tickets/{id}/attachments/{attachmentId}/verify': {
      post: {
        tags: ['Attachments'],
        summary: 'Verify uploaded file and dispatch BullMQ thumbnail worker',
        responses: { '200': { description: 'Verified and thumbnail job queued' } },
      },
    },
    '/rooms': {
      get: {
        tags: ['Client Rule - Lumen Hatch'],
        summary: 'List meeting rooms and fixed daily operating windows',
        responses: { '200': { description: 'Rooms list' } },
      },
    },
    '/rooms/{roomId}/bookings': {
      get: {
        tags: ['Client Rule - Lumen Hatch'],
        summary: 'List confirmed member bookings for a meeting room',
        responses: { '200': { description: 'Bookings list' } },
      },
      post: {
        tags: ['Client Rule - Lumen Hatch'],
        summary: 'Create a member booking for a meeting room',
        responses: { '201': { description: 'Booking created' }, '409': { description: 'Overlaps existing booking' } },
      },
    },
    '/rooms/{roomId}/check-gap': {
      post: {
        tags: ['Client Rule - Lumen Hatch'],
        summary: 'Check if proposed repair window overlaps member bookings',
        responses: { '200': { description: 'Conflict evaluation result' } },
      },
    },
    '/rooms/{roomId}/gaps': {
      get: {
        tags: ['Client Rule - Lumen Hatch'],
        summary: 'Calculate open maintenance gaps for a meeting room on a given date',
        responses: { '200': { description: 'Available repair slots' } },
      },
    },
    '/webhooks/email/inbound': {
      post: {
        tags: ['Webhooks'],
        summary: 'Inbound email webhook (Postmark/Mailgun/Mock payload): creates ticket or threads reply by [#ticketNumber] token',
        security: [],
        responses: { '200': { description: 'Threaded onto existing ticket or deduplicated' }, '201': { description: 'Created new ticket' } },
      },
    },
    '/admin/technicians': {
      get: {
        tags: ['Admin'],
        summary: 'List technicians in tenant',
        responses: { '200': { description: 'Technicians list' } },
      },
    },
    '/admin/properties': {
      get: {
        tags: ['Admin'],
        summary: 'List properties and units in tenant',
        responses: { '200': { description: 'Properties list' } },
      },
    },
    '/admin/users': {
      get: {
        tags: ['Admin'],
        summary: 'List users in tenant',
        responses: { '200': { description: 'Users list' } },
      },
    },
    '/admin/audit-logs': {
      get: {
        tags: ['Admin'],
        summary: 'View tenant audit events (ORG_ADMIN only)',
        responses: { '200': { description: 'Audit logs' }, '403': { description: 'Forbidden' } },
      },
    },
    '/admin/dlq': {
      get: {
        tags: ['Admin'],
        summary: 'List Dead-Letter Queue failed jobs (ORG_ADMIN only)',
        responses: { '200': { description: 'DLQ jobs' } },
      },
    },
    '/admin/dlq/{id}/replay': {
      post: {
        tags: ['Admin'],
        summary: 'Replay a failed job from the Dead-Letter Queue (ORG_ADMIN only)',
        responses: { '200': { description: 'Job replayed and recovered' } },
      },
    },
    '/admin/dlq/simulate-failure': {
      post: {
        tags: ['Admin'],
        summary: 'Simulate a worker crash mid-job for live DLQ recovery demo (ORG_ADMIN only)',
        responses: { '201': { description: 'Failed job recorded in DLQ after retries' } },
      },
    },
  },
};
