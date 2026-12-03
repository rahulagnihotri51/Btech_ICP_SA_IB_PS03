import crypto from 'node:crypto';
import { Router } from 'express';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { AppError } from '../middlewares/errorHandler.js';
import { validate } from '../middlewares/validate.js';
import { createAuthRateLimiter } from '../middlewares/rateLimiter.js';
import { createAuthMiddleware, signAccessToken } from '../middlewares/auth.js';
import { guestSchema, loginSchema, registerSchema } from '../validators/auth.validator.js';

function sanitizeUser(user) {
  if (!user) return null;
  if (typeof user.toJSON === 'function') {
    return user.toJSON();
  }
  const { passwordHash: _ignored, __v: _v, _id, ...rest } = user;
  return { ...rest, id: String(rest.id || _id) };
}

/**
 * Builds the authentication router (`/api/v1/auth`).
 *
 * @param {{ UserModel?: typeof User, rateLimitOptions?: object }} [options]
 * @returns {import('express').Router}
 */
export function createAuthRouter({ UserModel = User, rateLimitOptions } = {}) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware({ UserModel });
  const authLimiter = createAuthRateLimiter(rateLimitOptions);

  router.post(
    '/register',
    authLimiter,
    validate(registerSchema),
    async (req, res, next) => {
      try {
        const { username, email, password } = req.body;
        const existing = await UserModel.findOne({ $or: [{ email }, { username }] });
        if (existing) {
          const field = existing.email === email ? 'Email' : 'Username';
          throw new AppError(409, 'CONFLICT', `${field} is already in use`);
        }

        const passwordHash = await UserModel.hashPassword(password);
        const created = await UserModel.create({
          username,
          email,
          passwordHash,
          role: 'RACER',
        });

        const publicUser = sanitizeUser(created);
        const accessToken = signAccessToken({
          sub: publicUser.id,
          username: publicUser.username,
          role: publicUser.role,
        });

        res.status(201).json({
          success: true,
          data: { user: publicUser, accessToken },
          message: 'Registered successfully',
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/login',
    authLimiter,
    validate(loginSchema),
    async (req, res, next) => {
      try {
        const { email, password } = req.body;
        const query = UserModel.findOne({ email });
        const user =
          typeof query?.select === 'function' ? await query.select('+passwordHash') : await query;

        if (!user || !(await user.comparePassword(password))) {
          throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
        }
        if (user.isBanned) {
          throw new AppError(403, 'ACCOUNT_BANNED', 'Your account has been banned');
        }

        const publicUser = sanitizeUser(user);
        const accessToken = signAccessToken({
          sub: publicUser.id,
          username: publicUser.username,
          role: publicUser.role,
        });

        res.json({
          success: true,
          data: { user: publicUser, accessToken },
          message: 'Logged in successfully',
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/guest',
    authLimiter,
    validate(guestSchema),
    (req, res) => {
      const { nickname } = req.body;
      const guestId = `guest_${crypto.randomUUID().slice(0, 8)}`;
      const user = { id: guestId, username: nickname, role: 'GUEST' };
      const accessToken = signAccessToken(
        { sub: guestId, username: nickname, role: 'GUEST' },
        env.guestJwtExpiresIn,
      );

      res.status(201).json({
        success: true,
        data: { user, accessToken },
        message: 'Guest session created',
      });
    },
  );

  router.get('/me', requireAuth, (req, res) => {
    res.json({
      success: true,
      data: { user: req.user },
    });
  });

  return router;
}

export default createAuthRouter();
