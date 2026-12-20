const { Client: ESClient } = require('@elastic/elasticsearch');
const { Client: PGClient } = require('pg');
const pino = require('pino');

const logger = pino(require('pino-pretty')());

const esClient = new ESClient({
  node: process.env.ES_NODE || 'http://elasticsearch:9200',
});

const pgClient = new PGClient({
  host: process.env.PG_HOST || 'postgres',
  port: process.env.PG_PORT || 5432,
  user: process.env.PG_USER || 'postgres',
  password: process.env.PG_PASSWORD || 'postgres',
  database: process.env.PG_DB || 'cdc_db',
});

async function monitorPipeline() {
  try {
    await esClient.info().then(() => logger.info('✓ Elasticsearch is healthy'));
    await pgClient.connect().then(() => logger.info('✓ PostgreSQL is connected'));

    // Count documents in Elasticsearch
    const esSearch = await esClient.search({
      index: 'postgres-cdc-*',
      body: { query: { match_all: {} } },
    });
    logger.info(
      { count: esSearch.hits.total.value },
      `✓ Found ${esSearch.hits.total.value} documents in Elasticsearch`
    );

    // Count rows in PostgreSQL
    const usersRes = await pgClient.query('SELECT COUNT(*) FROM users');
    const ordersRes = await pgClient.query('SELECT COUNT(*) FROM orders');
    logger.info(
      { users: parseInt(usersRes.rows[0].count), orders: parseInt(ordersRes.rows[0].count) },
      'PostgreSQL row counts'
    );

    // Check replication slot status
    const slotRes = await pgClient.query(
      'SELECT slot_name, slot_type, confirmed_flush_lsn FROM pg_replication_slots'
    );
    if (slotRes.rows.length > 0) {
      logger.info({ slots: slotRes.rows }, 'Replication slots');
    }

    logger.info('Pipeline monitoring complete');
  } catch (error) {
    logger.error({ error }, 'Monitoring error');
  } finally {
    await pgClient.end();
  }
}

monitorPipeline();
