require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Client } = require('pg');
const { Kafka } = require('kafkajs');
const { Client: ESClient } = require('@elastic/elasticsearch');
const pino = require('pino');

const app = express();
const logger = pino(require('pino-pretty')());

// Middleware
app.use(cors());
app.use(express.json());

// Database clients
const pgClient = new Client({
  host: process.env.PG_HOST || 'localhost',
  port: process.env.PG_PORT || 5432,
  user: process.env.PG_USER || 'postgres',
  password: process.env.PG_PASSWORD || 'postgres',
  database: process.env.PG_DB || 'cdc_db',
});

const kafka = new Kafka({
  clientId: 'cdc-api',
  brokers: [(process.env.KAFKA_BROKER || 'localhost:9092')],
});

const esClient = new ESClient({
  node: process.env.ES_NODE || 'http://localhost:9200',
});

// Event tracking store
const eventLog = [];
const MAX_EVENTS = 1000;

// Initialize
(async () => {
  try {
    await pgClient.connect();
    logger.info('Connected to PostgreSQL');
  } catch (error) {
    logger.error({ error }, 'Failed to connect to PostgreSQL');
    process.exit(1);
  }
})();

// ============ USERS ENDPOINTS ============

app.get('/api/users', async (req, res) => {
  try {
    const result = await pgClient.query('SELECT * FROM users ORDER BY id DESC');
    res.json(result.rows);
  } catch (error) {
    logger.error({ error }, 'Error fetching users');
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users', async (req, res) => {
  const { name, email } = req.body;
  try {
    const result = await pgClient.query(
      'INSERT INTO users (name, email) VALUES ($1, $2) RETURNING *',
      [name, email]
    );
    const user = result.rows[0];

    addEvent({
      operation: 'INSERT',
      table: 'users',
      data: user,
      status: 'pending'
    });

    res.json({ success: true, data: user });
  } catch (error) {
    logger.error({ error }, 'Error creating user');
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/users/:id', async (req, res) => {
  const { id } = req.params;
  const { name, email } = req.body;
  try {
    const result = await pgClient.query(
      'UPDATE users SET name = $1, email = $2, updated_at = NOW() WHERE id = $3 RETURNING *',
      [name, email, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = result.rows[0];
    addEvent({
      operation: 'UPDATE',
      table: 'users',
      data: user,
      status: 'pending'
    });

    res.json({ success: true, data: user });
  } catch (error) {
    logger.error({ error }, 'Error updating user');
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/users/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pgClient.query(
      'DELETE FROM users WHERE id = $1 RETURNING *',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = result.rows[0];
    addEvent({
      operation: 'DELETE',
      table: 'users',
      data: user,
      status: 'pending'
    });

    res.json({ success: true, message: 'User deleted' });
  } catch (error) {
    logger.error({ error }, 'Error deleting user');
    res.status(500).json({ error: error.message });
  }
});

// ============ ORDERS ENDPOINTS ============

app.get('/api/orders', async (req, res) => {
  try {
    const result = await pgClient.query(`
      SELECT o.*, u.name as user_name
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      ORDER BY o.id DESC
    `);
    res.json(result.rows);
  } catch (error) {
    logger.error({ error }, 'Error fetching orders');
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/orders', async (req, res) => {
  const { user_id, amount, status } = req.body;
  try {
    const result = await pgClient.query(
      'INSERT INTO orders (user_id, amount, status) VALUES ($1, $2, $3) RETURNING *',
      [user_id, amount, status]
    );
    const order = result.rows[0];

    addEvent({
      operation: 'INSERT',
      table: 'orders',
      data: order,
      status: 'pending'
    });

    res.json({ success: true, data: order });
  } catch (error) {
    logger.error({ error }, 'Error creating order');
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/orders/:id', async (req, res) => {
  const { id } = req.params;
  const { amount, status } = req.body;
  try {
    const result = await pgClient.query(
      'UPDATE orders SET amount = $1, status = $2, updated_at = NOW() WHERE id = $3 RETURNING *',
      [amount, status, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = result.rows[0];
    addEvent({
      operation: 'UPDATE',
      table: 'orders',
      data: order,
      status: 'pending'
    });

    res.json({ success: true, data: order });
  } catch (error) {
    logger.error({ error }, 'Error updating order');
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/orders/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pgClient.query(
      'DELETE FROM orders WHERE id = $1 RETURNING *',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = result.rows[0];
    addEvent({
      operation: 'DELETE',
      table: 'orders',
      data: order,
      status: 'pending'
    });

    res.json({ success: true, message: 'Order deleted' });
  } catch (error) {
    logger.error({ error }, 'Error deleting order');
    res.status(500).json({ error: error.message });
  }
});

// ============ EVENT TRACKING ENDPOINTS ============

app.get('/api/events', (req, res) => {
  res.json(eventLog);
});

app.get('/api/events/:id', (req, res) => {
  const event = eventLog.find(e => e.id === req.params.id);
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }
  res.json(event);
});

app.post('/api/events/:id/track', async (req, res) => {
  const { stage } = req.body;
  const eventId = req.params.id;

  const event = eventLog.find(e => e.id === eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }

  try {
    // Check Kafka
    if (stage === 'kafka') {
      const admin = kafka.admin();
      await admin.connect();
      const topics = await admin.listTopics();
      event.kafka = {
        status: 'completed',
        topicsCount: topics.length,
        timestamp: new Date().toISOString()
      };
      await admin.disconnect();
    }

    // Check Elasticsearch
    if (stage === 'elasticsearch') {
      const indexName = `postgres-cdc-${event.table.toLowerCase()}-${new Date().toISOString().split('T')[0]}`;
      try {
        const search = await esClient.search({
          index: indexName,
          body: { query: { match_all: {} } }
        });
        event.elasticsearch = {
          status: 'completed',
          indexName: indexName,
          documentCount: search.hits.total.value,
          timestamp: new Date().toISOString()
        };
      } catch (err) {
        event.elasticsearch = {
          status: 'pending',
          message: 'Index not yet created',
          timestamp: new Date().toISOString()
        };
      }
    }

    res.json(event);
  } catch (error) {
    logger.error({ error }, 'Error tracking event');
    res.status(500).json({ error: error.message });
  }
});

// ============ MONITORING ENDPOINTS ============

app.get('/api/status', async (req, res) => {
  const status = {
    postgresql: 'disconnected',
    kafka: 'disconnected',
    elasticsearch: 'disconnected',
    timestamp: new Date().toISOString()
  };

  try {
    await pgClient.query('SELECT 1');
    status.postgresql = 'connected';
  } catch (error) {
    status.postgresql = `error: ${error.message}`;
  }

  try {
    const admin = kafka.admin();
    await admin.connect();
    await admin.disconnect();
    status.kafka = 'connected';
  } catch (error) {
    status.kafka = `error: ${error.message}`;
  }

  try {
    await esClient.info();
    status.elasticsearch = 'connected';
  } catch (error) {
    status.elasticsearch = `error: ${error.message}`;
  }

  res.json(status);
});

app.get('/api/stats', async (req, res) => {
  try {
    const userCount = await pgClient.query('SELECT COUNT(*) FROM users');
    const orderCount = await pgClient.query('SELECT COUNT(*) FROM orders');
    const indexInfo = await esClient.cat.indices({ format: 'json' });

    res.json({
      users: parseInt(userCount.rows[0].count),
      orders: parseInt(orderCount.rows[0].count),
      cdcIndices: indexInfo.length,
      cdcDocuments: indexInfo.reduce((sum, idx) => sum + parseInt(idx['docs.count']), 0),
      events: eventLog.length
    });
  } catch (error) {
    logger.error({ error }, 'Error getting stats');
    res.status(500).json({ error: error.message });
  }
});

// ============ HELPERS ============

function addEvent(data) {
  const event = {
    id: Date.now().toString(),
    ...data,
    createdAt: new Date().toISOString(),
    stages: {
      database: { status: 'completed', timestamp: new Date().toISOString() }
    }
  };

  eventLog.unshift(event);
  if (eventLog.length > MAX_EVENTS) {
    eventLog.pop();
  }

  logger.info({ eventId: event.id, ...data }, 'Event created');
}

// ============ START SERVER ============

const PORT = process.env.API_PORT || 3000;
app.listen(PORT, () => {
  logger.info(`API server running on port ${PORT}`);
});
