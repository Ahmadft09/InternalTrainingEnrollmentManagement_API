import mongoose from 'mongoose';
import { EnrollmentModel } from '../models/Enrollment.js';
import { TrainingDocument, TrainingModel } from '../models/Training.js';
import { EnrollmentStatus, JwtPayload, TrainingProgram, TrainingStatus } from '../types/domain.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';

interface PopulatedTrainer {
  _id: unknown;
  name: string;
  email: string;
}

type TrainingLean = Omit<TrainingDocument, 'trainerId'> & {
  _id: unknown;
  trainerId: PopulatedTrainer | unknown;
};

function mapTraining(
  doc: TrainingLean,
  currentUserId: string,
  myEnrollment?: { id: string; status: EnrollmentStatus } | null
): TrainingProgram {
  const trainerObj =
    doc.trainerId && typeof doc.trainerId === 'object' && 'name' in doc.trainerId
      ? (doc.trainerId as PopulatedTrainer)
      : { _id: doc.trainerId, name: 'Unknown Trainer', email: '' };

  const trainerIdStr = String(trainerObj._id);
  const enrolledCount = Number(doc.enrolledCount || 0);
  const availableSeats = Math.max(doc.seatLimit - enrolledCount, 0);

  return {
    id: String(doc._id),
    title: doc.title,
    description: doc.description,
    category: doc.category,
    location: doc.location,
    startDate: new Date(doc.startDate).toISOString(),
    endDate: new Date(doc.endDate).toISOString(),
    seatLimit: doc.seatLimit,
    status: doc.status,
    trainerId: trainerIdStr,
    trainerName: trainerObj.name,
    trainerEmail: trainerObj.email,
    enrolledCount,
    availableSeats,
    isFull: availableSeats === 0,
    isOwner: trainerIdStr === currentUserId,
    myEnrollmentId: myEnrollment?.id ?? null,
    myEnrollmentStatus: myEnrollment?.status ?? null,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export class TrainingService {
  async listTrainings(
    currentUser: JwtPayload,
    filters?: {
      search?: string;
      category?: string;
      status?: string;
      mine?: boolean;
    }
  ): Promise<TrainingProgram[]> {
    const query: Record<string, unknown> = {};

    if (filters?.category && filters.category !== 'ALL') {
      query.category = filters.category.trim();
    }

    if (filters?.status && (filters.status === 'OPEN' || filters.status === 'CLOSED')) {
      query.status = filters.status;
    }

    if (filters?.mine) {
      query.trainerId = currentUser.sub;
    }

    const docs = await TrainingModel.find(query)
      .populate('trainerId', 'name email')
      .sort({ startDate: 1, createdAt: -1 })
      .lean<TrainingLean[]>();

    const trainingIds = docs.map((d) => d._id);
    const myEnrollments = await EnrollmentModel.find({
      trainingId: { $in: trainingIds },
      employeeId: currentUser.sub,
      status: { $in: ['ENROLLED', 'COMPLETED'] },
    })
      .select('trainingId status')
      .lean<{ _id: unknown; trainingId: unknown; status: EnrollmentStatus }[]>();

    const myMap = new Map<string, { id: string; status: EnrollmentStatus }>();
    for (const enr of myEnrollments) {
      myMap.set(String(enr.trainingId), { id: String(enr._id), status: enr.status });
    }

    let mapped = docs.map((doc) =>
      mapTraining(doc, currentUser.sub, myMap.get(String(doc._id)) ?? null)
    );

    if (filters?.search && filters.search.trim().length > 0) {
      const q = filters.search.trim().toLowerCase();
      mapped = mapped.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.trainerName.toLowerCase().includes(q)
      );
    }

    return mapped;
  }

  async getTrainingById(trainingId: string, currentUser: JwtPayload): Promise<TrainingProgram> {
    if (!mongoose.Types.ObjectId.isValid(trainingId)) {
      throw new NotFoundError('Training program not found');
    }

    const doc = await TrainingModel.findById(trainingId)
      .populate('trainerId', 'name email')
      .lean<TrainingLean>();

    if (!doc) {
      throw new NotFoundError('Training program not found');
    }

    const myEnrollment = await EnrollmentModel.findOne({
      trainingId: doc._id,
      employeeId: currentUser.sub,
      status: { $in: ['ENROLLED', 'COMPLETED'] },
    })
      .select('status')
      .lean<{ _id: unknown; status: EnrollmentStatus }>();

    return mapTraining(
      doc,
      currentUser.sub,
      myEnrollment ? { id: String(myEnrollment._id), status: myEnrollment.status } : null
    );
  }

  async createTraining(
    trainer: JwtPayload,
    input: {
      title: string;
      description: string;
      category: string;
      location: string;
      startDate: string;
      endDate: string;
      seatLimit: number;
      status: TrainingStatus;
    }
  ): Promise<TrainingProgram> {
    const created = await TrainingModel.create({
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category.trim(),
      location: input.location.trim(),
      startDate: new Date(input.startDate),
      endDate: new Date(input.endDate),
      seatLimit: input.seatLimit,
      enrolledCount: 0,
      status: input.status,
      trainerId: trainer.sub,
    });

    return this.getTrainingById(String(created._id), trainer);
  }

  async updateTraining(
    trainingId: string,
    trainer: JwtPayload,
    input: {
      title?: string;
      description?: string;
      category?: string;
      location?: string;
      startDate?: string;
      endDate?: string;
      seatLimit?: number;
      status?: TrainingStatus;
    }
  ): Promise<TrainingProgram> {
    if (!mongoose.Types.ObjectId.isValid(trainingId)) {
      throw new NotFoundError('Training program not found');
    }

    const existing = await TrainingModel.findById(trainingId);
    if (!existing) {
      throw new NotFoundError('Training program not found');
    }

    if (String(existing.trainerId) !== trainer.sub) {
      throw new ForbiddenError('Only the trainer who created this training program can modify it');
    }

    const nextStart = input.startDate ? new Date(input.startDate) : existing.startDate;
    const nextEnd = input.endDate ? new Date(input.endDate) : existing.endDate;
    if (nextEnd.getTime() < nextStart.getTime()) {
      throw new BadRequestError('End date must be on or after start date');
    }

    const updateSet: Record<string, unknown> = {};
    if (input.title !== undefined) updateSet.title = input.title.trim();
    if (input.description !== undefined) updateSet.description = input.description.trim();
    if (input.category !== undefined) updateSet.category = input.category.trim();
    if (input.location !== undefined) updateSet.location = input.location.trim();
    if (input.startDate !== undefined) updateSet.startDate = nextStart;
    if (input.endDate !== undefined) updateSet.endDate = nextEnd;
    if (input.seatLimit !== undefined) updateSet.seatLimit = input.seatLimit;
    if (input.status !== undefined) updateSet.status = input.status;

    if (Object.keys(updateSet).length === 0) {
      throw new BadRequestError('No valid fields provided to update');
    }

    const filter: Record<string, unknown> = {
      _id: trainingId,
      trainerId: trainer.sub,
    };
    if (input.seatLimit !== undefined) {
      filter.enrolledCount = { $lte: input.seatLimit };
    }

    const updated = await TrainingModel.findOneAndUpdate(
      filter,
      { $set: updateSet },
      { returnDocument: 'after' }
    );
    if (!updated) {
      const refreshed = await TrainingModel.findById(trainingId);
      if (!refreshed) {
        throw new NotFoundError('Training program not found');
      }
      throw new ConflictError(
        `Cannot reduce seat limit to ${input.seatLimit} because ${refreshed.enrolledCount} employees are currently enrolled`,
        'SEAT_LIMIT_BELOW_ENROLLED'
      );
    }

    return this.getTrainingById(trainingId, trainer);
  }

  async deleteTraining(trainingId: string, trainer: JwtPayload): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(trainingId)) {
      throw new NotFoundError('Training program not found');
    }

    const existing = await TrainingModel.findById(trainingId);
    if (!existing) {
      throw new NotFoundError('Training program not found');
    }

    if (String(existing.trainerId) !== trainer.sub) {
      throw new ForbiddenError('Only the trainer who created this training program can delete it');
    }

    const deleted = await TrainingModel.findOneAndDelete({
      _id: trainingId,
      trainerId: trainer.sub,
      enrolledCount: 0,
    });

    if (!deleted) {
      throw new ConflictError(
        'Cannot delete a training program with active enrollments. Close the training or cancel enrollments first.',
        'HAS_ACTIVE_ENROLLMENTS'
      );
    }

    await EnrollmentModel.deleteMany({ trainingId });
  }
}
