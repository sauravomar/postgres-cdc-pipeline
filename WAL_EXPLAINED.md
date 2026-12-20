# 📝 WAL (Write-Ahead Log) - Complete Explanation

## 🔍 What You Just Saw

```
✅ Verification Script Output:

1️⃣ PostgreSQL:
   Total users: 9
   Recent user: id=9, name=WALTest

2️⃣ WAL Replication Slot:
   confirmed_flush_lsn: 0/1749768
   
3️⃣ Elasticsearch:
   Total documents: 8 (will increase when consumer processes)
   Latest: INSERT into public
```

---

## 🤔 Why WAL Shows 0 Rows in Query

### Understanding Replication Slots

```
Replication Slot = Bookmark in WAL

What it tracks:
├─ confirmed_flush_lsn: 0/1749768
│  └─ "Consumer has read up to position 0x1749768"
│  └─ "All WAL before this has been consumed"
│  └─ "No need to keep those WAL entries"
│
└─ What gets returned from pg_logical_slot_get_changes():
   └─ ONLY new changes AFTER confirmed_flush_lsn
   └─ So if consumer already processed them...
   └─ Query returns: (0 rows) ✓ NORMAL!

Timeline:
─────────────────────────────────────

1. User created (id=9)
   ├─ WAL entry created: LSN 0/1748FA0
   └─ Consumer hasn't read yet

2. Query: SELECT FROM pg_logical_slot_get_changes()
   ├─ Returns: WAL entry for id=9 ✓
   └─ confirmed_flush_lsn still at 0/1748E88

3. Consumer processes the message
   ├─ Sends to Kafka ✓
   ├─ Consumer commits offset ✓
   └─ Moves confirmed_flush_lsn → 0/1749768

4. Query: SELECT FROM pg_logical_slot_get_changes()
   ├─ Returns: (0 rows) ✓
   ├─ Why? Consumer already read & committed
   ├─ Slot only returns NEW changes after 0/1749768
   └─ No new changes yet, so empty result
```

---

## 📊 Real Flow Visualization

```
Timeline of a Single INSERT:

Time  Component          WAL State             Slot State
────────────────────────────────────────────────────────
0ms   User created       [INSERT record]       confirmed: 0/1748E88
      in PostgreSQL      ↓
                         (in WAL file)

5ms   Producer polls     [INSERT record]       Still: 0/1748E88
      Finds it           ✓ Available

10ms  Producer sends     [INSERT record]       Still: 0/1748E88
      to Kafka           ✓ Available

15ms  Consumer gets      [INSERT record]       Still: 0/1748E88
      message from       ✓ Available
      Kafka

20ms  Consumer indexes   [INSERT record]       Still: 0/1748E88
      to ES              ✓ Available

25ms  Consumer commits   [INSERT record]       confirmed: 0/1749768
      offset             → SLOT ADVANCES!
                         (Entry now "consumed")

30ms  Query WAL entries  (0 rows) ✓             confirmed: 0/1749768
      Returns nothing    Entry is gone!         No new entries
                         (marked as consumed)   to return
```

---

## 🔄 How to Catch WAL Entries "In Flight"

### Method 1: Create User + Immediately Query

```bash
# Terminal 1: Create user
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"CatchMe","email":"catchme@test.com"}'

# Terminal 2 (IMMEDIATELY): Check WAL
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT lsn, xid, substring(data, 1, 150) FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);"

# If you're fast enough: You see the entry!
# If too slow: Consumer already committed (0 rows)
```

### Method 2: Pause the Consumer (Advanced)

```bash
# Stop the consumer temporarily
docker-compose stop cdc-consumer

# Create a user
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Paused","email":"paused@test.com"}'

# Now query WAL - entry will be there!
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT lsn, xid, data FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);"

# Resume consumer
docker-compose start cdc-consumer
```

---

## 📌 Replication Slot Explained

### What is confirmed_flush_lsn?

```
LSN = Log Sequence Number

Format: 0/1749768
       │  └─ Offset within segment
       └─ Segment ID

Meaning:
├─ "Consumer has successfully processed WAL"
├─ "Up to this LSN point"
├─ "All earlier WAL is safe to discard"
└─ "Only new WAL from this point will be returned"

Changes over time:
─────────────────────────────────────

Action                    confirmed_flush_lsn
────────────────────────────────────────────
Initial                   0/0
After 10 INSERTs         0/01000000
After consumer commits   0/01000000  (advanced)
More INSERTs             0/01000000  (not yet)
Consumer processes       0/01000000  (processing)
Consumer commits         0/01500000  (advanced again!)
```

---

## 🛡️ Why Replication Slots Matter

### Atomicity & Ordering

```
Scenario: Multiple users created rapidly

User 1: id=1, INSERT
User 2: id=2, INSERT
User 3: id=3, INSERT

WAL contains (in order):
├─ LSN 0/1000: User 1 INSERT
├─ LSN 0/2000: User 2 INSERT
└─ LSN 0/3000: User 3 INSERT

Replication slot tracks consumer progress:
├─ Consumer reads: User 1 ✓ confirmed: 0/1000
├─ Consumer reads: User 2 ✓ confirmed: 0/2000
└─ Consumer reads: User 3 ✓ confirmed: 0/3000

Guarantees:
├─ Users processed IN ORDER ✓
├─ No duplicate processing ✓ (slot prevents re-reading)
├─ No messages lost ✓ (slot keeps WAL until processed)
└─ Atomic visibility ✓
```

### Crash Recovery

```
Scenario: Consumer crashes after processing User 2

Before crash:
├─ User 1: Processed ✓ confirmed: 0/1000
├─ User 2: Processed ✓ confirmed: 0/2000
├─ User 3: Processing...
└─ User 4: Not yet read

Consumer crashes during User 3

On restart:
1. Query slot status
   └─ confirmed_flush_lsn = 0/2000

2. Resume from: 0/2000 (next LSN after confirmed)
   └─ Skips User 1 & 2 (already processed)

3. Processes User 3 from scratch
   └─ No duplication!
   └─ No data loss!

Result:
├─ User 1: ✓ (successfully indexed)
├─ User 2: ✓ (successfully indexed)
├─ User 3: ✓ (reprocessed after crash)
└─ Pipeline remains CONSISTENT
```

---

## ✅ Verification Outputs Explained

### Output 1: PostgreSQL

```
 total_users 
-------------
           9
(1 row)

Meaning:
├─ 9 users currently in users table
├─ All created via API or Dashboard
└─ Each triggered an INSERT into WAL
```

### Output 2: WAL Replication Slot

```
 slot_name | slot_type | confirmed_flush_lsn 
-----------+-----------+---------------------
 cdc_slot  | logical   | 0/1749768

Meaning:
├─ slot_name: Our CDC slot name
├─ slot_type: logical (for change streaming)
├─ confirmed_flush_lsn: Last processed position
│  ├─ Consumer has read up to: 0/1749768
│  └─ Query will only return changes AFTER this
└─ Query won't show consumed entries
```

### Output 3: Elasticsearch

```
Total documents indexed: 8

Latest 3 documents:
├─ type: INSERT, table: public, timestamp: 2026-12-20T14:40:31.037Z
├─ type: INSERT, table: public, timestamp: 2026-12-20T14:26:15.764Z
└─ type: DELETE, table: public, timestamp: 2026-12-20T14:17:43.992Z

Meaning:
├─ 8 documents successfully indexed
├─ Each represents a WAL change that was consumed
├─ Document age: Shows processing latency
└─ Count may differ from PostgreSQL if consumer is still processing
```

---

## 🎯 Complete Picture

```
PostgreSQL Database (Real Source)
├─ Users: 9
└─ Transactions: All WAL-logged

        ↓ (WAL changes)

Write-Ahead Log (Binary records on disk)
├─ LSN 0/1748E50: INSERT id=1
├─ LSN 0/1748F00: INSERT id=2
├─ LSN 0/1748FA0: INSERT id=9 ← Recent
└─ ...many more...

        ↓ (Producer reads)

Replication Slot (Tracks position)
├─ confirmed_flush_lsn: 0/1749768
│  └─ "Successfully processed up to here"
└─ Query only shows: Changes AFTER this

        ↓ (If new changes exist)

Consumer Processing
├─ Reads from Kafka
├─ Indexes to Elasticsearch
└─ Commits offset back to slot

        ↓ (Slot advances)

Elasticsearch
├─ Documents: 8
├─ Indexed: All consumed changes
└─ Searchable: Immediately
```

---

## 🔧 Useful WAL Queries

### Check slot status
```bash
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT slot_name, confirmed_flush_lsn, restart_lsn FROM pg_replication_slots;"
```

### See all WAL changes (even if already consumed)
```bash
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT lsn, xid, length(data) FROM pg_logical_slot_peek_changes('cdc_slot', NULL, NULL);"
```

### Get changes (consumes them, advances slot)
```bash
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT lsn, xid, data FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);"
```

### Find most recent WAL position
```bash
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT pg_current_wal_lsn();"
```

---

## 🎓 Key Takeaways

```
1. WAL = Write-Ahead Log
   └─ All database changes recorded here first

2. Replication Slot = Bookmark
   └─ Tracks "which changes have been consumed"

3. confirmed_flush_lsn = Position
   └─ Last successfully processed change

4. pg_logical_slot_get_changes()
   ├─ Returns: Changes AFTER confirmed_flush_lsn
   ├─ Used by: Consumer to get new messages
   └─ Shows (0 rows): Normal when consumer caught up

5. Guarantees:
   ├─ Order preserved ✓
   ├─ No duplication ✓
   ├─ No data loss ✓
   └─ Atomic recovery ✓

6. Using verify.sh:
   └─ Run: ./verify.sh
   └─ Shows: Complete pipeline status
   └─ Run repeatedly: To monitor changes
```

---

## 🚀 Next: Use verify.sh Regularly

```bash
# Run verification script
./verify.sh

# Or monitor continuously (every 2 seconds)
watch -n 2 './verify.sh'

# Create users and watch stats change
while true; do
  curl -X POST http://localhost:3000/api/users \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"User$(date +%s%N)\",\"email\":\"user@test.com\"}" \
    -s > /dev/null
  
  ./verify.sh
  sleep 3
done
```

This is how you monitor your production CDC pipeline! 📊

