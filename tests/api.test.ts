import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AppConfig } from '../src/config/env.js';
import { DbClient, DbExecutor, QueryResultLike } from '../src/db/pool.js';
import { initializeSchema } from '../src/db/schema.js';
import { QueryResultRow } from 'pg';

function createPgliteExecutor(pg: PGlite): DbExecutor {
  // Serialize transactions on a single PGlite instance (just like row locks serialize concurrent requests)
  let txChain = Promise.resolve();

  const clientWrapper: DbClient = {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[]
    ): Promise<QueryResultLike<T>> {
      const res = await pg.query<T>(text, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },
  };

  return {
    query: clientWrapper.query,
    async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      const run = txChain.then(async () => {
        await pg.query('BEGIN');
        try {
          const result = await fn(clientWrapper);
          await pg.query('COMMIT');
          return result;
        } catch (err) {
          await pg.query('ROLLBACK');
          throw err;
        }
      });
      txChain = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
    async close() {
      await pg.close();
    },
  };
}

describe('Internal Training Enrollment Management API (Integration)', () => {
  let pg: PGlite;
  let db: DbExecutor;
  let app: ReturnType<typeof createApp>;

  const testConfig: AppConfig = {
    port: 5000,
    nodeEnv: 'test',
    databaseUrl: 'pglite://memory',
    databaseSsl: false,
    jwtSecret: 'integration-test-jwt-secret-key-min-32-chars',
    jwtExpiresIn: '1h',
    corsAllowedOrigins: ['http://localhost:5173'],
  };

  beforeAll(async () => {
    pg = new PGlite();
    db = createPgliteExecutor(pg);
    await initializeSchema(db);
    app = createApp(db, testConfig);
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE enrollments, trainings, users CASCADE');
  });

  afterAll(async () => {
    await db.close();
  });

  async function registerUser(
    role: 'EMPLOYEE' | 'TRAINER',
    email: string,
    name = `${role} User`
  ) {
    const res = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'Password123!',
      role,
      department: role === 'TRAINER' ? 'L&D' : 'Engineering',
    });
    expect(res.status).toBe(201);
    return res.body.data as {
      token: string;
      user: { id: string; name: string; email: string; role: 'EMPLOYEE' | 'TRAINER' };
    };
  }

  async function createSampleTraining(
    trainerToken: string,
    overrides: Partial<{
      title: string;
      description: string;
      category: string;
      location: string;
      startDate: string;
      endDate: string;
      seatLimit: number;
      status: 'OPEN' | 'CLOSED';
    }> = {}
  ) {
    const res = await request(app)
      .post('/api/trainings')
      .set('Authorization', `Bearer ${trainerToken}`)
      .send({
        title: 'Cloud Architecture Workshop',
        description: 'Hands-on training covering resilient distributed architectures.',
        category: 'Cloud',
        location: 'Room 4B / Zoom',
        startDate: '2027-02-10T09:00:00.000Z',
        endDate: '2027-02-10T17:00:00.000Z',
        seatLimit: 2,
        status: 'OPEN',
        ...overrides,
      });
    expect(res.status).toBe(201);
    return res.body.data.training;
  }

  it('reports healthy database connection on GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
  });

  it('handles registration, duplicate emails, login, and JWT authentication', async () => {
    const registered = await registerUser('EMPLOYEE', 'alice@company.com', 'Alice');
    expect(registered.user.role).toBe('EMPLOYEE');
    expect(registered.token).toBeTruthy();

    const dup = await request(app).post('/api/auth/register').send({
      name: 'Alice Dup',
      email: 'ALICE@company.com',
      password: 'Password123!',
      role: 'EMPLOYEE',
    });
    expect(dup.status).toBe(409);

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@company.com',
      password: 'WrongPassword',
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@company.com',
      password: 'Password123!',
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.body.data.token).toBeTruthy();

    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const badToken = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badToken.status).toBe(401);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${goodLogin.body.data.token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('alice@company.com');
  });

  it('strictly enforces role-based access control across endpoints', async () => {
    const trainerA = await registerUser('TRAINER', 'trainer.a@company.com', 'Trainer A');
    const trainerB = await registerUser('TRAINER', 'trainer.b@company.com', 'Trainer B');
    const employee = await registerUser('EMPLOYEE', 'emp1@company.com', 'Emp 1');

    const training = await createSampleTraining(trainerA.token);

    // Employee blocked from trainer-only endpoints
    const empCreate = await request(app)
      .post('/api/trainings')
      .set('Authorization', `Bearer ${employee.token}`)
      .send({
        title: 'Unauthorized',
        description: 'Should fail because user is employee',
        category: 'General',
        location: 'Online',
        startDate: '2027-02-10T09:00:00.000Z',
        endDate: '2027-02-10T10:00:00.000Z',
        seatLimit: 5,
      });
    expect(empCreate.status).toBe(403);

    const empViewTrainerEnrollments = await request(app)
      .get('/api/enrollments/trainer')
      .set('Authorization', `Bearer ${employee.token}`);
    expect(empViewTrainerEnrollments.status).toBe(403);

    const empViewTrainingEnrollments = await request(app)
      .get(`/api/trainings/${training.id}/enrollments`)
      .set('Authorization', `Bearer ${employee.token}`);
    expect(empViewTrainingEnrollments.status).toBe(403);

    // Trainer blocked from employee-only endpoints
    const trainerEnroll = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${trainerA.token}`)
      .send({ trainingId: training.id });
    expect(trainerEnroll.status).toBe(403);

    const trainerMyEnrollments = await request(app)
      .get('/api/enrollments/my')
      .set('Authorization', `Bearer ${trainerA.token}`);
    expect(trainerMyEnrollments.status).toBe(403);

    // Trainer B cannot modify or inspect Trainer A's training
    const otherTrainerEdit = await request(app)
      .put(`/api/trainings/${training.id}`)
      .set('Authorization', `Bearer ${trainerB.token}`)
      .send({ title: 'Hijacked Title' });
    expect(otherTrainerEdit.status).toBe(403);

    const otherTrainerView = await request(app)
      .get(`/api/trainings/${training.id}/enrollments`)
      .set('Authorization', `Bearer ${trainerB.token}`);
    expect(otherTrainerView.status).toBe(403);
  });

  it('enforces seat limits strictly and updates dynamic availability in the database', async () => {
    const trainer = await registerUser('TRAINER', 'trainer@company.com', 'Lead Trainer');
    const emp1 = await registerUser('EMPLOYEE', 'emp1@company.com', 'Employee One');
    const emp2 = await registerUser('EMPLOYEE', 'emp2@company.com', 'Employee Two');
    const emp3 = await registerUser('EMPLOYEE', 'emp3@company.com', 'Employee Three');

    const training = await createSampleTraining(trainer.token, { seatLimit: 2 });
    expect(training.availableSeats).toBe(2);
    expect(training.enrolledCount).toBe(0);

    // Emp1 enrolls (1/2)
    const e1 = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ trainingId: training.id });
    expect(e1.status).toBe(201);
    expect(e1.body.data.enrollment.status).toBe('ENROLLED');
    expect(e1.body.data.enrollment.availableSeats).toBe(1);

    // Emp1 cannot enroll twice in the same training
    const e1Dup = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ trainingId: training.id });
    expect(e1Dup.status).toBe(409);
    expect(e1Dup.body.code).toBe('ALREADY_ENROLLED');

    // Emp2 enrolls (2/2)
    const e2 = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp2.token}`)
      .send({ trainingId: training.id });
    expect(e2.status).toBe(201);
    expect(e2.body.data.enrollment.availableSeats).toBe(0);

    // CRITICAL BUSINESS RULE: Emp3 is rejected when seat limit is reached
    const e3Rejected = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp3.token}`)
      .send({ trainingId: training.id });
    expect(e3Rejected.status).toBe(409);
    expect(e3Rejected.body.code).toBe('SEAT_LIMIT_REACHED');

    // Trainer cannot lower seat limit below active enrollments
    const shrinkFail = await request(app)
      .put(`/api/trainings/${training.id}`)
      .set('Authorization', `Bearer ${trainer.token}`)
      .send({ seatLimit: 1 });
    expect(shrinkFail.status).toBe(409);

    // Trainer cannot delete training with active enrollments
    const deleteFail = await request(app)
      .delete(`/api/trainings/${training.id}`)
      .set('Authorization', `Bearer ${trainer.token}`);
    expect(deleteFail.status).toBe(409);

    // Trainer views enrolled employees
    const roster = await request(app)
      .get(`/api/trainings/${training.id}/enrollments`)
      .set('Authorization', `Bearer ${trainer.token}`);
    expect(roster.status).toBe(200);
    expect(roster.body.data.enrollments).toHaveLength(2);
    expect(roster.body.data.training.availableSeats).toBe(0);

    // Trainer marks Emp2 as COMPLETED (still occupies a seat)
    const completed = await request(app)
      .patch(`/api/enrollments/${e2.body.data.enrollment.id}/status`)
      .set('Authorization', `Bearer ${trainer.token}`)
      .send({ status: 'COMPLETED' });
    expect(completed.status).toBe(200);
    expect(completed.body.data.enrollment.status).toBe('COMPLETED');

    // Emp3 is still rejected because COMPLETED still occupies a seat
    const e3StillRejected = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp3.token}`)
      .send({ trainingId: training.id });
    expect(e3StillRejected.status).toBe(409);

    // Emp1 cancels enrollment -> frees 1 seat
    const cancelled = await request(app)
      .patch(`/api/enrollments/${e1.body.data.enrollment.id}/cancel`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.enrollment.status).toBe('CANCELLED');
    expect(cancelled.body.data.enrollment.availableSeats).toBe(1);

    // Now Emp3 can enroll
    const e3Success = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp3.token}`)
      .send({ trainingId: training.id });
    expect(e3Success.status).toBe(201);
    expect(e3Success.body.data.enrollment.availableSeats).toBe(0);

    // Emp2 checks their enrollment status
    const emp2Mine = await request(app)
      .get('/api/enrollments/my')
      .set('Authorization', `Bearer ${emp2.token}`);
    expect(emp2Mine.status).toBe(200);
    expect(emp2Mine.body.data.enrollments[0].status).toBe('COMPLETED');
  });

  it('prevents over-enrollment under concurrent requests', async () => {
    const trainer = await registerUser('TRAINER', 'concurrent.trainer@company.com');
    const training = await createSampleTraining(trainer.token, { seatLimit: 2 });

    const employees = await Promise.all(
      [1, 2, 3, 4, 5].map((i) => registerUser('EMPLOYEE', `race${i}@company.com`, `Race ${i}`))
    );

    const results = await Promise.all(
      employees.map((emp) =>
        request(app)
          .post('/api/enrollments')
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ trainingId: training.id })
      )
    );

    const successes = results.filter((r) => r.status === 201);
    const rejections = results.filter((r) => r.status === 409);

    expect(successes).toHaveLength(2);
    expect(rejections).toHaveLength(3);

    const checkTraining = await request(app)
      .get(`/api/trainings/${training.id}`)
      .set('Authorization', `Bearer ${trainer.token}`);
    expect(checkTraining.status).toBe(200);
    expect(checkTraining.body.data.training.enrolledCount).toBe(2);
    expect(checkTraining.body.data.training.availableSeats).toBe(0);
  });

  it('rejects enrollment into CLOSED training programs', async () => {
    const trainer = await registerUser('TRAINER', 'closed.trainer@company.com');
    const employee = await registerUser('EMPLOYEE', 'closed.emp@company.com');
    const training = await createSampleTraining(trainer.token, { status: 'CLOSED', seatLimit: 10 });

    const res = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${employee.token}`)
      .send({ trainingId: training.id });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('TRAINING_CLOSED');
  });
});
