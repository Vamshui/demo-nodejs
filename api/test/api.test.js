const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { initSchema } = require('../src/db');
const { createApp } = require('../src/app');

// Same query()/tx() interface as createDb(), backed by in-process PGlite (real Postgres, no server needed).
function pgliteDb(pg) {
  return {
    query: async (sql, params) => (params ? (await pg.query(sql, params)).rows : (await pg.exec(sql)).at(-1)?.rows ?? []),
    tx: (fn) => pg.transaction((t) => fn({ query: async (sql, params) => (await t.query(sql, params)).rows })),
  };
}

async function withServer(fn) {
  const pg = new PGlite();
  const db = pgliteDb(pg);
  await initSchema(db);
  const server = (await createApp(db)).listen(0);
  const base = `http://localhost:${server.address().port}/api`;

  const call = async (path, { method = 'GET', body, token } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  try {
    await fn(call);
  } finally {
    server.close();
    await pg.close();
  }
}

const register = (call, email = 'a@test.com') =>
  call('/auth/register', { method: 'POST', body: { name: 'Asha', email, password: 'secret123' } });

test("api/db SQL copies match the database project's files", () => {
  for (const file of ['schema.sql', 'seed.sql']) {
    const copy = fs.readFileSync(path.join(__dirname, '..', 'db', file), 'utf8');
    const original = fs.readFileSync(path.join(__dirname, '..', '..', 'database', file), 'utf8');
    assert.strictEqual(copy, original, `api/db/${file} differs from database/${file}`);
  }
});

test('health reports ok', async () => {
  await withServer(async (call) => {
    assert.deepStrictEqual((await call('/health')).data, { status: 'ok' });
  });
});

test('products: list, filter by category, search, detail', async () => {
  await withServer(async (call) => {
    const all = await call('/products');
    assert.strictEqual(all.data.length, 12);
    assert.ok(all.data.every((p) => p.image.startsWith('images/')));

    const books = await call('/products?category=Books');
    assert.ok(books.data.length > 0 && books.data.every((p) => p.category === 'Books'));

    const found = await call('/products?search=keyboard');
    assert.deepStrictEqual(found.data.map((p) => p.name), ['Mechanical Keyboard']);

    // LIKE wildcards in the search term are treated literally
    assert.strictEqual((await call('/products?search=_')).data.length, 0);
    assert.deepStrictEqual((await call('/products?search=%25')).data.map((p) => p.name), ['Cotton T-Shirt']);

    assert.strictEqual((await call('/products/1')).status, 200);
    assert.strictEqual((await call('/products/9999')).status, 404);
    assert.strictEqual((await call('/products/abc')).status, 404);
    assert.strictEqual((await call('/products/99999999999')).status, 404);
  });
});

test('auth: register, login, me, and rejections', async () => {
  await withServer(async (call) => {
    const reg = await register(call);
    assert.strictEqual(reg.status, 201);
    assert.ok(reg.data.token);
    assert.strictEqual(reg.data.user.email, 'a@test.com');

    assert.strictEqual((await register(call)).status, 409);

    const bad = await call('/auth/login', { method: 'POST', body: { email: 'a@test.com', password: 'wrong' } });
    assert.strictEqual(bad.status, 401);

    const login = await call('/auth/login', { method: 'POST', body: { email: 'a@test.com', password: 'secret123' } });
    assert.strictEqual(login.status, 200);

    const me = await call('/auth/me', { token: login.data.token });
    assert.strictEqual(me.data.name, 'Asha');
    assert.strictEqual((await call('/auth/me', { token: login.data.token + 'x' })).status, 401);

    const weak = await call('/auth/register', { method: 'POST', body: { name: 'B', email: 'b@test.com', password: '123' } });
    assert.strictEqual(weak.status, 400);
  });
});

test('orders: require login, compute total, reduce stock, list history', async () => {
  await withServer(async (call) => {
    const order = { items: [{ productId: 1, quantity: 2 }, { productId: 5, quantity: 1 }], shippingName: 'Asha', shippingAddress: '1 Main St' };
    assert.strictEqual((await call('/orders', { method: 'POST', body: order })).status, 401);

    const { token } = (await register(call)).data;
    const placed = await call('/orders', { method: 'POST', body: order, token });
    assert.strictEqual(placed.status, 201);
    assert.strictEqual(placed.data.total_cents, 2 * 5999 + 1499);
    assert.strictEqual(placed.data.items.length, 2);
    assert.ok(placed.data.items.every((i) => i.image && i.name));

    assert.strictEqual((await call('/products/1')).data.stock, 23);

    const history = await call('/orders', { token });
    assert.strictEqual(history.data.length, 1);
    assert.strictEqual(history.data[0].id, placed.data.id);
  });
});

test('orders: insufficient stock rolls back the whole order', async () => {
  await withServer(async (call) => {
    const { token } = (await register(call)).data;
    const body = {
      items: [{ productId: 1, quantity: 1 }, { productId: 12, quantity: 6 }], // product 12 has only 5 in stock
      shippingName: 'Asha',
      shippingAddress: '1 Main St',
    };
    const res = await call('/orders', { method: 'POST', body, token });
    assert.strictEqual(res.status, 409);

    assert.strictEqual((await call('/products/1')).data.stock, 25);
    assert.strictEqual((await call('/orders', { token })).data.length, 0);
  });
});

test('orders: validates payload', async () => {
  await withServer(async (call) => {
    const { token } = (await register(call)).data;
    const ship = { shippingName: 'Asha', shippingAddress: '1 Main St' };
    assert.strictEqual((await call('/orders', { method: 'POST', token, body: { ...ship, items: [] } })).status, 400);
    assert.strictEqual((await call('/orders', { method: 'POST', token, body: { ...ship, items: [{ productId: 1, quantity: 0 }] } })).status, 400);
    assert.strictEqual((await call('/orders', { method: 'POST', token, body: { items: [{ productId: 1, quantity: 1 }] } })).status, 400);
    assert.strictEqual((await call('/orders', { method: 'POST', token, body: { ...ship, items: [{ productId: 999, quantity: 1 }] } })).status, 404);
  });
});
