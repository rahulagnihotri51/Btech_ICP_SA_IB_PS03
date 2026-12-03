import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/middlewares/auth.js';
import { getIstDayStart } from '../src/services/results.js';

function createMemoryResultModel(initialRows = []) {
  const rows = [...initialRows];
  return {
    rows,
    async find(filter = {}) {
      return rows.filter((r) =>
        Object.entries(filter).every(([key, val]) => r[key] === val),
      );
    },
  };
}

function createMemoryUserModel(users = []) {
  const rows = [...users];
  return {
    rows,
    async findById(id) {
      return rows.find((u) => String(u._id) === String(id)) || null;
    },
    async find(filter = {}) {
      const ids = filter._id?.$in || [];
      return rows.filter((u) => ids.includes(String(u._id)));
    },
  };
}

function makeRacesForUser(userId, name, count, overrides = {}) {
  const list = [];
  for (let i = 0; i < count; i += 1) {
    list.push({
      raceId: `${userId}-race-${i}`,
      userId,
      name,
      mode: overrides.mode || 'QUOTE',
      netWpm: overrides.netWpm ?? 60 + i,
      grossWpm: overrides.grossWpm ?? 62 + i,
      acc: overrides.acc ?? 96,
      timeMs: overrides.timeMs ?? 30000,
      done: true,
      dnf: overrides.dnf ?? false,
      flagged: overrides.flagged ?? false,
      isPractice: overrides.isPractice ?? false,
      createdAt: overrides.createdAt ?? new Date('2026-12-03T06:00:00.000Z'),
    });
  }
  return list;
}

describe('GET /api/v1/leaderboard', () => {
  const fixedNow = new Date('2026-12-03T10:00:00.000Z'); // 15:30 IST
  let ResultModel;
  let UserModel;
  let app;

  beforeEach(() => {
    const users = [
      { _id: 'u1', username: 'Neha', role: 'RACER', isBanned: false },
      { _id: 'u2', username: 'Priya', role: 'RACER', isBanned: false },
      { _id: 'u3', username: 'Newbie', role: 'RACER', isBanned: false },
      { _id: 'u4', username: 'BannedBot', role: 'RACER', isBanned: true },
      { _id: 'u5', username: 'AdminUser', role: 'ADMIN', isBanned: false },
    ];

    const results = [
      // Neha: 10 unflagged QUOTE races today (best 92 WPM), plus 1 flagged 390 WPM run (must be excluded!)
      ...makeRacesForUser('u1', 'Neha', 9, { netWpm: 75, mode: 'QUOTE', createdAt: fixedNow }),
      ...makeRacesForUser('u1', 'Neha', 1, {
        netWpm: 92,
        acc: 98.5,
        mode: 'QUOTE',
        createdAt: fixedNow,
      }),
      {
        raceId: 'flagged-1',
        userId: 'u1',
        name: 'Neha',
        mode: 'QUOTE',
        netWpm: 390,
        acc: 100,
        timeMs: 4000,
        done: true,
        dnf: false,
        flagged: true,
        isPractice: false,
        createdAt: fixedNow,
      },
      // Priya: 11 unflagged races (8 earlier in week in CODE, 3 today in QUOTE with best 88 WPM)
      ...makeRacesForUser('u2', 'Priya', 8, {
        netWpm: 105,
        mode: 'CODE',
        createdAt: new Date('2026-12-01T08:00:00.000Z'),
      }),
      ...makeRacesForUser('u2', 'Priya', 3, {
        netWpm: 88,
        mode: 'QUOTE',
        createdAt: fixedNow,
      }),
      // Newbie: only 9 unflagged races (<10 lifetime rule) + 2 practice runs -> excluded
      ...makeRacesForUser('u3', 'Newbie', 9, {
        netWpm: 130,
        mode: 'QUOTE',
        createdAt: fixedNow,
      }),
      ...makeRacesForUser('u3', 'Newbie', 2, {
        netWpm: 140,
        mode: 'QUOTE',
        isPractice: true,
        createdAt: fixedNow,
      }),
      // BannedBot: 12 races -> excluded because banned
      ...makeRacesForUser('u4', 'BannedBot', 12, {
        netWpm: 120,
        mode: 'QUOTE',
        createdAt: fixedNow,
      }),
      // AdminUser: 12 races -> excluded because ADMIN
      ...makeRacesForUser('u5', 'AdminUser', 12, {
        netWpm: 115,
        mode: 'QUOTE',
        createdAt: fixedNow,
      }),
    ];

    ResultModel = createMemoryResultModel(results);
    UserModel = createMemoryUserModel(users);
    app = createApp({ ResultModel, UserModel, now: () => fixedNow });
  });

  it('computes IST midnight cutoff accurately', () => {
    const utcBeforeMidnightIst = new Date('2026-12-03T18:29:00.000Z'); // 23:59 IST on Dec 3
    const istStart = getIstDayStart(utcBeforeMidnightIst);
    assert.equal(istStart.toISOString(), '2026-12-02T18:30:00.000Z');
  });

  it('excludes flagged, practice, <10 races, banned, and admin entries; ranks by best netWpm', async () => {
    const res = await request(app).get('/api/v1/leaderboard?period=daily&mode=quotes');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);

    const { items, total, mode, period } = res.body.data;
    assert.equal(period, 'daily');
    assert.equal(mode, 'QUOTE');
    assert.equal(total, 2);
    assert.equal(items[0].rank, 1);
    assert.equal(items[0].username, 'Neha');
    assert.equal(items[0].bestNetWpm, 92);
    assert.equal(items[1].rank, 2);
    assert.equal(items[1].username, 'Priya');
    assert.equal(items[1].bestNetWpm, 88);
  });

  it('filters weekly and code mode boards accurately', async () => {
    const weeklyCode = await request(app).get('/api/v1/leaderboard?period=weekly&mode=code');
    assert.equal(weeklyCode.status, 200);
    assert.equal(weeklyCode.body.data.items.length, 1);
    assert.equal(weeklyCode.body.data.items[0].username, 'Priya');
    assert.equal(weeklyCode.body.data.items[0].bestNetWpm, 105);

    const dailyCode = await request(app).get('/api/v1/leaderboard?period=daily&mode=code');
    assert.equal(dailyCode.status, 200);
    assert.equal(dailyCode.body.data.items.length, 0);
  });

  it('pins yourRank for authenticated qualified and unqualified racers', async () => {
    const priyaToken = signAccessToken({ sub: 'u2', username: 'Priya', role: 'RACER' });
    const qualifiedRes = await request(app)
      .get('/api/v1/leaderboard?period=daily&mode=quotes')
      .set('Authorization', `Bearer ${priyaToken}`);
    assert.equal(qualifiedRes.status, 200);
    assert.equal(qualifiedRes.body.data.yourRank.rank, 2);
    assert.equal(qualifiedRes.body.data.yourRank.qualified, true);

    const newbieToken = signAccessToken({ sub: 'u3', username: 'Newbie', role: 'RACER' });
    const unqualifiedRes = await request(app)
      .get('/api/v1/leaderboard?period=daily&mode=quotes')
      .set('Authorization', `Bearer ${newbieToken}`);
    assert.equal(unqualifiedRes.status, 200);
    assert.equal(unqualifiedRes.body.data.yourRank.rank, null);
    assert.equal(unqualifiedRes.body.data.yourRank.qualified, false);
    assert.equal(unqualifiedRes.body.data.yourRank.racesNeeded, 1);
  });

  it('validates invalid period or mode query parameters with 400', async () => {
    const res = await request(app).get('/api/v1/leaderboard?period=yearly&mode=invalid');
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });
});
