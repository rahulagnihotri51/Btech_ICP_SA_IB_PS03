import mongoose from 'mongoose';

/**
 * Connects Mongoose to the configured MongoDB instance.
 *
 * @param {string} uri
 * @returns {Promise<typeof mongoose>}
 */
export async function connectDB(uri) {
  if (!uri) {
    throw new Error('MONGO_URI is required to connect to MongoDB');
  }

  mongoose.set('strictQuery', true);
  return mongoose.connect(uri);
}

/**
 * Returns human-readable MongoDB connection state.
 *
 * @returns {'disconnected'|'connected'|'connecting'|'disconnecting'}
 */
export function getDbStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'disconnected';
}
