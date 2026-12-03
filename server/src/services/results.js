import { z } from 'zod';
import Result, { TEXT_MODES } from '../models/Result.js';
import User from '../models/User.js';

const MODE_ALIAS_MAP = {
  quote: 'QUOTE',
  quotes: 'QUOTE',
  code: 'CODE',
  hinglish: 'HINGLISH',
  number: 'NUMBERS',
  numbers: 'NUMBERS',
};

/**
 * Normalizes mode query/input values (e.g., "quotes" -> "QUOTE").
 *
 * @param {unknown} rawMode
 * @returns {'QUOTE'|'CODE'|'HINGLISH'|'NUMBERS'|null}
 */
export function normalizeMode(rawMode) {
  if (typeof rawMode !== 'string') return null;
  const trimmed = rawMode.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (TEXT_MODES.includes(upper)) return upper;
  return MODE_ALIAS_MAP[trimmed.toLowerCase()] || null;
}

export const saveResultSchema = z.object({
  raceId: z.string().trim().min(1).optional(),
  roomId: z.string().trim().min(1).nullable().optional(),
  textId: z.string().trim().min(1).nullable().optional(),
  text: z.string().nullable().optional(),
  userId: z.string({ required_error: 'userId is required' }).trim().min(1),
  name: z.string().trim().min(1).max(40).default('Racer'),
  mode: z.string().optional(),
  place: z.number().int().min(1).nullable().optional(),
  netWpm: z.number({ required_error: 'netWpm is required' }).min(0),
  grossWpm: z.number().min(0).optional(),
  acc: z.number({ required_error: 'acc is required' }).min(0).max(100),
  timeMs: z.number({ required_error: 'timeMs is required' }).min(0),
  done: z.boolean().optional(),
  dnf: z.boolean().optional(),
  flagged: z.boolean().optional(),
  reasons: z.array(z.string()).optional(),
  isPractice: z.boolean().optional(),
  isGuest: z.boolean().optional(),
  role: z.string().optional(),
  createdAt: z.union([z.number(), z.string(), z.date()]).optional(),
});

function resolveCreatedAt(rawCreatedAt) {
  if (rawCreatedAt instanceof Date) return rawCreatedAt;
  if (typeof rawCreatedAt === 'number' || typeof rawCreatedAt === 'string') {
    const parsed = new Date(rawCreatedAt);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function resolveRaceId(parsed, createdAt) {
  if (parsed.raceId) return parsed.raceId;
  if (parsed.roomId) return `${parsed.roomId}:${createdAt.getTime()}`;
  throw new z.ZodError([
    {
      code: 'custom',
      path: ['raceId'],
      message: 'Either raceId or roomId is required',
    },
  ]);
}

function roundOne(value) {
  return Math.round(value * 10) / 10;
}

/**
 * Recomputes User.stats from unflagged, completed, non-practice results.
 *
 * @param {string} userId
 * @param {{ ResultModel?: typeof Result, UserModel?: typeof User }} [deps]
 */
export async function recalculateUserStats(userId, { ResultModel = Result, UserModel = User } = {}) {
  if (!UserModel || typeof ResultModel.find !== 'function') return null;

  const docs = await ResultModel.find({
    userId: String(userId),
    flagged: false,
    isPractice: false,
    dnf: false,
  });

  const races = docs.length;
  const bestWpm = races > 0 ? Math.max(...docs.map((d) => d.netWpm)) : 0;
  const avgWpm = races > 0 ? roundOne(docs.reduce((sum, d) => sum + d.netWpm, 0) / races) : 0;
  const avgAcc = races > 0 ? roundOne(docs.reduce((sum, d) => sum + d.acc, 0) / races) : 0;

  const stats = { races, avgWpm, bestWpm: roundOne(bestWpm), avgAcc };
  if (typeof UserModel.findByIdAndUpdate === 'function') {
    await UserModel.findByIdAndUpdate(userId, { $set: { stats } });
  }
  return stats;
}

/**
 * Validates and persists a race result with duplicate prevention on (raceId, userId).
 * Guests are skipped from persistence; flagged and practice results are saved but excluded from user stats.
 *
 * @param {object} rawInput
 * @param {{ ResultModel?: typeof Result, UserModel?: typeof User }} [deps]
 * @returns {Promise<{ saved: boolean, skipped?: boolean, duplicate?: boolean, reason?: string, result?: object }>}
 */
export async function saveResult(rawInput, { ResultModel = Result, UserModel = User } = {}) {
  const parsed = saveResultSchema.parse(rawInput);

  if (
    parsed.isGuest === true ||
    parsed.role === 'GUEST' ||
    parsed.userId.startsWith('guest_')
  ) {
    return {
      saved: false,
      skipped: true,
      reason: 'GUEST_NOT_PERSISTED',
    };
  }

  const createdAt = resolveCreatedAt(parsed.createdAt);
  const raceId = resolveRaceId(parsed, createdAt);
  const mode = parsed.mode ? normalizeMode(parsed.mode) : 'QUOTE';
  if (!mode) {
    throw new z.ZodError([
      {
        code: 'custom',
        path: ['mode'],
        message: `Invalid mode "${parsed.mode}". Expected one of ${TEXT_MODES.join(', ')}`,
      },
    ]);
  }

  const existing = await ResultModel.findOne({ raceId, userId: parsed.userId });
  if (existing) {
    return {
      saved: false,
      duplicate: true,
      result: typeof existing.toJSON === 'function' ? existing.toJSON() : existing,
    };
  }

  const done = parsed.done ?? !parsed.dnf;
  const dnf = parsed.dnf ?? !done;
  const flagged = Boolean(parsed.flagged);
  const isPractice = Boolean(parsed.isPractice);

  const payload = {
    raceId,
    roomId: parsed.roomId ?? null,
    textId: parsed.textId ?? null,
    text: parsed.text ?? null,
    userId: parsed.userId,
    name: parsed.name,
    mode,
    place: parsed.place ?? null,
    netWpm: roundOne(parsed.netWpm),
    grossWpm: roundOne(parsed.grossWpm ?? parsed.netWpm),
    acc: roundOne(parsed.acc),
    timeMs: Math.round(parsed.timeMs),
    done,
    dnf,
    flagged,
    reasons: Array.isArray(parsed.reasons) ? parsed.reasons : [],
    isPractice,
    createdAt,
  };

  let created;
  try {
    created = await ResultModel.create(payload);
  } catch (err) {
    if (err?.code === 11000) {
      const conflictExisting = await ResultModel.findOne({ raceId, userId: parsed.userId });
      return {
        saved: false,
        duplicate: true,
        result:
          conflictExisting && typeof conflictExisting.toJSON === 'function'
            ? conflictExisting.toJSON()
            : conflictExisting,
      };
    }
    throw err;
  }

  if (!flagged && !isPractice && !dnf) {
    await recalculateUserStats(parsed.userId, { ResultModel, UserModel });
  }

  return {
    saved: true,
    duplicate: false,
    result: typeof created.toJSON === 'function' ? created.toJSON() : created,
  };
}

export default { saveResult, recalculateUserStats, normalizeMode };
