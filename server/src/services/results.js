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

export const MIN_LEADERBOARD_RACES = 10;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the UTC Date corresponding to 00:00:00.000 IST for the given reference time.
 *
 * @param {Date|number} [nowInput]
 * @returns {Date}
 */
export function getIstDayStart(nowInput = new Date()) {
  const nowMs = nowInput instanceof Date ? nowInput.getTime() : Number(nowInput);
  const istMs = nowMs + IST_OFFSET_MS;
  const istDate = new Date(istMs);
  const istMidnightMs = Date.UTC(
    istDate.getUTCFullYear(),
    istDate.getUTCMonth(),
    istDate.getUTCDate(),
    0,
    0,
    0,
    0,
  );
  return new Date(istMidnightMs - IST_OFFSET_MS);
}

/**
 * Returns the lower bound Date for the requested leaderboard period.
 *
 * @param {'daily'|'weekly'|'all-time'} period
 * @param {Date|number} [nowInput]
 * @returns {Date|null}
 */
export function getLeaderboardCutoff(period, nowInput = new Date()) {
  if (period === 'all-time') return null;
  const todayIst = getIstDayStart(nowInput);
  if (period === 'daily') return todayIst;
  return new Date(todayIst.getTime() - 6 * 24 * 60 * 60 * 1000);
}

function compareRankEntries(a, b) {
  if (b.bestNetWpm !== a.bestNetWpm) return b.bestNetWpm - a.bestNetWpm;
  if (b.acc !== a.acc) return b.acc - a.acc;
  if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
  return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}

/**
 * Builds the ranked leaderboard excluding flagged, practice, DNF, banned, admin, and <10 lifetime race accounts.
 *
 * @param {{ period?: 'daily'|'weekly'|'all-time', mode?: string, page?: number, limit?: number }} query
 * @param {{ ResultModel?: typeof Result, UserModel?: typeof User, currentUser?: object|null, now?: Date|number }} [deps]
 */
export async function getLeaderboard(
  { period = 'daily', mode = 'all', page = 1, limit = 20 } = {},
  { ResultModel = Result, UserModel = User, currentUser = null, now = new Date() } = {},
) {
  const normalizedMode = mode === 'all' ? 'all' : normalizeMode(mode) || 'all';
  const cutoff = getLeaderboardCutoff(period, now);

  const lifetimeQuery = ResultModel.find({
    flagged: false,
    isPractice: false,
    dnf: false,
  });
  const allUnflagged =
    typeof lifetimeQuery?.lean === 'function' ? await lifetimeQuery.lean() : await lifetimeQuery;

  const lifetimeCountByUser = new Map();
  for (const row of allUnflagged) {
    const uid = String(row.userId);
    lifetimeCountByUser.set(uid, (lifetimeCountByUser.get(uid) || 0) + 1);
  }

  const periodBestByUser = new Map();
  for (const row of allUnflagged) {
    if (normalizedMode !== 'all' && row.mode !== normalizedMode) continue;
    const rowTime = new Date(row.createdAt).getTime();
    if (cutoff && rowTime < cutoff.getTime()) continue;

    const uid = String(row.userId);
    const currentBest = periodBestByUser.get(uid);
    const candidate = {
      userId: uid,
      username: row.name,
      mode: row.mode,
      bestNetWpm: row.netWpm,
      grossWpm: row.grossWpm ?? row.netWpm,
      acc: row.acc,
      timeMs: row.timeMs,
      raceId: row.raceId,
      createdAt: row.createdAt,
      periodRaces: 1,
    };

    if (!currentBest) {
      periodBestByUser.set(uid, candidate);
    } else {
      const nextCount = currentBest.periodRaces + 1;
      if (compareRankEntries(candidate, currentBest) < 0) {
        periodBestByUser.set(uid, { ...candidate, periodRaces: nextCount });
      } else {
        currentBest.periodRaces = nextCount;
      }
    }
  }

  const candidateUserIds = Array.from(periodBestByUser.keys());
  const userLookup = new Map();
  if (candidateUserIds.length > 0 && UserModel && typeof UserModel.find === 'function') {
    const userQuery = UserModel.find({ _id: { $in: candidateUserIds } });
    const users =
      typeof userQuery?.lean === 'function' ? await userQuery.lean() : await userQuery;
    for (const u of users) {
      userLookup.set(String(u._id || u.id), u);
    }
  }

  const ranked = [];
  for (const [uid, entry] of periodBestByUser.entries()) {
    const totalUnflaggedRaces = lifetimeCountByUser.get(uid) || 0;
    if (totalUnflaggedRaces < MIN_LEADERBOARD_RACES) continue;

    const userRecord = userLookup.get(uid);
    if (userRecord?.isBanned) continue;
    if (userRecord?.role === 'ADMIN') continue;

    ranked.push({
      ...entry,
      username: userRecord?.username || entry.username,
      totalUnflaggedRaces,
    });
  }

  ranked.sort(compareRankEntries);

  const rankedWithPlace = ranked.map((entry, index) => ({
    rank: index + 1,
    userId: entry.userId,
    username: entry.username,
    mode: entry.mode,
    bestNetWpm: entry.bestNetWpm,
    grossWpm: entry.grossWpm,
    acc: entry.acc,
    timeMs: entry.timeMs,
    periodRaces: entry.periodRaces,
    totalUnflaggedRaces: entry.totalUnflaggedRaces,
    achievedAt: entry.createdAt,
  }));

  const total = rankedWithPlace.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const start = (page - 1) * limit;
  const items = rankedWithPlace.slice(start, start + limit);

  let yourRank = null;
  if (currentUser && currentUser.role === 'RACER') {
    const uid = String(currentUser.id);
    const totalUnflaggedRaces = lifetimeCountByUser.get(uid) || 0;
    const found = rankedWithPlace.find((r) => r.userId === uid);
    if (found) {
      yourRank = {
        ...found,
        qualified: true,
        racesNeeded: 0,
        minRacesRequired: MIN_LEADERBOARD_RACES,
      };
    } else {
      const periodEntry = periodBestByUser.get(uid);
      yourRank = {
        rank: null,
        userId: uid,
        username: currentUser.username,
        mode: normalizedMode,
        bestNetWpm: periodEntry?.bestNetWpm ?? null,
        acc: periodEntry?.acc ?? null,
        totalUnflaggedRaces,
        qualified: totalUnflaggedRaces >= MIN_LEADERBOARD_RACES,
        racesNeeded: Math.max(0, MIN_LEADERBOARD_RACES - totalUnflaggedRaces),
        minRacesRequired: MIN_LEADERBOARD_RACES,
      };
    }
  }

  return {
    items,
    page,
    limit,
    total,
    totalPages,
    period,
    mode: normalizedMode,
    minRacesRequired: MIN_LEADERBOARD_RACES,
    yourRank,
  };
}

export default { saveResult, recalculateUserStats, normalizeMode, getLeaderboard, getIstDayStart };
