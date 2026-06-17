const { Pool } = require('pg');

// Railway injects DATABASE_URL automatically once you attach a Postgres
// instance to this service. Locally, set it in a .env file.
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn(
    '[db] WARNING: DATABASE_URL is not set. The app will fail to connect to Postgres.\n' +
    '     On Railway, add a Postgres database and it will be injected automatically.\n' +
    '     Locally, create a .env file with DATABASE_URL=postgres://...'
  );
}

const pool = new Pool({
  connectionString,
  // Railway's managed Postgres requires SSL in production but not always locally.
  ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: false },
});

pool.on('error', (err) => {
  console.error('[db] Unexpected error on idle client', err);
});

module.exports = pool;
