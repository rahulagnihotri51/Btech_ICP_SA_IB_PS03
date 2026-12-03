import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import User from '../models/User.js';
import { AppError } from './errorHandler.js';

/**
 * Signs a JWT access token for a registered or guest user.
 *
 * @param {{ sub: string, username: string, role: 'RACER'|'ADMIN'|'GUEST', email?: string }} payload
 * @param {string} [expiresIn]
 * @returns {string}
 */
export function signAccessToken(payload, expiresIn = env.jwtExpiresIn) {
  return jwt.sign(payload, env.jwtSecret, { expiresIn });
}

/**
 * Verifies and decodes a JWT access token.
 *
 * @param {string} token
 * @returns {object}
 */
export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtSecret);
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim() || null;
}

/**
 * Builds auth middlewares bound to the provided User model (injectable for testing).
 *
 * @param {{ UserModel?: typeof User }} [options]
 */
export function createAuthMiddleware({ UserModel = User } = {}) {
  async function resolveUserFromToken(token) {
    const decoded = verifyAccessToken(token);

    if (decoded.role === 'GUEST') {
      return {
        id: decoded.sub,
        username: decoded.username,
        role: 'GUEST',
        isBanned: false,
      };
    }

    const user = await UserModel.findById(decoded.sub);
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'User account no longer exists');
    }
    if (user.isBanned) {
      throw new AppError(403, 'ACCOUNT_BANNED', 'Your account has been banned');
    }

    const publicUser = typeof user.toJSON === 'function' ? user.toJSON() : { ...user };
    return {
      ...publicUser,
      id: String(publicUser.id || publicUser._id || decoded.sub),
    };
  }

  async function requireAuth(req, _res, next) {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication token is required'));
      }
      req.user = await resolveUserFromToken(token);
      return next();
    } catch (err) {
      return next(err);
    }
  }

  async function optionalAuth(req, _res, next) {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        return next();
      }
      req.user = await resolveUserFromToken(token);
      return next();
    } catch {
      return next();
    }
  }

  return { requireAuth, optionalAuth };
}

/**
 * Role authorization middleware. Rejects callers whose role is not in allowedRoles.
 *
 * @param {...string} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this action'));
    }
    return next();
  };
}
