const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DB = path.join(__dirname, '..', '..', 'database', 'shop.db');

// The schema is owned by the database project; the API only connects to it.
function openDb(file = process.env.DB_PATH || DEFAULT_DB) {
  if (file !== ':memory:' && !fs.existsSync(file)) {
    throw new Error(`Database not found at ${file}. Create it first with: cd database && npm run init`);
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

module.exports = { openDb };
