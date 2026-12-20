# 🔍 Monitor a Real INSERT - Practical Guide

## ⚡ Quick Start (5 minutes)

### Terminal 1: Monitor Producer Logs

```bash
cd /Users/sauravo/workspace/postgres-cdc-pipeline
docker-compose logs -f cdc-producer | grep -i "sent\|found\|insert"
```

Output you'll see:
```
cdc-producer  | Sent 1 events to Kafka topic: postgres-cdc
cdc-producer  | Found INSERT event in WAL
```

### Terminal 2: Monitor Consumer Logs

```bash
cd /Users/sauravo/workspace/postgres-cdc-pipeline
docker-compose logs -f cdc-consumer | grep -i "indexed\|error"
```

Output you'll see:
```
cdc-consumer  | Indexed document to postgres-cdc-users-2026-12-20
```

### Terminal 3: Create a User in Dashboard

Open: http://localhost:8080

```
1. Click "Data Management" tab
2. Enter Name: "TestUser123"
3. Enter Email: "test@example.com"
4. Click "🚀 Create User"
5. Watch Terminal 1 & 2 for logs
```

---

## 📊 Step-by-Step Detailed Monitoring

### STEP 1: Create Test Data via API

**Simple method (single terminal):**

```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Alice Smith","email":"alice@test.com"}'
```

Expected response:
```json
{
  "success": true,
  "data": {
    "id": 5,
    "name": "Alice Smith",
    "email": "alice@test.com",
    "created_at": "2026-12-20T14:17:43.882884",
    "updated_at": "2026-12-20T14:17:43.882884"
  }
}
```

---

### STEP 2: Verify in PostgreSQL

```bash
docker-compose exec postgres psql -U postgres -d cdc_db \
  -c "SELECT * FROM users WHERE name='Alice Smith';"
```

Expected output:
```
 id |     name      |      email      |         created_at         |         updated_at         
----+---------------+-----------------+----------------------------+----------------------------
  5 | Alice Smith   | alice@test.com  | 2026-12-20 14:17:43.882884 | 2026-12-20 14:17:43.882884
(1 row)
```

✅ **Row now in PostgreSQL**

---

### STEP 3: Check WAL Entry

```bash
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT lsn, xid, data FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);"
```

Expected output:
```
        lsn         | xid  |                          data                          
--------------------+------+--------------------------------------------------------
 0/01234567         |12345 | BEGIN 12345
 0/01234590         |12345 | table public.users: INSERT: id[integer]:5 name[text]:'Alice Smith' email[text]:'alice@test.com' created_at[timestamp]:2026-12-20 14:17:43.882884 updated_at[timestamp]:2026-12-20 14:17:43.882884
 0/01234610         |12345 | COMMIT 12345
(3 rows)
```

✅ **WAL captured the INSERT**

---

### STEP 4: Check Kafka Message

**Open Terminal and watch Kafka:**

```bash
docker-compose exec kafka kafka-console-consumer \
  --bootstrap-server localhost:9092 \
  --topic postgres-cdc \
  --from-beginning \
  --max-messages 1
```

Expected output:
```
{"type":"INSERT","table":"public","data":"table public.users: INSERT: id[integer]:5 name[text]:'Alice Smith' ...","timestamp":"2026-12-20T14:17:43.959Z"}
```

✅ **Message in Kafka**

---

### STEP 5: Check Elasticsearch

**List indices:**

```bash
curl http://localhost:9200/_cat/indices?v
```

Expected output:
```
health status index                               uuid                   pri rep docs.count docs.deleted
yellow open   postgres-cdc-public-2026-12-20     abc123def456           1   0        3            0
```

**Count documents:**

```bash
curl http://localhost:9200/postgres-cdc-public-2026-12-20/_count
```

Expected output:
```json
{
  "count": 3,
  "_shards": {
    "total": 1,
    "successful": 1,
    "skipped": 0,
    "failed": 0
  }
}
```

**Search for your document:**

```bash
curl "http://localhost:9200/postgres-cdc-public-2026-12-20/_search?pretty" \
  -H "Content-Type: application/json" \
  -d '{
    "query": {
      "match": {
        "data": "Alice Smith"
      }
    }
  }'
```

Expected output:
```json
{
  "hits": {
    "hits": [
      {
        "_source": {
          "type": "INSERT",
          "table": "public",
          "data": "table public.users: INSERT: id[integer]:5 name[text]:'Alice Smith' email[text]:'alice@test.com' created_at[timestamp]:2026-12-20 14:17:43.882884 updated_at[timestamp]:2026-12-20 14:17:43.882884",
          "timestamp": "2026-12-20T14:17:43.959Z",
          "@timestamp": "2026-12-20T14:17:44.085Z"
        }
      }
    ]
  }
}
```

✅ **Document indexed in Elasticsearch**

---

## 🎬 Complete Real-Time Monitoring Setup (3 Terminals)

### Terminal 1: PostgreSQL Monitoring

```bash
# Keep this running in background
cd /Users/sauravo/workspace/postgres-cdc-pipeline

# Watch for new rows
watch -n 1 'docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT COUNT(*) as total_users FROM users;"'
```

### Terminal 2: Producer Logs

```bash
# Keep this running in background
cd /Users/sauravo/workspace/postgres-cdc-pipeline
docker-compose logs -f cdc-producer
```

### Terminal 3: Consumer Logs

```bash
# Keep this running in background
cd /Users/sauravo/workspace/postgres-cdc-pipeline
docker-compose logs -f cdc-consumer
```

### Then in another Terminal: Create Data

```bash
# Create a user
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Bob Johnson","email":"bob@test.com"}'

# Wait 1 second
sleep 1

# Watch all 3 terminals for activity:
# Terminal 1: User count increases
# Terminal 2: Producer logs "Sent events to Kafka"
# Terminal 3: Consumer logs "Indexed document"
```

---

## 📋 Complete Workflow Example

### Create multiple users to see pattern:

**Script (save as `test-insert.sh`):**

```bash
#!/bin/bash

API_URL="http://localhost:3000/api/users"

USERS=(
  "Alice,alice@test.com"
  "Bob,bob@test.com"
  "Charlie,charlie@test.com"
  "Diana,diana@test.com"
  "Eve,eve@test.com"
)

for user in "${USERS[@]}"; do
  IFS=',' read -r name email <<< "$user"
  
  echo "Creating user: $name ($email)"
  
  curl -X POST $API_URL \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"$name\",\"email\":\"$email\"}" \
    -s | jq .
  
  echo "---"
  sleep 1
done

echo "All users created!"
```

**Run it:**

```bash
chmod +x test-insert.sh
./test-insert.sh
```

---

## 🔍 Verification Checklist

After each INSERT, verify these 5 steps:

### Step 1: PostgreSQL ✓

```bash
docker-compose exec postgres psql -U postgres -d cdc_db \
  -c "SELECT COUNT(*) FROM users;"
```

Should show: Incrementing number

### Step 2: WAL Entry ✓

```bash
docker-compose exec postgres psql -U postgres -d cdc_db \
  -c "SELECT COUNT(*) FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);"
```

Should show: Changes available

### Step 3: Kafka ✓

```bash
docker-compose exec kafka kafka-consumer-groups \
  --bootstrap-server localhost:9092 \
  --group cdc-consumer-group \
  --describe
```

Should show: LAG increasing/decreasing

### Step 4: Consumer Processing ✓

```bash
docker-compose logs cdc-consumer | tail -5 | grep -i indexed
```

Should show: Recent indexing activity

### Step 5: Elasticsearch ✓

```bash
curl "http://localhost:9200/postgres-cdc-*/_count" -s | jq .count
```

Should show: Document count increasing

---

## 🐛 Troubleshooting

### Error: "no configuration file provided: not found"

**Solution:** Use proper docker-compose exec syntax:

```bash
# ✅ CORRECT
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT * FROM users;"

# ❌ WRONG (quotes may be mismatched)
docker-compose exec postgres psql -U postgres -d cdc_db -c 'SELECT * FROM users;'
```

### Error: "psql: command not found"

**Solution:** Make sure you're using `docker-compose exec`, not just `psql`:

```bash
# ✅ CORRECT (uses docker)
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT * FROM users;"

# ❌ WRONG (tries to run on host)
psql -U postgres -d cdc_db -c "SELECT * FROM users;"
```

### Error: "could not connect to database"

**Solution:** PostgreSQL might not be ready. Check status:

```bash
docker-compose ps

# Should show postgres-cdc as "Up (healthy)"
# If not, restart it:
docker-compose restart postgres
```

### Producer not capturing changes

**Solution:** Check producer logs:

```bash
docker-compose logs cdc-producer | grep -i error
```

If you see errors, restart producer:

```bash
docker-compose restart cdc-producer
```

### Consumer not indexing

**Solution:** Check consumer logs:

```bash
docker-compose logs cdc-consumer | grep -i error
```

Restart if needed:

```bash
docker-compose restart cdc-consumer
```

---

## 📊 Monitoring Dashboard Script

**Create `monitor.sh` for complete visibility:**

```bash
#!/bin/bash

echo "=== CDC Pipeline Real-Time Monitor ==="
echo ""
echo "PostgreSQL Users:"
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT COUNT(*) as count FROM users;"

echo ""
echo "WAL Changes Available:"
docker-compose exec postgres psql -U postgres -d cdc_db -c "SELECT COUNT(*) as count FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);"

echo ""
echo "Elasticsearch Documents:"
curl -s "http://localhost:9200/postgres-cdc-*/_count" | jq '.count'

echo ""
echo "Recent Producer Activity:"
docker-compose logs cdc-producer | tail -3

echo ""
echo "Recent Consumer Activity:"
docker-compose logs cdc-consumer | tail -3

echo ""
echo "=== End Monitor ==="
```

**Run it:**

```bash
chmod +x monitor.sh
./monitor.sh

# Or run continuously
while true; do
  ./monitor.sh
  sleep 2
  clear
done
```

---

## ✅ Expected Output Timeline

```
Time (sec)  Component           Event
─────────────────────────────────────────
0           You run:            curl POST /api/users
            Dashboard:          Shows "Create User"

5ms         API Server:         Receives request
            PostgreSQL:         INSERT executed

30ms        PostgreSQL:         Row stored
            Replication slot:   Data available

100ms       API Response:       Returns to dashboard
            Dashboard:          Shows success toast

5000ms      Producer:           Polls WAL (5-second cycle)
            Producer:           Finds INSERT record

5050ms      Producer:           Sends to Kafka
            Kafka:              Message stored

5100ms      Consumer:           Receives message
            Consumer:           Begins indexing

5200ms      Elasticsearch:      Document indexed
            Consumer:           Commits offset

10000ms     Dashboard:          Auto-refresh shows event
            User sees:          New row in timeline ✓
            User sees:          Event in Event Log ✓

≈10 seconds: TOTAL END-TO-END TIME
```

---

## 🎯 Final Checklist

Before running your test:

- [ ] All services running: `docker-compose ps`
- [ ] PostgreSQL healthy: `docker-compose logs postgres | grep "ready"`
- [ ] API accessible: `curl http://localhost:3000/api/users`
- [ ] Dashboard accessible: http://localhost:8080
- [ ] Kafka running: `docker-compose logs kafka | grep "started"`
- [ ] Consumer running: `docker-compose logs cdc-consumer | head -5`

Then execute:

- [ ] Create user via API or Dashboard
- [ ] Watch logs in 3 terminals
- [ ] Verify data flow through each step
- [ ] Check Elasticsearch document count

✅ **Success!** You've monitored a real INSERT through the entire CDC pipeline! 🚀

