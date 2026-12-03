import http from 'node:http';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';

async function startServer() {
  await connectDB(env.mongoUri);
  const app = createApp();
  const server = http.createServer(app);

  server.listen(env.port, () => {
    console.log(`TypeRace API server listening on port ${env.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
