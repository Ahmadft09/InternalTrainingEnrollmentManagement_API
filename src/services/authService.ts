import bcrypt from 'bcryptjs';
import { UserModel } from '../models/User.js';
import { UserRole, UserSummary } from '../types/domain.js';
import { ConflictError, NotFoundError, UnauthorizedError } from '../utils/errors.js';
import { signAuthToken } from '../utils/jwt.js';

function toUserSummary(doc: {
  _id: unknown;
  name: string;
  email: string;
  role: UserRole;
  department: string | null;
  createdAt: Date;
}): UserSummary {
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    department: doc.department ?? null,
    createdAt: new Date(doc.createdAt).toISOString(),
  };
}

export class AuthService {
  constructor(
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

    const existing = await UserModel.findOne({ email: normalizedEmail }).select('_id').lean();
    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
    }

    const saltRounds = process.env.NODE_ENV === 'test' ? 6 : 12;
    const passwordHash = await bcrypt.hash(input.password, saltRounds);

    const created = await UserModel.create({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: input.role,
      department: input.department ?? null,
    });

    const user = toUserSummary(created);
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

    const doc = await UserModel.findOne({ email: normalizedEmail });
    if (!doc) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const isValid = await bcrypt.compare(input.password, doc.passwordHash);
    if (!isValid) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = toUserSummary(doc);
    const token = signAuthToken(
      { sub: user.id, email: user.email, role: user.role, name: user.name },
      this.jwtSecret,
      this.jwtExpiresIn
    );

    return { token, user };
  }

  async getProfile(userId: string): Promise<UserSummary> {
    const doc = await UserModel.findById(userId).select('-passwordHash');
    if (!doc) {
      throw new NotFoundError('User not found');
    }
    return toUserSummary(doc);
  }
}
