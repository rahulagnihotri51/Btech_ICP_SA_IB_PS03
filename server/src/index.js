import http from 'node:http';
import { Server } from 'socket.io';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { registerRealtime } from './realtime/index.js';

async function startServer() {
  await connectDB(env.mongoUri);
  const app = createApp();
  const server = http.createServer(app);

  const origin = env.clientUrl
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const io = new Server(server, { cors: { origin, credentials: true } });
  registerRealtime(io);

  server.listen(env.port, () => {
    console.log(`TypeRace API server listening on port ${env.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
