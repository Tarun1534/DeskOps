import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import { db } from '../../database/dataStore.js';
import { AppError } from '../../middleware/error.middleware.js';
import { AuthenticatedRequest, AuthUser } from '../../types/index.js';

const JWT_SECRET = process.env.JWT_SECRET || 'deskops-super-secure-jwt-secret-at-least-32-chars';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'deskops-super-secure-refresh-jwt-secret-at-least-32-chars';

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  organisationId: z.string().optional(),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(1),
});

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function issueTokenPair(user: {
  id: string;
  organisationId: string;
  email: string;
  name: string;
  role: AuthUser['role'];
  unitId?: string | null;
}) {
  const authUser: AuthUser = {
    id: user.id,
    organisationId: user.organisationId,
    email: user.email,
    name: user.name,
    role: user.role,
    unitId: user.unitId,
  };

  const accessToken = jwt.sign(authUser, JWT_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign(
    { userId: user.id, organisationId: user.organisationId, jti: crypto.randomUUID() },
    JWT_REFRESH_SECRET,
    { expiresIn: '7d' }
  );

  db.refreshTokens.set(hashToken(refreshToken), {
    userId: user.id,
    organisationId: user.organisationId,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    revokedAt: null,
  });

  return { authUser, accessToken, refreshToken };
}

export const login = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password, organisationId } = LoginSchema.parse(req.body);

    const user = Array.from(db.users.values()).find(
      (u) =>
        u.email.toLowerCase() === email.toLowerCase() &&
        (!organisationId || u.organisationId === organisationId)
    );

    if (!user || !user.isActive) {
      return next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'));
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'));
    }

    const org = db.organisations.get(user.organisationId);
    const { authUser, accessToken, refreshToken } = issueTokenPair(user);

    return res.status(200).json({
      success: true,
      data: {
        accessToken,
        refreshToken,
        user: authUser,
        organisation: org ? { id: org.id, name: org.name, slug: org.slug } : null,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const refresh = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { refreshToken } = RefreshSchema.parse(req.body);

    let decoded: { userId: string; organisationId: string };
    try {
      decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET) as {
        userId: string;
        organisationId: string;
      };
    } catch {
      return next(new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired'));
    }

    const tokenHash = hashToken(refreshToken);
    const stored = db.refreshTokens.get(tokenHash);
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      return next(new AppError(401, 'REFRESH_TOKEN_REVOKED', 'Refresh token has been revoked or expired'));
    }

    const user = db.users.get(decoded.userId);
    if (!user || !user.isActive || user.organisationId !== decoded.organisationId) {
      return next(new AppError(401, 'UNAUTHORIZED', 'User not found or inactive'));
    }

    // Rotate refresh token: revoke the used token and issue a fresh pair
    stored.revokedAt = new Date();
    const { authUser, accessToken, refreshToken: nextRefreshToken } = issueTokenPair(user);

    return res.status(200).json({
      success: true,
      data: {
        accessToken,
        refreshToken: nextRefreshToken,
        user: authUser,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const logout = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null;
    if (token) {
      const stored = db.refreshTokens.get(hashToken(token));
      if (stored) {
        stored.revokedAt = new Date();
      }
    }
    return res.status(200).json({ success: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
};

export const getMe = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Not authenticated'));
    }

    const user = db.users.get(req.user.id);
    if (!user) {
      return next(new AppError(404, 'USER_NOT_FOUND', 'User not found'));
    }

    const org = db.organisations.get(user.organisationId);

    return res.status(200).json({
      success: true,
      data: {
        user: {
          id: user.id,
          organisationId: user.organisationId,
          email: user.email,
          name: user.name,
          role: user.role,
          unitId: user.unitId,
        },
        organisation: org,
      },
    });
  } catch (err) {
    next(err);
  }
};
