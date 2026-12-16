const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

// Pass ':memory:' for tests; defaults to a file in ./data
function openDb(file = path.join(__dirname, '..', 'data', 'shop.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT NOT NULL,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT    NOT NULL,
      description TEXT    NOT NULL DEFAULT '',
      category    TEXT    NOT NULL,
      price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
      stock       INTEGER NOT NULL CHECK (stock >= 0),
      emoji       TEXT    NOT NULL DEFAULT '📦'
    );

    CREATE TABLE IF NOT EXISTS orders (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id          INTEGER NOT NULL REFERENCES users(id),
      total_cents      INTEGER NOT NULL,
      shipping_name    TEXT    NOT NULL,
      shipping_address TEXT    NOT NULL,
      status           TEXT    NOT NULL DEFAULT 'placed',
      created_at       TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id         INTEGER NOT NULL REFERENCES orders(id),
      product_id       INTEGER NOT NULL REFERENCES products(id),
      quantity         INTEGER NOT NULL CHECK (quantity > 0),
      unit_price_cents INTEGER NOT NULL
    );
  `);
  return db;
}

const SAMPLE_PRODUCTS = [
  ['Wireless Headphones', 'Over-ear Bluetooth headphones with 30-hour battery life.', 'Electronics', 5999, 25, '🎧'],
  ['Smart Watch', 'Track steps, heart rate and notifications on your wrist.', 'Electronics', 12999, 15, '⌚'],
  ['Mechanical Keyboard', 'Tactile switches with RGB backlight.', 'Electronics', 8499, 20, '⌨️'],
  ['Gaming Mouse', 'Ergonomic mouse with 16000 DPI sensor.', 'Electronics', 3999, 40, '🖱️'],
  ['Cotton T-Shirt', 'Soft 100% cotton crew-neck t-shirt.', 'Clothing', 1499, 100, '👕'],
  ['Denim Jacket', 'Classic fit denim jacket for every season.', 'Clothing', 5999, 30, '🧥'],
  ['Running Shoes', 'Lightweight and breathable shoes for daily runs.', 'Clothing', 7999, 35, '👟'],
  ['Coffee Maker', 'Programmable drip coffee maker, 12 cups.', 'Home', 4999, 18, '☕'],
  ['Desk Lamp', 'LED lamp with adjustable brightness and colour.', 'Home', 2499, 50, '💡'],
  ['Backpack', 'Water-resistant 25L backpack with laptop sleeve.', 'Home', 3499, 45, '🎒'],
  ['JavaScript Handbook', 'A practical guide to modern JavaScript.', 'Books', 2999, 60, '📘'],
  ['Node.js in Practice', 'Build and ship real-world Node.js services.', 'Books', 3499, 5, '📗'],
];

function seedProducts(db) {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM products').get();
  if (count > 0) return;
  const insert = db.prepare(
    'INSERT INTO products (name, description, category, price_cents, stock, emoji) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const p of SAMPLE_PRODUCTS) insert.run(...p);
}

module.exports = { openDb, seedProducts };
