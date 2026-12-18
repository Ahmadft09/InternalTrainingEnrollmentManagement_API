import { DbExecutor } from '../db/pool.js';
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

interface EmployeeEnrollmentRow {
  id: string;
  training_id: string;
  training_title: string;
  training_category: string;
  training_location: string;
  training_start_date: Date | string;
  training_end_date: Date | string;
  training_status: TrainingStatus;
  seat_limit: number;
  enrolled_count: number;
  trainer_name: string;
  status: EnrollmentStatus;
  notes: string | null;
  enrolled_at: Date | string;
  updated_at: Date | string;
}

interface TrainerEnrollmentRow {
  id: string;
  training_id: string;
  training_title: string;
  training_start_date: Date | string;
  training_end_date: Date | string;
  seat_limit: number;
  employee_id: string;
  employee_name: string;
  employee_email: string;
  employee_department: string | null;
  status: EnrollmentStatus;
  notes: string | null;
  enrolled_at: Date | string;
  updated_at: Date | string;
}

function mapEmployeeEnrollment(row: EmployeeEnrollmentRow): EmployeeEnrollmentView {
  const enrolledCount = Number(row.enrolled_count || 0);
  return {
    id: row.id,
    trainingId: row.training_id,
    trainingTitle: row.training_title,
    trainingCategory: row.training_category,
    trainingLocation: row.training_location,
    trainingStartDate: new Date(row.training_start_date).toISOString(),
    trainingEndDate: new Date(row.training_end_date).toISOString(),
    trainingStatus: row.training_status,
    seatLimit: row.seat_limit,
    enrolledCount,
    availableSeats: Math.max(row.seat_limit - enrolledCount, 0),
    trainerName: row.trainer_name,
    status: row.status,
    notes: row.notes,
    enrolledAt: new Date(row.enrolled_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapTrainerEnrollment(row: TrainerEnrollmentRow): TrainerEnrollmentView {
  return {
    id: row.id,
    trainingId: row.training_id,
    trainingTitle: row.training_title,
    trainingStartDate: new Date(row.training_start_date).toISOString(),
    trainingEndDate: new Date(row.training_end_date).toISOString(),
    seatLimit: row.seat_limit,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    employeeEmail: row.employee_email,
    employeeDepartment: row.employee_department,
    status: row.status,
    notes: row.notes,
    enrolledAt: new Date(row.enrolled_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export class EnrollmentService {
  constructor(private readonly db: DbExecutor) {}

  async enrollInTraining(
    employee: JwtPayload,
    trainingId: string,
    notes?: string
  ): Promise<EmployeeEnrollmentView> {
    const enrollmentId = await this.db.withTransaction(async (client) => {
      // Lock the training row to serialize concurrent enrollment attempts for the same training
      const trainingRes = await client.query<{
        id: string;
        title: string;
        seat_limit: number;
        status: TrainingStatus;
      }>(
        'SELECT id, title, seat_limit, status FROM trainings WHERE id = $1 FOR UPDATE',
        [trainingId]
      );

      const training = trainingRes.rows[0];
      if (!training) {
        throw new NotFoundError('Training program not found');
      }

      if (training.status !== 'OPEN') {
        throw new BadRequestError(
          'Enrollment rejected: this training program is currently closed',
          'TRAINING_CLOSED'
        );
      }

      const existingRes = await client.query<{ id: string }>(
        `SELECT id
         FROM enrollments
         WHERE training_id = $1
           AND employee_id = $2
           AND status IN ('ENROLLED', 'COMPLETED')`,
        [trainingId, employee.sub]
      );
      if (existingRes.rows.length > 0) {
        throw new ConflictError(
          'You are already enrolled in this training program',
          'ALREADY_ENROLLED'
        );
      }

      const countRes = await client.query<{ active_count: number }>(
        `SELECT COUNT(*)::int AS active_count
         FROM enrollments
         WHERE training_id = $1 AND status IN ('ENROLLED', 'COMPLETED')`,
        [trainingId]
      );
      const activeCount = Number(countRes.rows[0]?.active_count || 0);

      // Critical business rule: reject enrollment once seat limit is reached
      if (activeCount >= training.seat_limit) {
        throw new ConflictError(
          'Enrollment rejected: seat limit reached for this training program',
          'SEAT_LIMIT_REACHED'
        );
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO enrollments (training_id, employee_id, status, notes)
         VALUES ($1, $2, 'ENROLLED', $3)
         RETURNING id`,
        [trainingId, employee.sub, notes ?? null]
      );

      return inserted.rows[0].id;
    });

    return this.getEmployeeEnrollmentById(enrollmentId, employee.sub);
  }

  private async getEmployeeEnrollmentById(
    enrollmentId: string,
    employeeId: string
  ): Promise<EmployeeEnrollmentView> {
    const res = await this.db.query<EmployeeEnrollmentRow>(
      `SELECT
         e.id,
         e.training_id,
         t.title AS training_title,
         t.category AS training_category,
         t.location AS training_location,
         t.start_date AS training_start_date,
         t.end_date AS training_end_date,
         t.status AS training_status,
         t.seat_limit,
         (
           SELECT COUNT(*)::int
           FROM enrollments ae
           WHERE ae.training_id = t.id AND ae.status IN ('ENROLLED', 'COMPLETED')
         ) AS enrolled_count,
         u.name AS trainer_name,
         e.status,
         e.notes,
         e.enrolled_at,
         e.updated_at
       FROM enrollments e
       JOIN trainings t ON t.id = e.training_id
       JOIN users u ON u.id = t.trainer_id
       WHERE e.id = $1 AND e.employee_id = $2`,
      [enrollmentId, employeeId]
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundError('Enrollment not found');
    }

    return mapEmployeeEnrollment(row);
  }

  async getMyEnrollments(employee: JwtPayload): Promise<EmployeeEnrollmentView[]> {
    const res = await this.db.query<EmployeeEnrollmentRow>(
      `SELECT
         e.id,
         e.training_id,
         t.title AS training_title,
         t.category AS training_category,
         t.location AS training_location,
         t.start_date AS training_start_date,
         t.end_date AS training_end_date,
         t.status AS training_status,
         t.seat_limit,
         (
           SELECT COUNT(*)::int
           FROM enrollments ae
           WHERE ae.training_id = t.id AND ae.status IN ('ENROLLED', 'COMPLETED')
         ) AS enrolled_count,
         u.name AS trainer_name,
         e.status,
         e.notes,
         e.enrolled_at,
         e.updated_at
       FROM enrollments e
       JOIN trainings t ON t.id = e.training_id
       JOIN users u ON u.id = t.trainer_id
       WHERE e.employee_id = $1
       ORDER BY e.enrolled_at DESC`,
      [employee.sub]
    );

    return res.rows.map(mapEmployeeEnrollment);
  }

  async cancelMyEnrollment(
    enrollmentId: string,
    employee: JwtPayload
  ): Promise<EmployeeEnrollmentView> {
    await this.db.withTransaction(async (client) => {
      const existingRes = await client.query<{
        id: string;
        employee_id: string;
        status: EnrollmentStatus;
      }>(
        'SELECT id, employee_id, status FROM enrollments WHERE id = $1 FOR UPDATE',
        [enrollmentId]
      );

      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundError('Enrollment record not found');
      }

      if (existing.employee_id !== employee.sub) {
        throw new ForbiddenError('You can only cancel your own enrollment');
      }

      if (existing.status === 'CANCELLED') {
        throw new BadRequestError('This enrollment is already cancelled');
      }

      if (existing.status === 'COMPLETED') {
        throw new BadRequestError('Completed enrollments cannot be cancelled');
      }

      await client.query(
        `UPDATE enrollments SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1`,
        [enrollmentId]
      );
    });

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
    const trainingRes = await this.db.query<{
      id: string;
      title: string;
      seat_limit: number;
      trainer_id: string;
    }>('SELECT id, title, seat_limit, trainer_id FROM trainings WHERE id = $1', [trainingId]);

    const training = trainingRes.rows[0];
    if (!training) {
      throw new NotFoundError('Training program not found');
    }

    if (training.trainer_id !== trainer.sub) {
      throw new ForbiddenError('You can only view enrollments for training programs you created');
    }

    const res = await this.db.query<TrainerEnrollmentRow>(
      `SELECT
         e.id,
         e.training_id,
         t.title AS training_title,
         t.start_date AS training_start_date,
         t.end_date AS training_end_date,
         t.seat_limit,
         emp.id AS employee_id,
         emp.name AS employee_name,
         emp.email AS employee_email,
         emp.department AS employee_department,
         e.status,
         e.notes,
         e.enrolled_at,
         e.updated_at
       FROM enrollments e
       JOIN trainings t ON t.id = e.training_id
       JOIN users emp ON emp.id = e.employee_id
       WHERE e.training_id = $1
       ORDER BY e.enrolled_at DESC`,
      [trainingId]
    );

    const enrollments = res.rows.map(mapTrainerEnrollment);
    const enrolledCount = enrollments.filter(
      (item) => item.status === 'ENROLLED' || item.status === 'COMPLETED'
    ).length;

    return {
      training: {
        id: training.id,
        title: training.title,
        seatLimit: training.seat_limit,
        enrolledCount,
        availableSeats: Math.max(training.seat_limit - enrolledCount, 0),
      },
      enrollments,
    };
  }

  async getTrainerEnrollmentsOverview(
    trainer: JwtPayload,
    filters?: { trainingId?: string; status?: string }
  ): Promise<TrainerEnrollmentView[]> {
    const conditions = ['t.trainer_id = $1'];
    const params: unknown[] = [trainer.sub];

    if (filters?.trainingId) {
      params.push(filters.trainingId);
      conditions.push(`e.training_id = $${params.length}`);
    }

    if (
      filters?.status &&
      ['ENROLLED', 'COMPLETED', 'CANCELLED'].includes(filters.status)
    ) {
      params.push(filters.status);
      conditions.push(`e.status = $${params.length}`);
    }

    const res = await this.db.query<TrainerEnrollmentRow>(
      `SELECT
         e.id,
         e.training_id,
         t.title AS training_title,
         t.start_date AS training_start_date,
         t.end_date AS training_end_date,
         t.seat_limit,
         emp.id AS employee_id,
         emp.name AS employee_name,
         emp.email AS employee_email,
         emp.department AS employee_department,
         e.status,
         e.notes,
         e.enrolled_at,
         e.updated_at
       FROM enrollments e
       JOIN trainings t ON t.id = e.training_id
       JOIN users emp ON emp.id = e.employee_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.enrolled_at DESC`,
      params
    );

    return res.rows.map(mapTrainerEnrollment);
  }

  async updateEnrollmentStatus(
    enrollmentId: string,
    trainer: JwtPayload,
    nextStatus: EnrollmentStatus
  ): Promise<TrainerEnrollmentView> {
    await this.db.withTransaction(async (client) => {
      const existingRes = await client.query<{
        id: string;
        training_id: string;
        employee_id: string;
        status: EnrollmentStatus;
        trainer_id: string;
        seat_limit: number;
      }>(
        `SELECT
           e.id,
           e.training_id,
           e.employee_id,
           e.status,
           t.trainer_id,
           t.seat_limit
         FROM enrollments e
         JOIN trainings t ON t.id = e.training_id
         WHERE e.id = $1
         FOR UPDATE OF e, t`,
        [enrollmentId]
      );

      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundError('Enrollment record not found');
      }

      if (existing.trainer_id !== trainer.sub) {
        throw new ForbiddenError('You can only manage enrollments for your own training programs');
      }

      const wasOccupyingSeat = existing.status === 'ENROLLED' || existing.status === 'COMPLETED';
      const willOccupySeat = nextStatus === 'ENROLLED' || nextStatus === 'COMPLETED';

      if (!wasOccupyingSeat && willOccupySeat) {
        const dupRes = await client.query<{ id: string }>(
          `SELECT id
           FROM enrollments
           WHERE training_id = $1
             AND employee_id = $2
             AND status IN ('ENROLLED', 'COMPLETED')
             AND id <> $3`,
          [existing.training_id, existing.employee_id, enrollmentId]
        );
        if (dupRes.rows.length > 0) {
          throw new ConflictError(
            'Employee already has an active enrollment in this training program',
            'ALREADY_ENROLLED'
          );
        }

        const countRes = await client.query<{ active_count: number }>(
          `SELECT COUNT(*)::int AS active_count
           FROM enrollments
           WHERE training_id = $1 AND status IN ('ENROLLED', 'COMPLETED')`,
          [existing.training_id]
        );
        const activeCount = Number(countRes.rows[0]?.active_count || 0);
        if (activeCount >= existing.seat_limit) {
          throw new ConflictError(
            'Cannot reactivate enrollment: seat limit reached for this training program',
            'SEAT_LIMIT_REACHED'
          );
        }
      }

      await client.query(
        'UPDATE enrollments SET status = $1, updated_at = NOW() WHERE id = $2',
        [nextStatus, enrollmentId]
      );
    });

    const res = await this.db.query<TrainerEnrollmentRow>(
      `SELECT
         e.id,
         e.training_id,
         t.title AS training_title,
         t.start_date AS training_start_date,
         t.end_date AS training_end_date,
         t.seat_limit,
         emp.id AS employee_id,
         emp.name AS employee_name,
         emp.email AS employee_email,
         emp.department AS employee_department,
         e.status,
         e.notes,
         e.enrolled_at,
         e.updated_at
       FROM enrollments e
       JOIN trainings t ON t.id = e.training_id
       JOIN users emp ON emp.id = e.employee_id
       WHERE e.id = $1`,
      [enrollmentId]
    );

    return mapTrainerEnrollment(res.rows[0]);
  }
}
