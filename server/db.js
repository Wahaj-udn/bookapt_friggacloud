import mongoose from 'mongoose';
import Config from './config/index.js';

let connected = false;

export async function connectDB(uri = Config.MONGODB_URI) {
  if (connected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  connected = true;
  return mongoose.connection;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  connected = false;
}

