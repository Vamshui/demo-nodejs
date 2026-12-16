const { openDb } = require('./db');
const { createApp } = require('./app');

const port = process.env.PORT || 4000;

createApp(openDb()).listen(port, () => {
  console.log(`ShopEasy API running at http://localhost:${port}/api`);
});
