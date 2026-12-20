# 📍 restart_lsn vs confirmed_flush_lsn

## 🎯 Quick Answer

```
Your slot shows:
restart_lsn:           0/1749BF0
confirmed_flush_lsn:   0/1749C28

Difference: 0/1749C28 - 0/1749BF0 = 56 bytes

Meaning:
├─ restart_lsn: Oldest WAL position we MUST keep
├─ confirmed_flush_lsn: Last position consumer processed
└─ Difference: 56 bytes of WAL records we're keeping
```

---

## 📊 Two Different Purposes

```
restart_lsn (Restart Log Sequence Number)
├─ Purpose: Recovery & durability
├─ Tracks: Oldest WAL record we CANNOT discard
├─ Used by: PostgreSQL crash recovery
├─ When updated: When new data written to table
└─ Why: Need this for crash recovery

confirmed_flush_lsn (Confirmed Flush LSN)
├─ Purpose: CDC consumer progress
├─ Tracks: Last position consumer successfully processed
├─ Used by: CDC to know what to read next
├─ When updated: After consumer commits offset
└─ Why: Prevents re-processing same records
```

---

## 🔄 Detailed Comparison

```
Timeline of INSERT operation:

Time  Event                          restart_lsn  confirmed_flush_lsn
────────────────────────────────────────────────────────────────
0ms   INSERT in PostgreSQL           0/1749BF0    0/1749768
      └─ WAL entry created           
      └─ restart_lsn set to: 0/1749BF0
      
5ms   Producer reads WAL             0/1749BF0    0/1749768
      └─ Finds record at 0/1749BF0
      └─ restart_lsn still: 0/1749BF0
      
10ms  Producer sends to Kafka        0/1749BF0    0/1749768
      └─ Message in Kafka queue
      └─ restart_lsn still: 0/1749BF0
      
15ms  Consumer reads Kafka           0/1749BF0    0/1749768
      └─ Message received
      └─ restart_lsn still: 0/1749BF0
      
20ms  Consumer processes message     0/1749BF0    0/1749768
      └─ Indexing to ES
      └─ restart_lsn still: 0/1749BF0
      
25ms  Consumer commits offset        0/1749BF0    0/1749C28 ← ADVANCES!
      └─ Offset saved to Kafka
      └─ restart_lsn still: 0/1749BF0
      └─ confirmed_flush_lsn moves forward
```

---

## 🛡️ What restart_lsn Protects

### During Normal Operation

```
WAL File on Disk:

0/1749000  [Old record] ← Can delete (restart_lsn is after this)
0/1749100  [Old record] ← Can delete
0/1749200  [Old record] ← Can delete
...
0/1749800  [Old record] ← CANNOT delete (restart_lsn here)
0/1749BF0  [Our INSERT] ← MUST KEEP (restart_lsn points here)
0/1749C00  [Next record] ← MUST KEEP
0/1749C28  [Latest]      ← MUST KEEP

PostgreSQL can safely delete WAL before 0/1749BF0
But MUST keep 0/1749BF0 onwards
(Because restart_lsn = 0/1749BF0)
```

### During Crash Recovery

```
Scenario: PostgreSQL crashes

Data state:
├─ PostgreSQL crashed
├─ Some data in memory (not committed)
├─ Some data on disk (from previous checkpoint)
└─ WAL has: All changes

Recovery process:
1. PostgreSQL starts up
2. Looks at: restart_lsn
   └─ restart_lsn = 0/1749BF0
   └─ "Replay all WAL from 0/1749BF0"

3. Replays WAL:
   ├─ 0/1749BF0: INSERT id=9
   ├─ 0/1749C00: INSERT id=10
   └─ 0/1749C28: Latest record

4. Result:
   ├─ All changes recovered ✓
   ├─ Database consistent ✓
   └─ No data loss ✓

Why restart_lsn matters:
├─ If deleted: Can't recover from crash
├─ If kept: Full recovery possible
└─ Protection: Atomic point for recovery
```

---

## 🔐 Why PostgreSQL Keeps WAL Files

```
WAL Retention Rules:

1. WAL before restart_lsn: CAN DELETE
   └─ Already safely recovered in checkpoint

2. WAL at restart_lsn and after: MUST KEEP
   └─ Needed for crash recovery
   └─ Needed for replication
   └─ Needed for CDC!

Your example:
restart_lsn = 0/1749BF0

PostgreSQL will:
├─ Delete WAL segments: 0/174900*, 0/174910*, etc
│  └─ All before 0/1749BF0
├─ Keep WAL segments: 0/1749BF0 onwards
│  └─ For recovery & replication
└─ Automatically clean up: Old segments
   └─ But safely keep what's needed
```

---

## 📌 Relationship: restart_lsn → confirmed_flush_lsn

```
Both are tracking positions, but different purposes:

restart_lsn: 0/1749BF0
│
├─ Set by: PostgreSQL internal processes
├─ Purpose: Crash recovery
├─ Updates: When WAL entries created
├─ Protected: PostgreSQL keeps WAL from here
└─ Consumer doesn't control it

confirmed_flush_lsn: 0/1749C28
│
├─ Set by: CDC Consumer (via Kafka offset commit)
├─ Purpose: Track consumer progress
├─ Updates: When consumer finishes processing
├─ Prevents: Re-reading already processed
└─ Consumer controls it

Relationship:
restart_lsn ≤ confirmed_flush_lsn

Why?
├─ restart_lsn: Oldest thing we must keep
├─ confirmed_flush_lsn: What consumer has processed
└─ Logically, consumer processes AFTER restart point
```

---

## 🎯 What They Mean Together

```
Your actual values:
restart_lsn:           0/1749BF0
confirmed_flush_lsn:   0/1749C28
Gap:                   56 bytes

Interpretation:

🔍 restart_lsn = 0/1749BF0
   "PostgreSQL must keep WAL from position 0/1749BF0 onwards"
   
   Why?
   ├─ Crash recovery: Need this for restoration
   ├─ Replication: Replicas catch up from here
   └─ CDC: Our producer reads from here

🔍 confirmed_flush_lsn = 0/1749C28
   "Consumer has successfully processed up to 0/1749C28"
   
   Why?
   ├─ Won't re-read: Everything before this
   ├─ Next read: Starts from 0/1749C28
   └─ Tracking: Consumer progress

🔍 56-byte difference
   "56 bytes of WAL between confirmed and restart"
   
   This could be:
   ├─ 1-2 record headers
   ├─ Metadata records
   ├─ Small INSERT operations
   └─ Normal for active system
```

---

## 🚀 Practical Examples

### Example 1: Normal Active System

```
restart_lsn:           0/1000000
confirmed_flush_lsn:   0/1000100
Difference:            256 bytes

Meaning:
✓ Consumer is keeping up
✓ Small gap = fast processing
✓ System is healthy
```

### Example 2: Consumer Lagging

```
restart_lsn:           0/1000000
confirmed_flush_lsn:   0/1050000
Difference:            80KB

Meaning:
⚠️ Consumer is behind
⚠️ Large gap = slow processing or many changes
⚠️ Consumer needs to catch up
```

### Example 3: Consumer Crashed (Before restart)

```
Before crash:
restart_lsn:           0/1000000
confirmed_flush_lsn:   0/1000500

Consumer crashed...

After restart:
restart_lsn:           0/1000000
confirmed_flush_lsn:   0/1000500 (unchanged!)

Action:
1. Consumer boots
2. Reads confirmed_flush_lsn from Kafka offset
3. Resumes from 0/1000500
4. Reprocesses nothing, moves forward ✓
```

---

## 🔄 How They Change Over Time

```
Timeline: Active CDC System

Time  restart_lsn   confirmed_flush_lsn   Status
────────────────────────────────────────────────
0s    0/1000000     0/1000000             Just started
      │             │
      └─ START ─────┘ (Both start here)

5s    0/1000050     0/1000050             Caught up
      │             │
      (Producer)    (Consumer)
      Small gap

10s   0/1000100     0/1000050             Slight lag
      │             │
      (New data)    (Still processing)

15s   0/1000100     0/1000100             Caught up
      │             │
      (Waiting)     (Finished)

20s   0/1000200     0/1000100             New data arrived
      │             │
      (Producer)    (Processing)

25s   0/1000200     0/1000200             All caught up
      │             │
      (Paused)      (Done)

Pattern:
├─ restart_lsn: Gradually increases (new data)
├─ confirmed_flush_lsn: Follows behind (catching up)
└─ Gap: Grows then shrinks (normal behavior)
```

---

## 🎓 Key Insights

```
restart_lsn PURPOSE
─────────────────────
1. Crash Recovery
   ├─ PostgreSQL crashes
   ├─ Looks at: restart_lsn
   ├─ Replays: All WAL from that point
   └─ Result: No data loss ✓

2. Replication Safety
   ├─ Replication slot uses: restart_lsn
   ├─ Ensures: Replicas can always catch up
   └─ Guarantees: No replication lag > disk space

3. CDC Durability
   ├─ CDC producer uses: restart_lsn
   ├─ Ensures: Can always replay from safe point
   └─ Promise: No changes lost to consumer

confirmed_flush_lsn PURPOSE
────────────────────────────
1. Consumer Progress Tracking
   ├─ Tracks: What consumer has processed
   ├─ Prevents: Reprocessing same records
   └─ Efficiency: Know where to resume

2. Offset Commit
   ├─ Stored: In Kafka offset topic
   ├─ Used: On consumer restart
   └─ Recovery: Resume exactly from last point

3. Lag Monitoring
   ├─ Gap: restart_lsn vs confirmed_flush_lsn
   ├─ Shows: How much behind consumer is
   └─ Alert: If gap growing, consumer slow
```

---

## 🔧 Monitoring restart_lsn

```bash
# Check current values
docker-compose exec postgres psql -U postgres -d cdc_db -c \
  "SELECT slot_name, restart_lsn, confirmed_flush_lsn FROM pg_replication_slots;"

# Output:
# slot_name | restart_lsn | confirmed_flush_lsn
# ──────────┼─────────────┼─────────────────────
# cdc_slot  | 0/1749BF0   | 0/1749C28

# What to watch:
# ✓ restart_lsn advancing (new data)
# ✓ confirmed_flush_lsn following (consumer processing)
# ✓ Gap not growing unbounded (consumer keeping up)
```

---

## ⚠️ What Happens If restart_lsn Isn't Protected

```
Scenario: PostgreSQL deletes WAL at restart_lsn

Before deletion:
restart_lsn = 0/1749BF0
WAL exists: 0/1749BF0 onwards ✓

PostgreSQL crashes...

After crash:
restart_lsn = 0/1749BF0
But WAL file: DELETED ✗

Recovery fails:
├─ PostgreSQL starts
├─ Looks for WAL at: 0/1749BF0
├─ File not found: ✗
├─ Can't recover from: This point
└─ CORRUPTION or DATA LOSS ✗

That's why PostgreSQL:
├─ NEVER deletes WAL at or after restart_lsn
├─ Keeps: restart_lsn position safe
└─ Ensures: Recovery always possible
```

---

## 📊 Complete Picture

```
Replication Slot State:

┌─────────────────────────────────────────────────────────┐
│ Slot: cdc_slot                                          │
│ Type: logical (CDC)                                     │
│                                                         │
│ restart_lsn: 0/1749BF0                                 │
│ │                                                       │
│ └─ "WAL starting here is ESSENTIAL for recovery"       │
│    └─ PostgreSQL won't delete it                       │
│    └─ Used during crash recovery                       │
│    └─ Used by replication                              │
│                                                         │
│ confirmed_flush_lsn: 0/1749C28                         │
│ │                                                       │
│ └─ "Consumer processed up to here"                      │
│    └─ Won't re-read before this                        │
│    └─ Resumes from here on restart                     │
│    └─ Offset stored in Kafka                           │
│                                                         │
│ Gap: 56 bytes                                           │
│ │                                                       │
│ └─ "Records between confirmed and restart"             │
│    └─ Minimal gap = consumer keeping up                │
│    └─ Large gap = consumer lagging                     │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

---

## ✅ Summary

```
restart_lsn
├─ Set by: PostgreSQL
├─ Purpose: Crash recovery & durability
├─ Protected: Yes, PostgreSQL won't delete
├─ Updates: When new WAL records created
└─ Monitor: Should be advancing with new data

confirmed_flush_lsn
├─ Set by: CDC Consumer
├─ Purpose: Track consumer progress
├─ Protected: Yes, stored in Kafka
├─ Updates: When consumer commits offset
└─ Monitor: Should be following behind restart_lsn

The Gap
├─ Tracks: Unprocessed WAL records
├─ Healthy: Small gap (< 1MB)
├─ Warning: Large gap (> 100MB) = consumer slow
└─ Monitor: `watch -n 2 './verify.sh'`

Your System
├─ restart_lsn: 0/1749BF0
├─ confirmed_flush_lsn: 0/1749C28
├─ Gap: 56 bytes ✓ HEALTHY
└─ Status: 🟢 Everything normal!
```

This is how PostgreSQL ensures **crash safety** AND **CDC reliability** at the same time! 🚀

