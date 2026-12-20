require('dotenv').config();
const { Kafka } = require('kafkajs');
const { Client } = require('@elastic/elasticsearch');
const pino = require('pino');

const logger = pino(require('pino-pretty')());

const kafka = new Kafka({
  clientId: 'cdc-consumer',
  brokers: [(process.env.KAFKA_BROKER || 'localhost:9092')],
  retry: {
    maxRetryTime: 30000,
    initialRetryTime: 100,
    factor: 0.2,
    multiplier: 2,
    retries: 8,
  },
});

const consumer = kafka.consumer({ groupId: 'cdc-consumer-group' });

const esClient = new Client({
  node: process.env.ES_NODE || 'http://elasticsearch:9200',
  requestTimeout: 30000,
});

async function ensureIndexExists(indexName) {
  try {
    const exists = await esClient.indices.exists({ index: indexName });
    if (!exists) {
      await esClient.indices.create({
        index: indexName,
        body: {
          mappings: {
            properties: {
              type: { type: 'keyword' },
              table: { type: 'keyword' },
              data: { type: 'text' },
              timestamp: { type: 'date' },
              '@timestamp': { type: 'date' },
            },
          },
          settings: {
            number_of_shards: 1,
            number_of_replicas: 0,
          },
        },
      });
      logger.info({ index: indexName }, 'Created index');
    }
  } catch (error) {
    logger.error({ error, indexName }, 'Error ensuring index exists');
    throw error;
  }
}

async function indexToElasticsearch(event) {
  try {
    const indexName = `postgres-cdc-${event.table.toLowerCase()}-${new Date().toISOString().split('T')[0]}`;

    await ensureIndexExists(indexName);

    const document = {
      ...event,
      '@timestamp': new Date().toISOString(),
    };

    const response = await esClient.index({
      index: indexName,
      body: document,
    });

    logger.info(
      { indexName, eventType: event.type, table: event.table, docId: response._id },
      'Indexed document'
    );

    return response;
  } catch (error) {
    logger.error({ error, event }, 'Failed to index document');
    throw error;
  }
}

async function handleMessage(message) {
  try {
    if (!message.value) {
      logger.warn('Received empty message');
      return;
    }

    const event = JSON.parse(message.value.toString());

    logger.debug({ event }, 'Processing event');

    await indexToElasticsearch(event);
  } catch (error) {
    logger.error({ error, message: message.value?.toString() }, 'Error handling message');
    // Don't rethrow - continue processing other messages
  }
}

async function start() {
  try {
    logger.info('Connecting to Kafka...');
    await consumer.connect();
    logger.info('Connected to Kafka');

    logger.info('Subscribing to topic: postgres-cdc');
    await consumer.subscribe({ topic: 'postgres-cdc', fromBeginning: false });

    logger.info('Connecting to Elasticsearch...');
    await esClient.info();
    logger.info('Connected to Elasticsearch');

    logger.info('Starting CDC consumer...');

    await consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        try {
          logger.debug(
            { topic, partition, offset: message.offset },
            'Received message'
          );
          await handleMessage(message);
        } catch (error) {
          logger.error({ error }, 'Error processing message');
        }
      },
      sessionTimeout: 30000,
      heartbeatInterval: 10000,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to start consumer');
    process.exit(1);
  }
}

process.on('SIGINT', async () => {
  logger.info('Shutting down consumer...');
  await consumer.disconnect();
  await esClient.close();
  process.exit(0);
});

start();
