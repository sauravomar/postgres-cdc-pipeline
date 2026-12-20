# 🚀 CDC Pipeline - Quick Start Reference

## 🎯 One-Minute Setup

```bash
cd /Users/sauravo/workspace/postgres-cdc-pipeline

# Check everything is running
docker-compose ps

# View your dashboard
# Open: http://localhost:8080

# Monitor the pipeline
./verify.sh
```

---

## 📊 Verify Script - What You Get

```bash
./verify.sh

Shows:
1. PostgreSQL count (source data)
2. WAL replication slot status (CDC position)
3. Kafka topic details (message broker)
4. ✨ KAFKA EVENTS - Full message details with all columns!
5. Elasticsearch documents (indexed count)
6. Services health (all containers)
7. Pipeline summary (lag, status, links)
```

---

## 📝 Create Test Data - 3 Ways

### Way 1: Dashboard (Easiest)
```
http://localhost:8080
→ Data Management tab
→ Enter name & email
→ Click "Create User"
```

### Way 2: API (Quick)
```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@test.com"}'
```

### Way 3: Stress Test (Multiple)
```bash
for i in {1..5}; do
  curl -X POST http://localhost:3000/api/users \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"User$i\",\"email\":\"user$i@test.com\"}" &
done
```

---

## 🔄 Monitor Real-Time Flow

### Terminal 1: Watch Continuously
```bash
watch -n 2 './verify.sh'

# Or manually every few seconds
while true; do ./verify.sh; sleep 2; done
```

### Terminal 2: Create Data
```bash
# Create a user
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Flow","email":"flow@test.com"}'

# Check verify.sh output in Terminal 1
# Watch these update:
# - PostgreSQL count
# - Kafka events (shows full data!)
# - Elasticsearch documents
# - Lag counters
```

---

## 📋 What Kafka Events Show

```
Recent Kafka Messages shows:

{
  "type": "INSERT",          ← Operation
  "table": "public",         ← Table affected
  "data": "table public.users: INSERT: 
    id[integer]:8
    name[character varying]:'Test'
    email[character varying]:'test@test.com'
    created_at[timestamp]:'2026-12-20 14:40:29'
    updated_at[timestamp]:'2026-12-20 14:40:29'",
  "timestamp": "2026-12-20T14:40:31.037Z"  ← When
}
```

**This proves:**
✓ Change captured from PostgreSQL WAL
✓ All column values present
✓ Message in Kafka queue
✓ Ready for consumer to process
✓ Will be indexed to Elasticsearch

---

## 🎯 Key Indicators

### ✅ Healthy Pipeline

```
✅ PostgreSQL count = Elasticsearch count
✅ Kafka events showing recent timestamps
✅ confirmed_flush_lsn advancing
✅ All services: Up & healthy
✅ Pipeline Status: 🟢 HEALTHY
```

### ⏳ Processing

```
⏳ PostgreSQL > Elasticsearch (lag)
⏳ Consumer catching up
⏳ Kafka events: Increasing
⏳ Pipeline Status: 🟡 PROCESSING

Just wait a few seconds, it will catch up!
```

### 🔴 Issues

```
🔴 Pipeline Status: 🔴 ERROR
   → Check service logs: docker-compose logs [service]
   
🔴 Service DOWN
   → Restart: docker-compose restart [service]
   
🔴 No Kafka events
   → Producer not capturing (check logs)
```

---

## 📊 Real-Time Dashboard

### Open in Browser
```
http://localhost:8080
```

### Shows
- 📈 Real-time metrics (users, orders, events)
- 📋 Event timeline with operation types
- 📊 Charts and analytics
- 🔄 Pipeline visualization
- ✨ All auto-refreshing every 2 seconds

---

## 🔗 Quick Links

```
Dashboard:      http://localhost:8080
API:            http://localhost:3000/api
Elasticsearch:  http://localhost:9200
PostgreSQL:     localhost:5432
Kafka:          localhost:9092
```

---

## 📚 Documentation Files

| File | Read When |
|------|-----------|
| QUICK_START.md | ← You are here! Quick reference |
| VERIFY_SCRIPT_GUIDE.md | Understanding verify.sh output |
| MONITOR_REAL_INSERT.md | Step-by-step monitoring |
| WAL_EXPLAINED.md | Understanding WAL & slots |
| HOW_IT_WORKS.md | High-level overview |
| INTERNALS.md | Architecture deep-dive |
| TECHNICAL_DEEP_DIVE.md | Low-level protocols |
| POSTGRES_INSERT_INTERNALS.md | 13-step INSERT process |
| COMMIT_RECORD_EXPLANATION.md | WAL commit records |

---

## 🎓 Learning Path

### Beginner (5 mins)
1. Run: `./verify.sh`
2. Read: VERIFY_SCRIPT_GUIDE.md
3. Create user via dashboard
4. Watch verify.sh output change

### Intermediate (30 mins)
1. Read: HOW_IT_WORKS.md
2. Read: MONITOR_REAL_INSERT.md
3. Create multiple users
4. Monitor with: `watch -n 2 './verify.sh'`

### Advanced (2 hours)
1. Read: TECHNICAL_DEEP_DIVE.md
2. Read: POSTGRES_INSERT_INTERNALS.md
3. Run stress tests
4. Monitor production metrics

---

## 🚨 Troubleshooting

### "No Kafka events showing"
```bash
# Check producer logs
docker-compose logs cdc-producer | grep -i error

# Check consumer logs
docker-compose logs cdc-consumer | grep -i error

# Restart both
docker-compose restart cdc-producer cdc-consumer
```

### "Lag not decreasing"
```bash
# Check consumer is healthy
docker-compose ps cdc-consumer

# Check ES is responding
curl http://localhost:9200/_health

# Check Kafka
docker-compose exec kafka kafka-consumer-groups \
  --bootstrap-server localhost:9092 \
  --group cdc-consumer-group \
  --describe
```

### "PostgreSQL & ES counts don't match"
```bash
# This is normal! Consumer might be processing.
# Run verify.sh again in 5 seconds
watch -n 5 './verify.sh'

# If lag keeps growing: restart consumer
docker-compose restart cdc-consumer
```

---

## 🎬 Complete Example Workflow

```bash
# 1. Check status
./verify.sh

# Output should show:
# - PostgreSQL: Some users
# - Kafka: Recent events with full data
# - Elasticsearch: Matching documents
# - Status: 🟢 HEALTHY

# 2. Create new user
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Demo","email":"demo@test.com"}'

# 3. Run verify immediately
./verify.sh

# Output should show:
# - PostgreSQL count increased by 1
# - Kafka has new event (see the full details!)
# - Elasticsearch adding new document
# - All column values visible in Kafka message

# 4. Monitor the pipeline
watch -n 2 './verify.sh'

# Watch:
# - confirmed_flush_lsn advancing
# - Kafka events updating
# - Elasticsearch count incrementing
# - Latency metrics changing
```

---

## 🎯 This Proves Your CDC Works

When you see this in verify.sh output:

```
✅ Kafka events with:
   - Operation: INSERT
   - Table: public
   - All columns: id, name, email, created_at, updated_at
   - Full values captured

✅ Elasticsearch:
   - Document indexed
   - Timestamps match Kafka
   - Searchable immediately

✅ Pipeline:
   - Processing lag < 1 second
   - All services healthy
   - Data flowing end-to-end
```

**You have a production-grade CDC pipeline!** 🎉

---

## 📞 Commands Cheat Sheet

```bash
# View pipeline status
./verify.sh

# Watch continuously
watch -n 2 './verify.sh'

# Create test user
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@test.com"}'

# Check services
docker-compose ps

# View logs
docker-compose logs [service_name]

# Restart services
docker-compose restart [service_name]

# View PostgreSQL
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT * FROM users;"

# View Elasticsearch indices
curl http://localhost:9200/_cat/indices

# View Kafka consumer lag
docker-compose exec kafka kafka-consumer-groups \
  --bootstrap-server localhost:9092 \
  --group cdc-consumer-group \
  --describe
```

---

## 🎯 Next Steps

1. **Run verify.sh now** to see your pipeline status
2. **Create a test user** to watch data flow
3. **Monitor for 30 seconds** to see complete flow
4. **Check dashboard** at http://localhost:8080
5. **Read VERIFY_SCRIPT_GUIDE.md** to understand outputs

You're all set! Your CDC pipeline is ready to go! 🚀

