import { pickSampleText } from './sampleTexts.js';

const MAX_PLAYERS = 8;
const WAIT_TIMEOUT_MS = 10_000;
const COUNTDOWN_MS = 5_000;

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
 * @param {() => number} [options.now]
 * @param {() => string} [options.pickText]
 * @param {(roomId: string, state: object) => void} [options.onCountdownStart]
 * @param {(roomId: string, payload: { state: object, raceStart: { text: string, startAt: number } }) => void} [options.onRaceStart]
 */
export function createRoomManager(options = {}) {
  const maxPlayers = options.maxPlayers ?? MAX_PLAYERS;
  const waitMs = options.waitMs ?? WAIT_TIMEOUT_MS;
  const countdownMs = options.countdownMs ?? COUNTDOWN_MS;
  const now = options.now ?? (() => Date.now());
  const pickText = options.pickText ?? pickSampleText;
  const onCountdownStart = options.onCountdownStart;
  const onRaceStart = options.onRaceStart;

  const rooms = new Map();
  const userToRoom = new Map();
  let nextRoomNumber = 1;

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

  function clearTimers(room) {
    clearWaitTimer(room);
    clearCountdownTimer(room);
  }

  function scheduleCountdownTimer(room) {
    clearCountdownTimer(room);
    room.countdownTimer = setTimeout(() => {
      room.countdownTimer = null;
      if (room.status !== 'COUNTDOWN' || room.racers.length === 0) {
        return;
      }
      room.status = 'RUNNING';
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

    room.racers.push({ userId, name: sanitizeName(name) });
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
    getRoomState,
    dispose,
  };
}
