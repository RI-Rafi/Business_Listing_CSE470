import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/config/database.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const seedsDirectory = path.resolve(currentDirectory, '../../database/seeds');

try {
  const files = (await fs.readdir(seedsDirectory))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = await fs.readFile(path.join(seedsDirectory, file), 'utf8');
    await pool.query(sql);
    console.log(`Loaded ${file}`);
  }
} catch (error) {
  console.error('Seed failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

