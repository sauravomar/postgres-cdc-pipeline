# 🔬 CDC Pipeline - Low-Level Technical Deep Dive

## 📡 Layer 1: Network Communication (TCP/IP)

### Browser → API Server (HTTP)

```
TCP Connection Establishment (3-Way Handshake):
─────────────────────────────────────────────

Browser (SYN_SENT)                    API Server (LISTEN)
       │                                     │
       │────── SYN, SEQ=1000 ───────────→ │ (SYN_RECEIVED)
       │                                     │
       │ ← SYN-ACK, SEQ=2000, ACK=1001 ─── │
       │ (ESTABLISHED)                      │ (ESTABLISHED)
       │                                     │
       │────── ACK, SEQ=1001 ───────────→ │
       │                                     │
       └─── TCP Connection Established ────┘

Typical latency: 1-5ms (local network)
```

### HTTP POST Request Structure

```
Raw bytes sent over TCP:
─────────────────────────────────────────────

POST /api/users HTTP/1.1
Host: localhost:3000
Content-Type: application/json
Content-Length: 50
Connection: keep-alive

{"name":"Alice","email":"alice@example.com"}


Breakdown:
┌─────────────────────────────────────────┐
│ REQUEST LINE (8 bytes)                   │
│ "POST /api/users HTTP/1.1\r\n"          │
├─────────────────────────────────────────┤
│ HEADERS (~80 bytes)                      │
│ Each: "Key: Value\r\n"                  │
├─────────────────────────────────────────┤
│ BLANK LINE (2 bytes)                     │
│ "\r\n"                                  │
├─────────────────────────────────────────┤
│ BODY (50 bytes)                          │
│ {"name":"Alice",...}                    │
├─────────────────────────────────────────┤
│ TOTAL: ~140 bytes transmitted            │
└─────────────────────────────────────────┘

Compression (gzip):
- Original: 140 bytes
- Compressed: ~90 bytes (35% reduction)
- Decompression time: 1-2ms
```

---

## 🗄️ Layer 2: PostgreSQL Internal Structure

### Table Storage (Heap File)

```
PostgreSQL Heap Table File Layout:
/var/lib/postgresql/data/base/16384/16385

Each file is 8KB pages (default BLCKSZ):

┌──────────────────────────────────────────────┐
│          PAGE (8192 bytes)                   │
├──────────────────────────────────────────────┤
│ PAGE HEADER (24 bytes)                       │
│ ├─ pd_lsn (8 bytes): LSN 0/01234567        │
│ ├─ pd_checksum (2 bytes): CRC value        │
│ ├─ pd_flags (2 bytes): page state          │
│ ├─ pd_lower (2 bytes): offset to free space│
│ ├─ pd_upper (2 bytes): free space start    │
│ ├─ pd_special (2 bytes): special space     │
│ └─ ...other fields...                       │
├──────────────────────────────────────────────┤
│ LINE POINTERS (4 bytes each)                 │
│ ├─ Pointer 1: (offset: 100, size: 128)     │
│ ├─ Pointer 2: (offset: 230, size: 142)     │
│ └─ Pointer 3: (offset: 375, size: 115)     │
├──────────────────────────────────────────────┤
│ FREE SPACE                                   │
│ (empty, reserved for future rows)           │
├──────────────────────────────────────────────┤
│ ROW DATA (variable length)                   │
│ ┌──────────────────────────────────────┐    │
│ │ Row 1 (128 bytes)                    │    │
│ │ ├─ tuple header (24 bytes)           │    │
│ │ │  ├─ t_xmin: 12345 (insert xid)   │    │
│ │ │  ├─ t_xmax: 0 (delete xid)       │    │
│ │ │  ├─ t_cid: 0 (command id)        │    │
│ │ │  ├─ t_ctid: (0,1) (self ref)     │    │
│ │ │  └─ ...                           │    │
│ │ ├─ NULL bitmap: 00000000           │    │
│ │ ├─ Column 1 (id): 4 bytes          │    │
│ │ │  Binary: 0x05000000 (5, little-endian)│
│ │ ├─ Column 2 (name): 8 bytes        │    │
│ │ │  Varlena: len=8, data="Alice"    │    │
│ │ ├─ Column 3 (email): 22 bytes      │    │
│ │ │  Varlena: len=22, data="alice@..." │  │
│ │ └─ ...                              │    │
│ └──────────────────────────────────────┘    │
│ ┌──────────────────────────────────────┐    │
│ │ Row 2 (142 bytes)                    │    │
│ │ ...similar structure...               │    │
│ └──────────────────────────────────────┘    │
│ ┌──────────────────────────────────────┐    │
│ │ Row 3 (115 bytes)                    │    │
│ │ ...similar structure...               │    │
│ └──────────────────────────────────────┘    │
└──────────────────────────────────────────────┘

ACTUAL VALUES IN BINARY:

id=5 (integer):
Bytes: [05 00 00 00] (little-endian, 4 bytes)
       └─ 0x00000005 = 5

name="Alice" (varchar):
Bytes: [0A 00 41 6C 69 63 65]
       └─ 0x0A = 10 (varlena header with length)
       └─ 41 6C 69 63 65 = "Alice" (ASCII)

created_at timestamp:
Bytes: [00 00 00 00 50 45 B4 1D]
       └─ Microseconds since 2000-01-01
       └─ 2026-12-20 14:17:43 = 844,345,863,000,000 μs
```

### Write-Ahead Log (WAL) Binary Format

```
WAL File: /var/lib/postgresql/data/pg_wal/000000010000000000000001

Each WAL record:
┌──────────────────────────────────────────┐
│ XLog Record Header (8-32 bytes)          │
├──────────────────────────────────────────┤
│ xlp_magic (2 bytes)                      │
│ ├─ 0xD061 on little-endian systems      │
│ └─ Used to detect byte-order            │
├──────────────────────────────────────────┤
│ xlp_info (1 byte)                        │
│ ├─ Flags: FPI (Full Page Image), etc     │
├──────────────────────────────────────────┤
│ xlp_len (2 bytes)                        │
│ ├─ Total size of this record             │
│ └─ Typically 100-500 bytes               │
├──────────────────────────────────────────┤
│ xlp_pageaddr (8 bytes)                   │
│ ├─ Position in WAL stream                │
│ └─ LSN: 0/01234567                       │
├──────────────────────────────────────────┤
│ XLog Data Header (10 bytes)              │
│ ├─ rmid (1 byte): 10 = Heap Manager     │
│ ├─ info (1 byte): 0x10 = INSERT         │
│ ├─ xact_relcnt (2 bytes)                │
│ ├─ dbId (4 bytes): 16384 (database OID) │
│ ├─ relOid (4 bytes): 16385 (table OID)  │
├──────────────────────────────────────────┤
│ Heap Insert Record Payload               │
│ ├─ Flags (1 byte): 0x01 = new page     │
│ ├─ RelfileNode:                          │
│ │  ├─ spcNode: 1663                      │
│ │  ├─ dbNode: 16384                      │
│ │  ├─ relNode: 16385                     │
│ ├─ BkpBlock (optional)                   │
│ │  ├─ Full page image (8KB)              │
│ │  └─ Taken if page modified             │
│ ├─ Tuple Data:                           │
│ │  ├─ Offset: 100                        │
│ │  ├─ Length: 128                        │
│ │  └─ Binary row data (see above)        │
├──────────────────────────────────────────┤
│ CRC32 Checksum (4 bytes)                 │
│ └─ Validates record integrity            │
└──────────────────────────────────────────┘

ACTUAL WAL DUMP:

LSN 0/01234567:
─────────────────────────────────────────────
Bytes (hex):
61 D0            <- magic (D061 LE)
10               <- info (INSERT)
8C 00            <- length (140 bytes)
67 45 23 01      <- page address low
00 00 00 00      <- page address high
0A               <- rmid (Heap)
10               <- info
...
01               <- flags
...
64 00            <- offset (100)
80 00            <- length (128)
...row data...
A5 B2 3C F1      <- CRC32
```

### LSN (Log Sequence Number)

```
LSN = 0/01234567
     │          │
     │          └─ Offset within 4GB segment
     │
     └─ 4GB segment number

0/00000000 = Start of log
0/00000001 = 1 byte after start
0/01000000 = 16MB mark
1/00000000 = After first 4GB segment, into second 4GB

LSN is monotonically increasing:
Comparison: 0/01234567 < 0/01234568
Time: 1 LSN ≈ 1-10 microseconds
```

---

## 📨 Layer 3: Logical Replication & Decoding

### Replication Slot Architecture

```
PostgreSQL Replication Slot State:
/var/lib/postgresql/data/pg_replslots/cdc_slot/

Directory Structure:
pg_replslots/
├── cdc_slot/
│   ├── slot.control          (slot metadata)
│   ├── xmin                   (xmin horizon)
│   └── backup_label           (optional)

slot.control (binary):
┌────────────────────────────────┐
│ Slot Name: "cdc_slot"          │
│ Database: 16384                │
│ Type: LOGICAL                  │
│ Plugin: test_decoding          │
│ Conflict: 0                    │
│ Restart LSN: 0/01234000        │
│ Confirmed Flush LSN: 0/01234567│
└────────────────────────────────┘

Confirmed Flush LSN:
- Points to last WAL record decoded
- Consumer resumes from NEXT record
- Prevents re-decoding
- Stored in xlog/pg_replslots/cdc_slot/xmin
```

### test_decoding Plugin Output

```
PostgreSQL query:
SELECT lsn, xid, data FROM 
  pg_logical_slot_get_changes('cdc_slot', NULL, NULL);

Returns:
┌────────────┬──────┬──────────────────────────────────┐
│ LSN        │ XID  │ data                             │
├────────────┼──────┼──────────────────────────────────┤
│ 0/01234567 │12345 │BEGIN 12345                       │
├────────────┼──────┼──────────────────────────────────┤
│ 0/01234590 │12345 │table public.users: INSERT: ...  │
│            │      │  id[integer]:5                   │
│            │      │  name[text]:'Alice'              │
│            │      │  email[text]:'alice@...'         │
│            │      │  created_at[timestamp]:...       │
│            │      │  updated_at[timestamp]:...       │
├────────────┼──────┼──────────────────────────────────┤
│ 0/01234610 │12345 │COMMIT 12345                      │
└────────────┴──────┴──────────────────────────────────┘

Memory representation:
─────────────────────────────────────────

Each change is decoded to UTF-8 string in plugin:
"table public.users: INSERT: id[integer]:5 name[text]:'Alice' ..."

Plugin processing:
1. Read binary WAL record
2. Look up table OID → table name (public.users)
3. Look up column OIDs → column names (id, name, email)
4. Decode column types → type names (integer, text, etc)
5. Convert values to strings
6. Format as human-readable output
```

---

## 🚀 Layer 4: Kafka Protocol (Binary)

### Kafka Connection & Protocol

```
TCP Connection to Kafka (port 9092):
─────────────────────────────────────

Producer connects to broker:
1. TCP SYN handshake (3-way)
2. SASL authentication (if enabled)
3. Send ApiVersionsRequest
4. Receive ApiVersionsResponse
5. MetadataRequest → MetadataResponse
6. ProduceRequest → ProduceResponse

Latency breakdown:
├─ TCP handshake: 1-5ms
├─ Metadata request: 2-10ms
└─ Produce request: 5-20ms
   Total: 8-35ms per message
```

### Kafka Message Format (Binary)

```
Producer sends batch:
─────────────────────

RequestHeader:
┌─────────────────────────────────────┐
│ size (4 bytes, big-endian)          │
│ ├─ Total size of request            │
│ └─ 450 bytes (example)              │
├─────────────────────────────────────┤
│ apiKey (2 bytes)                    │
│ ├─ 0 = ProduceRequest               │
├─────────────────────────────────────┤
│ apiVersion (2 bytes)                │
│ ├─ 7 (Kafka 2.5+)                   │
├─────────────────────────────────────┤
│ correlationId (4 bytes)             │
│ ├─ Unique ID for matching response  │
├─────────────────────────────────────┤
│ clientId (2 + N bytes)              │
│ ├─ Length: 2 bytes                  │
│ ├─ Data: "cdc-producer" (12 bytes)  │
└─────────────────────────────────────┘

ProduceRequest Body:
┌─────────────────────────────────────┐
│ acks (2 bytes, big-endian)          │
│ ├─ 0: no ack                        │
│ ├─ 1: leader ack (default)          │
│ ├─ -1: all in-sync replicas         │
├─────────────────────────────────────┤
│ timeout (4 bytes): 30000 (30 sec)   │
├─────────────────────────────────────┤
│ topicArray (array)                  │
│ ├─ numTopics (4 bytes): 1           │
│ ├─ Topic 1:                         │
│ │  ├─ name: "postgres-cdc"         │
│ │  ├─ partitionArray:               │
│ │  │  ├─ numPartitions: 1           │
│ │  │  └─ partition 0:               │
│ │  │     ├─ index: 0                │
│ │  │     ├─ recordSet: RecordBatch  │
│ │  │     │  ├─ baseOffset: 1233     │
│ │  │     │  ├─ length: 400 bytes    │
│ │  │     │  ├─ partitionLeaderEpoch│
│ │  │     │  ├─ magic: 2             │
│ │  │     │  ├─ crc32: ...           │
│ │  │     │  ├─ attrs: ...           │
│ │  │     │  ├─ lastOffsetDelta: 0   │
│ │  │     │  ├─ firstTimestamp: ...  │
│ │  │     │  ├─ maxTimestamp: ...    │
│ │  │     │  ├─ producerId: ...      │
│ │  │     │  ├─ producerEpoch: ...   │
│ │  │     │  ├─ baseSequence: ...    │
│ │  │     │  ├─ numRecords: 1        │
│ │  │     │  └─ Records:             │
│ │  │     │     └─ Record 1:          │
│ │  │     │        ├─ keyLength: 20   │
│ │  │     │        ├─ key: "users-..." │
│ │  │     │        ├─ valueLength: 350│
│ │  │     │        ├─ value:          │
│ │  │     │        │  {               │
│ │  │     │        │    "type": "INSERT",
│ │  │     │        │    "table": "users",
│ │  │     │        │    "data": "...",
│ │  │     │        │    "timestamp": "..."
│ │  │     │        │  }               │
│ │  │     │        ├─ headers:        │
│ │  │     │        │  ├─ correlation-id:...
│ │  │     │        │  └─ ...          │
│ │  │     │        └─ ...             │
└─────────────────────────────────────┘

ACTUAL BYTES (hex dump):
─────────────────────────────────────

00 00 01 C2    <- size (450 bytes)
00 00          <- apiKey (ProduceRequest)
00 07          <- apiVersion (7)
00 00 12 34    <- correlationId
00 0D          <- clientId length (13)
63 64 63 2D 70... <- "cdc-producer"
00 01          <- acks (leader)
00 00 75 30    <- timeout (30000ms)
00 01          <- numTopics (1)
00 0E          <- topic name length (14)
70 6F 73 74 67... <- "postgres-cdc"
00 01          <- numPartitions (1)
00 00          <- partition 0
00 00 01 94    <- recordSet length (404 bytes)
...recordSet binary data...
```

### Kafka Broker Storage

```
Kafka partition files:
/var/kafka/data/postgres-cdc-0/

00000000000000001233.log       (log segment)
00000000000000001233.index     (offset index)
00000000000000001233.timeindex (timestamp index)
leader-epoch-checkpoint

Log Segment Layout (00000000000000001233.log):
┌─────────────────────────────────┐
│ RecordBatch 1 (1KB)             │
│ ├─ Offset: 1233                 │
│ └─ Records: 1 message           │
├─────────────────────────────────┤
│ RecordBatch 2 (950 bytes)       │
│ ├─ Offset: 1234                 │
│ └─ Records: 1 message           │
├─────────────────────────────────┤
│ RecordBatch 3 (1.2KB)           │
│ ├─ Offset: 1235                 │
│ └─ Records: 1 message           │
└─────────────────────────────────┘

Offset Index (00000000000000001233.index):
─────────────────────────────────────────
8-byte entries (mmap'd):
┌──────────────┬──────────────┐
│ Offset       │ Position     │
├──────────────┼──────────────┤
│ 1233         │ 0            │
│ 1234         │ 1024         │
│ 1235         │ 1974         │
└──────────────┴──────────────┘

Binary format (each entry):
├─ Offset (4 bytes, big-endian): 0x000004D3 (1235)
└─ Position (4 bytes, big-endian): 0x000007B6 (1974)

Time Index (00000000000000001233.timeindex):
─────────────────────────────────────────────
Similar structure but maps timestamps to offsets.
```

### Consumer Offset Tracking

```
__consumer_offsets topic (Kafka internal):
Stores consumer group positions

Offset commit message:
┌────────────────────────────────────────┐
│ Group: "cdc-consumer-group"            │
│ Topic: "postgres-cdc"                  │
│ Partition: 0                           │
│ Offset: 1233                           │
│ Timestamp: 1734779844000 (ms)          │
│ Metadata: ""                           │
└────────────────────────────────────────┘

Memory layout:
Group ID length (2): 0x00 0x14 (20)
Group ID (20): "cdc-consumer-group"
Topic length (2): 0x00 0x0E (14)
Topic: "postgres-cdc"
Partition (4 big-endian): 0x00000000
Offset (8 big-endian): 0x00000000000004D1 (1233)
...

On consumer crash/restart:
1. Consumer group seeks to offset from __consumer_offsets
2. Resumes from NEXT message after committed offset
3. No message loss, no re-processing
```

---

## 🔎 Layer 5: Elasticsearch REST API & Binary Storage

### HTTP REST Request to Elasticsearch

```
POST /postgres-cdc-users-2026-12-20/_doc HTTP/1.1
Host: localhost:9200
Content-Type: application/json
Content-Length: 420

{
  "type": "INSERT",
  "table": "users",
  "data": "table public.users: INSERT: ...",
  "timestamp": "2026-12-20T14:17:43.959Z",
  "@timestamp": "2026-12-20T14:17:44.085Z"
}

HTTP Response (201 Created):
─────────────────────────────

HTTP/1.1 201 Created
content-type: application/json; charset=UTF-8
content-length: 180

{
  "_index": "postgres-cdc-users-2026-12-20",
  "_id": "pq7Qk6IByO6FTbgyy-Wd",
  "_version": 1,
  "result": "created",
  "_shards": {
    "total": 2,
    "successful": 1,
    "failed": 0
  },
  "_seq_no": 1234,
  "_primary_term": 1,
  "status": 201
}
```

### Elasticsearch Inverted Index (Binary)

```
Document indexed in Elasticsearch:
─────────────────────────────────

Document ID: "pq7Qk6IByO6FTbgyy-Wd"

Fields:
├─ type: "INSERT" (keyword)
├─ table: "users" (keyword)
├─ data: "table public.users: ..." (text)
├─ timestamp: 1734779843959 (date/long)
└─ @timestamp: 1734779844085 (date/long)

Lucene Segment Storage (binary):
/data/elasticsearch/nodes/0/indices/abc123/0/index/

Files:
├─ _0.cfe          (compound file)
├─ _0.cfs          (segment file)
├─ _0.si           (segment info)
├─ segments_N      (segment listing)
└─ write.lock      (write lock)

Compound File (_0.cfe):
─────────────────────

Segments:
├─ _0.fnm          (field names)
├─ _0.fdx          (field data index)
├─ _0.fdt          (field data)
├─ _0.tii          (term dictionary index)
├─ _0.tim          (term dictionary)
├─ _0.tip          (term index)
├─ _0.frq          (frequencies)
├─ _0.prx          (positions)
├─ _0.nvd          (norms data)
├─ _0.nvm          (norms meta)
├─ _0.tvx          (term vectors index)
├─ _0.tvd          (term vectors data)
├─ _0.tvf          (term vectors fields)
└─ _0.nvdl         (numeric doc values)

Field Data Index (_0.fdx):
┌──────────┬──────────┐
│ Doc ID   │ Offset   │
├──────────┼──────────┤
│ 0        │ 0        │
│ 1        │ 2048     │
│ 2        │ 4096     │
└──────────┴──────────┘

Term Dictionary (_0.tim):
┌──────────┬──────────┬────────────┐
│ Term     │ Freq     │ Positions  │
├──────────┼──────────┼────────────┤
│ INSERT   │ 1        │ [0]        │
│ users    │ 1        │ [1]        │
│ table    │ 1        │ [2]        │
│ public   │ 1        │ [3]        │
└──────────┴──────────┴────────────┘

Inverted Index:
─────────────

Term "INSERT":
├─ Docs: [0, 5, 12]
├─ Frequencies: [1, 1, 1]
└─ Positions: [[0], [0], [0]]

Term "users":
├─ Docs: [0, 1, 3]
├─ Frequencies: [1, 1, 1]
└─ Positions: [[1], [1], [1]]

Query Search:
When you search for "type:INSERT":
1. Lookup term "INSERT" in dictionary
2. Get doc IDs: [0, 5, 12]
3. Fetch field values for these docs
4. Return matching documents
```

---

## 🔄 Layer 6: JavaScript Serialization (Node.js)

### JSON.stringify() Performance

```
Node.js JSON encoding:

Object in memory:
{
  type: "INSERT",
  table: "users", 
  data: "table public.users: INSERT: id[integer]:5 ...",
  timestamp: "2026-12-20T14:17:43.959Z"
}

Memory layout (V8 engine):
─────────────────────────

Object pointer: 0x7f1234567890
├─ Hidden class: 0x7f1234000000
├─ Properties:
│  ├─ type (string):
│  │  ├─ Pointer: 0x7f1234567900
│  │  ├─ Length: 6 (UTF-16 chars)
│  │  └─ Data: "INSERT"
│  ├─ table (string):
│  │  ├─ Pointer: 0x7f1234567910
│  │  ├─ Length: 5
│  │  └─ Data: "users"
│  ├─ data (string):
│  │  ├─ Pointer: 0x7f1234567920
│  │  ├─ Length: 128
│  │  └─ Data: "table public.users: ..."
│  └─ timestamp (string):
│     ├─ Pointer: 0x7f1234567930
│     ├─ Length: 24
│     └─ Data: "2026-12-20T14:17:43.959Z"
└─ GC info: (generation, size, refs)

JSON.stringify() process:
1. Walk object graph
2. Encode strings to UTF-8
3. Add quotes and colons
4. Convert to buffer

Result (UTF-8 bytes):
─────────────────────

7B 20 22 74 79 70 65 22    -> { "type"
3A 20 22 49 4E 53 45 52    -> : "INSER
54 22 2C 20 22 74 61 62    -> T", "tab
6C 65 22 3A 20 22 75 73    -> le": "us
65 72 73 22 2C 20 22 64    -> ers", "d
61 74 61 22 3A 20 22 74    -> ata": "t
61 62 6C 65 20 70 75 62    -> able pub
6C 69 63 2E 75 73 65 72    -> lic.user
...

Total bytes: 350 (compressed from memory representation)
Compression ratio: 60% (memory:bytes)
```

### Express.js Request Parsing

```
HTTP Request arrives at port 3000:
TCP buffer: 
[POST /api/users HTTP/1.1\r\n...]

Express middleware stack:
1. bodyParser.json()
   ├─ Read from TCP socket
   ├─ Buffer until \r\n\r\n (headers complete)
   ├─ Read Content-Length: 50
   ├─ Buffer 50 bytes for body
   ├─ Call JSON.parse() on buffer
   └─ Result: JavaScript object
   
2. req.body now contains:
   {
     name: "Alice",
     email: "alice@example.com"
   }
   
3. Route handler called
   app.post('/api/users', (req, res) => {
     const { name, email } = req.body;  // Via destructuring
   })

Memory representation in V8:
req.body object: 0x7f1234568000
├─ name (string):
│  ├─ Pointer: 0x7f1234568100
│  ├─ Bytes (UTF-16 LE): 41 00 6C 00 69 00 63 00 65 00
│  └─ Decoded: "Alice"
└─ email (string):
   ├─ Pointer: 0x7f1234568200
   └─ Data: "alice@example.com"
```

---

## 💾 Layer 7: PostgreSQL Driver (node-postgres)

### SQL Query Execution

```
pgClient.query(
  'INSERT INTO users (name, email) VALUES ($1, $2) RETURNING *',
  ['Alice', 'alice@example.com']
)

Steps:
1. Protocol: Extended Query (Postgres protocol v3)
   
2. Parse message:
   ├─ Message type: 'P' (0x50)
   ├─ Length: 65 bytes
   ├─ Statement name: "" (unnamed)
   ├─ Query: "INSERT INTO users (name, email) VALUES ($1, $2) RETURNING *"
   └─ Parameter types: []
   
   Binary representation:
   50 00 00 00 41    <- Message type P, length 65
   00                <- statement name (empty)
   49 4E 53 45 52... <- query string (ASCII)
   00 00             <- zero parameter types

3. Bind message:
   ├─ Message type: 'B' (0x42)
   ├─ Portal name: ""
   ├─ Statement name: ""
   ├─ Parameter format codes: [0] (text)
   ├─ Parameters:
   │  ├─ $1 length: 5 (0x00 0x05)
   │  ├─ $1 value: "Alice" (41 6C 69 63 65)
   │  ├─ $2 length: 18
   │  └─ $2 value: "alice@example.com"
   └─ Result format codes: [0] (text)
   
   Binary representation:
   42 00 00 00 XX    <- Message type B, length
   00                <- portal name (empty)
   00                <- statement name (empty)
   00 00             <- 0 format codes (text mode)
   00 02             <- 2 parameters
   00 00 00 05       <- $1 length (5)
   41 6C 69 63 65    <- $1 value "Alice"
   00 00 00 12       <- $2 length (18)
   61 6C 69 63 65... <- $2 value "alice@example.com"
   00 00             <- 0 result format codes (text mode)

4. Execute message:
   ├─ Message type: 'E' (0x45)
   ├─ Portal name: ""
   └─ Max rows: 0 (all rows)
   
   42 00 00 00 09    <- Message type E, length 9
   00                <- portal name
   00 00 00 00       <- max rows (0 = all)

5. Sync message:
   ├─ Message type: 'S' (0x53)
   └─ Marks end of command batch
   
   53 00 00 00 04    <- Message type S, length 4

6. Backend responses:
   ├─ ParseComplete (1 message)
   ├─ BindComplete (1 message)
   ├─ RowDescription (1 message, describes output)
   ├─ DataRow (1 message per returned row)
   │  └─ Contains new user: id=5, name=Alice, ...
   ├─ CommandComplete (command finished)
   └─ ReadyForQuery (ready for next command)
```

### Result Deserialization

```
DataRow message from PostgreSQL:
─────────────────────────────

Message type: 'D' (0x44)
Message format:
44 00 00 00 XX    <- type D, length
00 05             <- 5 columns

Column 1 (id):
00 00 00 01       <- length: 1 byte
35                <- "5" (ASCII 0x35)

Column 2 (name):
00 00 00 05       <- length: 5 bytes
41 6C 69 63 65    <- "Alice"

Column 3 (email):
00 00 00 12       <- length: 18 bytes
61 6C 69 63 65... <- "alice@example.com"

Column 4 (created_at):
00 00 00 1B       <- length: 27 bytes
32 30 32 36 2D... <- "2026-12-20 14:17:43.882884"

Column 5 (updated_at):
00 00 00 1B       <- length: 27 bytes
32 30 32 36 2D... <- "2026-12-20 14:17:43.882884"

Node.js pg driver deserialization:
─────────────────────────────────

for each column:
  1. Read 4-byte length
  2. Read that many bytes
  3. Decode using column type parser
  4. Store in result object

TypeParsers (default):
├─ INT4: parseInt(string, 10) -> 5
├─ VARCHAR: string -> "Alice"
├─ TIMESTAMP: parseTimestamp(string) -> Date
└─ ...

Result object in V8:
{
  id: 5 (Number, 64-bit IEEE 754),
  name: "Alice" (String, UTF-16),
  email: "alice@example.com" (String),
  created_at: Date(1734779863882),
  updated_at: Date(1734779863882)
}
```

---

## 📊 Layer 8: System I/O & Buffering

### Buffer Management

```
System Call Stack:

User code:        await pgClient.query(...)
                  ↓
libuv (Node.js):  uv_write() -> kernel buffer
                  ↓
Kernel:           TCP send buffer (SO_SNDBUF)
                  │
                  ├─ Default: 128KB
                  ├─ Application data: 350 bytes
                  └─ Coalesced with other packets
                  ↓
Network Driver:   TCP segment (MTU: 1500 bytes)
                  │
                  ├─ TCP header: 20 bytes
                  ├─ IP header: 20 bytes
                  └─ Payload: 1460 bytes
                  ↓
Physical Link:    Sent on wire at link speed
                  ├─ GigaEthernet: 1Gbps
                  ├─ Latency: ~100μs per packet
                  └─ 1500 bytes @ 1Gbps: 12μs transmission time
                  ↓
Receiving End:    TCP receive buffer (SO_RCVBUF)
                  │
                  ├─ Default: 128KB
                  ├─ ACK sent back
                  └─ Data copied to application buffer
                  ↓
PostgreSQL:       Receives TCP data
                  │
                  ├─ 350 bytes in buffer
                  ├─ Parse frontend message
                  └─ Process query
                  ↓
Operating System: fsync() to WAL file
                  │
                  ├─ Kernel page cache
                  ├─ Physical disk write
                  └─ Latency: 1-10ms (SSD)
```

---

## ⚡ Performance Analysis: End-to-End

```
Operation: INSERT user "Alice"
─────────────────────────────

Timing Breakdown (milliseconds):

USER ACTION
│
├─ [0.0ms] Click button
│
├─ [5.0ms] Network latency (TCP, localhost)
│  │
│  ├─ Browser → API (127.0.0.1)
│  ├─ TCP handshake: 1ms
│  └─ HTTP request: 4ms
│
├─ [5.5ms] Express parsing
│  │
│  ├─ bodyParser.json(): 0.3ms
│  └─ Route match: 0.2ms
│
├─ [10.0ms] PostgreSQL query execution
│  │
│  ├─ Query parser: 1ms
│  ├─ Planner: 2ms
│  ├─ Executor: 5ms
│  └─ Row serialization: 2ms
│
├─ [15.0ms] PostgreSQL commit
│  │
│  ├─ WAL write: 2ms
│  ├─ WAL fsync: 5ms
│  ├─ Heap write: 3ms
│  └─ COMMIT recorded: 2ms
│
├─ [20.0ms] Response sent to browser
│  │
│  ├─ Serialization: 1ms
│  ├─ TCP send: 1ms
│  ├─ Browser receive: 1ms
│  └─ Parse JSON: 1ms
│
└─ [22.0ms] User sees result
   │
   ├─ DOM update: 2ms
   ├─ Browser render: 20-50ms (usually slower)
   └─ User perceives: instant (~100ms threshold)

TOTAL TO USER: ~40-70ms (feels instant)

CDC PIPELINE (Background):
─────────────────────────

├─ [0-5000ms] Producer polls WAL
│  │
│  ├─ Query pg_logical_slot_get_changes()
│  │  ├─ Lock replication slot: 1ms
│  │  ├─ Read WAL records: 2ms
│  │  ├─ Decode with test_decoding: 5ms
│  │  └─ Format output: 2ms
│  │
│  └─ 1-10 messages queued
│
├─ [5050-5100ms] Producer sends to Kafka
│  │
│  ├─ Kafka handshake: 2ms
│  ├─ Serialize message: 1ms
│  ├─ Send batch: 5ms
│  └─ Receive ack: 10ms
│
├─ [5100-5200ms] Consumer processes
│  │
│  ├─ Kafka poll: 10ms (wait for message)
│  ├─ Deserialize: 2ms
│  ├─ Create ES index: 5ms
│  ├─ Index document: 20ms
│  └─ Commit offset: 5ms
│
└─ [5200ms] Document searchable in ES

TOTAL END-TO-END: ~5.2 seconds
(Includes 5-second producer poll cycle)
```

---

## 🔍 Data Type Sizes

```
PostgreSQL Type Storage:
─────────────────────

integer: 4 bytes
  Range: -2,147,483,648 to 2,147,483,647
  Example: 5 → 0x00 0x00 0x00 0x05

bigint: 8 bytes
  Range: -(2^63) to (2^63-1)
  
smallint: 2 bytes
  Range: -32,768 to 32,767

numeric: variable (4+ bytes)
  Example: 300.50 → 0x00 0x00 0x00 0x03 0x01 0x2C 0x32

text/varchar: variable length
  Format: 4-byte length prefix + UTF-8 data
  Example: "Alice" → 0x00 0x00 0x00 0x05 + "Alice"
  Max length: 1 GB (rarely needed)

timestamp: 8 bytes
  Microseconds since 2000-01-01 00:00:00 UTC
  Example: 2026-12-20 14:17:43 → microseconds value
  Binary: 0x00 0x2F 0x5D 0x0C 0x2D 0x1B 0x28 0x00

boolean: 1 byte
  0x00 = false
  0x01 = true

JSON: variable length
  Stored as JSONB (binary JSON)
  First byte: type indicator (0x01 = object)
  Then: compact binary representation
  
UUID: 16 bytes (fixed)
  Binary form of UUID GUID
  Example: 550e8400-e29b-41d4-a716-446655440000
  
date: 4 bytes
  Days since 2000-01-01
  Example: 2026-12-20 → 9850 days
```

This is the **truly low-level breakdown** of how every component works at the binary/system level! 🔬

