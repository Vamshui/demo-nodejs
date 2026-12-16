const { createDb, waitForDb, initSchema } = require('./db');
const { createApp } = require('./app');

const port = process.env.PORT || 4000;

async function main() {
  const db = createDb();
  await waitForDb(db);
  await initSchema(db);
  const app = await createApp(db);
  app.listen(port, () => console.log(`ShopEasy API running at http://localhost:${port}/api`));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
