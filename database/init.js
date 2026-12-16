// Applies schema.sql to a PostgreSQL database and seeds sample products.
//   DATABASE_URL=postgres://user:pass@host:5432/db node init.js
//   node init.js --reset     drops ALL tables first (development only)
const { Client } = require('pg');
const fs = require('node:fs');
const path = require('node:path');

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set, e.g. postgres://postgres:postgres@localhost:5432/postgres');
  process.exit(1);
}

const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');

async function main() {
  const client = new Client({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();
  try {
    if (process.argv.includes('--reset')) {
      await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      console.log('Dropped all tables');
    }
    await client.query(read('schema.sql'));

    const { rows } = await client.query('SELECT COUNT(*)::int AS count FROM products');
    if (rows[0].count === 0) {
      await client.query(read('seed.sql'));
      console.log('Seeded sample products');
    }
    console.log('Database ready');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
