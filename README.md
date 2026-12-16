# ShopEasy – sample e-commerce app (Node.js)

A small full-stack online store with three layers:

| Layer    | Tech                                | Location                      |
|----------|-------------------------------------|-------------------------------|
| Frontend | HTML + CSS + vanilla JS (SPA)       | `public/`                     |
| API      | Express REST API, token auth        | `src/app.js`, `src/auth.js`   |
| Database | SQLite via built-in `node:sqlite`   | `src/db.js`                   |

Features: product catalog with search and categories, product detail, shopping cart (saved in the browser), sign up / login, checkout, order history, and stock that is reduced atomically when an order is placed.

## Run

Requires Node.js 22.5+.

```bash
npm install
npm start        # http://localhost:3000
npm run dev      # auto-restart on changes
npm test         # API tests (in-memory DB)
```

The database is created at `data/shop.db` and seeded with sample products on first start. Delete the file to reset.

## API

| Method | Path                 | Auth | Description                                         |
|--------|----------------------|------|-----------------------------------------------------|
| POST   | `/api/auth/register` |      | `{ name, email, password }` → `{ token, user }`     |
| POST   | `/api/auth/login`    |      | `{ email, password }` → `{ token, user }`           |
| GET    | `/api/auth/me`       | ✔    | Current user                                        |
| GET    | `/api/categories`    |      | List of categories                                  |
| GET    | `/api/products`      |      | Optional `?category=` and `?search=`                |
| GET    | `/api/products/:id`  |      | Product detail                                      |
| POST   | `/api/orders`        | ✔    | `{ items: [{ productId, quantity }], shippingName, shippingAddress }` |
| GET    | `/api/orders`        | ✔    | Current user's orders                               |

Send the token as `Authorization: Bearer <token>`. Prices are stored in cents and always taken from the database, never from the client.
