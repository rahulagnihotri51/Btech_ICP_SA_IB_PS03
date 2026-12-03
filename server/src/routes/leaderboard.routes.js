import { Router } from 'express';
import Result from '../models/Result.js';
import User from '../models/User.js';
import { validate } from '../middlewares/validate.js';
import { createAuthMiddleware } from '../middlewares/auth.js';
import { leaderboardQuerySchema } from '../validators/leaderboard.validator.js';
import { getLeaderboard } from '../services/results.js';

/**
 * Builds the leaderboard router (`/api/v1/leaderboard`).
 *
 * @param {{ ResultModel?: typeof Result, UserModel?: typeof User, now?: () => Date }} [options]
 * @returns {import('express').Router}
 */
export function createLeaderboardRouter({ ResultModel = Result, UserModel = User, now } = {}) {
  const router = Router();
  const { optionalAuth } = createAuthMiddleware({ UserModel });

  router.get(
    '/',
    optionalAuth,
    validate(leaderboardQuerySchema, 'query'),
    async (req, res, next) => {
      try {
        const data = await getLeaderboard(req.query, {
          ResultModel,
          UserModel,
          currentUser: req.user || null,
          now: typeof now === 'function' ? now() : new Date(),
        });

        res.json({
          success: true,
          data,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export default createLeaderboardRouter();
