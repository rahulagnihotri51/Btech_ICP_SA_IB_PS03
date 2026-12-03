import { z } from 'zod';
import { normalizeMode } from '../services/results.js';

export const leaderboardQuerySchema = z.object({
  period: z
    .string()
    .optional()
    .default('daily')
    .transform((val) => {
      const lower = val.trim().toLowerCase();
      if (lower === 'all') return 'all-time';
      return lower;
    })
    .refine((val) => ['daily', 'weekly', 'all-time'].includes(val), {
      message: 'period must be daily, weekly, or all-time',
    }),
  mode: z
    .string()
    .optional()
    .default('all')
    .transform((val) => {
      const lower = val.trim().toLowerCase();
      if (!lower || lower === 'all') return 'all';
      return normalizeMode(val) || '__INVALID__';
    })
    .refine((val) => val !== '__INVALID__', {
      message: 'mode must be all, QUOTE, CODE, HINGLISH, or NUMBERS',
    }),
  page: z.coerce.number().int().min(1, 'page must be at least 1').default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
