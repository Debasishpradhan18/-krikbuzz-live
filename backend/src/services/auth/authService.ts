import bcrypt from 'bcrypt';
import jwt, { SignOptions } from 'jsonwebtoken';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
import { LoginInput, SignupInput } from '../../validators/authValidator.js';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: 'fan' | 'admin';
}

export interface JwtUserPayload {
  sub: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

const SALT_ROUNDS = env.NODE_ENV === 'test' ? 6 : 10;

export function signAuthToken(user: PublicUser): string {
  const payload: JwtUserPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

export function verifyAuthToken(token: string): JwtUserPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    }) as JwtUserPayload;
    if (!decoded || typeof decoded.sub !== 'string' || !decoded.role) {
      throw new AppError(401, 'Invalid authentication token');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, 'Invalid or expired authentication token');
  }
}

export async function signupUser(input: SignupInput): Promise<AuthResponse> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existing) {
    throw new AppError(409, 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  const created = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'fan', // Public signup always creates a fan account
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });

  const user: PublicUser = {
    id: created.id,
    name: created.name,
    email: created.email,
    role: created.role,
  };

  const token = signAuthToken(user);
  return { token, user };
}

export async function loginUser(input: LoginInput): Promise<AuthResponse> {
  const record = await prisma.user.findUnique({
    where: { email: input.email },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      passwordHash: true,
    },
  });

  if (!record) {
    throw new AppError(401, 'Invalid email or password');
  }

  const isValid = await bcrypt.compare(input.password, record.passwordHash);
  if (!isValid) {
    throw new AppError(401, 'Invalid email or password');
  }

  const user: PublicUser = {
    id: record.id,
    name: record.name,
    email: record.email,
    role: record.role,
  };

  const token = signAuthToken(user);
  return { token, user };
}

export async function getPublicUserById(userId: string): Promise<PublicUser> {
  const record = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });

  if (!record) {
    throw new AppError(401, 'User account not found');
  }

  return record;
}
