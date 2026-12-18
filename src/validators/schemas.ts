import mongoose from 'mongoose';
import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email address is required').max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must not exceed 128 characters'),
  role: z.enum(['EMPLOYEE', 'TRAINER'], {
    message: 'Role must be either EMPLOYEE or TRAINER',
  }),
  department: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required'),
});

export const createTrainingSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(160),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(4000),
    category: z.string().trim().min(2, 'Category is required').max(80).default('Technical'),
    location: z.string().trim().min(2, 'Location is required').max(120).default('Online / Virtual'),
    startDate: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Valid startDate is required',
    }),
    endDate: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Valid endDate is required',
    }),
    seatLimit: z.coerce
      .number()
      .int('Seat limit must be a whole number')
      .min(1, 'Seat limit must be at least 1')
      .max(10000, 'Seat limit cannot exceed 10,000'),
    status: z.enum(['OPEN', 'CLOSED']).default('OPEN'),
  })
  .refine((data) => Date.parse(data.endDate) >= Date.parse(data.startDate), {
    message: 'End date must be on or after start date',
    path: ['endDate'],
  });

export const updateTrainingSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(160).optional(),
    description: z
      .string()
      .trim()
      .min(10, 'Description must be at least 10 characters')
      .max(4000)
      .optional(),
    category: z.string().trim().min(2).max(80).optional(),
    location: z.string().trim().min(2).max(120).optional(),
    startDate: z
      .string()
      .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Valid startDate is required' })
      .optional(),
    endDate: z
      .string()
      .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Valid endDate is required' })
      .optional(),
    seatLimit: z.coerce
      .number()
      .int('Seat limit must be a whole number')
      .min(1, 'Seat limit must be at least 1')
      .max(10000, 'Seat limit cannot exceed 10,000')
      .optional(),
    status: z.enum(['OPEN', 'CLOSED']).optional(),
  })
  .refine(
    (data) => {
      if (data.startDate && data.endDate) {
        return Date.parse(data.endDate) >= Date.parse(data.startDate);
      }
      return true;
    },
    {
      message: 'End date must be on or after start date',
      path: ['endDate'],
    }
  );

export const createEnrollmentSchema = z.object({
  trainingId: z
    .string()
    .trim()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), {
      message: 'Valid trainingId is required',
    }),
  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export const updateEnrollmentStatusSchema = z.object({
  status: z.enum(['ENROLLED', 'COMPLETED', 'CANCELLED'], {
    message: 'Status must be ENROLLED, COMPLETED, or CANCELLED',
  }),
});
