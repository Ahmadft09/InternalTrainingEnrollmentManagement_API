import mongoose, { Document, Schema, Types } from 'mongoose';
import { EnrollmentStatus } from '../types/domain.js';

export interface EnrollmentDocument extends Document {
  trainingId: Types.ObjectId;
  employeeId: Types.ObjectId;
  status: EnrollmentStatus;
  notes: string | null;
  enrolledAt: Date;
  updatedAt: Date;
}

const enrollmentSchema = new Schema<EnrollmentDocument>(
  {
    trainingId: { type: Schema.Types.ObjectId, ref: 'Training', required: true, index: true },
    employeeId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      required: true,
      enum: ['ENROLLED', 'COMPLETED', 'CANCELLED'],
      default: 'ENROLLED',
    },
    notes: { type: String, default: null, trim: true, maxlength: 500 },
  },
  {
    timestamps: { createdAt: 'enrolledAt', updatedAt: 'updatedAt' },
  }
);

enrollmentSchema.index({ trainingId: 1, status: 1 });
enrollmentSchema.index(
  { trainingId: 1, employeeId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['ENROLLED', 'COMPLETED'] } },
  }
);

export const EnrollmentModel =
  mongoose.models.Enrollment ||
  mongoose.model<EnrollmentDocument>('Enrollment', enrollmentSchema);
