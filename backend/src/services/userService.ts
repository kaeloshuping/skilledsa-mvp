// src/services/userService.ts
import prisma from '../config/database.js';
import { Prisma, User } from '@prisma/client';
import { getLogger } from '../utils/logger.js';

/**
 * Extended user shape including fields that BE2 will add to the schema.
 * Kept locally to avoid TS errors until the Prisma client is regenerated.
 */
type UserWithExtendedFields = User & {
  address?: string | null;
  city?: string | null;
  travelFeePerKm?: number | null;
  travelFeeLastChangedAt?: Date | null;
};

export class UserService {
  /**
   * Get a user by ID (excluding password hash).
   */
  static async getUserById(id: string): Promise<Omit<User, 'password_hash'> | null> {
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        verification_request: true,
      },
    });
    if (!user) return null;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password_hash, ...userWithoutPassword } = user;
    return userWithoutPassword;
  }

  /**
   * Apply the travel-fee change rules.
   */
  private static applyTravelFeeChange(
    user: UserWithExtendedFields,
    newFee: number | undefined,
    isAdminOverride: boolean,
  ): { travelFeePerKm?: number; travelFeeLastChangedAt?: Date } {
    if (newFee === undefined) return {};

    if (user.role !== 'contractor') {
      throw new Error('Only contractors can set a travel fee');
    }
    if (newFee < 5 || newFee > 15) {
      throw new Error('Travel fee must be between R5 and R15 per km');
    }

    if (user.travelFeeLastChangedAt) {
      const daysSince =
        (Date.now() - new Date(user.travelFeeLastChangedAt).getTime()) / (1000 * 60 * 60 * 24);

      if (daysSince < 30) {
        if (isAdminOverride) {
          getLogger().warn('[BE1] - Admin override: travel fee changed within 30 days', {
            userId: user.id,
            daysSince: Math.floor(daysSince),
          });
        } else {
          throw new Error(
            `Travel fee can only be changed once per month. Last change was ${Math.floor(daysSince)} days ago.`,
          );
        }
      }
    }

    return { travelFeePerKm: newFee, travelFeeLastChangedAt: new Date() };
  }

  /**
   * Update the current user's own profile (PUT /users/me).
   */
  static async updateMe(
    userId: string,
    data: {
      fullName?: string;
      phone?: string;
      address?: string;
      city?: string;
      travelFeePerKm?: number;
      notificationPrefs?: Record<string, unknown>;
    },
  ): Promise<Omit<User, 'password_hash'>> {
    const log = getLogger();

    const existing = (await prisma.user.findUnique({
      where: { id: userId },
    })) as UserWithExtendedFields | null;
    if (!existing) throw new Error('User not found');

    const feeFields = this.applyTravelFeeChange(existing, data.travelFeePerKm, false);

    const updateData: Prisma.UserUpdateInput = {};
    if (data.fullName !== undefined) updateData.full_name = data.fullName;
    if (data.phone !== undefined) updateData.phone = data.phone;
    if (data.address !== undefined) updateData.address = data.address;
    if (data.city !== undefined) updateData.city = data.city;
    if (data.notificationPrefs !== undefined) {
      updateData.notification_preference = data.notificationPrefs as Prisma.InputJsonValue;
    }
    if (feeFields.travelFeePerKm !== undefined) {
      (updateData as Prisma.UserUpdateInput & { travelFeePerKm?: number }).travelFeePerKm =
        feeFields.travelFeePerKm;
    }
    if (feeFields.travelFeeLastChangedAt !== undefined) {
      (
        updateData as Prisma.UserUpdateInput & { travelFeeLastChangedAt?: Date }
      ).travelFeeLastChangedAt = feeFields.travelFeeLastChangedAt;
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: updateData,
    });

    log.info('[BE1] - User profile updated (self)', { userId });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password_hash, ...userWithoutPassword } = updated;
    return userWithoutPassword;
  }

  /**
   * Legacy profile update (PUT /users/:id).
   */
  static async updateUser(
    id: string,
    data: {
      full_name?: string;
      phone?: string;
      notification_preference?: Prisma.InputJsonValue;
    },
    options: { isAdmin?: boolean } = {},
  ): Promise<Omit<User, 'password_hash'> | null> {
    const log = getLogger();
    const user = await prisma.user.update({
      where: { id },
      data: {
        full_name: data.full_name,
        phone: data.phone,
        notification_preference: data.notification_preference,
      },
    });
    log.info('[BE1] - User updated (legacy endpoint)', {
      userId: user.id,
      isAdmin: Boolean(options.isAdmin),
    });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password_hash, ...userWithoutPassword } = user;
    return userWithoutPassword;
  }

  /**
   * Admin: paginated list of users with filters.
   *
   * FIX: BUG-009 — response shape was camelCase (`fullName`,
   * `verificationStatus`, `isActive`, `createdAt`) but the frontend
   * `AdminUser` interface expects snake_case (matching the Prisma
   * model and the rest of the API surface). At runtime this produced
   * blank names + "Invalid Date" in the User Management table. Also
   * added the missing `address`/`last_login` fields the modal needs,
   * and computed `totalPages` for the frontend's pagination control.
   */
  static async listUsers(filters: {
    page: number;
    limit: number;
    role?: 'customer' | 'contractor' | 'admin';
    verificationStatus?: 'pending' | 'under_review' | 'verified' | 'rejected';
    search?: string;
  }): Promise<{
    users: Array<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      phone: string | null;
      address: string | null;
      city: string | null;
      verification_status: 'pending' | 'under_review' | 'verified' | 'rejected';
      is_active: boolean;
      created_at: Date;
      last_login: Date | null;
    }>;
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const log = getLogger();
    const { page, limit, role, verificationStatus, search } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.UserWhereInput = {};
    if (role) where.role = role;
    if (verificationStatus) where.verification_status = verificationStatus;
    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { full_name: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          phone: true,
          address: true,        // FIX: BUG-009 — modal needs this
          city: true,
          verification_status: true,
          is_active: true,
          created_at: true,
          last_login: true,     // FIX: BUG-009 — AdminUser type expects it
        },
      }),
      prisma.user.count({ where }),
    ]);

    // FIX: BUG-009 — return snake_case to match frontend AdminUser.
    const users = rows.map((u) => ({
      id: u.id,
      email: u.email,
      full_name: u.full_name,
      role: u.role,
      phone: u.phone,
      address: u.address ?? null,
      city: u.city ?? null,
      verification_status: u.verification_status,
      is_active: u.is_active,
      created_at: u.created_at,
      last_login: u.last_login ?? null,
    }));

    // FIX: BUG-009 — frontend's ListUsersResponse expects totalPages.
    const totalPages = Math.ceil(total / limit);

    log.debug('[BE1] - Admin listed users', { count: users.length, total, page, limit });
    return { users, total, page, limit, totalPages };
  }

  /**
   * Set a user's verification status and update their VerificationRequest (if pending).
   */
  static async setVerificationStatus(
    userId: string,
    status: 'verified' | 'rejected',
    adminId?: string,
    notes?: string,
  ): Promise<Omit<User, 'password_hash'> | null> {
    const log = getLogger();

    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      log.warn('[BE1] - setVerificationStatus: user not found', { userId });
      return null;
    }

    const result = await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: { verification_status: status },
      });

      const verificationRequest = await tx.verificationRequest.findUnique({
        where: { user_id: userId },
      });

      if (verificationRequest && verificationRequest.status === 'pending') {
        await tx.verificationRequest.update({
          where: { id: verificationRequest.id },
          data: {
            status,
            admin_id: adminId ?? null,
            admin_notes: notes ?? null,
            reviewed_at: new Date(),
          },
        });
      }

      return updatedUser;
    });

    log.info('[BE1] - User verification status set', {
      userId,
      status,
      adminId: adminId ?? null,
    });

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password_hash, ...userWithoutPassword } = result;
    return userWithoutPassword;
  }
}