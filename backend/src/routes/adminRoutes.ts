// src/routes/adminRoutes.ts
import { Router } from 'express';
import { AdminController } from '../controllers/adminController.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/roleGuard.js';
import { generalLimiter } from '../middleware/rateLimit.js';

const router = Router();

router.use(generalLimiter);
router.use(authenticate);
router.use(requireRole(['admin']));

// FIX: BUG-009 — dashboard stats. Without this route Express falls
// through to the 404 handler and the dashboard shows a "Failed to load
// stats" toast on every login.
router.get('/stats', AdminController.getStats);

router.get('/users', AdminController.listUsers);
router.post('/users/:id/verify', AdminController.verifyUser);

export default router;