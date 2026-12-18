import mongoose, { Document, Schema, Types } from 'mongoose';
import { TrainingStatus } from '../types/domain.js';

export interface TrainingDocument extends Document {
  title: string;
  description: string;
  category: string;
  location: string;
  startDate: Date;
  endDate: Date;
  seatLimit: number;
  enrolledCount: number;
  status: TrainingStatus;
  trainerId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const trainingSchema = new Schema<TrainingDocument>(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 4000 },
    category: { type: String, required: true, trim: true, default: 'General', maxlength: 80 },
    location: { type: String, required: true, trim: true, default: 'Online / Virtual', maxlength: 120 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    seatLimit: { type: Number, required: true, min: 1, max: 10000 },
    enrolledCount: { type: Number, required: true, default: 0, min: 0 },
    status: { type: String, required: true, enum: ['OPEN', 'CLOSED'], default: 'OPEN' },
    trainerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: true }
);

trainingSchema.index({ status: 1, startDate: 1 });

export const TrainingModel =
  mongoose.models.Training || mongoose.model<TrainingDocument>('Training', trainingSchema);
