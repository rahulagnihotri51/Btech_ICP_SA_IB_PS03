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
