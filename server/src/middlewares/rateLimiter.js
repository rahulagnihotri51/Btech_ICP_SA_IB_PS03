import rateLimit from 'express-rate-limit';

/**
 * Creates a rate limiter middleware for authentication endpoints.
 *
 * @param {{ windowMs?: number, max?: number }} [options]
 */
export function createAuthRateLimiter({ windowMs = 15 * 60 * 1000, max = 30 } = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler(_req, res) {
      res.status(429).json({
        success: false,
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Too many authentication attempts, please try again later.',
        },
      });
    },
  });
}
