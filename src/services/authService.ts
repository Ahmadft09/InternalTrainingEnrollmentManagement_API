import bcrypt from 'bcryptjs';
import { DbExecutor } from '../db/pool.js';
import { UserRole, UserSummary } from '../types/domain.js';
import { ConflictError, NotFoundError, UnauthorizedError } from '../utils/errors.js';
import { signAuthToken } from '../utils/jwt.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  department: string | null;
  created_at: Date | string;
}

function toUserSummary(row: Omit<UserRow, 'password_hash'>): UserSummary {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    department: row.department,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class AuthService {
  constructor(
    private readonly db: DbExecutor,
    private readonly jwtSecret: string,
    private readonly jwtExpiresIn: string
  ) {}

  async register(input: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    department?: string;
  }): Promise<{ token: string; user: UserSummary }> {
    const normalizedEmail = input.email.trim().toLowerCase();

    const existing = await this.db.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [normalizedEmail]
    );
    if (existing.rows.length > 0) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
    }

    const saltRounds = process.env.NODE_ENV === 'test' ? 6 : 12;
    const passwordHash = await bcrypt.hash(input.password, saltRounds);

    const inserted = await this.db.query<Omit<UserRow, 'password_hash'>>(
      `INSERT INTO users (name, email, password_hash, role, department)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, role, department, created_at`,
      [input.name.trim(), normalizedEmail, passwordHash, input.role, input.department ?? null]
    );

    const user = toUserSummary(inserted.rows[0]);
    const token = signAuthToken(
      { sub: user.id, email: user.email, role: user.role, name: user.name },
      this.jwtSecret,
      this.jwtExpiresIn
    );

    return { token, user };
  }

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ token: string; user: UserSummary }> {
    const normalizedEmail = input.email.trim().toLowerCase();

    const result = await this.db.query<UserRow>(
      `SELECT id, name, email, password_hash, role, department, created_at
       FROM users
       WHERE email = $1`,
      [normalizedEmail]
    );

    const row = result.rows[0];
    if (!row) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const isValid = await bcrypt.compare(input.password, row.password_hash);
    if (!isValid) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = toUserSummary(row);
    const token = signAuthToken(
      { sub: user.id, email: user.email, role: user.role, name: user.name },
      this.jwtSecret,
      this.jwtExpiresIn
    );

    return { token, user };
  }

  async getProfile(userId: string): Promise<UserSummary> {
    const result = await this.db.query<Omit<UserRow, 'password_hash'>>(
      `SELECT id, name, email, role, department, created_at
       FROM users
       WHERE id = $1`,
      [userId]
    );

    const row = result.rows[0];
    if (!row) {
      throw new NotFoundError('User not found');
    }

    return toUserSummary(row);
  }
}
