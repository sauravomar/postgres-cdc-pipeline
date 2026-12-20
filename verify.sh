#!/bin/bash

# CDC Pipeline Verification Script with Kafka Event Details
cd /Users/sauravo/workspace/postgres-cdc-pipeline

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║   CDC PIPELINE - COMPLETE REAL-TIME VERIFICATION              ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

# STEP 1: PostgreSQL
echo "1️⃣  POSTGRESQL (Source Database)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT COUNT(*) as total_users FROM users;"
echo ""
echo "Recent user:"
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT id, name, email FROM users ORDER BY id DESC LIMIT 1;"
echo ""

# STEP 2: WAL (Write-Ahead Log)
echo "2️⃣  WRITE-AHEAD LOG (Replication Slot Status)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT slot_name, slot_type, confirmed_flush_lsn, restart_lsn FROM pg_replication_slots;"
echo ""
echo "📌 confirmed_flush_lsn = Last position consumed by CDC consumer"
echo ""

# STEP 3: Kafka Topic Details
echo "3️⃣  KAFKA (Message Broker & Events)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Topic: postgres-cdc"
docker-compose exec kafka kafka-topics \
  --bootstrap-server localhost:9092 \
  --describe --topic postgres-cdc 2>/dev/null | grep -A 5 "Topic:"
echo ""

# Consumer Group Lag
echo "Consumer Group Status:"
docker-compose exec kafka kafka-consumer-groups \
  --bootstrap-server localhost:9092 \
  --group cdc-consumer-group \
  --describe 2>/dev/null | tail -1
echo ""

# STEP 4: Kafka Messages (Last 3 events)
echo "Recent Kafka Messages (Last 3 events):"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Capture latest messages
TEMP_FILE="/tmp/kafka_messages_$$.json"
docker-compose exec kafka kafka-console-consumer \
  --bootstrap-server localhost:9092 \
  --topic postgres-cdc \
  --from-beginning \
  --max-messages 3 \
  --property print.timestamp=true \
  2>/dev/null | tail -3 > "$TEMP_FILE"

if [ -s "$TEMP_FILE" ]; then
  echo ""
  while IFS= read -r line; do
    # Parse JSON from each line
    if [[ $line == *"{"* ]]; then
      echo ""
      echo "Event:" 
      echo "$line" | jq '.' 2>/dev/null || echo "$line"
      echo "---"
    fi
  done < "$TEMP_FILE"
else
  echo "No messages found in Kafka"
fi
rm -f "$TEMP_FILE"
echo ""

# STEP 5: Elasticsearch
echo "4️⃣  ELASTICSEARCH (Indexed Documents)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
ES_COUNT=$(curl -s "http://localhost:9200/postgres-cdc-*/_count" 2>/dev/null | jq '.count')
echo "Total documents indexed: $ES_COUNT"
echo ""
echo "Index details:"
curl -s "http://localhost:9200/_cat/indices?v" 2>/dev/null | grep postgres-cdc
echo ""

echo "Latest 3 indexed documents:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
curl -s "http://localhost:9200/postgres-cdc-*/_search?sort=@timestamp:desc&size=3" 2>/dev/null | \
  jq '.hits.hits[] | {
    operation: ._source.type,
    table: ._source.table,
    data_summary: (._source.data[0:100] + "..."),
    timestamp: ._source.timestamp,
    es_timestamp: ._source["@timestamp"]
  }' || echo "No documents found"
echo ""

# STEP 6: Services Status
echo "5️⃣  DOCKER SERVICES STATUS"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
docker-compose ps --format "table {{.Service}}\t{{.Status}}" 2>/dev/null
echo ""

# STEP 7: Pipeline Summary
echo "6️⃣  PIPELINE SUMMARY & HEALTH"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

PG_COUNT=$(docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT COUNT(*) FROM users;" 2>/dev/null | grep -oE '[0-9]+' | head -1)

if [ "$PG_COUNT" == "$ES_COUNT" ]; then
  echo "✅ PostgreSQL ($PG_COUNT users) = Elasticsearch ($ES_COUNT docs)"
  echo "✅ CDC Pipeline is FULLY SYNCHRONIZED!"
  SYNC_STATUS="🟢 HEALTHY"
elif [ -z "$ES_COUNT" ]; then
  echo "⚠️  Elasticsearch not responding"
  SYNC_STATUS="🔴 ERROR"
else
  LAG=$((PG_COUNT - ES_COUNT))
  echo "⏳ Processing lag: $LAG documents behind"
  echo "   PostgreSQL: $PG_COUNT users | Elasticsearch: $ES_COUNT docs"
  SYNC_STATUS="🟡 PROCESSING"
fi

echo ""
echo "Pipeline Status: $SYNC_STATUS"
echo ""

# STEP 8: Quick Links
echo "7️⃣  QUICK LINKS & COMMANDS"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📊 Dashboard:      http://localhost:8080"
echo "🔌 API:            http://localhost:3000/api"
echo "🔍 Elasticsearch:  http://localhost:9200"
echo ""
echo "📝 Create user test:"
echo "   curl -X POST http://localhost:3000/api/users \\"
echo "     -H 'Content-Type: application/json' \\"
echo "     -d '{\"name\":\"Test\",\"email\":\"test@example.com\"}'"
echo ""
echo "🔄 Rerun verification:"
echo "   ./verify.sh"
echo ""
echo "👁️  Watch continuously (every 2 seconds):"
echo "   watch -n 2 './verify.sh'"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Generated: $(date '+%Y-%m-%d %H:%M:%S')"
echo ""
