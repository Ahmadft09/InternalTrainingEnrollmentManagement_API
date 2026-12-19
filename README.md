# Internal Training Enrollment Management System — Backend API (FSD-32)

A production-ready REST API for the **Internal Training Enrollment Management System** built with **Node.js**, **Express**, **TypeScript**, and **MongoDB Atlas (`mongoose`)**. It implements JWT-based authentication, strict role-based access control (`EMPLOYEE` and `TRAINER`), dynamic database-backed seat availability, and atomic seat-limit enforcement.

---

## Live Links

- **Live Backend API**: https://internaltrainingenrollmentmanagement-api-eevo.onrender.com
- **Live Frontend Application**: https://internaltrainingenrollmentmanagemen.vercel.app
- **Frontend Repository**: https://github.com/Ahmadft09/InternalTrainingEnrollmentManagement_FrontEnd

---

## Project Overview

- **Employees (`EMPLOYEE`)** can register, log in, browse available training programs with real-time seat availability, enroll in open trainings, view their enrollment status (`ENROLLED`, `COMPLETED`, `CANCELLED`), and cancel active enrollments.
- **Trainers (`TRAINER`)** can register, log in, create and manage training programs with defined seat limits, view enrolled employees per training or across all owned trainings, and update enrollment statuses.
- **Critical Business Rule**: Enrollment is strictly rejected once a training program's seat limit is reached. Seat reservation uses MongoDB's atomic `findOneAndUpdate` conditional `$expr: { $lt: ['$enrolledCount', '$seatLimit'] }` operation paired with a partial unique index on active enrollments, ensuring zero over-enrollment under concurrent requests.

---

## Tech Stack

- **Runtime & Framework**: Node.js, Express 5, TypeScript
- **Database**: MongoDB Atlas (`mongoose` ODM)
- **Authentication & Security**: JSON Web Tokens (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`, `express-rate-limit`
- **Validation**: `zod`
- **Testing**: `vitest`, `supertest`, `mongodb-memory-server`

---

## Project Structure

```text
InternalTrainingEnrollmentManagement_API/
├── src/
│   ├── config/
│   │   └── env.ts               # Environment configuration loader & MongoDB URI normalization
│   ├── db/
│   │   └── mongo.ts             # MongoDB Atlas connection, disconnect & ping helpers
│   ├── models/
│   │   ├── Enrollment.ts        # Enrollment Mongoose schema & partial unique index
│   │   ├── Training.ts          # Training Mongoose schema
│   │   └── User.ts              # User Mongoose schema
│   ├── middleware/
│   │   ├── auth.ts              # JWT verification & role-based access guard
│   │   └── errorHandler.ts      # Centralized error & 404 handlers
│   ├── routes/
│   │   ├── authRoutes.ts        # /api/auth/*
│   │   ├── enrollmentRoutes.ts  # /api/enrollments/*
│   │   ├── healthRoutes.ts      # /api/health
│   │   └── trainingRoutes.ts    # /api/trainings/*
│   ├── services/
│   │   ├── authService.ts       # User registration, login & profile lookup
│   │   ├── enrollmentService.ts # Atomic enrollment & seat-limit enforcement
│   │   └── trainingService.ts   # Training CRUD & dynamic availability queries
│   ├── types/
│   │   └── domain.ts            # Domain TypeScript types
│   ├── utils/
│   │   ├── errors.ts            # HTTP error classes
│   │   └── jwt.ts               # JWT sign & verify helpers
│   ├── validators/
│   │   └── schemas.ts           # Zod request schemas
│   ├── app.ts                   # Express application factory
│   └── server.ts                # Server bootstrap & graceful shutdown
├── tests/
│   └── api.test.ts              # End-to-end API & concurrency integration tests
├── .env.example                 # Environment variable template (safe for Git)
├── render.yaml                  # Render Web Service deployment configuration
├── tsconfig.json
└── package.json
```

---

## User Roles & Permissions

| Action / Resource | Public | `EMPLOYEE` | `TRAINER` |
| --- | :---: | :---: | :---: |
| Health check (`GET /api/health`) | Yes | Yes | Yes |
| Register (`POST /api/auth/register`) & Login (`POST /api/auth/login`) | Yes | Yes | Yes |
| Current user profile (`GET /api/auth/me`) | No (`401`) | Yes | Yes |
| List & view training programs (`GET /api/trainings`, `GET /api/trainings/:id`) | No (`401`) | Yes | Yes |
| Create training program (`POST /api/trainings`) | No (`401`) | No (`403`) | Yes |
| Update / delete owned training program (`PUT` / `DELETE /api/trainings/:id`) | No (`401`) | No (`403`) | Owner Only |
| View enrolled employees for owned training (`GET /api/trainings/:id/enrollments`) | No (`401`) | No (`403`) | Owner Only |
| Enroll in training (`POST /api/enrollments`) | No (`401`) | Yes | No (`403`) |
| View own enrollment status (`GET /api/enrollments/my`) | No (`401`) | Yes | No (`403`) |
| Cancel own enrollment (`PATCH /api/enrollments/:id/cancel`) | No (`401`) | Owner Only | No (`403`) |
| View all enrollments for owned trainings (`GET /api/enrollments/trainer`) | No (`401`) | No (`403`) | Yes |
| Update enrollment status (`PATCH /api/enrollments/:id/status`) | No (`401`) | No (`403`) | Training Owner |

---

## API Endpoints

All protected endpoints require the header: `Authorization: Bearer <JWT_TOKEN>`.

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Verifies API and MongoDB Atlas connectivity (`ping`) |
| `POST` | `/api/auth/register` | Public | Registers a new `EMPLOYEE` or `TRAINER`; returns JWT & user profile |
| `POST` | `/api/auth/login` | Public | Authenticates user credentials; returns JWT & user profile |
| `GET` | `/api/auth/me` | Authenticated | Returns the authenticated user's profile from MongoDB |
| `GET` | `/api/trainings` | Authenticated | Lists trainings with dynamic `enrolledCount`, `availableSeats`, and `isFull` |
| `GET` | `/api/trainings/:id` | Authenticated | Fetches a single training with live availability |
| `POST` | `/api/trainings` | `TRAINER` | Creates a new training program with `seatLimit` |
| `PUT` | `/api/trainings/:id` | `TRAINER` (Owner) | Updates training details or `seatLimit` (cannot go below active enrollments) |
| `DELETE` | `/api/trainings/:id` | `TRAINER` (Owner) | Deletes a training (rejected with `409` if active enrollments exist) |
| `GET` | `/api/trainings/:id/enrollments` | `TRAINER` (Owner) | Lists enrolled employees for a specific training |
| `POST` | `/api/enrollments` | `EMPLOYEE` | Enrolls employee atomically; rejects (`409`) if seat limit is reached |
| `GET` | `/api/enrollments/my` | `EMPLOYEE` | Lists the employee's enrollments and statuses |
| `PATCH` | `/api/enrollments/:id/cancel` | `EMPLOYEE` (Owner) | Cancels an `ENROLLED` record, atomically freeing 1 seat |
| `GET` | `/api/enrollments/trainer` | `TRAINER` | Lists enrollments across all trainings created by the trainer |
| `PATCH` | `/api/enrollments/:id/status` | `TRAINER` (Owner) | Updates enrollment status (`ENROLLED`, `COMPLETED`, `CANCELLED`) |

---

## Database Collections (MongoDB Atlas)

### `users`
- `_id`: `ObjectId`
- `name`: `String` (required)
- `email`: `String` (unique, lowercase, required)
- `passwordHash`: `String` (bcrypt hash, required)
- `role`: `'EMPLOYEE' | 'TRAINER'` (required)
- `department`: `String | null`
- `createdAt`, `updatedAt`: `Date`

### `trainings`
- `_id`: `ObjectId`
- `title`: `String` (required)
- `description`: `String` (required)
- `category`: `String` (required)
- `location`: `String` (required)
- `startDate`, `endDate`: `Date` (required)
- `seatLimit`: `Number` (`>= 1`, required)
- `enrolledCount`: `Number` (`>= 0`, default `0`)
- `status`: `'OPEN' | 'CLOSED'` (default `'OPEN'`)
- `trainerId`: `ObjectId` (ref `User`, indexed)
- `createdAt`, `updatedAt`: `Date`

### `enrollments`
- `_id`: `ObjectId`
- `trainingId`: `ObjectId` (ref `Training`, indexed)
- `employeeId`: `ObjectId` (ref `User`, indexed)
- `status`: `'ENROLLED' | 'COMPLETED' | 'CANCELLED'` (default `'ENROLLED'`)
- `notes`: `String | null`
- `enrolledAt`, `updatedAt`: `Date`
- Partial Unique Index on `{ trainingId: 1, employeeId: 1 }` where `status IN ('ENROLLED', 'COMPLETED')`

---

## Steps to Run Locally

1. **Clone the repository and install dependencies**
   ```bash
   git clone https://github.com/Ahmadft09/InternalTrainingEnrollmentManagement_API.git
   cd InternalTrainingEnrollmentManagement_API
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Update `.env` with your MongoDB Atlas `MONGODB_URI`, a secure `JWT_SECRET` (at least 16 characters), and `CORS_ALLOWED_ORIGINS=http://localhost:5173`.

3. **Start the development server**
   ```bash
   npm run dev
   ```
   The API starts on `http://localhost:5000` and connects to MongoDB Atlas.

4. **Run automated integration tests & build**
   ```bash
   npm test
   npm run typecheck
   npm run build
   ```
