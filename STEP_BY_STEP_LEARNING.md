# 🎓 Step-by-Step Technical Learning Guide

## 📚 Documentation Roadmap

You now have **4 comprehensive technical documents**. Here's how to learn them **step by step**:

```
START HERE ↓
│
├─ Step 1: HOW_IT_WORKS.md (Read First)
│  │ Duration: 15 minutes
│  │ Contains: 30-second summary, FAQ, key concepts
│  │ Output: Basic understanding of the pipeline
│  │
│  └─→ Questions to answer:
│      ├─ What are the 6 main components?
│      ├─ How long does data take to reach Elasticsearch?
│      ├─ Why can I see data in Dashboard but not ES immediately?
│      └─ What is WAL?
│
├─ Step 2: EVENT_CREATION_FLOW.md (Read Second)
│  │ Duration: 30 minutes
│  │ Contains: Complete journey of one event from creation to indexing
│  │ Output: Understand exact flow with timing
│  │
│  └─→ Follow a user creation through:
│      ├─ Dashboard click (0ms)
│      ├─ API server receives (5ms)
│      ├─ PostgreSQL INSERT (30ms)
│      ├─ WAL entry created (31ms)
│      ├─ Producer captures (5-10 seconds)
│      ├─ Kafka receives (5-10 seconds)
│      ├─ Consumer indexes (5-10 seconds)
│      └─ Dashboard displays (auto-refresh)
│
├─ Step 3: INTERNALS.md (Read Third)
│  │ Duration: 1 hour
│  │ Contains: Deep dive into each component
│  │ Output: Professional understanding of architecture
│  │
│  └─→ Learn about:
│      ├─ PostgreSQL replication slots
│      ├─ Kafka broker architecture
│      ├─ Elasticsearch inverted index
│      ├─ Consumer offset tracking
│      ├─ Error handling strategies
│      └─ Performance characteristics
│
└─ Step 4: TECHNICAL_DEEP_DIVE.md (Read Last)
   │ Duration: 2+ hours
   │ Contains: Binary formats, system calls, memory layouts
   │ Output: Expert-level understanding of system internals
   │
   └─→ Explore:
       ├─ TCP/IP packet structure
       ├─ PostgreSQL WAL binary format
       ├─ Kafka message protocol (binary)
       ├─ Elasticsearch Lucene segments
       ├─ System I/O and buffering
       └─ Performance breakdown at microsecond level
```

---

## 🎯 Step 1: Quick Understanding (15 mins)

### Read: HOW_IT_WORKS.md

**Key takeaways:**

```
1. Pipeline has 6 layers:
   Dashboard → API → PostgreSQL → Producer → Kafka → Consumer → Elasticsearch

2. Timing:
   - Dashboard: Instant (queries PostgreSQL directly)
   - Elasticsearch: 5-10 seconds (waits for producer poll)

3. Why the delay?
   - Producer polls every 5 seconds
   - If you're unlucky, wait 5 seconds
   - Processing adds ~200-300ms
   - Total: usually 5-10 seconds

4. This is normal and good!
   - Dashboard stays responsive
   - CDC pipeline works in background
   - No data loss
   - Automatic recovery if services fail
```

**After reading, you should be able to answer:**
- [ ] What is a replication slot?
- [ ] Why doesn't Consumer process data immediately?
- [ ] How does PostgreSQL ensure durability?
- [ ] What's the difference between Dashboard and Elasticsearch latency?

---

## 🎯 Step 2: Understand the Flow (30 mins)

### Read: EVENT_CREATION_FLOW.md

**What to focus on:**

```
Follow this exact sequence:

[0ms]  User clicks "Create User"
       └─ Browser event handler triggered

[5ms]  Express API receives request
       └─ bodyParser.json() parses the request

[30ms] PostgreSQL executes INSERT
       └─ Row is now in PostgreSQL table

[31ms] PostgreSQL writes to WAL
       └─ Transaction log entry created

[5000ms] Producer polls (next 5-second cycle)
       └─ Finds INSERT in WAL

[5100ms] Producer sends to Kafka
        └─ Message queued

[5200ms] Consumer receives message
        └─ Parses JSON

[5250ms] Consumer indexes to Elasticsearch
        └─ Document now searchable

[Refresh] Dashboard auto-refresh shows event
         └─ User sees event in timeline
```

**Code snippets to understand:**

Look for these in the document:
- [ ] How does Producer query WAL? (`pg_logical_slot_get_changes`)
- [ ] What does Producer send to Kafka? (JSON format)
- [ ] How does Consumer index to ES? (`esClient.index()`)
- [ ] How does Consumer offset tracking work?

---

## 🎯 Step 3: Architecture Deep Dive (1 hour)

### Read: INTERNALS.md

**Main sections to study in order:**

```
1. System Architecture (5 mins)
   └─ Diagram showing all components
   └─ How they connect
   
2. PostgreSQL WAL (10 mins)
   └─ What is WAL? (Write-Ahead Log)
   └─ Why does it matter?
   └─ How is it structured?
   
3. Logical Replication Slot (10 mins)
   └─ How slots track position
   └─ Why slots prevent re-reading
   └─ How offset is stored
   
4. Kafka (15 mins)
   └─ Kafka as message broker
   └─ Consumer group coordination
   └─ Offset commit tracking
   
5. Elasticsearch (15 mins)
   └─ Inverted index concept
   └─ Daily rolling indices
   └─ Document indexing process
   
6. API & Dashboard (5 mins)
   └─ Express request flow
   └─ Real-time refresh mechanism
```

**Key questions to answer:**

- [ ] What happens if Producer crashes? (Consumer resumes from offset)
- [ ] What happens if Consumer crashes? (Kafka retains messages)
- [ ] What happens if Elasticsearch crashes? (Messages wait in Kafka)
- [ ] Why daily rolling indices? (Easy to manage and expire data)

---

## 🎯 Step 4: Expert Technical Details (2+ hours)

### Read: TECHNICAL_DEEP_DIVE.md

**Sections in order of complexity:**

```
TIER 1: Network Level (20 mins)
├─ TCP/IP packet structure
├─ HTTP request format (raw bytes)
└─ TCP handshake & latency

TIER 2: Database Internals (30 mins)
├─ PostgreSQL heap page layout
├─ Binary row format
├─ WAL binary structure
├─ LSN (Log Sequence Number)
└─ Replication slot internals

TIER 3: Kafka Protocol (30 mins)
├─ Kafka connection handshake
├─ ProduceRequest binary format
├─ RecordBatch structure
├─ Offset tracking format
└─ Broker storage on disk

TIER 4: Elasticsearch (20 mins)
├─ Lucene segment storage
├─ Inverted index structure
├─ Term dictionary format
└─ Document scoring

TIER 5: Application Level (20 mins)
├─ JSON serialization in Node.js
├─ PostgreSQL driver protocol
├─ Type deserialization
└─ Buffer management

TIER 6: System Level (20 mins)
├─ I/O buffering
├─ System calls
├─ Disk latency
└─ Network latency breakdown

TIER 7: Performance Analysis (10 mins)
└─ End-to-end timing breakdown at millisecond level
```

---

## 🔬 Hands-On Learning Activities

### Activity 1: Inspect Actual WAL Data (30 mins)

```bash
# Connect to PostgreSQL
docker-compose exec postgres psql -U postgres -d cdc_db

# Check replication slot
SELECT slot_name, slot_type, confirmed_flush_lsn 
FROM pg_replication_slots;

# See raw WAL changes
SELECT lsn, xid, data 
FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);

# Questions to answer:
# - What is the LSN value?
# - How has confirmed_flush_lsn changed?
# - What does the binary format look like?
```

### Activity 2: Monitor Kafka Messages (30 mins)

```bash
# View messages in Kafka topic
docker-compose exec kafka kafka-console-consumer \
  --bootstrap-server localhost:9092 \
  --topic postgres-cdc \
  --from-beginning \
  --max-messages 5

# Questions to answer:
# - What is the message format? (should be JSON)
# - How large is each message?
# - What information does each message contain?
# - In what order do messages arrive?
```

### Activity 3: Query Elasticsearch Indices (30 mins)

```bash
# List all indices
curl http://localhost:9200/_cat/indices?v

# Count documents
curl http://localhost:9200/postgres-cdc-*/_count

# View specific document
curl http://localhost:9200/postgres-cdc-users-2026-12-20/_search?pretty

# Questions to answer:
# - How many indices exist?
# - How many documents per index?
# - What fields are indexed?
# - How long does a query take?
```

### Activity 4: Trace a Single Event (1 hour)

```
MANUAL TRACE EXERCISE:

1. Create user in Dashboard
   └─ Note exact timestamp

2. Query PostgreSQL
   docker-compose exec postgres psql -U postgres -d cdc_db -c \
     "SELECT * FROM users WHERE name='YourTestName';"
   └─ Confirm row exists

3. Check WAL
   docker-compose exec postgres psql -U postgres -d cdc_db -c \
     "SELECT lsn, xid, data FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);"
   └─ Find your INSERT

4. Watch Producer logs
   docker-compose logs cdc-producer | grep "Sent events"
   └─ Confirm message sent to Kafka

5. Check Kafka
   docker-compose exec kafka kafka-console-consumer \
     --bootstrap-server localhost:9092 \
     --topic postgres-cdc \
     --max-messages 1
   └─ See your message

6. Watch Consumer logs
   docker-compose logs cdc-consumer | grep "Indexed document"
   └─ Confirm document indexed

7. Query Elasticsearch
   curl http://localhost:9200/postgres-cdc-*/_search?q=YourTestName
   └─ Find your document

TIMELINE:
Time from INSERT to ES searchable: __________
```

---

## 📊 Learning Checklist

### After Step 1: Basic Understanding
- [ ] Can name the 6 main components
- [ ] Understand Dashboard is real-time, ES is eventual
- [ ] Know approximate latencies
- [ ] Understand why CDC is asynchronous

### After Step 2: Flow Understanding
- [ ] Can trace a user creation through all steps
- [ ] Know exact timing at each stage
- [ ] Understand why 5-10 second delay exists
- [ ] Know what data looks like at each stage

### After Step 3: Architecture Understanding
- [ ] Understand PostgreSQL replication slots
- [ ] Know how Kafka guarantees delivery
- [ ] Understand Elasticsearch indexing
- [ ] Know how offset tracking prevents data loss
- [ ] Can explain failure scenarios and recovery

### After Step 4: Expert Understanding
- [ ] Can explain TCP/IP packet structure
- [ ] Know PostgreSQL heap page layout
- [ ] Understand WAL binary format
- [ ] Know Kafka protocol details
- [ ] Understand Lucene inverted index
- [ ] Can explain system-level I/O

---

## 💡 Pro Tips for Learning

```
1. Read actively
   └─ Don't just read, draw diagrams
   └─ Write down key numbers (latencies, sizes)
   └─ Explain concepts to yourself

2. Relate to what you know
   └─ TCP → like mail system
   └─ WAL → like a journal
   └─ Offset → like a bookmark

3. Do hands-on activities
   └─ Run the commands yourself
   └─ See actual data formats
   └─ Trace one event completely

4. Test your understanding
   └─ Explain architecture to a colleague
   └─ Draw it from memory
   └─ Predict what happens in failure scenarios

5. Build mental models
   └─ Layer 1: User action → Dashboard update (instant)
   └─ Layer 2: Background pipeline (5-10 seconds)
   └─ Layer 3: Eventual consistency (ES searchable)
```

---

## 🎯 Next Steps After Learning

Once you understand the low-level details:

```
✓ Optimize Producer poll interval (1-30 seconds)
  └─ Tradeoff: latency vs CPU usage

✓ Add Kafka partitions (1 → N)
  └─ Tradeoff: parallelism vs ordering

✓ Enable Elasticsearch replicas
  └─ Tradeoff: redundancy vs storage

✓ Implement exactly-once processing
  └─ Tradeoff: complexity vs guarantees

✓ Add monitoring with Prometheus/Grafana
  └─ Track: latency, throughput, errors

✓ Implement data retention policies
  └─ Archive old indices to cold storage
```

---

This is your **complete learning path** from novice to expert! 🚀

Work through each step at your own pace, do the hands-on activities, and by the end you'll have a deep, professional understanding of how the CDC pipeline works at every level.

