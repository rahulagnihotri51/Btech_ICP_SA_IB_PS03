import { pickSampleText } from './sampleTexts.js';
import {
  MAX_KEYS_PER_BATCH,
  DEFAULT_MAX_CLOCK_LEAD_MS,
  resolveTyping,
  validateKeyBatch,
  computeLiveWpm,
} from './typing.js';

const MAX_PLAYERS = 8;
const WAIT_TIMEOUT_MS = 10_000;
const COUNTDOWN_MS = 5_000;
const PROGRESS_INTERVAL_MS = 100;

/**
 * Sanitizes a player's display name for quick race rooms.
 * @param {unknown} rawName
 * @returns {string}
 */
function sanitizeName(rawName) {
  if (typeof rawName !== 'string') return 'Racer';
  const trimmed = rawName.trim().slice(0, 24);
  return trimmed || 'Racer';
}

/**
 * Creates an in-memory quick-race room manager.
 *
 * @param {object} [options]
 * @param {number} [options.maxPlayers=8]
 * @param {number} [options.waitMs=10000]
 * @param {number} [options.countdownMs=5000]
 * @param {number} [options.progressIntervalMs=100]
 * @param {number} [options.maxKeysPerBatch=60]
 * @param {number} [options.maxClockLeadMs=2000]
 * @param {() => number} [options.now]
 * @param {() => string} [options.pickText]
 * @param {{ initialState: Function, applyKey: Function }} [options.typing]
 * @param {(roomId: string, state: object) => void} [options.onCountdownStart]
 * @param {(roomId: string, payload: { state: object, raceStart: { text: string, startAt: number } }) => void} [options.onRaceStart]
 * @param {(roomId: string, progress: Array<{ userId: string, pos: number, wpm: number, done: boolean }>) => void} [options.onProgress]
 */
export function createRoomManager(options = {}) {
  const maxPlayers = options.maxPlayers ?? MAX_PLAYERS;
  const waitMs = options.waitMs ?? WAIT_TIMEOUT_MS;
  const countdownMs = options.countdownMs ?? COUNTDOWN_MS;
  const progressIntervalMs = options.progressIntervalMs ?? PROGRESS_INTERVAL_MS;
  const maxKeysPerBatch = options.maxKeysPerBatch ?? MAX_KEYS_PER_BATCH;
  const maxClockLeadMs = options.maxClockLeadMs ?? DEFAULT_MAX_CLOCK_LEAD_MS;
  const now = options.now ?? (() => Date.now());
  const pickText = options.pickText ?? pickSampleText;
  const typing = resolveTyping(options.typing);
  const onCountdownStart = options.onCountdownStart;
  const onRaceStart = options.onRaceStart;
  const onProgress = options.onProgress;

  const rooms = new Map();
  const userToRoom = new Map();
  let nextRoomNumber = 1;

  function createRacerRecord(userId, name) {
    return {
      userId,
      name: sanitizeName(name),
      typingState: typing.initialState(),
      keys: [],
      lastKeyT: -1,
      done: false,
      finishTimeMs: null,
      dirty: false,
    };
  }

  function formatRoomState(room) {
    return {
      racers: room.racers.map(({ userId, name }) => ({ userId, name })),
      status: room.status,
      startAt: room.startAt,
      serverNow: now(),
    };
  }

  function clearWaitTimer(room) {
    if (room.waitTimer) {
      clearTimeout(room.waitTimer);
      room.waitTimer = null;
    }
  }

  function clearCountdownTimer(room) {
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }
  }

  function clearProgressTimer(room) {
    if (room.progressTimer) {
      clearInterval(room.progressTimer);
      room.progressTimer = null;
    }
  }

  function clearTimers(room) {
    clearWaitTimer(room);
    clearCountdownTimer(room);
    clearProgressTimer(room);
  }

  function flushProgress(room) {
    if (room.status !== 'RUNNING' || room.racers.length === 0) {
      clearProgressTimer(room);
      return;
    }

    const elapsedMs = Math.max(0, now() - room.startAt);
    const updates = [];

    for (const racer of room.racers) {
      if (!racer.dirty) continue;
      racer.dirty = false;
      const wpmElapsed = racer.done && racer.finishTimeMs !== null ? racer.finishTimeMs : elapsedMs;
      updates.push({
        userId: racer.userId,
        pos: racer.typingState.pos,
        wpm: computeLiveWpm(racer.typingState, wpmElapsed),
        done: racer.done,
      });
    }

    if (updates.length > 0 && onProgress) {
      onProgress(room.id, updates);
    }
  }

  function scheduleProgressTimer(room) {
    clearProgressTimer(room);
    room.progressTimer = setInterval(() => {
      flushProgress(room);
    }, progressIntervalMs);
  }

  function scheduleCountdownTimer(room) {
    clearCountdownTimer(room);
    room.countdownTimer = setTimeout(() => {
      room.countdownTimer = null;
      if (room.status !== 'COUNTDOWN' || room.racers.length === 0) {
        return;
      }
      room.status = 'RUNNING';
      for (const racer of room.racers) {
        racer.typingState = typing.initialState();
        racer.keys = [];
        racer.lastKeyT = -1;
        racer.done = false;
        racer.finishTimeMs = null;
        racer.dirty = false;
      }
      scheduleProgressTimer(room);
      if (onRaceStart) {
        onRaceStart(room.id, {
          state: formatRoomState(room),
          raceStart: {
            text: room.text,
            startAt: room.startAt,
          },
        });
      }
    }, countdownMs);
  }

  function transitionToCountdown(room) {
    if (room.status !== 'WAITING' || room.racers.length === 0) {
      return false;
    }
    clearWaitTimer(room);
    room.status = 'COUNTDOWN';
    room.startAt = now() + countdownMs;
    room.text = pickText();
    scheduleCountdownTimer(room);
    return true;
  }

  function findOrCreateWaitingRoom() {
    for (const room of rooms.values()) {
      if (room.status === 'WAITING' && room.racers.length < maxPlayers) {
        return room;
      }
    }

    const room = {
      id: `room-${nextRoomNumber++}`,
      status: 'WAITING',
      racers: [],
      startAt: null,
      text: null,
      waitTimer: null,
      countdownTimer: null,
      progressTimer: null,
    };
    rooms.set(room.id, room);
    return room;
  }

  function scheduleWaitTimer(room) {
    if (room.waitTimer) return;

    room.waitTimer = setTimeout(() => {
      room.waitTimer = null;
      if (transitionToCountdown(room) && onCountdownStart) {
        onCountdownStart(room.id, formatRoomState(room));
      }
    }, waitMs);
  }

  /**
   * Removes a user from their current room, if any.
   * @param {string} userId
   * @returns {{ roomId: string, state: object | null } | null}
   */
  function leaveRoom(userId) {
    const roomId = userToRoom.get(userId);
    if (!roomId) return null;

    userToRoom.delete(userId);
    const room = rooms.get(roomId);
    if (!room) return null;

    room.racers = room.racers.filter((racer) => racer.userId !== userId);

    if (room.racers.length === 0) {
      clearTimers(room);
      rooms.delete(roomId);
      return { roomId, state: null };
    }

    return { roomId, state: formatRoomState(room) };
  }

  /**
   * Adds a player to an open quick-race room (max 8) or creates a new one.
   * Starts countdown immediately when full, or after 10s for 1+ waiting players.
   *
   * @param {string} userId
   * @param {string} name
   * @returns {{ roomId: string, state: object, previousRoom: { roomId: string, state: object | null } | null }}
   */
  function joinQuickRace(userId, name) {
    const previousRoom = leaveRoom(userId);
    const room = findOrCreateWaitingRoom();

    room.racers.push(createRacerRecord(userId, name));
    userToRoom.set(userId, room.id);

    if (room.racers.length >= maxPlayers) {
      transitionToCountdown(room);
    } else {
      scheduleWaitTimer(room);
    }

    return {
      roomId: room.id,
      state: formatRoomState(room),
      previousRoom,
    };
  }

  /**
   * Validates and replays a batch of keystrokes for a running race.
   *
   * @param {string} userId
   * @param {unknown} payload
   * @returns {{ accepted: boolean, reason?: string, pos?: number, done?: boolean }}
   */
  function submitKeys(userId, payload) {
    const roomId = userToRoom.get(userId);
    if (!roomId) return { accepted: false, reason: 'NOT_IN_ROOM' };

    const room = rooms.get(roomId);
    if (!room || room.status !== 'RUNNING') {
      return { accepted: false, reason: 'RACE_NOT_RUNNING' };
    }

    const racer = room.racers.find((entry) => entry.userId === userId);
    if (!racer) return { accepted: false, reason: 'NOT_IN_ROOM' };
    if (racer.done) return { accepted: false, reason: 'ALREADY_DONE' };

    const elapsedMs = Math.max(0, now() - room.startAt);
    const validation = validateKeyBatch(payload, {
      lastKeyT: racer.lastKeyT,
      elapsedMs,
      maxKeys: maxKeysPerBatch,
      maxClockLeadMs,
    });

    if (!validation.valid) {
      return { accepted: false, reason: validation.reason };
    }

    for (const entry of validation.keys) {
      racer.typingState = typing.applyKey(racer.typingState, room.text, entry.k);
      racer.keys.push(entry);
      racer.lastKeyT = entry.t;

      if (racer.typingState.pos >= room.text.length) {
        racer.done = true;
        racer.finishTimeMs = entry.t > 0 ? entry.t : Math.max(1, elapsedMs);
        break;
      }
    }

    racer.dirty = true;
    return {
      accepted: true,
      pos: racer.typingState.pos,
      done: racer.done,
    };
  }

  function getRoomState(roomId) {
    const room = rooms.get(roomId);
    return room ? formatRoomState(room) : null;
  }

  function dispose() {
    for (const room of rooms.values()) {
      clearTimers(room);
    }
    rooms.clear();
    userToRoom.clear();
  }

  return {
    joinQuickRace,
    leaveRoom,
    submitKeys,
    getRoomState,
    dispose,
  };
}
