# Internal Training Enrollment Management System — Backend API (FSD-32)

A production-ready REST API for the **Internal Training Enrollment Management System** built with **Node.js**, **Express**, **TypeScript**, and **PostgreSQL**. It implements JWT-based authentication, strict role-based access control (`EMPLOYEE` and `TRAINER`), dynamic database-backed seat availability, and transactional seat-limit enforcement.

---

## Live Links

- **Live Backend API**: _Pending deployment (will be updated upon deployment)_
- **Live Frontend Application**: _Pending deployment (will be updated upon deployment)_
- **Frontend Repository**: https://github.com/Ahmadft09/InternalTrainingEnrollmentManagement_FrontEnd

---

## Project Overview

- **Employees (`EMPLOYEE`)** can register, log in, browse available training programs with real-time seat availability, enroll in open trainings, view their enrollment status (`ENROLLED`, `COMPLETED`, `CANCELLED`), and cancel active enrollments.
- **Trainers (`TRAINER`)** can register, log in, create and manage training programs with defined seat limits, view enrolled employees per training or across all owned trainings, and update enrollment statuses.
- **Critical Business Rule**: Enrollment is strictly rejected once a training program's seat limit is reached. Concurrent enrollment attempts are serialized inside a PostgreSQL transaction using `SELECT ... FOR UPDATE` row-level locking, ensuring zero over-enrollment under race conditions.

---

## Tech Stack

- **Runtime & Framework**: Node.js, Express 5, TypeScript
- **Database**: PostgreSQL (`pg` connection pool + SQL schema initialization)
- **Authentication & Security**: JSON Web Tokens (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`, `express-rate-limit`
- **Validation**: `zod`
- **Testing**: `vitest`, `supertest`, `@electric-sql/pglite`

---

## Project Structure

```text
InternalTrainingEnrollmentManagement_API/
├── src/
│   ├── config/
│   │   └── env.ts               # Environment configuration loader & validation
│   ├── db/
│   │   ├── pool.ts              # PostgreSQL pool & transaction wrapper
│   │   └── schema.ts            # Database DDL tables, constraints & indexes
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
│   │   ├── enrollmentService.ts # Transactional enrollment & seat enforcement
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
├── .env.example                 # Environment variable template
├── render.yaml                  # Render Blueprint (Web Service + PostgreSQL)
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
| `GET` | `/api/health` | Public | Verifies API and PostgreSQL database connectivity |
| `POST` | `/api/auth/register` | Public | Registers a new `EMPLOYEE` or `TRAINER`; returns JWT & user profile |
| `POST` | `/api/auth/login` | Public | Authenticates user credentials; returns JWT & user profile |
| `GET` | `/api/auth/me` | Authenticated | Returns the authenticated user's profile from the database |
| `GET` | `/api/trainings` | Authenticated | Lists trainings with dynamic `enrolledCount`, `availableSeats`, and `isFull` |
| `GET` | `/api/trainings/:id` | Authenticated | Fetches a single training with live availability |
| `POST` | `/api/trainings` | `TRAINER` | Creates a new training program with `seatLimit` |
| `PUT` | `/api/trainings/:id` | `TRAINER` (Owner) | Updates training details or `seatLimit` (cannot go below active enrollments) |
| `DELETE` | `/api/trainings/:id` | `TRAINER` (Owner) | Deletes a training (rejected with `409` if active enrollments exist) |
| `GET` | `/api/trainings/:id/enrollments` | `TRAINER` (Owner) | Lists enrolled employees for a specific training |
| `POST` | `/api/enrollments` | `EMPLOYEE` | Enrolls employee transactionally; rejects (`409`) if seat limit is reached |
| `GET` | `/api/enrollments/my` | `EMPLOYEE` | Lists the employee's enrollments and statuses |
| `PATCH` | `/api/enrollments/:id/cancel` | `EMPLOYEE` (Owner) | Cancels an `ENROLLED` record, dynamically freeing 1 seat |
| `GET` | `/api/enrollments/trainer` | `TRAINER` | Lists enrollments across all trainings created by the trainer |
| `PATCH` | `/api/enrollments/:id/status` | `TRAINER` (Owner) | Updates enrollment status (`ENROLLED`, `COMPLETED`, `CANCELLED`) |

---

## Database Schema (PostgreSQL)

### `users`
- `id` (`UUID`, Primary Key)
- `name` (`VARCHAR(120)`, Not Null)
- `email` (`VARCHAR(255)`, Unique, Not Null)
- `password_hash` (`VARCHAR(255)`, Not Null)
- `role` (`VARCHAR(20)`, `EMPLOYEE` | `TRAINER`)
- `department` (`VARCHAR(100)`, Nullable)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)

### `trainings`
- `id` (`UUID`, Primary Key)
- `title` (`VARCHAR(160)`, Not Null)
- `description` (`TEXT`, Not Null)
- `category` (`VARCHAR(80)`, Not Null)
- `location` (`VARCHAR(120)`, Not Null)
- `start_date`, `end_date` (`TIMESTAMPTZ`, `end_date >= start_date`)
- `seat_limit` (`INTEGER`, `CHECK (seat_limit >= 1)`)
- `status` (`VARCHAR(20)`, `OPEN` | `CLOSED`)
- `trainer_id` (`UUID`, FK -> `users.id`)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)

### `enrollments`
- `id` (`UUID`, Primary Key)
- `training_id` (`UUID`, FK -> `trainings.id`)
- `employee_id` (`UUID`, FK -> `users.id`)
- `status` (`VARCHAR(20)`, `ENROLLED` | `COMPLETED` | `CANCELLED`)
- `notes` (`TEXT`, Nullable)
- `enrolled_at`, `updated_at` (`TIMESTAMPTZ`)
- Partial Unique Index `uq_active_enrollment` on `(training_id, employee_id)` where `status IN ('ENROLLED', 'COMPLETED')`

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
   Update `.env` with your PostgreSQL `DATABASE_URL`, a secure `JWT_SECRET` (at least 16 characters), and `CORS_ALLOWED_ORIGINS=http://localhost:5173`.

3. **Start the development server**
   ```bash
   npm run dev
   ```
   The API starts on `http://localhost:5000` and automatically initializes the PostgreSQL schema on startup.

4. **Run automated integration tests & build**
   ```bash
   npm test
   npm run typecheck
   npm run build
   ```
