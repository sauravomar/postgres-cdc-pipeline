require('dotenv').config();
const { Client } = require('pg');
const pino = require('pino');

const logger = pino(require('pino-pretty')());

const pgClient = new Client({
  host: process.env.PG_HOST || 'postgres',
  port: process.env.PG_PORT || 5432,
  user: process.env.PG_USER || 'postgres',
  password: process.env.PG_PASSWORD || 'postgres',
  database: process.env.PG_DB || 'cdc_db',
});

async function generateTestData() {
  try {
    await pgClient.connect();
    logger.info('Connected to PostgreSQL');

    // Insert new user
    const userRes = await pgClient.query(
      'INSERT INTO users (name, email) VALUES ($1, $2) RETURNING *',
      [`Test User ${Date.now()}`, `test-${Date.now()}@example.com`]
    );
    logger.info({ user: userRes.rows[0] }, 'Inserted user');

    // Insert order
    const orderRes = await pgClient.query(
      'INSERT INTO orders (user_id, amount, status) VALUES ($1, $2, $3) RETURNING *',
      [userRes.rows[0].id, Math.random() * 1000, 'pending']
    );
    logger.info({ order: orderRes.rows[0] }, 'Inserted order');

    // Update order status
    const updateRes = await pgClient.query(
      'UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      ['completed', orderRes.rows[0].id]
    );
    logger.info({ updatedOrder: updateRes.rows[0] }, 'Updated order');

    logger.info('Test data generated successfully');
  } catch (error) {
    logger.error({ error }, 'Error generating test data');
  } finally {
    await pgClient.end();
  }
}

generateTestData();
