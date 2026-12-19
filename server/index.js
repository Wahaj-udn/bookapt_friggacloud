import Config from './config/index.js';
import { connectDB } from './db.js';
import { createApp } from './app.js';

async function main() {
  console.log('='.repeat(60));
  console.log('    BookAppt.ai - MERN Server (Express + MongoDB)');
  console.log('='.repeat(60));

  await connectDB(Config.MONGODB_URI);
  console.log(`  > MongoDB connected (${Config.MONGODB_URI})`);

  const app = createApp({ mongoUri: Config.MONGODB_URI, useMongoSession: true });
  app.listen(Config.PORT, Config.HOST, () => {
    console.log(`  > Express server listening on http://${Config.HOST}:${Config.PORT}`);
  });
}

main().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});

