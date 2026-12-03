import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import Result from '../src/models/Result.js';
import { saveResult, normalizeMode } from '../src/services/results.js';

function createMemoryResultModel() {
  const rows = [];

  return {
    rows,
    async findOne(filter) {
      return (
        rows.find((r) => r.raceId === filter.raceId && r.userId === filter.userId) || null
      );
    },
    async find(filter = {}) {
      return rows.filter((r) =>
        Object.entries(filter).every(([key, val]) => r[key] === val),
      );
    },
    async create(data) {
      const duplicate = rows.some(
        (r) => r.raceId === data.raceId && r.userId === data.userId,
      );
      if (duplicate) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      const doc = { _id: crypto.randomUUID(), ...data };
      rows.push(doc);
      return {
        ...doc,
        toJSON() {
          const { _id, ...rest } = doc;
          return { ...rest, id: String(_id) };
        },
      };
    },
  };
}

function createMemoryUserModel() {
  const users = new Map();
  return {
    users,
    async findByIdAndUpdate(id, update) {
      const current = users.get(String(id)) || { id: String(id), stats: {} };
      const updated = { ...current, ...(update.$set || {}) };
      users.set(String(id), updated);
      return updated;
    },
  };
}

describe('Result Mongoose schema validation', () => {
  it('validates bounds on netWpm, acc, timeMs, and mode enum', () => {
    const invalid = new Result({
      raceId: 'race-1',
      userId: 'user-1',
      name: 'Neha',
      mode: 'INVALID',
      netWpm: -5,
      acc: 105,
      timeMs: -10,
    });
    const err = invalid.validateSync();
    assert.ok(err.errors.mode);
    assert.ok(err.errors.netWpm);
    assert.ok(err.errors.acc);
    assert.ok(err.errors.timeMs);

    const valid = new Result({
      raceId: 'race-1',
      userId: 'user-1',
      name: 'Neha',
      mode: 'QUOTE',
      netWpm: 68,
      grossWpm: 68,
      acc: 96.2,
      timeMs: 40600,
    });
    assert.equal(valid.validateSync(), undefined);
  });

  it('normalizes mode aliases', () => {
    assert.equal(normalizeMode('quotes'), 'QUOTE');
    assert.equal(normalizeMode('CODE'), 'CODE');
    assert.equal(normalizeMode('hinglish'), 'HINGLISH');
    assert.equal(normalizeMode('numbers'), 'NUMBERS');
    assert.equal(normalizeMode('unknown'), null);
  });
});

describe('saveResult service', () => {
  let ResultModel;
  let UserModel;

  beforeEach(() => {
    ResultModel = createMemoryResultModel();
    UserModel = createMemoryUserModel();
  });

  it('saves a valid race result compatible with roomManager payload and updates User.stats', async () => {
    const out = await saveResult(
      {
        roomId: 'room-1',
        text: 'Sample typing text',
        userId: 'user-1',
        name: 'Neha',
        place: 1,
        netWpm: 68.4,
        grossWpm: 68.4,
        acc: 96.2,
        timeMs: 40600,
        flagged: false,
        reasons: [],
        done: true,
        createdAt: 1700000000000,
      },
      { ResultModel, UserModel },
    );

    assert.equal(out.saved, true);
    assert.equal(out.duplicate, false);
    assert.equal(out.result.raceId, 'room-1:1700000000000');
    assert.equal(out.result.mode, 'QUOTE');
    assert.equal(UserModel.users.get('user-1').stats.races, 1);
    assert.equal(UserModel.users.get('user-1').stats.bestWpm, 68.4);
  });

  it('prevents duplicate saves for the same raceId and userId', async () => {
    const payload = {
      raceId: 'race-42',
      userId: 'user-1',
      name: 'Neha',
      mode: 'CODE',
      place: 1,
      netWpm: 72,
      acc: 97,
      timeMs: 32000,
    };

    const first = await saveResult(payload, { ResultModel, UserModel });
    const second = await saveResult(payload, { ResultModel, UserModel });

    assert.equal(first.saved, true);
    assert.equal(second.saved, false);
    assert.equal(second.duplicate, true);
    assert.equal(ResultModel.rows.length, 1);
    assert.equal(UserModel.users.get('user-1').stats.races, 1);
  });

  it('saves flagged results but excludes them from User.stats', async () => {
    const out = await saveResult(
      {
        raceId: 'race-cheat',
        userId: 'bot-1',
        name: 'Arjun',
        netWpm: 380,
        acc: 100,
        timeMs: 5000,
        flagged: true,
        reasons: ['SPEED_CEILING', 'LOW_VARIANCE'],
      },
      { ResultModel, UserModel },
    );

    assert.equal(out.saved, true);
    assert.equal(out.result.flagged, true);
    assert.equal(ResultModel.rows.length, 1);
    assert.equal(UserModel.users.get('bot-1'), undefined);
  });

  it('skips persisting guest results and rejects invalid data', async () => {
    const guestOut = await saveResult(
      {
        raceId: 'race-2',
        userId: 'guest_abc123',
        name: 'Guest',
        netWpm: 50,
        acc: 92,
        timeMs: 25000,
      },
      { ResultModel, UserModel },
    );
    assert.equal(guestOut.saved, false);
    assert.equal(guestOut.skipped, true);
    assert.equal(ResultModel.rows.length, 0);

    await assert.rejects(
      () =>
        saveResult(
          { raceId: 'race-3', userId: 'user-1', netWpm: -10, acc: 120, timeMs: 1000 },
          { ResultModel, UserModel },
        ),
    );
  });
});
