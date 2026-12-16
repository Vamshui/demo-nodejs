# ShopEasy – sample e-commerce app (Node.js)

Three independent services, each in its own folder with its own start command:

| Service      | Tech                                         | Folder        | Port |
|--------------|----------------------------------------------|---------------|------|
| **Database** | PostgreSQL – schema, seed data, init script  | `database/`   | 5432 |
| **API**      | Express REST API, token auth                 | `api/`        | 4000 |
| **Frontend** | HTML + CSS + vanilla JS, tiny Node server    | `frontend/`   | 3000 |

```
Browser ──► frontend (3000) ──/api proxy──► api (4000) ──DATABASE_URL──► PostgreSQL (5432)
```

The browser only talks to the frontend. The frontend server serves the pages and forwards `/api/*` to the API, so the API can stay **private** and CORS is not needed.

Features: product catalog with HD product photos, search and categories, product detail, cart (saved in the browser), sign up / login, checkout, order history, and stock that is reduced atomically (row locks in a transaction) when an order is placed.

Product photos are stored in `frontend/public/images/` (the `products.image` column holds the relative path) and come from [Unsplash](https://unsplash.com), used under the Unsplash License.

## Run locally

Requires Node.js 22.5+. Start in this order, each in its own terminal:

```bash
# 1. Database – a local PostgreSQL-compatible server on port 5432 (data kept in database/pgdata)
cd database
npm install
npm run dev

# 2. API – http://localhost:4000/api  (creates tables + sample products on first start)
cd api
npm install
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm start
#   PowerShell:  $env:DATABASE_URL='postgres://postgres:postgres@localhost:5432/postgres'; npm start

# 3. Frontend – http://localhost:3000
cd frontend
npm start
```

Already have PostgreSQL (or Docker)? Skip step 1 and point `DATABASE_URL` at it. `npm test` in `api/` needs no database server (it uses in-process PGlite).

## Deploy (three separate services)

| Service    | Root directory | Build           | Start         | Environment variables |
|------------|----------------|-----------------|---------------|-----------------------|
| Database   | –              | –               | –             | Create a managed **PostgreSQL** service and copy its connection URL |
| **API**    | `api`          | `npm install`   | `npm start`   | `DATABASE_URL` (required), `PORT` (default 4000), `DATABASE_SSL=true` if the database requires SSL |
| **Frontend** | `frontend`   | –               | `npm start`   | `API_URL` = address of the API service (e.g. `http://api:4000`). If unset, `http://api:4000` is tried automatically. `PORT` |

On first start the API waits for the database, creates the tables and seeds sample products (set `SEED_SAMPLE_DATA=false` to skip seeding). Because the database is a separate service, data survives API/frontend redeploys.

## Configuration

| Service  | Variable            | Default                  | Purpose                                         |
|----------|---------------------|--------------------------|-------------------------------------------------|
| API      | `DATABASE_URL`      | – (required)             | PostgreSQL connection string                    |
| API      | `DATABASE_SSL`      | off                      | `true` to connect with SSL (no cert verification) |
| API      | `DATABASE_POOL_MAX` | `10`                     | Max DB connections                              |
| API      | `SEED_SAMPLE_DATA`  | on                       | `false` to start with an empty catalog          |
| API      | `PORT`              | `4000`                   | API port                                        |
| API      | `CORS_ORIGIN`       | `http://localhost:3000`  | Only needed if a browser calls the API directly |
| Frontend | `API_URL`           | tries `http://localhost:4000`, then `http://api:4000` | Where `/api` requests are forwarded. Set it explicitly when your API service has another name or address |
| Frontend | `PORT`              | `3000`                   | Frontend port                                   |

## Database project

`database/` holds the schema (`schema.sql`), sample data (`seed.sql`) and tools:

```bash
cd database
DATABASE_URL=... npm run init     # apply schema + seed (idempotent)
DATABASE_URL=... npm run reset    # DROP everything, then init (development only)
```

`api/db/*.sql` is a copy of these two files, so the API can create its tables when only the `api/` folder is deployed. A test fails if the copies differ; after editing `database/*.sql`, copy them to `api/db/`.

## API

| Method | Path                 | Auth | Description                                         |
|--------|----------------------|------|-----------------------------------------------------|
| GET    | `/api/health`        |      | Health check (503 if the database is unreachable)   |
| POST   | `/api/auth/register` |      | `{ name, email, password }` → `{ token, user }`     |
| POST   | `/api/auth/login`    |      | `{ email, password }` → `{ token, user }`           |
| GET    | `/api/auth/me`       | ✔    | Current user                                        |
| GET    | `/api/categories`    |      | List of categories                                  |
| GET    | `/api/products`      |      | Optional `?category=` and `?search=`                |
| GET    | `/api/products/:id`  |      | Product detail                                      |
| POST   | `/api/orders`        | ✔    | `{ items: [{ productId, quantity }], shippingName, shippingAddress }` |
| GET    | `/api/orders`        | ✔    | Current user's orders                               |

Send the token as `Authorization: Bearer <token>`. Prices are stored in cents and always taken from the database, never from the client.
