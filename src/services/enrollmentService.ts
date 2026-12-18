import mongoose from 'mongoose';
import { EnrollmentModel } from '../models/Enrollment.js';
import { TrainingModel } from '../models/Training.js';
import {
  EmployeeEnrollmentView,
  EnrollmentStatus,
  JwtPayload,
  TrainerEnrollmentView,
  TrainingStatus,
} from '../types/domain.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors.js';

interface PopulatedTrainingForEmployee {
  _id: unknown;
  title: string;
  category: string;
  location: string;
  startDate: Date;
  endDate: Date;
  status: TrainingStatus;
  seatLimit: number;
  enrolledCount: number;
  trainerId: { _id: unknown; name: string } | unknown;
}

interface PopulatedTrainingForTrainer {
  _id: unknown;
  title: string;
  startDate: Date;
  endDate: Date;
  seatLimit: number;
  trainerId: unknown;
}

interface PopulatedEmployee {
  _id: unknown;
  name: string;
  email: string;
  department: string | null;
}

function mapEmployeeEnrollment(doc: {
  _id: unknown;
  trainingId: PopulatedTrainingForEmployee;
  status: EnrollmentStatus;
  notes: string | null;
  enrolledAt: Date;
  updatedAt: Date;
}): EmployeeEnrollmentView {
  const t = doc.trainingId;
  const trainerName =
    t.trainerId && typeof t.trainerId === 'object' && 'name' in t.trainerId
      ? String((t.trainerId as { name: string }).name)
      : 'Trainer';

  return {
    id: String(doc._id),
    trainingId: String(t._id),
    trainingTitle: t.title,
    trainingCategory: t.category,
    trainingLocation: t.location,
    trainingStartDate: new Date(t.startDate).toISOString(),
    trainingEndDate: new Date(t.endDate).toISOString(),
    trainingStatus: t.status,
    seatLimit: t.seatLimit,
    enrolledCount: t.enrolledCount,
    availableSeats: Math.max(t.seatLimit - t.enrolledCount, 0),
    trainerName,
    status: doc.status,
    notes: doc.notes ?? null,
    enrolledAt: new Date(doc.enrolledAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

function mapTrainerEnrollment(doc: {
  _id: unknown;
  trainingId: PopulatedTrainingForTrainer;
  employeeId: PopulatedEmployee;
  status: EnrollmentStatus;
  notes: string | null;
  enrolledAt: Date;
  updatedAt: Date;
}): TrainerEnrollmentView {
  return {
    id: String(doc._id),
    trainingId: String(doc.trainingId._id),
    trainingTitle: doc.trainingId.title,
    trainingStartDate: new Date(doc.trainingId.startDate).toISOString(),
    trainingEndDate: new Date(doc.trainingId.endDate).toISOString(),
    seatLimit: doc.trainingId.seatLimit,
    employeeId: String(doc.employeeId._id),
    employeeName: doc.employeeId.name,
    employeeEmail: doc.employeeId.email,
    employeeDepartment: doc.employeeId.department ?? null,
    status: doc.status,
    notes: doc.notes ?? null,
    enrolledAt: new Date(doc.enrolledAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export class EnrollmentService {
  async enrollInTraining(
    employee: JwtPayload,
    trainingId: string,
    notes?: string
  ): Promise<EmployeeEnrollmentView> {
    if (!mongoose.Types.ObjectId.isValid(trainingId)) {
      throw new NotFoundError('Training program not found');
    }

    const training = await TrainingModel.findById(trainingId);
    if (!training) {
      throw new NotFoundError('Training program not found');
    }

    if (training.status !== 'OPEN') {
      throw new BadRequestError(
        'Enrollment rejected: this training program is currently closed',
        'TRAINING_CLOSED'
      );
    }

    const existingActive = await EnrollmentModel.findOne({
      trainingId,
      employeeId: employee.sub,
      status: { $in: ['ENROLLED', 'COMPLETED'] },
    })
      .select('_id')
      .lean();

    if (existingActive) {
      throw new ConflictError(
        'You are already enrolled in this training program',
        'ALREADY_ENROLLED'
      );
    }

    // Critical business rule: atomically claim 1 seat only if enrolledCount < seatLimit and status === OPEN
    const claimed = await TrainingModel.findOneAndUpdate(
      {
        _id: trainingId,
        status: 'OPEN',
        $expr: { $lt: ['$enrolledCount', '$seatLimit'] },
      },
      { $inc: { enrolledCount: 1 } },
      { returnDocument: 'after' }
    );

    if (!claimed) {
      const latest = await TrainingModel.findById(trainingId).select('status').lean();
      if (!latest) {
        throw new NotFoundError('Training program not found');
      }
      if (latest.status !== 'OPEN') {
        throw new BadRequestError(
          'Enrollment rejected: this training program is currently closed',
          'TRAINING_CLOSED'
        );
      }
      throw new ConflictError(
        'Enrollment rejected: seat limit reached for this training program',
        'SEAT_LIMIT_REACHED'
      );
    }

    let createdId: string;
    try {
      const created = await EnrollmentModel.create({
        trainingId,
        employeeId: employee.sub,
        status: 'ENROLLED',
        notes: notes ?? null,
      });
      createdId = String(created._id);
    } catch (error) {
      // Compensate reserved seat if concurrent duplicate insertion occurred
      await TrainingModel.updateOne({ _id: trainingId }, { $inc: { enrolledCount: -1 } });
      const mongoErr = error as { code?: number };
      if (mongoErr?.code === 11000) {
        throw new ConflictError(
          'You are already enrolled in this training program',
          'ALREADY_ENROLLED'
        );
      }
      throw error;
    }

    return this.getEmployeeEnrollmentById(createdId, employee.sub);
  }

  private async getEmployeeEnrollmentById(
    enrollmentId: string,
    employeeId: string
  ): Promise<EmployeeEnrollmentView> {
    const doc = await EnrollmentModel.findOne({ _id: enrollmentId, employeeId })
      .populate({
        path: 'trainingId',
        select: 'title category location startDate endDate status seatLimit enrolledCount trainerId',
        populate: { path: 'trainerId', select: 'name' },
      })
      .lean();

    if (!doc || !doc.trainingId) {
      throw new NotFoundError('Enrollment not found');
    }

    return mapEmployeeEnrollment(
      doc as unknown as {
        _id: unknown;
        trainingId: PopulatedTrainingForEmployee;
        status: EnrollmentStatus;
        notes: string | null;
        enrolledAt: Date;
        updatedAt: Date;
      }
    );
  }

  async getMyEnrollments(employee: JwtPayload): Promise<EmployeeEnrollmentView[]> {
    const docs = await EnrollmentModel.find({ employeeId: employee.sub })
      .populate({
        path: 'trainingId',
        select: 'title category location startDate endDate status seatLimit enrolledCount trainerId',
        populate: { path: 'trainerId', select: 'name' },
      })
      .sort({ enrolledAt: -1 })
      .lean();

    return docs
      .filter((d) => Boolean(d.trainingId))
      .map((doc) =>
        mapEmployeeEnrollment(
          doc as unknown as {
            _id: unknown;
            trainingId: PopulatedTrainingForEmployee;
            status: EnrollmentStatus;
            notes: string | null;
            enrolledAt: Date;
            updatedAt: Date;
          }
        )
      );
  }

  async cancelMyEnrollment(
    enrollmentId: string,
    employee: JwtPayload
  ): Promise<EmployeeEnrollmentView> {
    if (!mongoose.Types.ObjectId.isValid(enrollmentId)) {
      throw new NotFoundError('Enrollment record not found');
    }

    const existing = await EnrollmentModel.findById(enrollmentId);
    if (!existing) {
      throw new NotFoundError('Enrollment record not found');
    }

    if (String(existing.employeeId) !== employee.sub) {
      throw new ForbiddenError('You can only cancel your own enrollment');
    }

    if (existing.status === 'CANCELLED') {
      throw new BadRequestError('This enrollment is already cancelled');
    }

    if (existing.status === 'COMPLETED') {
      throw new BadRequestError('Completed enrollments cannot be cancelled');
    }

    const updated = await EnrollmentModel.findOneAndUpdate(
      { _id: enrollmentId, employeeId: employee.sub, status: 'ENROLLED' },
      { $set: { status: 'CANCELLED' } },
      { returnDocument: 'after' }
    );

    if (!updated) {
      throw new ConflictError('Enrollment status changed concurrently. Please refresh.');
    }

    await TrainingModel.updateOne(
      { _id: existing.trainingId, enrolledCount: { $gt: 0 } },
      { $inc: { enrolledCount: -1 } }
    );

    return this.getEmployeeEnrollmentById(enrollmentId, employee.sub);
  }

  async getTrainingEnrollments(
    trainingId: string,
    trainer: JwtPayload
  ): Promise<{
    training: {
      id: string;
      title: string;
      seatLimit: number;
      enrolledCount: number;
      availableSeats: number;
    };
    enrollments: TrainerEnrollmentView[];
  }> {
    if (!mongoose.Types.ObjectId.isValid(trainingId)) {
      throw new NotFoundError('Training program not found');
    }

    const training = await TrainingModel.findById(trainingId);
    if (!training) {
      throw new NotFoundError('Training program not found');
    }

    if (String(training.trainerId) !== trainer.sub) {
      throw new ForbiddenError('You can only view enrollments for training programs you created');
    }

    const docs = await EnrollmentModel.find({ trainingId })
      .populate('trainingId', 'title startDate endDate seatLimit trainerId')
      .populate('employeeId', 'name email department')
      .sort({ enrolledAt: -1 })
      .lean();

    const enrollments = docs
      .filter((d) => Boolean(d.trainingId) && Boolean(d.employeeId))
      .map((doc) =>
        mapTrainerEnrollment(
          doc as unknown as {
            _id: unknown;
            trainingId: PopulatedTrainingForTrainer;
            employeeId: PopulatedEmployee;
            status: EnrollmentStatus;
            notes: string | null;
            enrolledAt: Date;
            updatedAt: Date;
          }
        )
      );

    return {
      training: {
        id: String(training._id),
        title: training.title,
        seatLimit: training.seatLimit,
        enrolledCount: training.enrolledCount,
        availableSeats: Math.max(training.seatLimit - training.enrolledCount, 0),
      },
      enrollments,
    };
  }

  async getTrainerEnrollmentsOverview(
    trainer: JwtPayload,
    filters?: { trainingId?: string; status?: string }
  ): Promise<TrainerEnrollmentView[]> {
    const ownedTrainings = await TrainingModel.find({ trainerId: trainer.sub })
      .select('_id')
      .lean<{ _id: unknown }[]>();

    const ownedIds = ownedTrainings.map((t) => String(t._id));
    if (ownedIds.length === 0) {
      return [];
    }

    const query: Record<string, unknown> = {
      trainingId: { $in: ownedIds },
    };

    if (filters?.trainingId) {
      if (!mongoose.Types.ObjectId.isValid(filters.trainingId) || !ownedIds.includes(filters.trainingId)) {
        return [];
      }
      query.trainingId = filters.trainingId;
    }

    if (
      filters?.status &&
      ['ENROLLED', 'COMPLETED', 'CANCELLED'].includes(filters.status)
    ) {
      query.status = filters.status;
    }

    const docs = await EnrollmentModel.find(query)
      .populate('trainingId', 'title startDate endDate seatLimit trainerId')
      .populate('employeeId', 'name email department')
      .sort({ enrolledAt: -1 })
      .lean();

    return docs
      .filter((d) => Boolean(d.trainingId) && Boolean(d.employeeId))
      .map((doc) =>
        mapTrainerEnrollment(
          doc as unknown as {
            _id: unknown;
            trainingId: PopulatedTrainingForTrainer;
            employeeId: PopulatedEmployee;
            status: EnrollmentStatus;
            notes: string | null;
            enrolledAt: Date;
            updatedAt: Date;
          }
        )
      );
  }

  async updateEnrollmentStatus(
    enrollmentId: string,
    trainer: JwtPayload,
    nextStatus: EnrollmentStatus
  ): Promise<TrainerEnrollmentView> {
    if (!mongoose.Types.ObjectId.isValid(enrollmentId)) {
      throw new NotFoundError('Enrollment record not found');
    }

    const existing = await EnrollmentModel.findById(enrollmentId);
    if (!existing) {
      throw new NotFoundError('Enrollment record not found');
    }

    const training = await TrainingModel.findById(existing.trainingId);
    if (!training) {
      throw new NotFoundError('Training program not found');
    }

    if (String(training.trainerId) !== trainer.sub) {
      throw new ForbiddenError('You can only manage enrollments for your own training programs');
    }

    const wasOccupyingSeat = existing.status === 'ENROLLED' || existing.status === 'COMPLETED';
    const willOccupySeat = nextStatus === 'ENROLLED' || nextStatus === 'COMPLETED';

    if (!wasOccupyingSeat && willOccupySeat) {
      const dup = await EnrollmentModel.findOne({
        _id: { $ne: enrollmentId },
        trainingId: existing.trainingId,
        employeeId: existing.employeeId,
        status: { $in: ['ENROLLED', 'COMPLETED'] },
      })
        .select('_id')
        .lean();

      if (dup) {
        throw new ConflictError(
          'Employee already has an active enrollment in this training program',
          'ALREADY_ENROLLED'
        );
      }

      const claimed = await TrainingModel.findOneAndUpdate(
        {
          _id: existing.trainingId,
          $expr: { $lt: ['$enrolledCount', '$seatLimit'] },
        },
        { $inc: { enrolledCount: 1 } },
        { returnDocument: 'after' }
      );

      if (!claimed) {
        throw new ConflictError(
          'Cannot reactivate enrollment: seat limit reached for this training program',
          'SEAT_LIMIT_REACHED'
        );
      }

      try {
        const updated = await EnrollmentModel.findOneAndUpdate(
          { _id: enrollmentId, status: 'CANCELLED' },
          { $set: { status: nextStatus } },
          { returnDocument: 'after' }
        );
        if (!updated) {
          await TrainingModel.updateOne(
            { _id: existing.trainingId, enrolledCount: { $gt: 0 } },
            { $inc: { enrolledCount: -1 } }
          );
          throw new ConflictError('Enrollment status changed concurrently. Please refresh.');
        }
      } catch (err) {
        await TrainingModel.updateOne(
          { _id: existing.trainingId, enrolledCount: { $gt: 0 } },
          { $inc: { enrolledCount: -1 } }
        );
        throw err;
      }
    } else if (wasOccupyingSeat && !willOccupySeat) {
      const updated = await EnrollmentModel.findOneAndUpdate(
        { _id: enrollmentId, status: { $in: ['ENROLLED', 'COMPLETED'] } },
        { $set: { status: 'CANCELLED' } },
        { returnDocument: 'after' }
      );
      if (updated) {
        await TrainingModel.updateOne(
          { _id: existing.trainingId, enrolledCount: { $gt: 0 } },
          { $inc: { enrolledCount: -1 } }
        );
      }
    } else if (existing.status !== nextStatus) {
      await EnrollmentModel.updateOne({ _id: enrollmentId }, { $set: { status: nextStatus } });
    }

    const refreshed = await EnrollmentModel.findById(enrollmentId)
      .populate('trainingId', 'title startDate endDate seatLimit trainerId')
      .populate('employeeId', 'name email department')
      .lean();

    return mapTrainerEnrollment(
      refreshed as unknown as {
        _id: unknown;
        trainingId: PopulatedTrainingForTrainer;
        employeeId: PopulatedEmployee;
        status: EnrollmentStatus;
        notes: string | null;
        enrolledAt: Date;
        updatedAt: Date;
      }
    );
  }
}
