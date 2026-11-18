import app from './app.js';
import { pool } from './config/database.js';
import { env } from './config/env.js';

async function start() {
  try {
    await pool.query('SELECT 1');
    app.listen(env.PORT, () => {
      console.log(`API listening at http://localhost:${env.PORT}`);
    });
  } catch (error) {
    console.error('Could not connect to PostgreSQL:', error.message);
    process.exit(1);
  }
}

start();

