import express from 'express';
import cors from 'cors';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import Config from './config/index.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createProvidersRouter } from './routes/providers.js';
import { createBookingsRouter } from './routes/bookings.js';
import { createCalendarAuthRouter } from './routes/calendarAuth.js';
import { createWhatsappRouter } from './routes/whatsapp.js';
import { createAdminRouter } from './routes/admin.js';
import { createVoxlayerRouter } from './voxlayer/server.js';

export function createApp({ mongoUri = Config.MONGODB_URI, useMongoSession = true } = {}) {
  const app = express();

  app.use(
    cors({
      origin: Config.CLIENT_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  const sessionOpts = {
    secret: Config.APP_SECRET_KEY,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
    },
  };

  if (useMongoSession && mongoUri) {
    sessionOpts.store = MongoStore.create({ mongoUrl: mongoUri });
  }

  app.use(session(sessionOpts));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'bookapt-mern' });
  });

  // Mount routes defensively (mirrors app/app.py try/except blueprint registration)
  const mounts = [
    ['dashboard', '/api/dashboard', createDashboardRouter],
    ['providers', '/api/providers', createProvidersRouter],
    ['bookings', '/api/bookings', createBookingsRouter],
    ['calendar', '/calendar', createCalendarAuthRouter],
    ['whatsapp', '/whatsapp', createWhatsappRouter],
    ['admin', '/admin', createAdminRouter],
    ['voxlayer', '/voxlayer', createVoxlayerRouter],
  ];

  for (const [name, mountPath, factory] of mounts) {
    try {
      app.use(mountPath, factory());
      console.info(`✓ ${name} routes registered at ${mountPath}`);
    } catch (err) {
      console.warn(`⚠ ${name} routes failed to register:`, err.message);
    }
  }

  return app;
}

export default createApp;

