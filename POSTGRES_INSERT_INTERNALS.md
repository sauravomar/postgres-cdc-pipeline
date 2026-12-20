# 🔍 What Happens When INSERT is Triggered in PostgreSQL

## 📊 Complete Internal Flow

```
Client sends: INSERT INTO users (name, email) VALUES ('Alice', 'alice@example.com')
                                        ↓
                        ═══════════════════════════════════════
                        PostgreSQL Internal Processing Begins
                        ═══════════════════════════════════════
```

---

## 🎯 STEP 1: SQL Parsing (Parser)

### What Happens
The raw SQL string is parsed into an Abstract Syntax Tree (AST).

```
Input String:
INSERT INTO users (name, email) VALUES ('Alice', 'alice@example.com')

Parser Output (Internal Structure):
┌─ InsertStmt
├─ relation: users (table OID: 16385)
├─ cols: [2]              (column positions)
│  ├─ name (column 1)
│  └─ email (column 2)
├─ selectStmt: VALUES clause
└─ values: [2 expressions]
   ├─ 'Alice' (string)
   └─ 'alice@example.com' (string)

Time: ~0.1ms (usually negligible)
Result: AST tree in memory
```

### Code Path
```
PostgreSQL Source: src/backend/parser/

main() 
  → StartupPacket received
  → PostgresMain() (main server loop)
    → yyparse() (Yacc parser, generated from gram.y)
      → Calls flex tokenizer (lex.c)
        → Breaks: "INSERT" "INTO" "users" ...
      → Grammar rules match
      → Builds InsertStmt node
```

---

## 🎯 STEP 2: Semantic Analysis (Analyzer)

### What Happens
The parser's AST is validated and enriched with schema information.

```
Input: InsertStmt (from parser)

Checks performed:
✓ Table exists? (users exists? → Yes, OID 16385)
✓ Columns exist? (name, email exist? → Yes)
✓ Column types match values? (text, text → Yes)
✓ User has INSERT permission? → Yes
✓ Check constraints valid? → Yes
✓ Foreign keys valid? → Yes
✓ Triggers exist? → Yes (need to run them)

Enriched Output (Query structure):
┌─ PlannedStmt
├─ command_type: CMD_INSERT
├─ rtable:              (range table - used relations)
│  └─ RangeTblEntry
│     ├─ relid: 16385   (users table OID)
│     ├─ relname: users
│     ├─ eref: (column references)
│     └─ ...
├─ targetList:          (output columns)
├─ resultRelation: 1    (which relation in rtable)
├─ returningList:       (RETURNING clause columns)
└─ ...

Time: ~0.2-0.5ms
Result: Fully qualified query structure
```

### Schema Lookup Process
```
rel = heap_openr("users", ...)
  → Open relation cache: pg_class (system table)
  → Find: relname = 'users', relkind = 'r' (regular relation)
  → Get: Oid = 16385
  → Load relation descriptor: Relation
  
Relation descriptor contains:
├─ File path: /pg_data/base/16384/16385
├─ Number of columns: 5
├─ Column info:
│  ├─ Column 1: id (int4, not null)
│  ├─ Column 2: name (varchar, not null)
│  ├─ Column 3: email (varchar, not null)
│  ├─ Column 4: created_at (timestamp)
│  └─ Column 5: updated_at (timestamp)
├─ Primary key: id
├─ Indexes: id_idx (btree), email_idx (btree)
├─ Constraints: not null, unique, etc
└─ Triggers: 2 triggers defined
```

---

## 🎯 STEP 3: Planning (Planner)

### What Happens
The query plan is created to decide HOW to execute the INSERT.

```
Planning for: INSERT INTO users (name, email) VALUES (...)

Plan Tree Created:
┌─ PlannedStmt
├─ command_type: CMD_INSERT
├─ resultRelation: 1
├─ rtable:
│  └─ RangeTblEntry (users)
├─ plan:
│  └─ ModifyTable
│     ├─ operation: CMD_INSERT
│     ├─ resultRelation: 1
│     ├─ plans: [1 plan]
│     └─ plans[0]:
│        └─ Result
│           ├─ targetlist: [expressions]
│           ├─ startup_cost: 0.00
│           ├─ total_cost: 0.00
│           └─ rows: 1
│           └─ width: 56

Cost Analysis:
├─ Constant: VALUES clause
├─ No scan of table needed
├─ Cost: 0 (zero table scans)
└─ Optimization: Direct insertion

Time: ~0.1-0.3ms
Result: Optimal execution plan
```

### Decision Making
```
Planner determines:
1. How many rows to insert? 1 (from VALUES)
2. Need index scan? No (direct insert)
3. Need full table scan? No (not needed)
4. Sequential vs parallel? Sequential (1 row)
5. Memory requirements? Minimal
6. Triggers to fire? BEFORE INSERT, AFTER INSERT
7. Constraints to check? yes (not null, unique)

Plan cost estimates:
├─ Startup: 0.00 (no setup needed)
└─ Total: 0.00 (constant values)
```

---

## 🎯 STEP 4: Transaction Start (If not already started)

### What Happens
PostgreSQL ensures we're in a transaction with proper isolation level.

```
Transaction Initialization:

Current Transaction State:
├─ Command Counter (CID): 0
├─ Transaction ID (XID): Not yet assigned
├─ Snapshot: (taken later when needed)
├─ Isolation Level: READ COMMITTED (default)
└─ Read-only? No

START TRANSACTION (implicit):
1. Allocate transaction structure
2. Set isolation level: READ COMMITTED
   └─ Can see committed rows from other transactions
3. Begin write operation
   └─ Upgrade to write mode if not already
4. Assign Transaction ID when first write happens
   └─ XID assigned here (later)

Memory allocated:
├─ Transaction state: ~1KB
├─ Locks: ~500 bytes each
├─ Work mem: (sort, hash operations)
└─ Total: ~10KB (typical)

Timestamps:
├─ Transaction start: 2026-12-20 14:17:43.900000
└─ Used for: MVCC visibility
```

---

## 🎯 STEP 5: Lock Acquisition

### What Happens
PostgreSQL acquires locks to prevent conflicts with other transactions.

```
Lock Manager (Lock Hash Table):

Locks Requested:
┌─ Relation Lock: ExclusiveLock on users table
│  ├─ Type: AccessExclusiveLock (AEL)
│  ├─ Prevents: Other writers/readers (brief moment)
│  ├─ Acquired: Yes
│  └─ Wait time: ~0.05ms
│
├─ Row Lock: (Will be set on new row after insertion)
│  └─ Type: Tuple lock (not set yet)
│
└─ Other Locks: (None needed for single table)

Lock State Machine:
NoLock → ShareLock → ExclusiveLock
                       ↑
                   Current state

Lock Duration:
├─ Acquired: At execution start
├─ Held: Until transaction commit/rollback
└─ Duration: ~100ms (entire transaction)

Lock Wait Queue:
If locks unavailable:
  Wait until: 0ms (locks are free for single row)
  Deadlock detection: Running in background
```

---

## 🎯 STEP 6: Row Insertion Execution

### What Happens
The actual row is inserted into the table heap and indexes are updated.

```
Execution State:

BEFORE Triggers Fire:
┌─ Trigger Type: BEFORE INSERT
├─ Count: (if any defined)
├─ For each trigger:
│  ├─ Execute trigger function
│  ├─ Modify row if needed
│  └─ Check return value
└─ Time: ~0.5-1ms per trigger

Row Construction:
┌─ Determine new row ID
│  ├─ Sequence: users_id_seq
│  ├─ Current value: 4
│  ├─ Next value: 5 ✓ (assigned)
│  └─ Sequence updated: 4 → 5
│
├─ Set column values:
│  ├─ id: 5
│  ├─ name: 'Alice'
│  ├─ email: 'alice@example.com'
│  └─ (Optional columns):
│     ├─ created_at: current_timestamp = 2026-12-20 14:17:43.882884
│     └─ updated_at: current_timestamp = 2026-12-20 14:17:43.882884
│
├─ Allocate tuple structure:
│  ├─ Tuple header: 24 bytes
│  │  ├─ t_xmin: (transaction ID, assigned now)
│  │  ├─ t_xmax: 0 (not deleted yet)
│  │  ├─ t_cid: 0 (command ID)
│  │  └─ ...
│  ├─ Null bitmap: 1 byte
│  │  ├─ 00000000 (all columns not null)
│  │  └─ Or: 00000011 (columns 0,1 are null)
│  ├─ Column data:
│  │  ├─ id: 0x05 0x00 0x00 0x00 (4 bytes)
│  │  ├─ name: 'Alice' (variable)
│  │  ├─ email: 'alice@example.com' (variable)
│  │  ├─ created_at: timestamp (8 bytes)
│  │  └─ updated_at: timestamp (8 bytes)
│  │
│  └─ Total size: ~128 bytes
│
└─ Row fully constructed in memory
```

### Heap Page Operations
```
PostgreSQL Heap File:
/var/lib/postgresql/data/base/16384/16385

Target Page Selection:
1. Find page with free space: heap_insert()
   ├─ Check: Last page (usually has space)
   ├─ Required space: 128 bytes
   ├─ Available space: (depends on page fullness)
   └─ Selected: Page 0 (8192 bytes)

Heap Page Layout:

BEFORE insertion:
┌──────────────────────────────────────────┐
│ PAGE HEADER (24 bytes)                   │
├──────────────────────────────────────────┤
│ LINE POINTERS (4 bytes × existing rows)  │
├──────────────────────────────────────────┤
│ FREE SPACE                               │
├──────────────────────────────────────────┤
│ ROW DATA (existing rows)                 │
│ ├─ Row 1 (100 bytes) @ offset 100       │
│ ├─ Row 2 (120 bytes) @ offset 200       │
│ └─ Row 3 (110 bytes) @ offset 320       │
└──────────────────────────────────────────┘

AFTER insertion:
┌──────────────────────────────────────────┐
│ PAGE HEADER (24 bytes) - UPDATED         │
│ ├─ pd_lower: increased (new line pointer)
│ ├─ pd_upper: decreased (less free space) │
│ ├─ pd_lsn: updated (new LSN)             │
│ └─ pd_checksum: recalculated             │
├──────────────────────────────────────────┤
│ LINE POINTERS                            │
│ ├─ Pointer 1 → offset 100, size 100     │
│ ├─ Pointer 2 → offset 200, size 120     │
│ ├─ Pointer 3 → offset 320, size 110     │
│ └─ Pointer 4 → offset 430, size 128 ✓NEW
├──────────────────────────────────────────┤
│ FREE SPACE (reduced)                     │
├──────────────────────────────────────────┤
│ ROW DATA (existing + NEW row)            │
│ ├─ Row 1 (100 bytes) @ offset 100       │
│ ├─ Row 2 (120 bytes) @ offset 200       │
│ ├─ Row 3 (110 bytes) @ offset 320       │
│ └─ Row 4 (128 bytes) @ offset 430 ✓NEW  │
│    ├─ id: 5                             │
│    ├─ name: Alice                       │
│    ├─ email: alice@example.com          │
│    ├─ created_at: 2026-12-20 14:17:43  │
│    └─ updated_at: 2026-12-20 14:17:43  │
└──────────────────────────────────────────┘

Offset Calculation:
430 = 100 + 120 + 110 (sum of previous row sizes)

Block ID: (0, 4)  // Page 0, Row 4 (ItemPointer/TID)

Time: ~0.1-0.5ms
Result: Row stored in heap, not on disk yet (in buffer cache)
```

### Assign Transaction ID
```
Transaction ID Assignment (happens at first write):

Before this point:
├─ XID: Not assigned
├─ Isolation Snapshot: Not taken

At insertion time:
1. Transaction Manager assigns XID
   ├─ XID: 12345 (sequential, increasing)
   ├─ Assigned from: NextTransactionId (global)
   └─ Updated in shared memory
   
2. Set in heap row:
   ├─ Tuple header: t_xmin = 12345
   │  └─ Means: Inserted by transaction 12345
   └─ Tuple header: t_xmax = 0
      └─ Means: Not yet deleted

3. Create isolation snapshot:
   ├─ All active transactions: [...]
   ├─ Newest active XID: 12345
   └─ This snapshot used for visibility rules

4. Register in clog (Commit Log):
   ├─ clog[12345] = IN_PROGRESS
   └─ Used by: Other transactions checking if this transaction committed
```

---

## 🎯 STEP 7: Index Updates

### What Happens
All indexes on the table are updated to include the new row.

```
Indexes on users table:
1. PRIMARY KEY: id (btree)
2. UNIQUE: email (btree)
3. No other indexes defined

For each index:

PRIMARY KEY INDEX (id):
─────────────────────

Index type: Btree

Before insertion:
        [2]
       /   \
     [1]   [3,4]
     /       / \
   [0]    [3][4]

After insertion (new id=5):
        [2,5]
       /     \
     [1]   [3,4]
     /       / \
   [0]    [3][4,5] ✓ 5 inserted in right subtree

Insert process:
1. Search btree for key 5
   └─ Path: Root → Right → Leaf (page 2)
2. Find insertion point (between 4 and next key)
3. Insert (5, TID=(0,4)) into leaf page
   ├─ TID: (Page=0, Offset=4)
   ├─ Key: 5 (from new row's id column)
4. Update parent if leaf page splits
   └─ No split needed (space available)
5. Update page LSN: (reflects insertion)

Operation: INSERT into btree leaf page
Time: ~0.2-0.5ms per index

UNIQUE INDEX (email):
────────────────────

Index type: Btree

Before insertion:
   ['bob@ex...', 'charlie@ex...']

After insertion:
   ['alice@ex...', 'bob@ex...', 'charlie@ex...']

Insert process:
1. Check uniqueness: email='alice@example.com'
   └─ Scan index: NOT FOUND ✓ (unique constraint OK)
2. Insert index entry: ('alice@example.com', TID=(0,4))
3. Maintain sorted order
   └─ Insert in correct position
4. Update leaf page

Operation: INSERT + UNIQUE CHECK
Time: ~0.3-0.8ms (includes uniqueness check)

Total index update time: ~0.5-1.3ms
```

### Index Entry Format
```
Index Leaf Page Entry:

Format: (Key, TID)

Example for PRIMARY KEY:
─────────────────────
(5, (0,4))

Where:
├─ 5 = id column value
└─ (0,4) = Tuple location
   ├─ 0 = Page number
   └─ 4 = Offset/slot number

Example for UNIQUE INDEX:
─────────────────────────
('alice@example.com', (0,4))

Where:
├─ 'alice@example.com' = email column value
└─ (0,4) = Tuple location (same as above, same row!)

Btree storage:
└─ Entries stored: sorted by key
   ├─ Level 0 (leaf): [entries]
   ├─ Level 1 (branch): [pivot keys]
   └─ Level 2 (root): [root key]
```

---

## 🎯 STEP 8: Constraint Checks

### What Happens
All constraints are validated before commit.

```
Constraint Validation:

NOT NULL Constraints:
├─ id: 5 (not null) ✓
├─ name: 'Alice' (not null) ✓
├─ email: 'alice@example.com' (not null) ✓
└─ created_at: 2026-12-20... (not null) ✓

UNIQUE Constraints:
├─ Primary Key (id=5): Not in table ✓
└─ Check via: Primary Key index scan (above)

CHECK Constraints:
├─ (if any defined)
├─ Example: amount > 0
└─ Evaluated: (no CHECK on users table)

FOREIGN KEY Constraints:
├─ (if any defined)
├─ Example: user_id REFERENCES users(id)
└─ Checked on: orders table (not applicable)

DEFAULT values (if used):
├─ created_at: DEFAULT CURRENT_TIMESTAMP
│  └─ Applied: 2026-12-20 14:17:43.882884
└─ updated_at: DEFAULT CURRENT_TIMESTAMP
   └─ Applied: 2026-12-20 14:17:43.882884

Result: All constraints ✓ PASS

Time: ~0.1-0.3ms
Next: If any constraint fails, raise ERROR and abort
```

---

## 🎯 STEP 9: AFTER Triggers

### What Happens
Triggers that fire AFTER INSERT are executed.

```
Trigger Definition:

CREATE TRIGGER update_timestamp
AFTER INSERT ON users
FOR EACH ROW
EXECUTE FUNCTION update_timestamp_func();

Execution:
1. Trigger event: INSERT completed
2. Fire trigger: update_timestamp
3. Execute: update_timestamp_func()
4. Modify row? (Optional, depending on trigger)
5. NEW record available: Can access new row data

NEW row in trigger:
├─ NEW.id = 5
├─ NEW.name = 'Alice'
├─ NEW.email = 'alice@example.com'
└─ NEW.created_at = 2026-12-20 14:17:43.882884

Trigger actions (examples):
├─ Log to audit table
├─ Update summary table
├─ Cache invalidation
└─ External notification (IF allowed)

Time: ~0.5-5ms (depends on trigger logic)
Result: Side effects executed
```

---

## 🎯 STEP 10: Write to WAL (Write-Ahead Log) ⭐ CRITICAL FOR CDC

### What Happens
The INSERT operation is recorded in the WAL **before** anything is written to disk.

This is **THE MOST IMPORTANT STEP FOR CDC**!

```
WAL (Write-Ahead Log) Entry Creation:

Purpose:
├─ Durability: Ensures data survives crashes
├─ Replication: CDC gets changes from WAL
├─ Point-in-time recovery: Can replay from WAL
└─ Logical decoding: test_decoding plugin reads WAL

WAL Entry Structure:

Binary format in /pg_wal/:

XLog Record Header:
┌────────────────────────────────────────────┐
│ Magic (2 bytes): 0xD061 (little-endian)    │
├────────────────────────────────────────────┤
│ Info (1 byte):   0x10 (INSERT)             │
├────────────────────────────────────────────┤
│ Length (2 bytes): 400 (record size)        │
├────────────────────────────────────────────┤
│ XLP Page Address (8 bytes):                │
│ ├─ Segment: 0                              │
│ └─ Offset: 0x01234567                      │
│    └─ This is the LSN!                     │
├────────────────────────────────────────────┤
│ Next Record Pointer (8 bytes):             │
│ └─ Points to next record (not set yet)     │
│    └─ Sequential writes                    │
├────────────────────────────────────────────┤
│ Backup Block (Optional):                   │
│ └─ Full page image: 8192 bytes             │
│    └─ For crash recovery                   │
├────────────────────────────────────────────┤
│ XLog Data Header:                          │
│ ├─ Resource Manager ID (1): 10 (Heap)     │
│ ├─ Record Type (1): 0x00 (Heap Insert)    │
│ ├─ Flags (1): 0x01                         │
│ ├─ Database OID (4): 16384                 │
│ └─ Table Rel OID (4): 16385                │
├────────────────────────────────────────────┤
│ Heap Record Payload:                       │
│ ├─ Block ID (2): 0 (page 0)                │
│ ├─ Flags (1): NEW PAGE                     │
│ ├─ Offset (2): 430                         │
│ ├─ Length (2): 128                         │
│ ├─ Tuple Data (128 bytes):                 │
│ │  ├─ Tuple header (24 bytes)              │
│ │  ├─ Null bitmap (1 byte)                 │
│ │  ├─ Columns (103 bytes):                 │
│ │  │  ├─ id: 5                             │
│ │  │  ├─ name: 'Alice'                     │
│ │  │  ├─ email: 'alice@...'                │
│ │  │  ├─ created_at: timestamp             │
│ │  │  └─ updated_at: timestamp             │
│ │  └─ ...                                  │
│ │                                           │
│ └─ ...                                     │
├────────────────────────────────────────────┤
│ CRC32 Checksum (4 bytes):                  │
│ └─ 0xABC12345 (validates record integrity) │
└────────────────────────────────────────────┘

LSN (Log Sequence Number):
┌─────────────────────────────────────────────┐
│ LSN = 0/01234567                            │
│ Format: SegmentID/Offset                    │
│                                             │
│ Example: 0/01234567                        │
│ ├─ 0 = First 4GB segment                   │
│ └─ 01234567 = Offset 18,838,375 within it  │
│                                             │
│ Monotonically increasing:                   │
│ ├─ Each WAL write has higher LSN           │
│ ├─ Used to track position                  │
│ └─ Replication slots track: "Up to LSN X"  │
└─────────────────────────────────────────────┘

WAL File Location:
├─ File: /pg_wal/000000010000000000000001
│  ├─ Format: Segment ID (hex)
│  ├─ Segment: 1 (usually multiple active)
│  └─ Size: 16MB per segment
│
└─ Entry appended to current segment
   ├─ Sequential: One entry after another
   ├─ Buffered: In shared WAL buffers
   └─ Sequential write: Very fast (~1-2ms fsync)

Write Process:

1. Allocate space in WAL buffer
   ├─ 400 bytes available
   ├─ Fast memory allocation
   └─ Time: ~0.01ms

2. Copy record to WAL buffer
   ├─ All data: tuple, header, etc
   ├─ Time: ~0.05ms
   └─ Not on disk yet (still in memory)

3. Update WAL pointers
   ├─ Current position: advanced
   └─ Time: ~0.01ms

4. FSYNC (force sync to disk) ⭐ SLOW PART
   ├─ Call: fsync(wal_file)
   ├─ Forces: All buffers to physical disk
   ├─ Time: ~1-5ms (SSD) or ~10-20ms (HDD)
   ├─ Wait: Serialization point (all wait)
   └─ This is why batch operations are faster

   Alternative (asynchronous WAL):
   ├─ Set: synchronous_commit = off
   ├─ Tradeoff: Faster but less safe
   ├─ Crash risk: Transactions may be lost
   └─ Not recommended for critical data

Result:
├─ WAL entry on disk: ✓ DURABLE
├─ Heap page: Still in buffer cache
└─ Ready for: Replication & CDC
```

### LSN Tracking
```
Every WAL record has an LSN:

Timeline:
┌─────────────────────────────────────────┐
│ Time (ms) │ Operation          │ LSN    │
├─────────────────────────────────────────┤
│ 0         │ Connection opens   │ -      │
│ 15        │ SQL parsed         │ -      │
│ 30        │ INSERT starts      │ -      │
│ 32        │ Row in heap        │ -      │
│ 33        │ Indexes updated    │ -      │
│ 35        │ Triggers run       │ -      │
│ 38        │ WAL entry written  │ 0/1234 │
│ 42        │ fsync() called     │ 0/1234 │
│ 48        │ WAL on disk ✓      │ 0/1234 │
│ 50        │ Heap page pending  │ 0/1234 │
│ 55        │ Replication slot   │ 0/1234 │
│          │ receives LSN       │        │
└─────────────────────────────────────────┘

Replication Slot State:
┌─ Slot name: cdc_slot
├─ Type: LOGICAL
├─ Restart LSN: 0/01234000  (oldest LSN to replay from)
├─ Confirmed flush LSN: 0/01234200  (last received)
└─ Remaining LSN gap: 0/01234567 - 0/01234200 = 367 bytes
   └─ Producer will get this on next poll
```

---

## 🎯 STEP 11: Shared Buffer Management

### What Happens
The heap page is managed in PostgreSQL's buffer cache (not on disk yet).

```
Shared Buffers Configuration:
├─ shared_buffers = 128MB (default)
├─ Each buffer slot: 8KB
└─ Total slots: 128MB / 8KB = 16,384 slots

Buffer Cache Entry:

Buffer ID: 1234 (internal slot number)

Buffer Header:
├─ Tag: (tablespace=1663, database=16384, block=0)
│  └─ Uniquely identifies: heap block 0 of users table
├─ State:
│  ├─ Pinned: Yes (by insert operation)
│  ├─ Dirty: Yes (modified, needs write to disk)
│  └─ Valid: Yes (contains valid data)
├─ Usage count: 2 (number of pins)
├─ Lock: ExclusiveLock (held by our transaction)
└─ ...

Buffer Page (8192 bytes):
├─ Contains: Our new row (id=5, name=Alice, ...)
├─ Other rows: (unchanged)
├─ Free space: Reduced by 128 bytes
└─ Dirty flag: Marked (needs WAL + flush to disk)

CLOCK sweep algorithm (buffer eviction):
└─ When: Buffer cache fills up
   ├─ Find: Least recently used clean page
   ├─ Evict: If not pinned by any transaction
   └─ Reuse: Slot for new page

LRU (Least Recently Used) tracking:
├─ Clock hand: Points to next page to check
├─ Usage count: Decremented on each sweep
│  └─ Pages used often: Higher count
├─ When usage=0: Page eligible for eviction
└─ Prevents: Thrashing (constantly loading/evicting)

Time in buffer cache:
├─ Until: Checkpoint (flush to disk) or
├─ Until: Buffer evicted (write-back)
└─ Until: Transaction commits/rolls back
```

---

## 🎯 STEP 12: Commit/Rollback Decision

### What Happens
Transaction reaches COMMIT or is aborted.

```
Application sends:
COMMIT;

PostgreSQL processes:

Pre-commit phase:
1. All deferred constraints checked
   └─ (if DEFERRABLE constraints exist)
2. All pending operations finalized
3. All locks held until commit/rollback

COMMIT Phase:

╔════════════════════════════════════════╗
║ COMMIT RECORD WRITTEN TO WAL           ║
╚════════════════════════════════════════╝

Commit WAL Record:

XLog Record Type: COMMIT (special record type)

Format:
├─ Type: 0x00 (XACT record)
├─ Record type: COMMIT
├─ Transaction ID: 12345
├─ Timestamp: 2026-12-20 14:17:43.959884 UTC
├─ Subxacts: (none)
└─ CRC32: (checksum)

Purpose:
├─ Marks: Transaction committed
├─ Atomicity: Entire transaction succeeds
├─ Ordering: Before COMMIT record written, nothing durable
└─ Used by: Recovery, replication

Write to WAL + FSYNC:
├─ COMMIT record written
├─ FSYNC called (again!)
├─ Wait until disk acknowledgment
└─ Time: 1-5ms additional

After COMMIT written to disk:
├─ Transaction ID status: COMMITTED (in clog)
├─ Locks released: All locks freed
├─ Dirty pages: Ready for checkpoint flush
└─ Visible to: Other transactions (committed)

Result:
✓ Transaction COMMITTED
✓ Data change is PERMANENT
✓ All row changes are now DURABLE
```

---

## 🎯 STEP 13: Checkpoint & Flush

### What Happens
Periodically, PostgreSQL flushes dirty pages to disk.

```
Checkpoint Process (happens in background):

Trigger:
├─ Time-based: Every checkpoint_timeout (900s default)
├─ Space-based: When WAL size reaches limit
└─ Manual: CHECKPOINT command

Checkpoint steps:

1. Create CHECKPOINT record in WAL
   ├─ Record: start of checkpoint
   ├─ XLog LSN: Last LSN of dirty pages
   └─ Time: 0.1ms

2. Write all dirty pages to disk
   ├─ All buffers with dirty=true
   ├─ For each dirty page:
   │  ├─ Write to data file
   │  ├─ Update page LSN
   │  └─ Set dirty=false
   │
   ├─ Our page (id=5 row):
   │  ├─ File: /pg_data/base/16384/16385 (block 0)
   │  ├─ Write 8192 bytes
   │  └─ Fsync called
   │
   └─ Total: Thousands of pages in checkpoint

3. Update checkpoint.control file
   ├─ File: /pg_data/global/pg_control
   ├─ Contains: Last checkpoint LSN
   ├─ Used for: Recovery starting point
   └─ Fsync called

4. Create CHECKPOINT_COMPLETE record
   ├─ Marks: Checkpoint done
   └─ LSN: Latest

Checkpoint duration:
├─ Small database: 10-100ms
├─ Large database: Several seconds
└─ Causes: Temporary write spike
```

---

## 📊 Complete Timeline with Microsecond Precision

```
INSERT INTO users (name, email) VALUES ('Alice', 'alice@example.com')

Time (μs)  Component           Event
─────────────────────────────────────────────────────
0          Parser              SQL parsing starts
100        Parser              Lexical analysis
250        Parser              Grammar matching
500        Analyzer            Schema lookup
750        Analyzer            Column validation
1500       Planner             Query planning
1750       Lock Manager        Lock acquisition
2000       Executor            BEGIN INSERT
2100       Sequence            id sequence next
2250       Tuple Builder       Construct row (128B)
3000       Heap Manager        Find free page
3250       Heap Manager        Insert into page
4000       Index Manager       Update PRIMARY KEY index
5000       Index Manager       Update UNIQUE index
5500       Constraint Check    Validate constraints
6500       Trigger Handler     Fire BEFORE INSERT
7000       Trigger Handler     Fire AFTER INSERT
8000       WAL Manager         Allocate WAL buffer
8100       WAL Manager         Write INSERT record
8200       WAL Manager         Compute CRC32
8300       Filesystem          fsync() - WAL to disk ← SLOW
9500       Filesystem          fsync() returns
10000      Transaction Mgr     Insert COMMIT record
10500      Filesystem          fsync() - COMMIT to disk
11500      Filesystem          fsync() returns ← TOTAL
12000      Lock Manager        Release locks
─────────────────────────────────────────────────────
Total: ~12 milliseconds (11,500 μs)

Breakdown:
├─ Parsing: 500 μs (4%)
├─ Analysis: 1000 μs (9%)
├─ Planning: 250 μs (2%)
├─ Locking: 250 μs (2%)
├─ Row operations: 3500 μs (31%)
├─ Index ops: 2000 μs (18%)
├─ Constraints: 1000 μs (9%)
├─ Triggers: 1000 μs (9%)
├─ WAL write: 300 μs (3%)
├─ WAL fsync: 1200 μs (11%) ← SLOWEST SINGLE OPERATION
└─ COMMIT: 500 μs (4%)

Bottleneck: FSYNC operations
└─ Account for ~15-20% of total time
└─ Serialization point: All transactions wait for it
└─ Optimization: Group commits (commit buffer)
```

---

## 🔍 For CDC: What the WAL Contains

The CDC pipeline captures INSERT from the WAL:

```
WAL Entry After INSERT:

Raw binary in pg_wal file:
─────────────────────────

61 D0            <- magic (LE: 0xD061)
10               <- info (INSERT)
8C 00            <- length (140 bytes)
67 45 23 01      <- page address low (LSN offset)
00 00 00 00      <- page address high
...
0A               <- rmgr (Heap)
10               <- info (INSERT)
...
table public.users
INSERT
id integer 5
name text 'Alice'
email text 'alice@example.com'
created_at timestamp '2026-12-20 14:17:43.882884'
updated_at timestamp '2026-12-20 14:17:43.882884'
...

This is what test_decoding plugin DECODES and returns to CDC Producer!
```

---

This is the **complete technical breakdown** of what happens when INSERT is triggered in PostgreSQL! 🚀

