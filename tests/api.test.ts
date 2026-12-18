import dotenv from 'dotenv';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AppConfig, normalizeMongoUri } from '../src/config/env.js';
import { connectMongo, disconnectMongo } from '../src/db/mongo.js';
import { EnrollmentModel } from '../src/models/Enrollment.js';
import { TrainingModel } from '../src/models/Training.js';
import { UserModel } from '../src/models/User.js';

dotenv.config();

function buildIsolatedTestUri(rawUri: string): string {
  const normalized = normalizeMongoUri(rawUri);
  const queryIdx = normalized.indexOf('?');
  const base = queryIdx === -1 ? normalized : normalized.slice(0, queryIdx);
  const query = queryIdx === -1 ? '' : normalized.slice(queryIdx);
  const schemeEnd = base.indexOf('://');
  const slashAfterHost = base.indexOf('/', schemeEnd + 3);
  const hostPart = slashAfterHost === -1 ? base : base.slice(0, slashAfterHost);
  return `${hostPart}/training_enrollment_test${query}`;
}

describe('Internal Training Enrollment Management API (MongoDB Integration)', () => {
  let mongod: MongoMemoryServer | undefined;
  let usingExternalTestDb = false;
  let app: ReturnType<typeof createApp>;

  const testConfig: AppConfig = {
    port: 5000,
    nodeEnv: 'test',
    mongodbUri: '',
    jwtSecret: 'integration-test-jwt-secret-key-min-32-chars',
    jwtExpiresIn: '1h',
    corsAllowedOrigins: ['http://localhost:5173'],
  };

  beforeAll(async () => {
    const externalUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
    let uri: string;
    if (externalUri) {
      usingExternalTestDb = true;
      uri = buildIsolatedTestUri(externalUri);
    } else {
      mongod = await MongoMemoryServer.create();
      uri = mongod.getUri();
    }

    await connectMongo(uri);
    await Promise.all([
      UserModel.syncIndexes(),
      TrainingModel.syncIndexes(),
      EnrollmentModel.syncIndexes(),
    ]);
    app = createApp(testConfig);
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  afterAll(async () => {
    if (usingExternalTestDb && mongoose.connection.readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.dropDatabase();
    }
    await disconnectMongo();
    if (mongod) {
      await mongod.stop();
    }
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

  it('normalizes MongoDB URIs containing unencoded @ in password', () => {
    const normalized = normalizeMongoUri(
      'mongodb+srv://user_name:Pass@2001@cluster0.example.mongodb.net/'
    );
    expect(normalized).toBe(
      'mongodb+srv://user_name:Pass%402001@cluster0.example.mongodb.net/'
    );
  });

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

    const trainerEnroll = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${trainerA.token}`)
      .send({ trainingId: training.id });
    expect(trainerEnroll.status).toBe(403);

    const trainerMyEnrollments = await request(app)
      .get('/api/enrollments/my')
      .set('Authorization', `Bearer ${trainerA.token}`);
    expect(trainerMyEnrollments.status).toBe(403);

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

    const e1 = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ trainingId: training.id });
    expect(e1.status).toBe(201);
    expect(e1.body.data.enrollment.status).toBe('ENROLLED');
    expect(e1.body.data.enrollment.availableSeats).toBe(1);

    const e1Dup = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ trainingId: training.id });
    expect(e1Dup.status).toBe(409);
    expect(e1Dup.body.code).toBe('ALREADY_ENROLLED');

    const e2 = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp2.token}`)
      .send({ trainingId: training.id });
    expect(e2.status).toBe(201);
    expect(e2.body.data.enrollment.availableSeats).toBe(0);

    // Critical Business Rule: 3rd enrollment rejected when seatLimit = 2
    const e3Rejected = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp3.token}`)
      .send({ trainingId: training.id });
    expect(e3Rejected.status).toBe(409);
    expect(e3Rejected.body.code).toBe('SEAT_LIMIT_REACHED');

    const shrinkFail = await request(app)
      .put(`/api/trainings/${training.id}`)
      .set('Authorization', `Bearer ${trainer.token}`)
      .send({ seatLimit: 1 });
    expect(shrinkFail.status).toBe(409);

    const deleteFail = await request(app)
      .delete(`/api/trainings/${training.id}`)
      .set('Authorization', `Bearer ${trainer.token}`);
    expect(deleteFail.status).toBe(409);

    const roster = await request(app)
      .get(`/api/trainings/${training.id}/enrollments`)
      .set('Authorization', `Bearer ${trainer.token}`);
    expect(roster.status).toBe(200);
    expect(roster.body.data.enrollments).toHaveLength(2);
    expect(roster.body.data.training.availableSeats).toBe(0);

    const completed = await request(app)
      .patch(`/api/enrollments/${e2.body.data.enrollment.id}/status`)
      .set('Authorization', `Bearer ${trainer.token}`)
      .send({ status: 'COMPLETED' });
    expect(completed.status).toBe(200);
    expect(completed.body.data.enrollment.status).toBe('COMPLETED');

    const e3StillRejected = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp3.token}`)
      .send({ trainingId: training.id });
    expect(e3StillRejected.status).toBe(409);

    const cancelled = await request(app)
      .patch(`/api/enrollments/${e1.body.data.enrollment.id}/cancel`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.enrollment.status).toBe('CANCELLED');
    expect(cancelled.body.data.enrollment.availableSeats).toBe(1);

    const e3Success = await request(app)
      .post('/api/enrollments')
      .set('Authorization', `Bearer ${emp3.token}`)
      .send({ trainingId: training.id });
    expect(e3Success.status).toBe(201);
    expect(e3Success.body.data.enrollment.availableSeats).toBe(0);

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
