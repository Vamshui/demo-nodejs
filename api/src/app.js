const express = require('express');
const cors = require('cors');
const { HttpError, hashPassword, verifyPassword, createAuth } = require('./auth');

const INT_MAX = 2147483647;
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const isId = (n) => Number.isInteger(n) && n > 0 && n <= INT_MAX;

async function createApp(db) {
  const app = express();
  const { issueToken, requireAuth } = await createAuth(db);

  // Auth uses the Authorization header (no cookies), so only the frontend origin needs allowing.
  app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' }));
  app.use(express.json());

  app.get('/api/health', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'database unavailable' });
    }
  });

  // ---- Auth ----
  app.post('/api/auth/register', wrap(async (req, res) => {
    const name = str(req.body.name);
    const email = str(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!name) throw new HttpError(400, 'Name is required');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'A valid email is required');
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');

    let user;
    try {
      [user] = await db.query(
        'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email',
        [name, email, hashPassword(password)]
      );
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, 'Email is already registered');
      throw err;
    }
    res.status(201).json({ token: issueToken(user), user });
  }));

  app.post('/api/auth/login', wrap(async (req, res) => {
    const email = str(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const [row] = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new HttpError(401, 'Invalid email or password');
    }
    const user = { id: row.id, name: row.name, email: row.email };
    res.json({ token: issueToken(user), user });
  }));

  app.get('/api/auth/me', requireAuth, (req, res) => res.json(req.user));

  // ---- Products ----
  app.get('/api/categories', wrap(async (req, res) => {
    const rows = await db.query('SELECT DISTINCT category FROM products ORDER BY category');
    res.json(rows.map((r) => r.category));
  }));

  app.get('/api/products', wrap(async (req, res) => {
    const where = [];
    const params = [];
    const category = str(req.query.category);
    const search = str(req.query.search);
    if (category) {
      params.push(category);
      where.push(`category = $${params.length}`);
    }
    if (search) {
      params.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`);
      where.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }
    const sql = `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id`;
    res.json(await db.query(sql, params));
  }));

  app.get('/api/products/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const [product] = isId(id) ? await db.query('SELECT * FROM products WHERE id = $1', [id]) : [];
    if (!product) throw new HttpError(404, 'Product not found');
    res.json(product);
  }));

  // ---- Orders ----
  // Returns [productId, quantity] pairs sorted by id so concurrent orders lock rows in the same order.
  function parseOrderItems(items) {
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Cart is empty');
    const merged = new Map();
    for (const item of items) {
      const id = Number(item?.productId);
      const quantity = Number(item?.quantity);
      if (!isId(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        throw new HttpError(400, 'Invalid cart item');
      }
      merged.set(id, (merged.get(id) || 0) + quantity);
    }
    return [...merged].sort((a, b) => a[0] - b[0]);
  }

  async function loadOrders(whereSql, params) {
    const orders = await db.query(`SELECT * FROM orders WHERE ${whereSql} ORDER BY id DESC`, params);
    if (orders.length === 0) return orders;
    const items = await db.query(
      `SELECT oi.order_id, oi.product_id, p.name, p.image, oi.quantity, oi.unit_price_cents
       FROM order_items oi JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ANY($1::int[]) ORDER BY oi.id`,
      [orders.map((o) => o.id)]
    );
    for (const order of orders) {
      order.items = items.filter((i) => i.order_id === order.id).map(({ order_id, ...rest }) => rest);
    }
    return orders;
  }

  app.post('/api/orders', requireAuth, wrap(async (req, res) => {
    const items = parseOrderItems(req.body.items);
    const shippingName = str(req.body.shippingName);
    const shippingAddress = str(req.body.shippingAddress);
    if (!shippingName || !shippingAddress) throw new HttpError(400, 'Shipping name and address are required');

    const orderId = await db.tx(async (t) => {
      const lines = [];
      for (const [productId, quantity] of items) {
        const [product] = await t.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [productId]);
        if (!product) throw new HttpError(404, `Product ${productId} not found`);
        if (product.stock < quantity) {
          throw new HttpError(409, `Only ${product.stock} left in stock for "${product.name}"`);
        }
        lines.push({ product, quantity });
      }

      const total = lines.reduce((sum, l) => sum + l.product.price_cents * l.quantity, 0);
      const [order] = await t.query(
        `INSERT INTO orders (user_id, total_cents, shipping_name, shipping_address)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [req.user.id, total, shippingName, shippingAddress]
      );

      for (const { product, quantity } of lines) {
        await t.query(
          'INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents) VALUES ($1, $2, $3, $4)',
          [order.id, product.id, quantity, product.price_cents]
        );
        await t.query('UPDATE products SET stock = stock - $1 WHERE id = $2', [quantity, product.id]);
      }
      return order.id;
    });

    const [order] = await loadOrders('id = $1', [orderId]);
    res.status(201).json(order);
  }));

  app.get('/api/orders', requireAuth, wrap(async (req, res) => {
    res.json(await loadOrders('user_id = $1', [req.user.id]));
  }));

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
