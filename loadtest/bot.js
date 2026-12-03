// Cheat bot: joins a race and types at a constant 400 WPM.
// Usage: node loadtest/bot.js [serverUrl]
// Uses socket.io-client from the server folder (run npm install there first).
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const { io } = require('socket.io-client');

const SERVER_URL = process.argv[2] ?? process.env.SERVER_URL ?? 'http://localhost:5000';
const WPM = 400;
const KEY_GAP_MS = 60000 / (WPM * 5); // 5 characters = 1 word, so 30 ms
const SEND_EVERY_MS = 200;
const TIMEOUT_MS = 120000;

const socket = io(SERVER_URL);
let timer = null;

function finish(code) {
  clearInterval(timer);
  clearTimeout(giveUp);
  socket.close();
  process.exitCode = code;
}

const giveUp = setTimeout(() => {
  console.error('Timed out waiting for the race result');
  finish(1);
}, TIMEOUT_MS);

socket.on('connect', () => {
  console.log('Connected to', SERVER_URL);
  socket.emit('room:quick', { name: 'bot' });
});

socket.on('connect_error', (err) => {
  console.error('Cannot connect:', err.message);
  finish(1);
});

// startAt is the race start time in epoch milliseconds.
socket.on('race:start', ({ text, startAt }) => {
  console.log(`Race started, ${text.length} characters`);
  let sent = 0;
  clearInterval(timer);

  timer = setInterval(() => {
    const elapsed = Date.now() - startAt;
    const keys = [];
    // Collect every key that is "due" by now.
    while (sent < text.length && (sent + 1) * KEY_GAP_MS <= elapsed) {
      keys.push({ k: text[sent], t: (sent + 1) * KEY_GAP_MS });
      sent += 1;
    }
    if (keys.length > 0) socket.emit('race:keys', { keys });
    if (sent >= text.length) clearInterval(timer);
  }, SEND_EVERY_MS);
});

socket.on('race:result', (result) => {
  console.log('Race result:', JSON.stringify(result, null, 2));
  finish(0);
});
