import { pickSampleText } from './sampleTexts.js';
import { computeResult as defaultComputeResult } from '../services/scoring.js';
import { analyse as defaultAnalyse } from '../services/anticheat.js';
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
const FINISH_TIMEOUT_MS = 120_000;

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

function roundToOneDecimal(value) {
  return Math.round(value * 10) / 10;
}

/**
 * Creates an in-memory quick-race room manager.
 *
 * @param {object} [options]
 * @param {number} [options.maxPlayers=8]
 * @param {number} [options.waitMs=10000]
 * @param {number} [options.countdownMs=5000]
 * @param {number} [options.progressIntervalMs=100]
 * @param {number} [options.finishTimeoutMs=120000]
 * @param {number} [options.maxKeysPerBatch=60]
 * @param {number} [options.maxClockLeadMs=2000]
 * @param {() => number} [options.now]
 * @param {() => string} [options.pickText]
 * @param {{ initialState: Function, applyKey: Function }} [options.typing]
 * @param {(text: string, keys: Array<{ k: string, t: number }>) => object} [options.computeResult]
 * @param {(keys: Array<{ k: string, t: number }>, result: object) => object} [options.analyse]
 * @param {(result: object) => unknown | Promise<unknown>} [options.saveResult]
 * @param {(roomId: string, state: object) => void} [options.onCountdownStart]
 * @param {(roomId: string, payload: { state: object, raceStart: { text: string, startAt: number } }) => void} [options.onRaceStart]
 * @param {(roomId: string, progress: Array<{ userId: string, pos: number, wpm: number, done: boolean }>) => void} [options.onProgress]
 * @param {(roomId: string, payload: { state: object, results: Array<object> }) => void} [options.onRaceFinish]
 */
export function createRoomManager(options = {}) {
  const maxPlayers = options.maxPlayers ?? MAX_PLAYERS;
  const waitMs = options.waitMs ?? WAIT_TIMEOUT_MS;
  const countdownMs = options.countdownMs ?? COUNTDOWN_MS;
  const progressIntervalMs = options.progressIntervalMs ?? PROGRESS_INTERVAL_MS;
  const finishTimeoutMs = options.finishTimeoutMs ?? FINISH_TIMEOUT_MS;
  const maxKeysPerBatch = options.maxKeysPerBatch ?? MAX_KEYS_PER_BATCH;
  const maxClockLeadMs = options.maxClockLeadMs ?? DEFAULT_MAX_CLOCK_LEAD_MS;
  const now = options.now ?? (() => Date.now());
  const pickText = options.pickText ?? pickSampleText;
  const typing = resolveTyping(options.typing);
  const computeResult = options.computeResult ?? defaultComputeResult;
  const analyse = options.analyse ?? defaultAnalyse;
  const saveResult = options.saveResult ?? (async () => {});
  const onCountdownStart = options.onCountdownStart;
  const onRaceStart = options.onRaceStart;
  const onProgress = options.onProgress;
  const onRaceFinish = options.onRaceFinish;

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
      finishOrder: null,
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

  function clearFinishTimer(room) {
    if (room.finishTimer) {
      clearTimeout(room.finishTimer);
      room.finishTimer = null;
    }
  }

  function clearTimers(room) {
    clearWaitTimer(room);
    clearCountdownTimer(room);
    clearProgressTimer(room);
    clearFinishTimer(room);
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

  async function finishRace(room) {
    if (room.status !== 'RUNNING') return;

    flushProgress(room);
    room.status = 'FINISHED';
    clearTimers(room);

    const endedAt = now();
    const scored = room.racers.map((racer) => {
      const scoreResult = computeResult(room.text, racer.keys);
      const antiCheat = analyse(racer.keys, scoreResult);
      return {
        racer,
        scoreResult,
        antiCheat,
      };
    });

    scored.sort((a, b) => {
      if (a.racer.done !== b.racer.done) return a.racer.done ? -1 : 1;
      if (a.racer.done && b.racer.done) {
        if (a.scoreResult.timeMs !== b.scoreResult.timeMs) {
          return a.scoreResult.timeMs - b.scoreResult.timeMs;
        }
        if (a.racer.finishOrder !== b.racer.finishOrder) {
          return (a.racer.finishOrder ?? 0) - (b.racer.finishOrder ?? 0);
        }
        return b.scoreResult.netWpm - a.scoreResult.netWpm;
      }
      if (a.racer.typingState.pos !== b.racer.typingState.pos) {
        return b.racer.typingState.pos - a.racer.typingState.pos;
      }
      return b.scoreResult.netWpm - a.scoreResult.netWpm;
    });

    let nextPlace = 1;
    const results = [];
    const recordsToSave = [];

    for (const { racer, scoreResult, antiCheat } of scored) {
      const place = racer.done ? nextPlace++ : null;
      const netWpm = roundToOneDecimal(scoreResult.netWpm);
      const acc = roundToOneDecimal(scoreResult.acc);
      const flagged = Boolean(antiCheat?.flagged);
      const reasons = Array.isArray(antiCheat?.reasons) ? antiCheat.reasons : [];

      results.push({
        userId: racer.userId,
        name: racer.name,
        place,
        netWpm,
        acc,
        timeMs: scoreResult.timeMs,
        flagged,
        reasons,
      });

      recordsToSave.push({
        roomId: room.id,
        text: room.text,
        userId: racer.userId,
        name: racer.name,
        place,
        netWpm,
        grossWpm: roundToOneDecimal(scoreResult.grossWpm),
        acc,
        timeMs: scoreResult.timeMs,
        flagged,
        reasons,
        done: racer.done,
        createdAt: endedAt,
      });
    }

    await Promise.allSettled(recordsToSave.map((record) => saveResult(record)));

    if (room.racers.length > 0 && onRaceFinish) {
      onRaceFinish(room.id, {
        state: formatRoomState(room),
        results,
      });
    }
  }

  function scheduleFinishTimer(room) {
    if (room.finishTimer) return;
    room.finishTimer = setTimeout(() => {
      room.finishTimer = null;
      void finishRace(room);
    }, finishTimeoutMs);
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
      room.finishCount = 0;
      for (const racer of room.racers) {
        racer.typingState = typing.initialState();
        racer.keys = [];
        racer.lastKeyT = -1;
        racer.done = false;
        racer.finishTimeMs = null;
        racer.finishOrder = null;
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
      finishCount: 0,
      waitTimer: null,
      countdownTimer: null,
      progressTimer: null,
      finishTimer: null,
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

    if (room.status === 'RUNNING' && room.racers.every((racer) => racer.done)) {
      void finishRace(room);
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
        racer.finishOrder = ++room.finishCount;
        break;
      }
    }

    racer.dirty = true;

    if (racer.done) {
      if (room.racers.every((entry) => entry.done)) {
        void finishRace(room);
      } else {
        scheduleFinishTimer(room);
      }
    }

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
