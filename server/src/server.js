import app from './app.js';
import { createServer } from 'node:http';
import { attachNotificationSocket } from './modules/notifications/notification.events.js';
import { pool } from './config/database.js';
import { env } from './config/env.js';
import { startBookingWorker } from './modules/subscriptions/booking-worker.js';
import { startBookingExpiryWorker } from './modules/service-people/booking-expiry.js';
import { startReminderWorker } from './modules/reminders/reminders.worker.js';

function start() {
  const server = createServer(app);
  attachNotificationSocket(server);
  startBookingWorker();
  startBookingExpiryWorker();
  startReminderWorker();
  server.listen(env.PORT, () => {
    console.log(`API listening at http://localhost:${env.PORT}`);
  });

  // Warm up PostgreSQL without blocking port binding so Neon cold starts do not cause ERR_CONNECTION_REFUSED.
  pool.query('SELECT 1').catch((error) => {
    console.error('Could not connect to PostgreSQL:', error.message);
  });
}

start();
