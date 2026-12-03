import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRoomManager, registerRealtime, SAMPLE_TEXTS } from './index.js';

function createMockIo() {
  const io = new EventEmitter();
  const roomMembers = new Map();
  const emitted = [];

  io.to = (roomId) => ({
    emit(event, payload) {
      emitted.push({ roomId, event, payload });
      const members = roomMembers.get(roomId) ?? new Set();
      for (const socket of members) {
        socket.received.push({ event, payload });
      }
    },
  });

  function connectSocket(id) {
    const socket = new EventEmitter();
    socket.id = id;
    socket.received = [];
    socket.join = (roomId) => {
      if (!roomMembers.has(roomId)) roomMembers.set(roomId, new Set());
      roomMembers.get(roomId).add(socket);
    };
    socket.leave = (roomId) => {
      roomMembers.get(roomId)?.delete(socket);
    };
    io.emit('connection', socket);
    return socket;
  }

  return { io, connectSocket, emitted };
}

describe('Step 1: Quick race rooms (max 8, 10s wait)', () => {
  it('places up to 8 players in one room and puts the 9th in a new room', () => {
    const manager = createRoomManager({ waitMs: 10_000, now: () => 1000 });
    try {
      const firstEightRooms = new Set();
      for (let i = 1; i <= 8; i++) {
        const res = manager.joinQuickRace(`sock-${i}`, `Player ${i}`);
        firstEightRooms.add(res.roomId);
        if (i < 8) {
          assert.equal(res.state.status, 'WAITING');
          assert.equal(res.state.startAt, null);
        } else {
          assert.equal(res.state.status, 'COUNTDOWN');
          assert.equal(res.state.startAt, 6000);
          assert.equal(res.state.racers.length, 8);
        }
      }
      assert.equal(firstEightRooms.size, 1);

      const ninth = manager.joinQuickRace('sock-9', 'Player 9');
      assert.notEqual(ninth.roomId, [...firstEightRooms][0]);
      assert.equal(ninth.state.status, 'WAITING');
      assert.equal(ninth.state.racers.length, 1);
    } finally {
      manager.dispose();
    }
  });

  it('starts countdown after wait timeout for 1 player', async () => {
    let started = null;
    const manager = createRoomManager({
      waitMs: 30,
      countdownMs: 5000,
      now: () => 2000,
      onCountdownStart(roomId, state) {
        started = { roomId, state };
      },
    });

    try {
      const joined = manager.joinQuickRace('sock-solo', 'Solo');
      assert.equal(joined.state.status, 'WAITING');

      await new Promise((r) => setTimeout(r, 60));

      assert.ok(started);
      assert.equal(started.roomId, joined.roomId);
      assert.equal(started.state.status, 'COUNTDOWN');
      assert.equal(started.state.startAt, 7000);
      assert.equal(started.state.serverNow, 2000);
      assert.deepEqual(started.state.racers, [{ userId: 'sock-solo', name: 'Solo' }]);
    } finally {
      manager.dispose();
    }
  });

  it('starts countdown after wait timeout for 2+ players', async () => {
    let started = null;
    const manager = createRoomManager({
      waitMs: 40,
      countdownMs: 5000,
      now: () => 5000,
      onCountdownStart(roomId, state) {
        started = { roomId, state };
      },
    });

    try {
      const r1 = manager.joinQuickRace('s1', 'Alice');
      const r2 = manager.joinQuickRace('s2', 'Bob');
      assert.equal(r1.roomId, r2.roomId);
      assert.equal(r2.state.status, 'WAITING');

      await new Promise((r) => setTimeout(r, 70));

      assert.ok(started);
      assert.equal(started.state.status, 'COUNTDOWN');
      assert.equal(started.state.racers.length, 2);
    } finally {
      manager.dispose();
    }
  });

  it('wires room:quick and disconnect on Socket.io with room:state payload', async () => {
    const { io, connectSocket, emitted } = createMockIo();
    const manager = registerRealtime(io, { waitMs: 30, now: () => 10_000 });

    try {
      const s1 = connectSocket('socket-1');
      const s2 = connectSocket('socket-2');

      s1.emit('room:quick', { name: 'Ankit' });
      s2.emit('room:quick', { name: 'Riya' });

      assert.deepEqual(emitted.at(-1).payload, {
        racers: [
          { userId: 'socket-1', name: 'Ankit' },
          { userId: 'socket-2', name: 'Riya' },
        ],
        status: 'WAITING',
        startAt: null,
        serverNow: 10_000,
      });

      s1.emit('disconnect');
      assert.deepEqual(emitted.at(-1).payload.racers, [
        { userId: 'socket-2', name: 'Riya' },
      ]);

      await new Promise((r) => setTimeout(r, 60));
      assert.equal(emitted.at(-1).payload.status, 'COUNTDOWN');
    } finally {
      manager.dispose();
    }
  });
});

describe('Step 2: 5s countdown, sample texts, and text revealed only at startAt', () => {
  it('provides 5 non-empty sample texts', () => {
    assert.equal(SAMPLE_TEXTS.length, 5);
    for (const text of SAMPLE_TEXTS) {
      assert.equal(typeof text, 'string');
      assert.ok(text.length > 50);
    }
  });

  it('does not include text in room:state and emits race:start only after countdown', async () => {
    const { io, connectSocket, emitted } = createMockIo();
    const manager = registerRealtime(io, {
      waitMs: 25,
      countdownMs: 40,
      now: () => 20_000,
      pickText: () => SAMPLE_TEXTS[2],
    });

    try {
      const s1 = connectSocket('sock-a');
      const s2 = connectSocket('sock-b');
      s1.emit('room:quick', { name: 'A' });
      s2.emit('room:quick', { name: 'B' });

      // Wait for waitMs (25ms) -> COUNTDOWN starts, race:start must NOT be emitted yet
      await new Promise((r) => setTimeout(r, 32));
      const countdownState = emitted.find(
        (e) => e.event === 'room:state' && e.payload.status === 'COUNTDOWN',
      );
      assert.ok(countdownState);
      assert.equal('text' in countdownState.payload, false);
      assert.equal(
        emitted.some((e) => e.event === 'race:start'),
        false,
      );

      // Wait past countdownMs (40ms) -> RUNNING and race:start emitted
      await new Promise((r) => setTimeout(r, 55));
      const startEvent = emitted.find((e) => e.event === 'race:start');
      assert.ok(startEvent);
      assert.deepEqual(startEvent.payload, {
        text: SAMPLE_TEXTS[2],
        startAt: 20_040,
      });
      assert.equal(
        emitted.some((e) => e.event === 'room:state' && e.payload.status === 'RUNNING'),
        true,
      );
    } finally {
      manager.dispose();
    }
  });

  it('cancels countdown and does not emit race:start if everyone disconnects', async () => {
    const { io, connectSocket, emitted } = createMockIo();
    const manager = registerRealtime(io, {
      waitMs: 20,
      countdownMs: 40,
      now: () => 30_000,
    });

    try {
      const s1 = connectSocket('sock-only');
      s1.emit('room:quick', { name: 'Solo' });

      await new Promise((r) => setTimeout(r, 28));
      assert.equal(
        emitted.some((e) => e.event === 'room:state' && e.payload.status === 'COUNTDOWN'),
        true,
      );

      s1.emit('disconnect');
      await new Promise((r) => setTimeout(r, 55));
      assert.equal(
        emitted.some((e) => e.event === 'race:start'),
        false,
      );
    } finally {
      manager.dispose();
    }
  });
});

describe('Step 3: Key batch validation, applyKey replay, and 10 Hz race:progress', () => {
  it('validates key batch size (max 60), key names, timestamps, and race status', async () => {
    let currentTime = 1_000;
    const manager = createRoomManager({
      waitMs: 10,
      countdownMs: 15,
      progressIntervalMs: 100,
      now: () => currentTime,
      pickText: () => 'hello world',
    });

    try {
      manager.joinQuickRace('u1', 'Ankit');

      // Before RUNNING, race:keys must be rejected
      const beforeStart = manager.submitKeys('u1', { keys: [{ k: 'h', t: 10 }] });
      assert.equal(beforeStart.accepted, false);
      assert.equal(beforeStart.reason, 'RACE_NOT_RUNNING');

      currentTime = 1_015;
      await new Promise((r) => setTimeout(r, 45));
      currentTime = 2_000;

      // > 60 keys rejected
      const tooMany = Array.from({ length: 61 }, (_, i) => ({ k: 'h', t: i + 1 }));
      assert.deepEqual(manager.submitKeys('u1', { keys: tooMany }), {
        accepted: false,
        reason: 'INVALID_BATCH_SIZE',
      });

      // Empty batch rejected
      assert.deepEqual(manager.submitKeys('u1', { keys: [] }), {
        accepted: false,
        reason: 'INVALID_BATCH_SIZE',
      });

      // Invalid key name rejected
      assert.deepEqual(manager.submitKeys('u1', { keys: [{ k: 'Shift', t: 100 }] }), {
        accepted: false,
        reason: 'INVALID_KEY_NAME',
      });

      // Decreasing timestamp rejected
      assert.equal(manager.submitKeys('u1', { keys: [{ k: 'h', t: 200 }] }).accepted, true);
      assert.deepEqual(manager.submitKeys('u1', { keys: [{ k: 'e', t: 150 }] }), {
        accepted: false,
        reason: 'TIMESTAMP_OUT_OF_RANGE',
      });
    } finally {
      manager.dispose();
    }
  });

  it('replays keys with applyKey (wrong key blocks until Backspace) and broadcasts 10 Hz progress', async () => {
    let currentTime = 10_000;
    const { io, connectSocket, emitted } = createMockIo();
    const manager = registerRealtime(io, {
      waitMs: 10,
      countdownMs: 15,
      progressIntervalMs: 100,
      now: () => currentTime,
      pickText: () => 'type fast',
    });

    try {
      const s1 = connectSocket('racer-1');
      s1.emit('room:quick', { name: 'Racer 1' });

      await new Promise((r) => setTimeout(r, 45));
      currentTime = 15_000 + 6_000; // startAt was 10015 -> elapsed ~10985ms

      // 't' ok (pos=1), 'x' wrong (blocked at 1), 'y' still blocked (pos=1), Backspace clears, 'y' ok (pos=2)
      s1.emit('race:keys', {
        keys: [
          { k: 't', t: 100 },
          { k: 'x', t: 200 },
          { k: 'y', t: 300 },
          { k: 'Backspace', t: 400 },
          { k: 'y', t: 500 },
        ],
      });

      await new Promise((r) => setTimeout(r, 125));
      const progressEvents = emitted.filter((e) => e.event === 'race:progress');
      assert.equal(progressEvents.length, 1);
      assert.equal(progressEvents[0].payload.length, 1);
      assert.equal(progressEvents[0].payload[0].userId, 'racer-1');
      assert.equal(progressEvents[0].payload[0].pos, 2);
      assert.equal(progressEvents[0].payload[0].done, false);
      assert.equal(typeof progressEvents[0].payload[0].wpm, 'number');

      // Idle tick without new keys must not spam race:progress
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(emitted.filter((e) => e.event === 'race:progress').length, 1);

      // Finish remaining 'pe fast'
      s1.emit('race:keys', {
        keys: [
          { k: 'p', t: 600 },
          { k: 'e', t: 700 },
          { k: ' ', t: 800 },
          { k: 'f', t: 900 },
          { k: 'a', t: 1000 },
          { k: 's', t: 1100 },
          { k: 't', t: 1200 },
        ],
      });

      await new Promise((r) => setTimeout(r, 125));
      const finalProgress = emitted.filter((e) => e.event === 'race:progress').at(-1);
      assert.equal(finalProgress.payload[0].pos, 9);
      assert.equal(finalProgress.payload[0].done, true);
      assert.ok(finalProgress.payload[0].wpm > 0);
    } finally {
      manager.dispose();
    }
  });
});

describe('Step 4: Finish race (all done or 120s timeout), computeResult, analyse, saveResult', () => {
  it('finishes when all racers complete, computes scores, flags cheaters, and calls saveResult', async () => {
    let currentTime = 50_000;
    const saved = [];
    const { io, connectSocket, emitted } = createMockIo();
    const manager = registerRealtime(io, {
      waitMs: 10,
      countdownMs: 15,
      progressIntervalMs: 50,
      finishTimeoutMs: 500,
      now: () => currentTime,
      pickText: () => 'hello world',
      saveResult: async (record) => {
        saved.push(record);
      },
    });

    try {
      const s1 = connectSocket('fast-bot');
      const s2 = connectSocket('human-1');
      s1.emit('room:quick', { name: 'Bot' });
      s2.emit('room:quick', { name: 'Ankit' });

      await new Promise((r) => setTimeout(r, 40));
      currentTime = 60_000;

      // fast-bot finishes 11 chars in 100ms (>220 netWpm + impossible first key -> flagged)
      const text = 'hello world';
      s1.emit('race:keys', {
        keys: [...text].map((k, i) => ({ k, t: 10 + i * 9 })),
      });

      // human-1 finishes in 5500ms (~24 WPM, honest)
      s2.emit('race:keys', {
        keys: [...text].map((k, i) => ({ k, t: 500 + i * 500 })),
      });

      await new Promise((r) => setTimeout(r, 20));

      const finishState = emitted.find(
        (e) => e.event === 'room:state' && e.payload.status === 'FINISHED',
      );
      assert.ok(finishState);

      const resultEvent = emitted.find((e) => e.event === 'race:result');
      assert.ok(resultEvent);
      assert.equal(resultEvent.payload.length, 2);

      const [first, second] = resultEvent.payload;
      assert.equal(first.userId, 'fast-bot');
      assert.equal(first.name, 'Bot');
      assert.equal(first.place, 1);
      assert.equal(first.timeMs, 100);
      assert.equal(first.flagged, true);
      assert.ok(first.reasons.includes('SPEED_CEILING'));

      assert.equal(second.userId, 'human-1');
      assert.equal(second.name, 'Ankit');
      assert.equal(second.place, 2);
      assert.equal(second.timeMs, 5500);
      assert.equal(second.acc, 100);
      assert.equal(second.flagged, false);
      assert.deepEqual(second.reasons, []);

      assert.equal(saved.length, 2);
      assert.equal(saved[0].userId, 'fast-bot');
      assert.equal(saved[1].userId, 'human-1');
    } finally {
      manager.dispose();
    }
  });

  it('finishes after 120s timeout (configurable) when one racer finishes and another does not', async () => {
    let currentTime = 70_000;
    const saved = [];
    const { io, connectSocket, emitted } = createMockIo();
    const manager = registerRealtime(io, {
      waitMs: 10,
      countdownMs: 15,
      progressIntervalMs: 50,
      finishTimeoutMs: 40,
      now: () => currentTime,
      pickText: () => 'code',
      saveResult: async (record) => {
        saved.push(record);
      },
    });

    try {
      const s1 = connectSocket('finisher');
      const s2 = connectSocket('idler');
      s1.emit('room:quick', { name: 'Finisher' });
      s2.emit('room:quick', { name: 'Idler' });

      await new Promise((r) => setTimeout(r, 40));
      currentTime = 80_000;

      s1.emit('race:keys', {
        keys: [
          { k: 'c', t: 300 },
          { k: 'o', t: 600 },
          { k: 'd', t: 900 },
          { k: 'e', t: 1200 },
        ],
      });
      s2.emit('race:keys', { keys: [{ k: 'c', t: 400 }] });

      // Not finished immediately because s2 is still typing
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(
        emitted.some((e) => e.event === 'race:result'),
        false,
      );

      // After finishTimeoutMs elapses, race finishes with DNF having place: null
      await new Promise((r) => setTimeout(r, 50));
      const resultEvent = emitted.find((e) => e.event === 'race:result');
      assert.ok(resultEvent);
      assert.equal(resultEvent.payload[0].userId, 'finisher');
      assert.equal(resultEvent.payload[0].place, 1);
      assert.equal(resultEvent.payload[1].userId, 'idler');
      assert.equal(resultEvent.payload[1].place, null);
      assert.equal(saved.length, 2);
    } finally {
      manager.dispose();
    }
  });

  it('finishes immediately if the remaining unfinished racer disconnects', async () => {
    let currentTime = 90_000;
    const { io, connectSocket, emitted } = createMockIo();
    const manager = registerRealtime(io, {
      waitMs: 10,
      countdownMs: 15,
      finishTimeoutMs: 5_000,
      now: () => currentTime,
      pickText: () => 'go',
    });

    try {
      const s1 = connectSocket('done-player');
      const s2 = connectSocket('leaver');
      s1.emit('room:quick', { name: 'Winner' });
      s2.emit('room:quick', { name: 'Leaver' });

      await new Promise((r) => setTimeout(r, 40));
      currentTime = 95_000;

      s1.emit('race:keys', {
        keys: [
          { k: 'g', t: 300 },
          { k: 'o', t: 600 },
        ],
      });

      s2.emit('disconnect');
      await new Promise((r) => setTimeout(r, 20));

      const resultEvent = emitted.find((e) => e.event === 'race:result');
      assert.ok(resultEvent);
      assert.equal(resultEvent.payload.length, 1);
      assert.equal(resultEvent.payload[0].userId, 'done-player');
      assert.equal(resultEvent.payload[0].place, 1);
    } finally {
      manager.dispose();
    }
  });
});
