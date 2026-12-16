// Creates the SQLite database from schema.sql and seeds sample products.
//   node init.js           create tables, seed products if the table is empty
//   node init.js --reset   delete the database file first
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const dbFile = process.env.DB_PATH || path.join(__dirname, 'shop.db');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');

if (process.argv.includes('--reset')) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbFile + suffix, { force: true });
}

const db = new DatabaseSync(dbFile);
db.exec(read('schema.sql'));

const { count } = db.prepare('SELECT COUNT(*) AS count FROM products').get();
if (count === 0) {
  db.exec(read('seed.sql'));
  console.log('Seeded sample products');
}
db.close();

console.log(`Database ready: ${dbFile}`);
