import { Router } from 'express';
import {
  getAuditLogs,
  getDeadLetterJobs,
  replayDeadLetterJob,
  simulateWorkerFailure,
  getTechnicians,
  getProperties,
  getUsers,
} from './admin.controller.js';
import { authenticateToken, requireRoles } from '../../middleware/auth.middleware.js';
import { requireTenant } from '../../middleware/tenant.middleware.js';

const router = Router();

router.use(authenticateToken, requireTenant);

router.get('/technicians', getTechnicians);
router.get('/properties', getProperties);
router.get('/users', getUsers);
router.get('/audit-logs', requireRoles('ORG_ADMIN'), getAuditLogs);
router.get('/dlq', requireRoles('ORG_ADMIN'), getDeadLetterJobs);
router.post('/dlq/:id/replay', requireRoles('ORG_ADMIN'), replayDeadLetterJob);
router.post('/dlq/simulate-failure', requireRoles('ORG_ADMIN'), simulateWorkerFailure);

export default router;
