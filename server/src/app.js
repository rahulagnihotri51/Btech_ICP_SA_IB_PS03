import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoSanitize from 'express-mongo-sanitize';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createLeaderboardRouter } from './routes/leaderboard.routes.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';

/**
 * Builds and configures the Express application.
 * Accepts optional dependency overrides for isolated testing.
 *
 * @param {object} [options]
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const app = express();

  const allowedOrigins = env.clientUrl
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(mongoSanitize());

  app.use('/api/v1/health', healthRoutes);
  app.use(
    '/api/v1/auth',
    createAuthRouter({
      UserModel: options.UserModel,
      rateLimitOptions: options.authRateLimitOptions,
    }),
  );
  app.use(
    '/api/v1/leaderboard',
    createLeaderboardRouter({
      ResultModel: options.ResultModel,
      UserModel: options.UserModel,
      now: options.now,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp;
