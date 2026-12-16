const { openDb, seedProducts } = require('./db');
const { createApp } = require('./app');

const port = process.env.PORT || 3000;
const db = openDb();
seedProducts(db);

createApp(db).listen(port, () => {
  console.log(`ShopEasy running at http://localhost:${port}`);
});
