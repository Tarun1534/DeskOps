import { Server as SocketIOServer } from 'socket.io';
import { Server as HTTPServer } from 'http';
import { logger } from '../middleware/logger.middleware.js';
import { Role } from '../types/index.js';

let io: SocketIOServer | null = null;

const STAFF_ROLES: Role[] = ['ORG_ADMIN', 'DESK_STAFF', 'TECHNICIAN'];

export const initSocket = (server: HTTPServer) => {
  io = new SocketIOServer(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  io.on('connection', (socket) => {
    logger.info(`Socket client connected: ${socket.id}`);

    socket.on('join:tenant', (payload: string | { tenantId: string; role?: Role }) => {
      const tenantId = typeof payload === 'string' ? payload : payload?.tenantId;
      const role = typeof payload === 'string' ? undefined : payload?.role;
      if (!tenantId) return;

      // Leave prior tenant/staff rooms if switching simulated role
      for (const room of socket.rooms) {
        if (room.startsWith('tenant:')) {
          socket.leave(room);
        }
      }

      socket.join(`tenant:${tenantId}`);
      if (role && STAFF_ROLES.includes(role)) {
        socket.join(`tenant:${tenantId}:staff`);
      }
      logger.info(`Socket ${socket.id} joined tenant:${tenantId} (role=${role || 'default'})`);
    });

    socket.on('join:ticket', (ticketId: string) => {
      if (!ticketId) return;
      socket.join(`ticket:${ticketId}`);
      logger.info(`Socket ${socket.id} joined room ticket:${ticketId}`);
    });

    socket.on('disconnect', () => {
      logger.info(`Socket client disconnected: ${socket.id}`);
    });
  });

  return io;
};

export const getIO = () => io;

export const emitTicketEvent = (tenantId: string, eventName: string, payload: any) => {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit(eventName, payload);
};

export const emitStaffOnlyEvent = (tenantId: string, eventName: string, payload: any) => {
  if (!io) return;
  io.to(`tenant:${tenantId}:staff`).emit(eventName, payload);
};
