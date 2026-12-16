const express = require('express');
const cors = require('cors');
const { HttpError, hashPassword, verifyPassword, createAuth } = require('./auth');

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function createApp(db) {
  const app = express();
  const { issueToken, requireAuth } = createAuth(db);

  // Auth uses the Authorization header (no cookies), so only the frontend origin needs allowing.
  app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' }));
  app.use(express.json());

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  // ---- Auth ----
  app.post('/api/auth/register', (req, res) => {
    const name = str(req.body.name);
    const email = str(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!name) throw new HttpError(400, 'Name is required');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'A valid email is required');
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw new HttpError(409, 'Email is already registered');
    }

    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
      .run(name, email, hashPassword(password));
    const user = { id: Number(lastInsertRowid), name, email };
    res.status(201).json({ token: issueToken(user), user });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new HttpError(401, 'Invalid email or password');
    }
    const user = { id: row.id, name: row.name, email: row.email };
    res.json({ token: issueToken(user), user });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => res.json(req.user));

  // ---- Products ----
  app.get('/api/categories', (req, res) => {
    const rows = db.prepare('SELECT DISTINCT category FROM products ORDER BY category').all();
    res.json(rows.map((r) => r.category));
  });

  app.get('/api/products', (req, res) => {
    const where = [];
    const params = [];
    const category = str(req.query.category);
    const search = str(req.query.search);
    if (category) {
      where.push('category = ?');
      params.push(category);
    }
    if (search) {
      where.push("(name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')");
      const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      params.push(like, like);
    }
    const sql = `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id`;
    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/products/:id', (req, res) => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id));
    if (!product) throw new HttpError(404, 'Product not found');
    res.json(product);
  });

  // ---- Orders ----
  function parseOrderItems(items) {
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Cart is empty');
    const merged = new Map();
    for (const item of items) {
      const id = Number(item?.productId);
      const quantity = Number(item?.quantity);
      if (!Number.isInteger(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        throw new HttpError(400, 'Invalid cart item');
      }
      merged.set(id, (merged.get(id) || 0) + quantity);
    }
    return [...merged];
  }

  function getOrder(id) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    order.items = db
      .prepare(
        `SELECT oi.product_id, p.name, p.emoji, oi.quantity, oi.unit_price_cents
         FROM order_items oi JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = ? ORDER BY oi.id`
      )
      .all(id);
    return order;
  }

  app.post('/api/orders', requireAuth, (req, res) => {
    const items = parseOrderItems(req.body.items);
    const shippingName = str(req.body.shippingName);
    const shippingAddress = str(req.body.shippingAddress);
    if (!shippingName || !shippingAddress) throw new HttpError(400, 'Shipping name and address are required');

    let orderId;
    db.exec('BEGIN');
    try {
      const lines = items.map(([productId, quantity]) => {
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
        if (!product) throw new HttpError(404, `Product ${productId} not found`);
        if (product.stock < quantity) {
          throw new HttpError(409, `Only ${product.stock} left in stock for "${product.name}"`);
        }
        return { product, quantity };
      });

      const total = lines.reduce((sum, l) => sum + l.product.price_cents * l.quantity, 0);
      const { lastInsertRowid } = db
        .prepare('INSERT INTO orders (user_id, total_cents, shipping_name, shipping_address) VALUES (?, ?, ?, ?)')
        .run(req.user.id, total, shippingName, shippingAddress);
      orderId = Number(lastInsertRowid);

      for (const { product, quantity } of lines) {
        db.prepare('INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents) VALUES (?, ?, ?, ?)')
          .run(orderId, product.id, quantity, product.price_cents);
        db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(quantity, product.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    res.status(201).json(getOrder(orderId));
  });

  app.get('/api/orders', requireAuth, (req, res) => {
    const ids = db.prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
    res.json(ids.map((r) => getOrder(r.id)));
  });

  // ---- Errors ----
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message });
  });

  return app;
}

module.exports = { createApp };
