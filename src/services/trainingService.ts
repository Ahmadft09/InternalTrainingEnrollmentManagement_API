import { DbExecutor } from '../db/pool.js';
import { EnrollmentStatus, JwtPayload, TrainingProgram, TrainingStatus } from '../types/domain.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';

interface TrainingRow {
  id: string;
  title: string;
  description: string;
  category: string;
  location: string;
  start_date: Date | string;
  end_date: Date | string;
  seat_limit: number;
  status: TrainingStatus;
  trainer_id: string;
  trainer_name: string;
  trainer_email: string;
  enrolled_count: number;
  my_enrollment_id: string | null;
  my_enrollment_status: EnrollmentStatus | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapTrainingRow(row: TrainingRow, currentUserId: string): TrainingProgram {
  const enrolledCount = Number(row.enrolled_count || 0);
  const availableSeats = Math.max(row.seat_limit - enrolledCount, 0);

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    location: row.location,
    startDate: new Date(row.start_date).toISOString(),
    endDate: new Date(row.end_date).toISOString(),
    seatLimit: row.seat_limit,
    status: row.status,
    trainerId: row.trainer_id,
    trainerName: row.trainer_name,
    trainerEmail: row.trainer_email,
    enrolledCount,
    availableSeats,
    isFull: availableSeats === 0,
    isOwner: row.trainer_id === currentUserId,
    myEnrollmentId: row.my_enrollment_id ?? null,
    myEnrollmentStatus: row.my_enrollment_status ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export class TrainingService {
  constructor(private readonly db: DbExecutor) {}

  async listTrainings(
    currentUser: JwtPayload,
    filters?: {
      search?: string;
      category?: string;
      status?: string;
      mine?: boolean;
    }
  ): Promise<TrainingProgram[]> {
    const conditions: string[] = [];
    const params: unknown[] = [currentUser.sub];

    if (filters?.search) {
      params.push(`%${filters.search.trim()}%`);
      const idx = params.length;
      conditions.push(`(t.title ILIKE $${idx} OR t.description ILIKE $${idx} OR u.name ILIKE $${idx})`);
    }

    if (filters?.category && filters.category !== 'ALL') {
      params.push(filters.category.trim());
      conditions.push(`t.category = $${params.length}`);
    }

    if (filters?.status && (filters.status === 'OPEN' || filters.status === 'CLOSED')) {
      params.push(filters.status);
      conditions.push(`t.status = $${params.length}`);
    }

    if (filters?.mine) {
      conditions.push(`t.trainer_id = $1`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT
        t.id,
        t.title,
        t.description,
        t.category,
        t.location,
        t.start_date,
        t.end_date,
        t.seat_limit,
        t.status,
        t.trainer_id,
        u.name AS trainer_name,
        u.email AS trainer_email,
        COALESCE(SUM(CASE WHEN e.status IN ('ENROLLED', 'COMPLETED') THEN 1 ELSE 0 END), 0)::int AS enrolled_count,
        me.id AS my_enrollment_id,
        me.status AS my_enrollment_status,
        t.created_at,
        t.updated_at
      FROM trainings t
      JOIN users u ON u.id = t.trainer_id
      LEFT JOIN enrollments e ON e.training_id = t.id
      LEFT JOIN enrollments me
        ON me.training_id = t.id
        AND me.employee_id = $1
        AND me.status IN ('ENROLLED', 'COMPLETED')
      ${whereClause}
      GROUP BY t.id, u.name, u.email, me.id, me.status
      ORDER BY t.start_date ASC, t.created_at DESC
    `;

    const result = await this.db.query<TrainingRow>(sql, params);
    return result.rows.map((row) => mapTrainingRow(row, currentUser.sub));
  }

  async getTrainingById(trainingId: string, currentUser: JwtPayload): Promise<TrainingProgram> {
    const sql = `
      SELECT
        t.id,
        t.title,
        t.description,
        t.category,
        t.location,
        t.start_date,
        t.end_date,
        t.seat_limit,
        t.status,
        t.trainer_id,
        u.name AS trainer_name,
        u.email AS trainer_email,
        COALESCE(SUM(CASE WHEN e.status IN ('ENROLLED', 'COMPLETED') THEN 1 ELSE 0 END), 0)::int AS enrolled_count,
        me.id AS my_enrollment_id,
        me.status AS my_enrollment_status,
        t.created_at,
        t.updated_at
      FROM trainings t
      JOIN users u ON u.id = t.trainer_id
      LEFT JOIN enrollments e ON e.training_id = t.id
      LEFT JOIN enrollments me
        ON me.training_id = t.id
        AND me.employee_id = $2
        AND me.status IN ('ENROLLED', 'COMPLETED')
      WHERE t.id = $1
      GROUP BY t.id, u.name, u.email, me.id, me.status
    `;

    const result = await this.db.query<TrainingRow>(sql, [trainingId, currentUser.sub]);
    const row = result.rows[0];
    if (!row) {
      throw new NotFoundError('Training program not found');
    }

    return mapTrainingRow(row, currentUser.sub);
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
    const inserted = await this.db.query<{ id: string }>(
      `INSERT INTO trainings (title, description, category, location, start_date, end_date, seat_limit, status, trainer_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        input.title.trim(),
        input.description.trim(),
        input.category.trim(),
        input.location.trim(),
        new Date(input.startDate).toISOString(),
        new Date(input.endDate).toISOString(),
        input.seatLimit,
        input.status,
        trainer.sub,
      ]
    );

    return this.getTrainingById(inserted.rows[0].id, trainer);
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
    await this.db.withTransaction(async (client) => {
      const existingRes = await client.query<{
        id: string;
        trainer_id: string;
        start_date: Date | string;
        end_date: Date | string;
        seat_limit: number;
      }>(
        'SELECT id, trainer_id, start_date, end_date, seat_limit FROM trainings WHERE id = $1 FOR UPDATE',
        [trainingId]
      );

      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundError('Training program not found');
      }

      if (existing.trainer_id !== trainer.sub) {
        throw new ForbiddenError('Only the trainer who created this training program can modify it');
      }

      const nextStart = input.startDate ? new Date(input.startDate) : new Date(existing.start_date);
      const nextEnd = input.endDate ? new Date(input.endDate) : new Date(existing.end_date);
      if (nextEnd.getTime() < nextStart.getTime()) {
        throw new BadRequestError('End date must be on or after start date');
      }

      if (input.seatLimit !== undefined) {
        const activeRes = await client.query<{ active_count: number }>(
          `SELECT COUNT(*)::int AS active_count
           FROM enrollments
           WHERE training_id = $1 AND status IN ('ENROLLED', 'COMPLETED')`,
          [trainingId]
        );
        const activeCount = Number(activeRes.rows[0]?.active_count || 0);
        if (input.seatLimit < activeCount) {
          throw new ConflictError(
            `Cannot reduce seat limit to ${input.seatLimit} because ${activeCount} employees are currently enrolled`,
            'SEAT_LIMIT_BELOW_ENROLLED'
          );
        }
      }

      const updates: string[] = [];
      const values: unknown[] = [];

      const pushUpdate = (column: string, value: unknown) => {
        values.push(value);
        updates.push(`${column} = $${values.length}`);
      };

      if (input.title !== undefined) pushUpdate('title', input.title.trim());
      if (input.description !== undefined) pushUpdate('description', input.description.trim());
      if (input.category !== undefined) pushUpdate('category', input.category.trim());
      if (input.location !== undefined) pushUpdate('location', input.location.trim());
      if (input.startDate !== undefined) pushUpdate('start_date', nextStart.toISOString());
      if (input.endDate !== undefined) pushUpdate('end_date', nextEnd.toISOString());
      if (input.seatLimit !== undefined) pushUpdate('seat_limit', input.seatLimit);
      if (input.status !== undefined) pushUpdate('status', input.status);

      if (updates.length === 0) {
        throw new BadRequestError('No valid fields provided to update');
      }

      updates.push('updated_at = NOW()');
      values.push(trainingId);

      await client.query(
        `UPDATE trainings SET ${updates.join(', ')} WHERE id = $${values.length}`,
        values
      );
    });

    return this.getTrainingById(trainingId, trainer);
  }

  async deleteTraining(trainingId: string, trainer: JwtPayload): Promise<void> {
    await this.db.withTransaction(async (client) => {
      const existingRes = await client.query<{ id: string; trainer_id: string }>(
        'SELECT id, trainer_id FROM trainings WHERE id = $1 FOR UPDATE',
        [trainingId]
      );

      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundError('Training program not found');
      }

      if (existing.trainer_id !== trainer.sub) {
        throw new ForbiddenError('Only the trainer who created this training program can delete it');
      }

      const activeRes = await client.query<{ active_count: number }>(
        `SELECT COUNT(*)::int AS active_count
         FROM enrollments
         WHERE training_id = $1 AND status IN ('ENROLLED', 'COMPLETED')`,
        [trainingId]
      );
      const activeCount = Number(activeRes.rows[0]?.active_count || 0);
      if (activeCount > 0) {
        throw new ConflictError(
          'Cannot delete a training program with active enrollments. Close the training or cancel enrollments first.',
          'HAS_ACTIVE_ENROLLMENTS'
        );
      }

      await client.query('DELETE FROM trainings WHERE id = $1', [trainingId]);
    });
  }
}
