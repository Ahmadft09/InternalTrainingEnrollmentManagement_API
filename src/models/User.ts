import mongoose, { Document, Schema } from 'mongoose';
import { UserRole } from '../types/domain.js';

export interface UserDocument extends Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  department: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 255 },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true, enum: ['EMPLOYEE', 'TRAINER'] },
    department: { type: String, default: null, trim: true, maxlength: 100 },
  },
  { timestamps: true }
);

export const UserModel =
  mongoose.models.User || mongoose.model<UserDocument>('User', userSchema);
