// Centralized API client with VITE_API_URL support and graceful static-hosting fallback

export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getSocketUrl(): string {
  return API_BASE || '/';
}

// In-browser demo fallback when hosted statically on Vercel without VITE_API_URL
const today = new Date();
const mkTime = (h: number, m: number) => {
  const d = new Date(today);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

const demoUsers = [
  { id: 'usr-admin-1', email: 'admin@lumenhatch.com', name: 'Ananya Deshpande (Admin)', role: 'ORG_ADMIN', unitId: null },
  { id: 'usr-staff-1', email: 'staff@lumenhatch.com', name: 'Devin DeskStaff', role: 'DESK_STAFF', unitId: null },
  { id: 'usr-tech-1', email: 'tech1@lumenhatch.com', name: 'Alex Technician', role: 'TECHNICIAN', unitId: null },
  { id: 'usr-resident-1', email: 'resident@lumenhatch.com', name: 'Rohan Member', role: 'RESIDENT', unitId: 'unit-101' },
];

let demoTicketSeq = 1001;
const demoState = {
  currentUser: demoUsers[1],
  tickets: [
    {
      id: 'tick-1001',
      organisationId: 'org-lumen-hatch',
      ticketNumber: 1001,
      title: 'AC leaking in Suite 101',
      description: 'Water dripping slowly near desk 3',
      category: 'HVAC',
      priority: 'HIGH',
      status: 'NEW',
      propertyId: 'prop-1',
      unitId: 'unit-101',
      createdById: 'usr-resident-1',
      assignedTechnicianId: null,
      version: 1,
      isDuplicate: false,
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      updatedAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ] as any[],
  events: [
    {
      id: 'evt-1',
      ticketId: 'tick-1001',
      actorId: 'usr-resident-1',
      action: 'CREATED',
      fromStatus: null,
      toStatus: 'NEW',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ] as any[],
  comments: [] as any[],
  attachments: [] as any[],
  watchers: [] as any[],
  rooms: [
    {
      id: 'room-alpha',
      organisationId: 'org-lumen-hatch',
      name: 'Apollo Boardroom (Meeting Room A)',
      capacity: 12,
      dailyWindowStart: '08:00',
      dailyWindowEnd: '20:00',
    },
    {
      id: 'room-beta',
      organisationId: 'org-lumen-hatch',
      name: 'Tesla Collaboration Suite (Meeting Room B)',
      capacity: 6,
      dailyWindowStart: '09:00',
      dailyWindowEnd: '19:00',
    },
  ],
  bookings: [
    {
      id: 'book-1',
      meetingRoomId: 'room-alpha',
      memberName: 'TechStars Inc.',
      memberEmail: 'events@techstars.io',
      startTime: mkTime(9, 0),
      endTime: mkTime(11, 30),
    },
    {
      id: 'book-2',
      meetingRoomId: 'room-alpha',
      memberName: 'FinTech Founders',
      memberEmail: 'chair@fintech.io',
      startTime: mkTime(14, 0),
      endTime: mkTime(17, 0),
    },
  ],
  dlq: [] as any[],
  audit: [] as any[],
};

function handleDemoFallback(path: string, options: RequestInit = {}): any {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body as string) : {};
  const urlObj = new URL(path, 'http://localhost');
  const pathname = urlObj.pathname;

  if (pathname === '/api/v1/auth/login' && method === 'POST') {
    const found = demoUsers.find((u) => u.email === body.email) || demoUsers[1];
    demoState.currentUser = found;
    return { success: true, data: { accessToken: `demo-token-${found.id}`, user: found } };
  }

  if (pathname === '/api/v1/tickets' && method === 'GET') {
    const status = urlObj.searchParams.get('status');
    const search = (urlObj.searchParams.get('search') || '').toLowerCase();
    let list = [...demoState.tickets];
    if (demoState.currentUser.role === 'RESIDENT') {
      list = list.filter((t) => t.createdById === demoState.currentUser.id || t.unitId === demoState.currentUser.unitId);
    }
    if (status) list = list.filter((t) => t.status === status);
    if (search) list = list.filter((t) => t.title.toLowerCase().includes(search) || t.description.toLowerCase().includes(search));
    return { success: true, data: list };
  }

  if (pathname === '/api/v1/tickets' && method === 'POST') {
    if (body.meetingRoomId && body.scheduledStart && body.scheduledEnd) {
      const s = new Date(body.scheduledStart).getTime();
      const e = new Date(body.scheduledEnd).getTime();
      const conflict = demoState.bookings.find(
        (b) => b.meetingRoomId === body.meetingRoomId && s < new Date(b.endTime).getTime() && e > new Date(b.startTime).getTime()
      );
      if (conflict) {
        return {
          success: false,
          error: { code: 'BOOKING_CONFLICT', message: `Lumen Hatch Policy Violation: overlaps member booking '${conflict.memberName}'` },
        };
      }
    }
    const ticket = {
      id: `tick-${Date.now()}`,
      organisationId: 'org-lumen-hatch',
      ticketNumber: ++demoTicketSeq,
      title: body.title,
      description: body.description,
      category: body.category || 'GENERAL',
      priority: body.priority || 'MEDIUM',
      status: 'NEW',
      propertyId: body.propertyId || 'prop-1',
      meetingRoomId: body.meetingRoomId || null,
      createdById: demoState.currentUser.id,
      version: 1,
      isDuplicate: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    demoState.tickets.unshift(ticket);
    demoState.events.push({ id: `evt-${Date.now()}`, ticketId: ticket.id, action: 'CREATED', toStatus: 'NEW', createdAt: new Date().toISOString() });
    return { success: true, data: ticket };
  }

  const ticketMatch = pathname.match(/^\/api\/v1\/tickets\/([^/]+)\/(.+)$/);
  if (ticketMatch) {
    const [, ticketId, action] = ticketMatch;
    const ticket = demoState.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { success: false, error: { message: 'Ticket not found' } };

    if (action === 'events') return { success: true, data: demoState.events.filter((e) => e.ticketId === ticketId) };
    if (action === 'comments' && method === 'GET') {
      const list = demoState.comments.filter((c) => c.ticketId === ticketId && (demoState.currentUser.role !== 'RESIDENT' || !c.isInternal));
      return { success: true, data: list };
    }
    if (action === 'comments' && method === 'POST') {
      const c = {
        id: `comm-${Date.now()}`,
        ticketId,
        content: body.content,
        isInternal: !!body.isInternal,
        authorName: demoState.currentUser.name,
        authorRole: demoState.currentUser.role,
        createdAt: new Date().toISOString(),
      };
      demoState.comments.push(c);
      return { success: true, data: c };
    }
    if (action === 'attachments' && method === 'GET') return { success: true, data: demoState.attachments.filter((a) => a.ticketId === ticketId) };
    if (action === 'attachments/presign' && method === 'POST') {
      const att = { id: `att-${Date.now()}`, ticketId, filename: body.filename, sizeBytes: body.sizeBytes, status: 'PENDING', url: '#' };
      demoState.attachments.push(att);
      return { success: true, data: { attachmentId: att.id } };
    }
    if (action.startsWith('attachments/') && action.endsWith('/verify')) {
      const attId = action.split('/')[1];
      const att = demoState.attachments.find((a) => a.id === attId);
      if (att) att.status = 'VERIFIED';
      return { success: true, data: att };
    }
    if (action === 'watchers' && method === 'GET') return { success: true, data: demoState.watchers.filter((w) => w.ticketId === ticketId) };
    if (action === 'watchers' && method === 'POST') {
      const w = { id: `watch-${Date.now()}`, ticketId, userId: body.userId };
      if (!demoState.watchers.some((x) => x.ticketId === ticketId && x.userId === body.userId)) demoState.watchers.push(w);
      return { success: true, data: w };
    }
    if (action === 'triage' && method === 'POST') {
      ticket.status = 'TRIAGED';
      ticket.version += 1;
      demoState.events.push({ id: `evt-${Date.now()}`, ticketId, action: 'TRIAGED', fromStatus: 'NEW', toStatus: 'TRIAGED', createdAt: new Date().toISOString() });
      return { success: true, data: ticket };
    }
    if (action === 'assign' && method === 'POST') {
      ticket.status = 'ASSIGNED';
      ticket.assignedTechnicianId = body.technicianId;
      ticket.version += 1;
      demoState.events.push({ id: `evt-${Date.now()}`, ticketId, action: 'ASSIGNED', fromStatus: 'TRIAGED', toStatus: 'ASSIGNED', createdAt: new Date().toISOString() });
      return { success: true, data: ticket };
    }
    if (action === 'transitions' && method === 'POST') {
      const from = ticket.status;
      ticket.status = body.toStatus;
      ticket.holdReason = body.toStatus === 'ON_HOLD' ? body.reason : null;
      ticket.version += 1;
      demoState.events.push({ id: `evt-${Date.now()}`, ticketId, action: 'STATUS_CHANGED', fromStatus: from, toStatus: body.toStatus, createdAt: new Date().toISOString() });
      return { success: true, data: ticket };
    }
    if (action === 'merge' && method === 'POST') {
      const dup = demoState.tickets.find((t) => t.id === body.duplicateTicketId);
      if (dup) {
        dup.status = 'CLOSED';
        dup.isDuplicate = true;
        dup.mergedIntoTicketId = ticket.id;
        demoState.comments.filter((c) => c.ticketId === dup.id).forEach((c) => {
          c.ticketId = ticket.id;
          c.content = `[Merged from #${dup.ticketNumber}]: ${c.content}`;
        });
      }
      return { success: true, data: { original: ticket, duplicate: dup } };
    }
  }

  if (pathname === '/api/v1/rooms') return { success: true, data: demoState.rooms };
  if (pathname.endsWith('/bookings')) {
    const roomId = pathname.split('/')[4];
    return { success: true, data: demoState.bookings.filter((b) => b.meetingRoomId === roomId) };
  }
  if (pathname.endsWith('/gaps')) {
    const roomId = pathname.split('/')[4];
    const room = demoState.rooms.find((r) => r.id === roomId) || demoState.rooms[0];
    const startH = parseInt(room.dailyWindowStart.split(':')[0], 10);
    const endH = parseInt(room.dailyWindowEnd.split(':')[0], 10);
    const bks = demoState.bookings.filter((b) => b.meetingRoomId === roomId);
    let cursor = new Date(mkTime(startH, 0)).getTime();
    const endWin = new Date(mkTime(endH, 0)).getTime();
    const gaps: any[] = [];
    for (const b of bks) {
      const bs = new Date(b.startTime).getTime();
      const be = new Date(b.endTime).getTime();
      if (bs > cursor) gaps.push({ start: new Date(cursor).toISOString(), end: new Date(bs).toISOString(), durationMinutes: Math.round((bs - cursor) / 60000) });
      if (be > cursor) cursor = be;
    }
    if (cursor < endWin) gaps.push({ start: new Date(cursor).toISOString(), end: new Date(endWin).toISOString(), durationMinutes: Math.round((endWin - cursor) / 60000) });
    return { success: true, data: gaps };
  }

  if (pathname === '/api/v1/webhooks/email/inbound' && method === 'POST') {
    const ticket = {
      id: `tick-${Date.now()}`,
      organisationId: 'org-lumen-hatch',
      ticketNumber: ++demoTicketSeq,
      title: body.subject,
      description: body.textBody,
      category: 'GENERAL',
      priority: 'MEDIUM',
      status: 'NEW',
      version: 1,
      isDuplicate: false,
      createdAt: new Date().toISOString(),
    };
    demoState.tickets.unshift(ticket);
    return { success: true, action: 'CREATED_TICKET', ticket };
  }

  if (pathname === '/api/v1/admin/dlq' && method === 'GET') return { success: true, data: demoState.dlq };
  if (pathname === '/api/v1/admin/audit-logs' && method === 'GET') return { success: true, data: demoState.audit };
  if (pathname === '/api/v1/admin/dlq/simulate-failure' && method === 'POST') {
    const job = { id: `dlq-${Date.now()}`, queueName: 'thumbnail-generation', jobName: 'generate-thumbnail', errorReason: 'Corrupted header after 3 retries', failedAt: new Date().toISOString() };
    demoState.dlq.push(job);
    demoState.audit.unshift({ id: `aud-${Date.now()}`, action: 'WORKER_FAILURE_SIMULATED', entityType: 'DeadLetterJob', entityId: job.id, createdAt: new Date().toISOString() });
    return { success: true, data: job };
  }
  if (pathname.includes('/admin/dlq/') && pathname.endsWith('/replay')) {
    const dlqId = pathname.split('/')[4];
    const job = demoState.dlq.find((j) => j.id === dlqId);
    if (job) job.replayedAt = new Date().toISOString();
    demoState.audit.unshift({ id: `aud-${Date.now()}`, action: 'DLQ_JOB_REPLAYED', entityType: 'DeadLetterJob', entityId: dlqId, createdAt: new Date().toISOString() });
    return { success: true, data: job };
  }

  return { success: true, data: [] };
}

export async function apiFetch(path: string, options: RequestInit = {}): Promise<any> {
  try {
    const res = await fetch(`${API_BASE}${path}`, options);
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return await res.json();
    }
    // Static Vercel deployment without VITE_API_URL returns text/html from SPA rewrite
    return handleDemoFallback(path, options);
  } catch {
    if (!API_BASE) {
      return handleDemoFallback(path, options);
    }
    throw new Error('Unable to reach backend API server');
  }
}
