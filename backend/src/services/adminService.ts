// src/services/adminService.ts
import prisma from '../config/database.js';
import { getLogger } from '../utils/logger.js';

/**
 * Aggregated counts rendered on the admin dashboard's stat cards.
 * Shape matches frontend `AdminStats` in frontend/src/services/adminService.ts.
 */
export interface DashboardStats {
  pending: number;
  approvedToday: number;
  rejectedToday: number;
  totalToday: number;
}

/**
 * Return the UTC instant corresponding to "start of today" in South
 * African Standard Time (SAST, UTC+2, no DST). Every admin using this
 * page is in ZA; "today" should mean the SA calendar day, not UTC's.
 */
const startOfTodaySAST = (): Date => {
  const now = new Date();
  const sastMs = now.getTime() + 2 * 60 * 60 * 1000;
  const sastMidnightMs = Math.floor(sastMs / 86_400_000) * 86_400_000;
  return new Date(sastMidnightMs - 2 * 60 * 60 * 1000);
};

export class AdminService {
  /**
   * Aggregate stats for the admin dashboard (BUG-009).
   *
   * Counting rules:
   * - `pending` is counted off `VerificationRequest`, NOT `User`. A
   *   freshly-signup'd user has User.verification_status='pending' but
   *   no VerificationRequest until docs are submitted; counting off
   *   User would over-report relative to the actual admin queue.
   * - `approvedToday` / `rejectedToday` filter on `reviewed_at` (the
   *   admin-decision moment), so counts don't reset on later state
   *   transitions.
   * - `totalToday` derived (approved + rejected) so the sum is
   *   guaranteed internally consistent.
   */
  static async getStats(): Promise<DashboardStats> {
    const log = getLogger();
    const todayStart = startOfTodaySAST();

    const [pending, approvedToday, rejectedToday] = await Promise.all([
      prisma.verificationRequest.count({ where: { status: 'pending' } }),
      prisma.verificationRequest.count({
        where: { status: 'verified', reviewed_at: { gte: todayStart } },
      }),
      prisma.verificationRequest.count({
        where: { status: 'rejected', reviewed_at: { gte: todayStart } },
      }),
    ]);

    log.debug('[BE1] - Admin dashboard stats computed', {
      pending,
      approvedToday,
      rejectedToday,
      todayStart: todayStart.toISOString(),
    });

    return {
      pending,
      approvedToday,
      rejectedToday,
      totalToday: approvedToday + rejectedToday,
    };
  }
}