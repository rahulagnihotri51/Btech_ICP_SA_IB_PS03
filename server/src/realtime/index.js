import { createRoomManager } from './roomManager.js';
import { SAMPLE_TEXTS, pickSampleText } from './sampleTexts.js';

/**
 * Registers TypeRace realtime Socket.io event handlers on the given Server instance.
 *
 * @param {import('socket.io').Server} io
 * @param {object} [options]
 * @returns {ReturnType<typeof createRoomManager>}
 */
export function registerRealtime(io, options = {}) {
  const roomManager = createRoomManager({
    ...options,
    onCountdownStart(roomId, state) {
      io.to(roomId).emit('room:state', state);
    },
    onRaceStart(roomId, { state, raceStart }) {
      io.to(roomId).emit('room:state', state);
      io.to(roomId).emit('race:start', raceStart);
    },
    onProgress(roomId, progress) {
      io.to(roomId).emit('race:progress', progress);
    },
    onRaceFinish(roomId, { state, results }) {
      io.to(roomId).emit('room:state', state);
      io.to(roomId).emit('race:result', results);
    },
  });

  io.on('connection', (socket) => {
    socket.on('room:quick', (payload = {}) => {
      const { roomId, state, previousRoom } = roomManager.joinQuickRace(
        socket.id,
        payload?.name,
      );

      if (previousRoom) {
        socket.leave(previousRoom.roomId);
        if (previousRoom.state) {
          io.to(previousRoom.roomId).emit('room:state', previousRoom.state);
        }
      }

      socket.join(roomId);
      io.to(roomId).emit('room:state', state);
    });

    socket.on('race:keys', (payload) => {
      roomManager.submitKeys(socket.id, payload);
    });

    socket.on('disconnect', () => {
      const left = roomManager.leaveRoom(socket.id);
      if (left?.state) {
        io.to(left.roomId).emit('room:state', left.state);
      }
    });
  });

  return roomManager;
}

export { createRoomManager, SAMPLE_TEXTS, pickSampleText };
