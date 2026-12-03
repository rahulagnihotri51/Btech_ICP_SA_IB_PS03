import 'dotenv/config';

const DEFAULT_JWT_SECRET = 'dev_only_insecure_secret_change_in_prod';

export const env = {
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/typerace',
  jwtSecret: process.env.JWT_SECRET || DEFAULT_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  guestJwtExpiresIn: process.env.GUEST_JWT_EXPIRES_IN || '2h',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  nodeEnv: process.env.NODE_ENV || 'development',
};
