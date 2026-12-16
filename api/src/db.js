const { Pool } = require('pg');
const fs = require('node:fs');
const path = require('node:path');

// Same files as ../database/*.sql. The API ships its own copy so it can create the
// tables on first start even when only the api/ folder is deployed (checked by a test).
const SQL_DIR = path.join(__dirname, '..', 'db');
const readSql = (name) => fs.readFileSync(path.join(SQL_DIR, name), 'utf8');

// Thin wrapper so the rest of the app only needs query() and tx().
function createDb(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set, e.g. postgres://postgres:postgres@localhost:5432/postgres');
  }
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX) || 10,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });

  return {
    query: async (sql, params) => (await pool.query(sql, params)).rows,

    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: async (sql, params) => (await client.query(sql, params)).rows });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    close: () => pool.end(),
  };
}

// The database is a separate service and may still be starting when the API boots.
async function waitForDb(db, { attempts = 30, delayMs = 2000 } = {}) {
  for (let i = 1; ; i++) {
    try {
      await db.query('SELECT 1');
      return;
    } catch (err) {
      if (i >= attempts) throw new Error(`Cannot connect to the database: ${err.message}`);
      console.log(`Waiting for the database (${i}/${attempts}): ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

// Idempotent: creates missing tables and seeds sample products into an empty catalog.
async function initSchema(db, { seed = process.env.SEED_SAMPLE_DATA !== 'false' } = {}) {
  await db.query(readSql('schema.sql'));
  if (!seed) return;
  const [{ count }] = await db.query('SELECT COUNT(*)::int AS count FROM products');
  if (count === 0) await db.query(readSql('seed.sql'));
}

module.exports = { createDb, waitForDb, initSchema };
