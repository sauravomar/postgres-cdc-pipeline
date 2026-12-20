# 🔄 COMMIT RECORD vs INSERT RECORD in WAL

## 🎯 Quick Answer

```
Step 10: WRITE INSERT TO WAL
├─ What: Binary WAL entry describing the INSERT operation
├─ Contains: Row data, table OID, column values, etc
├─ Purpose: Describes WHAT changed
├─ Status: Written to WAL buffer (memory, not on disk yet)
└─ Time: ~0.3ms

Step 11: FSYNC (First one)
├─ What: Force WAL buffer contents to disk
├─ Contains: INSERT record from Step 10
├─ Purpose: Makes INSERT record DURABLE
├─ Status: On disk, survives crash
└─ Time: ~1-5ms

Step 12: WRITE COMMIT RECORD TO WAL
├─ What: Separate WAL entry marking transaction as committed
├─ Contains: Transaction ID, timestamp, "COMMITTED" flag
├─ Purpose: Marks transaction COMPLETE & VISIBLE
├─ Status: Written to WAL buffer (memory, not on disk yet)
└─ Time: ~0.3ms

Step 11b: FSYNC (Second one)
├─ What: Force WAL buffer (with COMMIT record) to disk
├─ Contains: COMMIT record from Step 12
├─ Purpose: Makes COMMIT record DURABLE
├─ Status: On disk, makes changes visible
└─ Time: ~1-5ms

TOTAL: Two separate FSYNC operations needed!
```

---

## 📊 Visual Timeline

```
Timeline of INSERT Transaction:

Time (ms)  Operation                    WAL Buffer         Disk
─────────────────────────────────────────────────────────────────
0-8        Row operations               (empty)            (empty)
           ├─ Parsing
           ├─ Planning
           ├─ Row construction
           └─ Index updates

8          Step 10: Write INSERT        [INSERT record]    (not yet)
           record to WAL buffer         (in memory)

8-11       Step 11: FSYNC #1            [INSERT record]    [INSERT record]
           First fsync() to disk        (flushed)          ✓ DURABLE

11-12      Step 12: Write COMMIT        [INSERT record]    [INSERT record]
           record to WAL buffer         [COMMIT record]    ✓ (INSERT only)

12-15      Step 11b: FSYNC #2           [INSERT record]    [INSERT record]
           Second fsync() to disk       [COMMIT record]    [COMMIT record]
           (all flushed)                                   ✓ ALL DURABLE
           
           TRANSACTION COMPLETE!       ✓ VISIBLE NOW
─────────────────────────────────────────────────────────────────
```

---

## 🔍 Detailed Breakdown

### Step 10: Write INSERT Record to WAL

#### What Gets Written

```
PostgreSQL constructs:

HeapInsert WAL Record (Binary):

┌─────────────────────────────────────────┐
│ XLog Record Header                      │
├─────────────────────────────────────────┤
│ Magic: 0xD061                           │
│ Info: 0x10 (INSERT)                     │
│ Length: 400 bytes                       │
│ XLP Page Address: 0/01234567            │
│ ├─ THIS IS THE LSN                      │
│ └─ Points to: Position of this record   │
│                                         │
├─────────────────────────────────────────┤
│ XLog Data Header (Resource Manager)     │
├─────────────────────────────────────────┤
│ RMGR: 10 (Heap Manager)                │
│ Record Type: INSERT                     │
│ Flags: NEW_PAGE                         │
│ Database OID: 16384                     │
│ Table Rel OID: 16385 (users table)      │
│                                         │
├─────────────────────────────────────────┤
│ Heap Insert Data                        │
├─────────────────────────────────────────┤
│ Block ID: 0 (page 0)                    │
│ Offset in page: 430                     │
│ Length: 128 bytes                       │
│ Tuple Data:                             │
│ ├─ Tuple Header (24 bytes):             │
│ │  ├─ t_xmin: 12345 (transaction ID)   │
│ │  ├─ t_xmax: 0 (not deleted)          │
│ │  ├─ t_cid: 0                          │
│ │  └─ t_ctid: (0,4)                     │
│ ├─ Null Bitmap (1 byte): 00000000       │
│ ├─ Column Values (103 bytes):           │
│ │  ├─ id: 0x05000000 (5)               │
│ │  ├─ name: 'Alice' (variable)         │
│ │  ├─ email: 'alice@example.com'       │
│ │  ├─ created_at: timestamp             │
│ │  └─ updated_at: timestamp             │
│                                         │
├─────────────────────────────────────────┤
│ CRC32 Checksum: 0xABC12345             │
│ ├─ Validates: Record integrity         │
│ └─ Checked: On recovery                │
│                                         │
└─────────────────────────────────────────┘

What this record represents:
├─ Operation: "Insert a row"
├─ Location: Table users (OID 16385)
├─ Position: Page 0, offset 430
├─ Data: All column values
└─ Transaction: XID 12345

Purpose:
├─ During recovery: Replay this insert
├─ For replication: Send to replicas
├─ For CDC: test_decoding decodes this
└─ For PITR: Point-in-time recovery

Can transaction be rolled back after this?
YES! This is just the operation record.
No indication yet of COMMIT.
```

#### Where It Goes

```
WAL Buffer in Shared Memory:

/pg_wal/000000010000000000000001  (16MB segment file)

Before:
┌────────────────────────────────────────┐
│ [Previous records] [Previous records]   │
│ ... ... ... ... ... ... (8000 bytes)   │
│ [WAL pointer position]                 │
└────────────────────────────────────────┘

After Step 10:
┌────────────────────────────────────────┐
│ [Previous records] [Previous records]   │
│ ... ... ... ... ... ... (8000 bytes)   │
│ [INSERT record (400 bytes)]             │
│ [WAL pointer position] ← moved forward  │
│ [Empty space]                          │
└────────────────────────────────────────┘

Location of INSERT record:
LSN: 0/01234567
├─ Segment: 0
├─ Offset: 0x01234567 (19,088,743 bytes in segment)
└─ File: /pg_wal/000000010000000000000001

State: IN MEMORY BUFFER
├─ Not on disk yet
├─ Lost if crash happens now
└─ Waiting for fsync()
```

#### CDC Perspective at Step 10

```
What CDC Producer can see RIGHT NOW:

Query:
SELECT lsn, xid, data 
FROM pg_logical_slot_get_changes('cdc_slot', NULL, NULL);

Answer: NOTHING YET

Why? Because:
├─ INSERT record is in WAL buffer (memory)
├─ Not yet flushed to disk
├─ Replication slot hasn't been updated
├─ Producer only reads from DISK (safe reading)
└─ Until FSYNC happens, producer doesn't see it

Timeline:
├─ Step 10: INSERT in buffer (not visible)
├─ Step 11: FSYNC to disk
├─ Producer polls: NOW sees it! ✓
```

---

### Step 11: FSYNC (First One)

#### What Happens

```
System Call: fsync()

Code:
XLogFlush(0/01234567)  // Flush up to this LSN

Purpose:
├─ Force all WAL buffers to disk
├─ Ensure durability
├─ Atomic point for durability

Process:

1. Gather all buffers from 0 to 0/01234567
   ├─ START of WAL: 0/00000000
   ├─ TO: 0/01234567 (our INSERT)
   ├─ All buffers in range: gathered
   └─ Total: Might be 1MB+ of WAL records

2. Call kernel: fsync(wal_file)
   ├─ Kernel flushes: All dirty pages to disk
   ├─ Sync: Actual disk writes happen
   ├─ Wait: Synchronous - blocks until done
   └─ Return: When disk confirms write

3. Kernel operations:
   ├─ Flush: Page cache → Disk
   ├─ FUA (Force Unit Access): Bypass cache
   ├─ Wait: Disk acknowledgment
   └─ Time: 1-10ms (SSD) or 10-50ms (HDD)

4. PostgreSQL resumes
   ├─ All WAL up to LSN 0/01234567: DURABLE
   ├─ Can proceed safely
   └─ Transaction can't be lost now
```

#### Timeline Detail

```
Time (ms)   Event                              State
─────────────────────────────────────────────────────
0           fsync() called by PostgreSQL       START
            └─ Requests: Flush WAL to disk

0-1         Kernel queues I/O                  QUEUED
            └─ Adds to disk scheduler

1-3         Disk performs write                WRITING
            ├─ Physical disk spin-up (if needed)
            ├─ Seek head to position
            ├─ Write blocks sequentially
            └─ Sequential write: FAST

3-4         Disk confirms completion          CONFIRM
            └─ ACK sent to kernel

4-5         Kernel updates fsync count        UPDATED
            └─ Marks: Page is clean

5           fsync() returns to PostgreSQL      RETURN
            └─ Control back to PostgreSQL

5+          PostgreSQL can proceed             READY
            ├─ WAL record is DURABLE
            ├─ Safe to send to replicas
            ├─ Safe to crash now
            └─ Data won't be lost

TOTAL TIME: 1-5ms (can be much longer under I/O load)
```

#### Disk State After Step 11

```
Disk Files:

/pg_data/base/16384/16385 (heap file - users table)
├─ Contents: Old data (block 0)
│  ├─ Rows 1-4 (original)
│  └─ Row 5 (OUR NEW ROW) ← still NOT here
├─ Status: Not modified (pages in cache)
├─ Note: Heap block changes written LATER at checkpoint
└─ This is OK! WAL is enough for recovery

/pg_wal/000000010000000000000001 (WAL file)
├─ Contains: Our INSERT record + previous records
├─ Flushed: All bytes up to LSN 0/01234567
├─ Status: ON DISK ✓
├─ Durable: Can't be lost ✓
└─ This is CRITICAL for CDC!

Replication Slot Status:
├─ Restart LSN: 0/01234000
├─ Confirmed flush LSN: (not updated yet)
└─ Available to decode: Up to 0/01234567 now!
```

---

### Step 12: Write COMMIT Record to WAL

#### What Gets Written

```
PostgreSQL constructs:

CommitTransactionCommand() creates:

XactLogCommitRecord (Binary):

┌─────────────────────────────────────────┐
│ XLog Record Header                      │
├─────────────────────────────────────────┤
│ Magic: 0xD061                           │
│ Info: 0x00 (XACT - Transaction type)   │
│ Length: 50 bytes                        │
│ XLP Page Address: 0/01234800            │
│ ├─ DIFFERENT LSN from INSERT!           │
│ ├─ Stored after INSERT record          │
│ └─ Sequential: Next record in WAL       │
│                                         │
├─────────────────────────────────────────┤
│ XLog Data Header (Transaction)          │
├─────────────────────────────────────────┤
│ RMGR: 11 (Transaction Manager)         │
│ Record Type: COMMIT                     │
│ Flags: 0x00                             │
│                                         │
├─────────────────────────────────────────┤
│ Commit Record Payload                   │
├─────────────────────────────────────────┤
│ Transaction ID: 12345                   │
│ ├─ Identifies: Which transaction        │
│ └─ Used by: Recovery & visibility       │
│                                         │
│ Timestamp: 2026-12-20 14:17:43.959884  │
│ ├─ When: Transaction committed         │
│ └─ Used by: Replication, ordering       │
│                                         │
│ Subxact count: 0                        │
│ ├─ Savepoints: None used               │
│ └─ Subxact IDs: (none)                  │
│                                         │
│ Commit timestamp: 844345863959884       │
│ └─ Microseconds since 2000-01-01       │
│                                         │
├─────────────────────────────────────────┤
│ CRC32 Checksum: 0xDEF456789            │
│ └─ Validates: Record integrity         │
│                                         │
└─────────────────────────────────────────┘

What this record means:
├─ Operation: "Transaction committed"
├─ Transaction: XID 12345
├─ Time: 2026-12-20 14:17:43.959884
├─ Status: COMMITTED (not ABORTED)
└─ Visibility: Changes now visible to others

Critical difference from INSERT record:
├─ INSERT record: "What changed"
├─ COMMIT record: "Transaction is complete"
├─ Both needed: For atomicity & durability
└─ Order matters: INSERT must come before COMMIT
```

#### Purpose & Importance

```
Why is COMMIT record needed?

Scenario 1: If we didn't write COMMIT record

After fsync() of INSERT record:
├─ Disk has: INSERT record (operation)
├─ During recovery: PostgreSQL sees INSERT
├─ Question: Was this transaction committed?
│  ├─ Check: Is XID 12345 in clog (commit log)?
│  ├─ clog[12345]: (somewhere on disk)
│  └─ Needs: Random read on clog file
│
└─ Problem:
   ├─ Slower: Need to check clog for each operation
   ├─ Fragmented: clog reads are random access
   ├─ Dependent: On clog file, not just WAL
   └─ Not atomic: Multiple files to check

Scenario 2: With COMMIT record (current design)

After fsync() of COMMIT record:
├─ Disk has: INSERT record + COMMIT record (sequential)
├─ During recovery: Scan WAL sequentially
├─ See: "INSERT operation for XID 12345"
├─ See: "COMMIT for XID 12345"
├─ Conclude: Transaction committed ✓
│
└─ Benefits:
   ├─ Faster: Sequential scan of WAL
   ├─ Simpler: No clog lookup needed
   ├─ Atomic: Both records in WAL
   └─ Clearer: Intent is explicit in record
```

#### Where It Goes

```
WAL Buffer After Step 12:

Before:
┌────────────────────────────────────────┐
│ [Previous records]                     │
│ [INSERT record (400 bytes)]            │
│ ├─ LSN: 0/01234567                    │
│ [WAL pointer - end of INSERT]          │
│ [Empty space]                          │
└────────────────────────────────────────┘

After:
┌────────────────────────────────────────┐
│ [Previous records]                     │
│ [INSERT record (400 bytes)]            │
│ ├─ LSN: 0/01234567                    │
│ [COMMIT record (50 bytes)]             │
│ ├─ LSN: 0/01234800                    │
│ [WAL pointer - end of COMMIT]          │
│ [Empty space]                          │
└────────────────────────────────────────┘

LSN difference:
├─ INSERT: 0/01234567
├─ COMMIT: 0/01234800
├─ Gap: 0/01234800 - 0/01234567 = 0x00000299 = 665 bytes
├─ Reason: Other records may be interleaved
│  └─ From other transactions running concurrently
└─ Order matters: INSERT MUST come before COMMIT

State after Step 12:
├─ INSERT record: In buffer + on disk (from Step 11)
├─ COMMIT record: In buffer (not on disk yet)
└─ Waiting for: Second fsync() in Step 11b
```

---

### Step 11b: FSYNC (Second One)

#### What Happens

```
XLogFlush(0/01234800)  // Flush up to COMMIT record LSN

Second fsync() call

Purpose:
├─ Make COMMIT record durable
├─ Make changes VISIBLE to other transactions
├─ Complete the transaction atomically

Process:

1. Gather buffers from previous point to 0/01234800
   ├─ START: Last flushed LSN (from Step 11)
   ├─ TO: 0/01234800 (COMMIT record)
   ├─ Records in between: COMMIT + any other concurrent ops
   └─ Total: Might be 1KB of new WAL

2. Call kernel: fsync(wal_file) again
   ├─ Flush: New buffers to disk
   ├─ Disk I/O: Another 1-5ms
   └─ Wait: Until disk confirms

3. COMMIT becomes durable
   ├─ Disk has: INSERT record + COMMIT record
   ├─ Transaction is: COMPLETE
   ├─ Changes are: VISIBLE to other transactions
   └─ Can't be lost: DURABLE ✓
```

#### Transaction Visibility Timeline

```
Visibility State During Transaction:

Time  State                        Other Transactions See
─────────────────────────────────────────────────────────
0     Transaction starts           (nothing yet)
8     INSERT record in WAL buffer  (not visible)
11    After fsync #1               (still not visible)
      (INSERT on disk, but no COMMIT)
      (Other transactions see: XID 12345 = IN_PROGRESS)
      
12    COMMIT record in buffer      (still not visible)
      (INSERT on disk, COMMIT in buffer)
      
15    After fsync #2               ✓ NOW VISIBLE!
      (Both INSERT + COMMIT on disk)
      (Other transactions see: XID 12345 = COMMITTED)
      (Snapshots created after step 15 see: Row with id=5)
─────────────────────────────────────────────────────────
```

---

## 🔄 Comparison Table

| Aspect | Step 10: INSERT Record | Step 11: FSYNC #1 | Step 12: COMMIT Record | Step 11b: FSYNC #2 |
|--------|------------------------|-------------------|------------------------|-------------------|
| **What** | Write INSERT to buffer | Flush to disk | Write COMMIT to buffer | Flush to disk |
| **Contains** | Row data, values, table OID | (flushes buffer) | XID, timestamp | (flushes buffer) |
| **Purpose** | Describe operation | Durability | Mark completion | Visibility |
| **Location** | Memory (WAL buffer) | Disk (pg_wal) | Memory (WAL buffer) | Disk (pg_wal) |
| **Time** | ~0.3ms | 1-5ms | ~0.3ms | 1-5ms |
| **State After** | Durable if crash? **NO** | Durable if crash? **YES (INSERT only)** | Visible to others? **NO** | Visible to others? **YES** |
| **CDC can see?** | No | Yes! ✓ | No | Yes! ✓ |
| **Recovery** | Needed for replay | Used for recovery | Marks committed | Marks committed |
| **Multiple?** | One per INSERT | One per INSERT | One per COMMIT | One per COMMIT |

---

## 📊 Why Two FSYNC Calls?

### Atomicity Requirement

```
PostgreSQL must guarantee ATOMICITY:

Scenario A: FSYNC after INSERT only

Crash happens between:
├─ FSYNC of INSERT (disk has row data)
├─ ... crash ...
└─ Next startup: Recovery

Recovery sees:
├─ INSERT record on disk
├─ No COMMIT record
├─ Question: Was this committed?
├─ Checks: Transaction status in clog
│  ├─ clog[12345]: In-progress or unknown
│  └─ Decision: ROLLBACK (undo) the INSERT
│
└─ Result:
   ├─ Row is DELETED during recovery
   ├─ But WAL had it marked as IN_PROGRESS
   ├─ Correct: Don't expose incomplete transaction
   └─ But: Need to check external state (clog)

Problem:
├─ Requires reading clog (random disk access)
├─ Not atomic with WAL
├─ Slower recovery
└─ More complex logic


Scenario B: FSYNC after COMMIT (current design)

Crash happens between:
├─ FSYNC of INSERT (disk has row data)
├─ FSYNC of COMMIT (disk has completion marker)
├─ ... crash ...
└─ Next startup: Recovery

Recovery sees:
├─ INSERT record on disk
├─ COMMIT record on disk
├─ Conclusion: Transaction committed ✓
├─ Action: KEEP the INSERT
│
└─ Result:
   ├─ Row is VISIBLE after recovery
   ├─ Atomicity preserved
   ├─ Sequential WAL scan sufficient
   └─ No clog lookup needed

Benefit:
├─ Atomic at WAL level
├─ Sequential I/O (fast recovery)
├─ Self-contained (no external files)
├─ Simpler recovery logic
└─ Faster recovery
```

### Why Can't We Skip One FSYNC?

```
Option 1: Skip fsync() after INSERT, do it only after COMMIT

Problem:
├─ INSERT record in memory (not durable)
├─ Crash before COMMIT fsync()
├─ Data loss possible
└─ No durability guarantee

Option 2: Combine both records into one, single fsync()

Problem:
├─ COMMIT record depends on INSERT being written first
├─ Can't write COMMIT until INSERT is done
├─ Sequential dependency: INSERT → then → COMMIT
├─ Can't combine if other transactions interleaved
├─ Complex locking would be needed
└─ Would serialize all transactions (terrible performance)

Conclusion:
├─ Two separate WAL records: Necessary
├─ Two separate fsync() calls: Necessary (unless grouped)
└─ Trade-off: Slight latency for safety & correctness
```

---

## ⚡ For CDC: Which Records Are Important?

```
CDC Producer Pipeline:

Producer polls WAL:
SELECT lsn, xid, data FROM pg_logical_slot_get_changes(...)

Records returned:

1. INSERT record (from Step 10)
   ├─ Type: INSERT
   ├─ Table: users
   ├─ Data: Row values (id=5, name=Alice, etc)
   └─ Used by: CDC to know what changed

2. COMMIT record (from Step 12)
   ├─ Type: BEGIN/COMMIT/ROLLBACK
   ├─ Table: N/A (no table data)
   ├─ Data: Transaction ID, timestamp
   └─ Used by: CDC to mark transaction boundary

CDC decoding (test_decoding):

Output:
BEGIN 12345
table public.users: INSERT: ...
COMMIT 12345

Meaning:
├─ BEGIN: Transaction 12345 starting
├─ INSERT: Operation on users table
├─ COMMIT: Transaction 12345 committed (visible)
└─ Order: Atomic batch of changes

Consumer processes:
1. Receives: "BEGIN 12345"
   └─ Starts: Transaction batch
2. Receives: "INSERT ... row data"
   └─ Indexes: Row to Elasticsearch
3. Receives: "COMMIT 12345"
   └─ Confirms: All changes for this XID complete
   └─ Commits: Kafka offset (atomic)
```

---

## 🎯 Key Takeaway

```
Two WAL Records Needed:

┌─────────────────────────────┐
│ Step 10: INSERT Record      │
│ ├─ What: Operation details  │
│ ├─ Why: Describes the data  │
│ └─ When: During execution   │
└─────────────────────────────┘
              ↓
┌─────────────────────────────┐
│ Step 11: First FSYNC        │
│ ├─ What: Flush INSERT to disk
│ ├─ Why: Make it durable     │
│ └─ When: After INSERT       │
└─────────────────────────────┘
              ↓
┌─────────────────────────────┐
│ Step 12: COMMIT Record      │
│ ├─ What: Completion marker  │
│ ├─ Why: Marks transaction done
│ └─ When: Before COMMIT exit │
└─────────────────────────────┘
              ↓
┌─────────────────────────────┐
│ Step 11b: Second FSYNC      │
│ ├─ What: Flush COMMIT to disk
│ ├─ Why: Make changes visible
│ └─ When: Final step         │
└─────────────────────────────┘
              ↓
        ✓ TRANSACTION COMPLETE
        ✓ ALL DURABLE
        ✓ VISIBLE TO ALL
```

This design ensures:
- **Atomicity**: Both records or none (not partial)
- **Durability**: Can't be lost after fsync
- **Consistency**: Recovery knows if committed
- **Isolation**: Other txns see clear state

