// src/utils/validation.ts
import { z } from 'zod';

// Password: min 8 chars, at least one uppercase and one number
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export const signupSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: passwordSchema,
  full_name: z.string().min(1, 'Full name is required'),
  role: z.enum(['customer', 'contractor', 'admin']),
  phone: z.string().optional(),
  popia_consent: z.boolean().refine((val) => val === true, {
    message: 'You must consent to POPIA',
  }),
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export const logoutSchema = z.object({
  refreshToken: z.string().optional(),
});

export const updateProfileSchema = z.object({
  full_name: z.string().optional(),
  phone: z.string().optional(),
  notification_preference: z.record(z.any()).optional(),
});

export const updateMeSchema = z.object({
  fullName: z.string().min(1).optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  travelFeePerKm: z.number().min(5).max(15).optional(),
  notificationPrefs: z
    .object({
      email: z.boolean().optional(),
      sms: z.boolean().optional(),
      push: z.boolean().optional(),
    })
    .optional(),
});

export const verificationSubmitSchema = z.object({
  id_photo_url: z.string().url(),
  selfie_url: z.string().url(),
  certificate_url: z.string().url().optional(),
});

export const verificationReviewSchema = z.object({
  notes: z.string().optional(),
});

// ============================================================
// JOB SCHEMAS
// ============================================================

const jobFieldsSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  description: z.string().min(1, 'Description is required'),
  trade: z.string().min(1, 'Trade is required'),
  photos: z.array(z.string().url()).optional().default([]),
  locationLat: z
    .number()
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90')
    .optional(),
  locationLng: z
    .number()
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180')
    .optional(),
  needsConsultation: z.boolean().default(false),
  travelFeeAccepted: z.boolean().default(true),
  city: z.string().min(1, 'City is required'),
  address: z.string().optional(),
});

export const createJobSchema = jobFieldsSchema.refine(
  (data) =>
    (data.locationLat === undefined && data.locationLng === undefined) ||
    (data.locationLat !== undefined && data.locationLng !== undefined),
  { message: 'locationLat and locationLng must be provided together' },
);

export const updateJobSchema = jobFieldsSchema.partial();

const jobStatusEnum = z.enum([
  'draft',
  'open',
  'quoted',
  'accepted',
  'active',
  'completed',
  'cancelled',
]);

export const listJobsQuerySchema = z.object({
  trade: z.string().optional(),
  city: z.string().optional(),
  customerId: z.string().uuid().optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radius: z.coerce.number().positive().default(35),
  travelFeeAccepted: z.coerce.boolean().optional(),
  status: jobStatusEnum.optional(),
  limit: z.coerce.number().int().positive().max(50).default(20),
});

// ============================================================
// ADMIN SCHEMAS
// ============================================================

/**
 * Schema for admin user list query.
 *
 * FIX: BUG-009 — added 'under_review' to the verificationStatus
 * filter enum. The value exists in the DB enum (added by BUG-008)
 * but was missing here, so admins couldn't filter for it.
 */
export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  role: z.enum(['customer', 'contractor', 'admin']).optional(),
  verificationStatus: z
    .enum(['pending', 'under_review', 'verified', 'rejected'])
    .optional(),
  search: z.string().optional(),
});