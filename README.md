# ShopEasy – sample e-commerce app (Node.js)

Three independent projects, each with its own folder and its own start command:

| Part         | Tech                               | Folder        | Port |
|--------------|------------------------------------|---------------|------|
| **Database** | SQLite (`node:sqlite`) – schema, seed, init script | `database/` | – |
| **API**      | Express REST API, token auth, CORS | `api/`        | 4000 |
| **Frontend** | HTML + CSS + vanilla JS (SPA)      | `frontend/`   | 3000 |

```
Browser ──► frontend (3000) ──fetch──► api (4000) ──► database/shop.db
```

Features: product catalog with HD product photos, search and categories, product detail, cart (saved in the browser), sign up / login, checkout, order history, and stock that is reduced atomically when an order is placed.

Product photos are stored in `frontend/public/images/` (the `products.image` column holds the relative path) and come from [Unsplash](https://unsplash.com), used under the Unsplash License.

## Run

Requires Node.js 22.5+. Start in this order, each in its own terminal:

```bash
# 1. Database – creates database/shop.db and seeds sample products
cd database
npm run init          # npm run reset  → recreate from scratch

# 2. API – http://localhost:4000/api
cd api
npm install
npm start             # npm test → API tests (in-memory DB built from database/*.sql)

# 3. Frontend – http://localhost:3000
cd frontend
npm start
```

## Configuration

| Where      | Setting       | Default                    | Purpose                                  |
|------------|---------------|----------------------------|------------------------------------------|
| API        | `PORT`        | `4000`                     | API port                                 |
| API        | `DB_PATH`     | `database/shop.db`         | SQLite file to open                      |
| API        | `CORS_ORIGIN` | `http://localhost:3000`    | Frontend origin allowed to call the API  |
| Database   | `DB_PATH`     | `database/shop.db`         | SQLite file to create                    |
| Frontend   | `PORT`        | `3000`                     | Frontend port                            |
| Frontend   | `API_URL` in `frontend/public/config.js` | `http://localhost:4000` | Where the API lives |

## API

| Method | Path                 | Auth | Description                                         |
|--------|----------------------|------|-----------------------------------------------------|
| GET    | `/api/health`        |      | Health check                                        |
| POST   | `/api/auth/register` |      | `{ name, email, password }` → `{ token, user }`     |
| POST   | `/api/auth/login`    |      | `{ email, password }` → `{ token, user }`           |
| GET    | `/api/auth/me`       | ✔    | Current user                                        |
| GET    | `/api/categories`    |      | List of categories                                  |
| GET    | `/api/products`      |      | Optional `?category=` and `?search=`                |
| GET    | `/api/products/:id`  |      | Product detail                                      |
| POST   | `/api/orders`        | ✔    | `{ items: [{ productId, quantity }], shippingName, shippingAddress }` |
| GET    | `/api/orders`        | ✔    | Current user's orders                               |

Send the token as `Authorization: Bearer <token>`. Prices are stored in cents and always taken from the database, never from the client.
