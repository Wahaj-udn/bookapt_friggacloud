import Config from '../server/config/index.js';
import { connectDB } from '../server/db.js';
import { bookingLoader } from '../server/bookingLoader.js';
import { startBridgeServer } from '../server/voxlayer/bridge.js';

async function main() {
  console.log('='.repeat(60));
  console.log('    BookAppt.ai - Voxlayer Bridge (WebSocket)');
  console.log('='.repeat(60));
  await connectDB(Config.MONGODB_URI);
  console.log('  > Connected to MongoDB');
  startBridgeServer({ bookingLoader });
}

main().catch((err) => {
  console.error('Bridge startup failed:', err);
  process.exit(1);
});

