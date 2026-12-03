import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import User from '../src/models/User.js';

function createMemoryUserModel() {
  const rows = [];

  function wrapDoc(row) {
    return {
      ...row,
      comparePassword(plain) {
        return bcrypt.compare(plain, row.passwordHash);
      },
      toJSON() {
        const { passwordHash: _hidden, ...rest } = row;
        return { ...rest, id: String(row._id) };
      },
    };
  }

  return {
    rows,
    hashPassword: User.hashPassword,
    async create(data) {
      const doc = {
        _id: crypto.randomUUID(),
        username: data.username,
        email: data.email.toLowerCase(),
        passwordHash: data.passwordHash,
        role: data.role || 'RACER',
        isBanned: Boolean(data.isBanned),
        settings: { theme: 'arcade-clean', sound: true },
        stats: { races: 0, avgWpm: 0, bestWpm: 0, avgAcc: 0 },
      };
      rows.push(doc);
      return wrapDoc(doc);
    },
    findOne(filter) {
      const match = rows.find((r) => {
        if (filter.$or) {
          return filter.$or.some(
            (cond) =>
              (cond.email && r.email === cond.email) ||
              (cond.username && r.username === cond.username),
          );
        }
        if (filter.email) return r.email === filter.email;
        if (filter.username) return r.username === filter.username;
        return false;
      });
      const wrapped = match ? wrapDoc(match) : null;
      return {
        select() {
          return Promise.resolve(wrapped);
        },
        then(resolve, reject) {
          return Promise.resolve(wrapped).then(resolve, reject);
        },
      };
    },
    async findById(id) {
      const match = rows.find((r) => String(r._id) === String(id));
      return match ? wrapDoc(match) : null;
    },
  };
}

describe('User Mongoose schema validation', () => {
  it('validates required fields and username/email constraints', () => {
    const invalid = new User({ username: 'ab', email: 'not-an-email', passwordHash: 'hash' });
    const err = invalid.validateSync();
    assert.ok(err.errors.username);
    assert.ok(err.errors.email);

    const valid = new User({
      username: 'neha_fast',
      email: 'Neha@Example.com',
      passwordHash: '$2a$10$examplehashvalue',
    });
    assert.equal(valid.validateSync(), undefined);
    assert.equal(valid.role, 'RACER');
    assert.equal(valid.toJSON().passwordHash, undefined);
  });
});

describe('Auth API: register, login, guest, me, and rate limiting', () => {
  let UserModel;
  let app;

  beforeEach(() => {
    UserModel = createMemoryUserModel();
    app = createApp({ UserModel, authRateLimitOptions: { windowMs: 60_000, max: 20 } });
  });

  it('registers a racer, hashes password, and returns a working JWT', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      username: 'Neha_01',
      email: 'Neha@Test.com',
      password: 'Password123',
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.user.username, 'Neha_01');
    assert.equal(res.body.data.user.email, 'neha@test.com');
    assert.equal(res.body.data.user.role, 'RACER');
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.ok(res.body.data.accessToken);
    assert.notEqual(UserModel.rows[0].passwordHash, 'Password123');

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.username, 'Neha_01');
  });

  it('rejects duplicate email or username with 409 CONFLICT', async () => {
    await request(app).post('/api/v1/auth/register').send({
      username: 'arjun',
      email: 'arjun@test.com',
      password: 'Password123',
    });

    const dupEmail = await request(app).post('/api/v1/auth/register').send({
      username: 'arjun2',
      email: 'arjun@test.com',
      password: 'Password123',
    });
    assert.equal(dupEmail.status, 409);
    assert.equal(dupEmail.body.error.code, 'CONFLICT');

    const dupUser = await request(app).post('/api/v1/auth/register').send({
      username: 'arjun',
      email: 'other@test.com',
      password: 'Password123',
    });
    assert.equal(dupUser.status, 409);
  });

  it('returns 400 VALIDATION_ERROR for invalid registration input', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      username: 'x',
      email: 'bad-email',
      password: '123',
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(res.body.error.details));
    assert.ok(res.body.error.details.length >= 3);
  });

  it('logs in with valid credentials and rejects wrong password or banned account', async () => {
    await request(app).post('/api/v1/auth/register').send({
      username: 'racer1',
      email: 'racer1@test.com',
      password: 'Password123',
    });

    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'racer1@test.com',
      password: 'WrongPassword',
    });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.body.error.code, 'INVALID_CREDENTIALS');

    const goodLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'racer1@test.com',
      password: 'Password123',
    });
    assert.equal(goodLogin.status, 200);
    assert.ok(goodLogin.body.data.accessToken);

    UserModel.rows[0].isBanned = true;
    const bannedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'racer1@test.com',
      password: 'Password123',
    });
    assert.equal(bannedLogin.status, 403);
    assert.equal(bannedLogin.body.error.code, 'ACCOUNT_BANNED');

    const bannedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${goodLogin.body.data.accessToken}`);
    assert.equal(bannedMe.status, 403);
    assert.equal(bannedMe.body.error.code, 'ACCOUNT_BANNED');
  });

  it('issues limited guest tokens and rejects unauthenticated /me calls', async () => {
    const unauth = await request(app).get('/api/v1/auth/me');
    assert.equal(unauth.status, 401);

    const guestRes = await request(app).post('/api/v1/auth/guest').send({ nickname: 'Guest42' });
    assert.equal(guestRes.status, 201);
    assert.equal(guestRes.body.data.user.role, 'GUEST');
    assert.equal(guestRes.body.data.user.username, 'Guest42');

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${guestRes.body.data.accessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.role, 'GUEST');
  });

  it('enforces rate limiting with 429 TOO_MANY_REQUESTS', async () => {
    const strictApp = createApp({
      UserModel,
      authRateLimitOptions: { windowMs: 60_000, max: 2 },
    });

    await request(strictApp).post('/api/v1/auth/guest').send({ nickname: 'One' });
    await request(strictApp).post('/api/v1/auth/guest').send({ nickname: 'Two' });
    const third = await request(strictApp).post('/api/v1/auth/guest').send({ nickname: 'Three' });

    assert.equal(third.status, 429);
    assert.equal(third.body.success, false);
    assert.equal(third.body.error.code, 'TOO_MANY_REQUESTS');
  });
});
