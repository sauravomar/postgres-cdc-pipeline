require('dotenv').config();
const { Client } = require('pg');
const { Kafka } = require('kafkajs');
const pino = require('pino');

const logger = pino(require('pino-pretty')());

const pgClient = new Client({
  host: process.env.PG_HOST || 'localhost',
  port: process.env.PG_PORT || 5432,
  user: process.env.PG_USER || 'postgres',
  password: process.env.PG_PASSWORD || 'postgres',
  database: process.env.PG_DB || 'cdc_db',
  ssl: false,
});

const kafka = new Kafka({
  clientId: 'cdc-producer',
  brokers: [(process.env.KAFKA_BROKER || 'localhost:9092')],
  retry: {
    maxRetryTime: 30000,
    initialRetryTime: 100,
    factor: 0.2,
    multiplier: 2,
    retries: 8,
  },
});

const producer = kafka.producer();

async function setupReplicationSlot() {
  try {
    logger.info('Setting up logical replication slot...');

    // Drop existing slot if it exists
    try {
      await pgClient.query('SELECT pg_drop_replication_slot(\'cdc_slot\')');
      logger.info('Dropped existing replication slot');
    } catch (err) {
      // Slot doesn't exist, that's fine
    }

    // Create new replication slot
    await pgClient.query('SELECT pg_create_logical_replication_slot(\'cdc_slot\', \'test_decoding\')');
    logger.info('Created logical replication slot: cdc_slot');
  } catch (error) {
    logger.error({ error }, 'Failed to setup replication slot');
    throw error;
  }
}

async function getWALChanges() {
  try {
    const result = await pgClient.query(
      'SELECT lsn, xid, data FROM pg_logical_slot_get_changes(\'cdc_slot\', NULL, NULL)'
    );
    return result.rows;
  } catch (error) {
    logger.error({ error }, 'Error getting WAL changes');
    throw error;
  }
}

async function parseWALData(data) {
  try {
    // Parse WAL data - format depends on logical decoder
    // test_decoding produces human-readable output
    const lines = data.split('\n').filter(line => line.trim());
    const events = [];

    for (const line of lines) {
      if (line.includes('INSERT') || line.includes('UPDATE') || line.includes('DELETE')) {
        events.push({
          type: line.includes('INSERT') ? 'INSERT' : line.includes('UPDATE') ? 'UPDATE' : 'DELETE',
          table: line.match(/table\s+(\w+)/)?.[1] || 'unknown',
          data: line,
          timestamp: new Date().toISOString(),
        });
      }
    }

    return events;
  } catch (error) {
    logger.error({ error, data }, 'Error parsing WAL data');
    throw error;
  }
}

async function sendToKafka(events) {
  try {
    if (events.length === 0) return;

    const messages = events.map((event) => ({
      key: `${event.table}-${Date.now()}`,
      value: JSON.stringify(event),
      headers: {
        'correlation-id': `${event.table}-${event.timestamp}`,
      },
    }));

    await producer.send({
      topic: 'postgres-cdc',
      messages,
    });

    logger.info({ count: events.length }, 'Sent events to Kafka');
  } catch (error) {
    logger.error({ error }, 'Failed to send to Kafka');
    throw error;
  }
}

async function start() {
  try {
    logger.info('Connecting to PostgreSQL...');
    await pgClient.connect();
    logger.info('Connected to PostgreSQL');

    await setupReplicationSlot();

    logger.info('Connecting to Kafka...');
    await producer.connect();
    logger.info('Connected to Kafka');

    logger.info('Starting CDC producer...');

    // Poll for changes every 5 seconds
    setInterval(async () => {
      try {
        const changes = await getWALChanges();

        if (changes.length > 0) {
          logger.info({ count: changes.length }, 'Found WAL changes');

          for (const change of changes) {
            const events = await parseWALData(change.data);
            if (events.length > 0) {
              await sendToKafka(events);
            }
          }
        }
      } catch (error) {
        logger.error({ error }, 'Error in polling loop');
      }
    }, 5000);

  } catch (error) {
    logger.error({ error }, 'Failed to start producer');
    process.exit(1);
  }
}

process.on('SIGINT', async () => {
  logger.info('Shutting down producer...');
  await producer.disconnect();
  await pgClient.end();
  process.exit(0);
});

start();
