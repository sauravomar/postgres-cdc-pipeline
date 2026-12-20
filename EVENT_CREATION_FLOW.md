# What Happens When An Event Gets Created in PostgreSQL Table

## 🎬 **Complete Journey of a Single INSERT Operation**

### **Example: Creating a User Named "Alice"**

```
┌────────────────────────────────────────────────────────────────┐
│                    1️⃣ USER CLICKS BUTTON IN DASHBOARD          │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  Dashboard Form:                                              │
│  ┌─────────────────────────────────────────────────────┐     │
│  │  Enter Name: "Alice"                                │     │
│  │  Enter Email: "alice@example.com"                   │     │
│  │  Click: [🚀 Create User]                           │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  JavaScript Event Handler Triggered:                          │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ onClick → handleAddUser()                           │     │
│  │   ├─ Validate inputs                                │     │
│  │   ├─ Show loading state                             │     │
│  │   └─ Call axios.post()                              │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓
                     [HTTP REQUEST]
            POST http://localhost:3000/api/users
            Content-Type: application/json
            
            {
              "name": "Alice",
              "email": "alice@example.com"
            }
                            ↓

┌────────────────────────────────────────────────────────────────┐
│          2️⃣ EXPRESS API SERVER RECEIVES REQUEST               │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  File: api-server.js                                          │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ app.post('/api/users', async (req, res) => {       │     │
│  │   const { name, email } = req.body;                │     │
│  │   // ✓ Received: name="Alice", email="alice@..."   │     │
│  │                                                     │     │
│  │   try {                                             │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓
                   [DATABASE QUERY]
                    pgClient.query()
                            ↓

┌────────────────────────────────────────────────────────────────┐
│        3️⃣ POSTGRESQL EXECUTES INSERT STATEMENT               │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  SQL Query:                                                   │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ INSERT INTO users (name, email)                     │     │
│  │ VALUES ($1, $2)                                     │     │
│  │ RETURNING *                                         │     │
│  │                                                     │     │
│  │ Parameters:                                         │     │
│  │  $1 = "Alice"                                       │     │
│  │  $2 = "alice@example.com"                           │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  PostgreSQL Internal Process:                                 │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ 1. Lock table                                       │     │
│  │ 2. Find max ID: 4 → New ID = 5                      │     │
│  │ 3. Set timestamps:                                  │     │
│  │    created_at = NOW()                               │     │
│  │    updated_at = NOW()                               │     │
│  │ 4. Create new row:                                  │     │
│  │    id=5, name='Alice', email='alice@...',           │     │
│  │    created_at=2026-12-20 14:17:43.882884,           │     │
│  │    updated_at=2026-12-20 14:17:43.882884            │     │
│  │ 5. Write to memory buffer                           │     │
│  │ 6. Unlock table                                     │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  BEFORE WRITING TO DISK ⚡ VERY IMPORTANT:                   │
│  Write to Write-Ahead Log (WAL) first!                       │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   4️⃣ POSTGRESQL WRITES TO WRITE-AHEAD LOG (WAL)              │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  File: /var/lib/postgresql/data/pg_wal/000000010000000000000001
│                                                                │
│  WAL Entry (Binary format):                                   │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ LSN: 0/01234567                                     │     │
│  │ XID: 12345        (Transaction ID)                  │     │
│  │ RMGR: Heap        (Heap Manager)                    │     │
│  │ INFO: INSERT      (Operation type)                  │     │
│  │                                                     │     │
│  │ Data:                                               │     │
│  │  - Database OID: 16384                              │     │
│  │  - Table OID: 16385                                 │     │
│  │  - Relation ID: users                               │     │
│  │  - Page: 0, Offset: 10 (physical location)          │     │
│  │                                                     │     │
│  │ Row Data:                                           │     │
│  │  - Column 1 (id): 5                                 │     │
│  │  - Column 2 (name): "Alice" (8 bytes)               │     │
│  │  - Column 3 (email): "alice@example.com" (22 bytes) │     │
│  │  - Column 4 (created_at): timestamp                 │     │
│  │  - Column 5 (updated_at): timestamp                 │     │
│  │                                                     │     │
│  │ Timestamp: 2026-12-20 14:17:43.959884 UTC           │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  What is WAL?                                                 │
│  - Append-only log of ALL database changes                    │
│  - Sequential writes (very fast!)                             │
│  - Written BEFORE data blocks                                 │
│  - Ensures durability (crash recovery)                        │
│  - Required for replication                                   │
│                                                                │
│  FSYNC (Force Sync):                                          │
│  - WAL flushed to disk: ✓                                     │
│  - Guaranteed durable ✓                                       │
│  - PostgreSQL confirms INSERT complete ✓                      │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   5️⃣ POSTGRESQL WRITES DATA TO HEAP (Actual table file)      │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  File: /var/lib/postgresql/data/base/16384/16385             │
│                                                                │
│  Heap Page (8KB):                                             │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ [Page Header]                                       │     │
│  │  ├─ pd_lsn: 0/01234567 (Last WAL LSN)               │     │
│  │  ├─ pd_checksum: ...                                │     │
│  │  └─ pd_linp: pointers to rows                       │     │
│  │                                                     │     │
│  │ [Row Data - New Row]                                │     │
│  │  id=5|Alice|alice@...|timestamp|timestamp           │     │
│  │  Offset 10, Length 128 bytes                        │     │
│  │                                                     │     │
│  │ [Free Space]                                        │     │
│  │  7872 bytes available                               │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   6️⃣ TRANSACTION COMMITS (INSERT complete in PostgreSQL)     │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  COMMIT Entry in WAL:                                         │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ RMGR: Transaction (XLOG)                            │     │
│  │ INFO: COMMIT                                        │     │
│  │ XID: 12345                                          │     │
│  │ Timestamp: 2026-12-20 14:17:43.959884               │     │
│  │                                                     │     │
│  │ → Signals: Row is permanently stored ✓              │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  API Server Receives Response:                               │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ {                                                   │     │
│  │   id: 5,                                            │     │
│  │   name: "Alice",                                    │     │
│  │   email: "alice@example.com",                       │     │
│  │   created_at: "2026-12-20T14:17:43.882884",        │     │
│  │   updated_at: "2026-12-20T14:17:43.882884"         │     │
│  │ }                                                   │     │
│  │                                                     │     │
│  │ Row is now PERSISTED ✓                              │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   7️⃣ API RECORDS EVENT IN-MEMORY LOG                         │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  File: api-server.js (function: addEvent)                     │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ addEvent({                                          │     │
│  │   operation: 'INSERT',                              │     │
│  │   table: 'users',                                   │     │
│  │   data: {                                           │     │
│  │     id: 5,                                          │     │
│  │     name: 'Alice',                                  │     │
│  │     email: 'alice@example.com',                     │     │
│  │     created_at: '2026-12-20T14:17:43.882884',      │     │
│  │     updated_at: '2026-12-20T14:17:43.882884'       │     │
│  │   },                                                │     │
│  │   status: 'pending',                                │     │
│  │   createdAt: '2026-12-20T14:17:43.959Z'            │     │
│  │ })                                                  │     │
│  │                                                     │     │
│  │ Event Log (in memory):                              │     │
│  │ [0] = {id: 123456789, operation: INSERT, ...}      │     │
│  │                                                     │     │
│  │ Used for: Dashboard event display                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Time so far: ~30ms ⏱️                                        │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓
                   [API RESPONSE]
            201 Created
            {
              "success": true,
              "data": {id: 5, name: "Alice", ...}
            }
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   8️⃣ DASHBOARD RECEIVES RESPONSE                             │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  UI Handler:                                                  │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ await axios.post('/api/users', {name, email})      │     │
│  │                                                     │     │
│  │ // Success!                                         │     │
│  │ showToast('User created successfully!');            │     │
│  │ setUserForm({ name: '', email: '' });              │     │
│  │ await loadData();  // Refresh                        │     │
│  │                                                     │     │
│  │ // Update state                                     │     │
│  │ users = [...users, newUser]                         │     │
│  │                                                     │     │
│  │ // Update table                                     │     │
│  │ updateUsersTable();                                 │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  User sees: Toast notification "✓ User created successfully!" │
│  User sees: New row in Users table                            │
│                                                                │
│  Time so far: ~100ms ⏱️                                       │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓
                    [BACKGROUND PROCESS]
            🎬 CDC PIPELINE KICKS IN (Producer)
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   9️⃣ PRODUCER SERVICE POLLS POSTGRESQL WAL                   │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  File: src/producer.js                                        │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ setInterval(async () => {                           │     │
│  │   const changes = await getWALChanges();            │     │
│  │   if (changes.length > 0) {                         │     │
│  │     for (const change of changes) {                │     │
│  │       const events = parseWALData(change.data);    │     │
│  │       if (events.length > 0) {                     │     │
│  │         await sendToKafka(events);                 │     │
│  │       }                                             │     │
│  │     }                                               │     │
│  │   }                                                 │     │
│  │ }, 5000);  // Every 5 seconds                       │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  PostgreSQL Function Called:                                  │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ SELECT lsn, xid, data FROM                          │     │
│  │   pg_logical_slot_get_changes('cdc_slot', NULL, NULL)   │
│  │                                                     │     │
│  │ Returns:                                            │     │
│  │ [                                                   │     │
│  │   {                                                 │     │
│  │     lsn: "0/01234567",                              │     │
│  │     xid: 12345,                                     │     │
│  │     data: "table public.users: INSERT: "            │     │
│  │            "id[integer]:5 "                         │     │
│  │            "name[text]:'Alice' "                    │     │
│  │            "email[text]:'alice@...' "               │     │
│  │            "created_at[timestamp]:... "             │     │
│  │            "updated_at[timestamp]:..."              │     │
│  │   }                                                 │     │
│  │ ]                                                   │     │
│  │                                                     │     │
│  │ NOTE: This is the DECODED WAL entry!                │     │
│  │ Binary WAL was decoded by: test_decoding decoder    │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Replication Slot Status:                                     │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ slot_name:  cdc_slot                                │     │
│  │ slot_type:  logical                                 │     │
│  │ plugin:     test_decoding                           │     │
│  │ confirmed_flush_lsn: 0/01234567                     │     │
│  │ → Tracks: "I've decoded up to this point"          │     │
│  │ → Prevents: Re-decoding same WAL                    │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Time since INSERT: ~5-100ms (next 5s poll cycle)            │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   🔟 PRODUCER PARSES WAL DATA                                 │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  Parse Function:                                              │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ function parseWALData(data) {                       │     │
│  │   const lines = data.split('\n');                   │     │
│  │                                                     │     │
│  │   for (const line of lines) {                       │     │
│  │     if (line.includes('INSERT')) {                  │     │
│  │       const event = {                               │     │
│  │         type: 'INSERT',                             │     │
│  │         table: extractTable(line),  // 'users'      │     │
│  │         data: line,                                 │     │
│  │         timestamp: new Date().toISOString()         │     │
│  │       };                                            │     │
│  │       events.push(event);                           │     │
│  │     }                                               │     │
│  │   }                                                 │     │
│  │                                                     │     │
│  │   return events;  // Array of parsed events         │     │
│  │ }                                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Parsed Event:                                                │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ {                                                   │     │
│  │   "type": "INSERT",                                 │     │
│  │   "table": "public",                                │     │
│  │   "data": "table public.users: INSERT: "            │     │
│  │            "id[integer]:5 "                         │     │
│  │            "name[text]:'Alice' ...",                │     │
│  │   "timestamp": "2026-12-20T14:17:43.959Z"          │     │
│  │ }                                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   1️⃣1️⃣ PRODUCER SENDS TO KAFKA                               │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  Kafka Producer Code:                                         │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ await producer.send({                               │     │
│  │   topic: 'postgres-cdc',                            │     │
│  │   messages: [                                       │     │
│  │     {                                               │     │
│  │       key: 'users-' + Date.now(),                   │     │
│  │       value: JSON.stringify({                       │     │
│  │         "type": "INSERT",                           │     │
│  │         "table": "public",                          │     │
│  │         "data": "...",                              │     │
│  │         "timestamp": "2026-12-20T14:17:43.959Z"    │     │
│  │       }),                                           │     │
│  │       headers: {                                    │     │
│  │         'correlation-id': 'users-2026-12-20T...'   │     │
│  │       }                                             │     │
│  │     }                                               │     │
│  │   ]                                                 │     │
│  │ })                                                  │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  What Kafka Does:                                             │
│  1. Receive message from producer                             │
│  2. Add timestamp: 2026-12-20T14:17:44.000Z (Kafka time)     │
│  3. Assign offset: 1234 (sequential in partition)             │
│  4. Write to disk (durable)                                   │
│  5. Replicate (if configured)                                 │
│  6. Return ACK to producer                                    │
│                                                                │
│  Kafka Topic State:                                           │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ Topic: postgres-cdc                                 │     │
│  │ Partition: 0                                        │     │
│  │                                                     │     │
│  │ Offset 1232:                                        │     │
│  │  ├─ type: INSERT                                    │     │
│  │  ├─ table: users                                    │     │
│  │  └─ timestamp: 2026-12-20T14:17:43.959Z            │     │
│  │                                                     │     │
│  │ Offset 1233:                                        │     │
│  │  ├─ type: INSERT                                    │     │
│  │  ├─ table: users                                    │     │
│  │  └─ timestamp: 2026-12-20T14:17:43.959Z    👈 OUR MESSAGE
│  │                                                     │     │
│  │ [Next message slot: Offset 1234 waiting...]        │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Time so far: ~150ms ⏱️                                       │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   1️⃣2️⃣ CONSUMER SERVICE RECEIVES MESSAGE                      │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  Consumer is Subscribed:                                      │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ await consumer.subscribe({                          │     │
│  │   topic: 'postgres-cdc',                            │     │
│  │   fromBeginning: false  // Only new messages        │     │
│  │ });                                                 │     │
│  │                                                     │     │
│  │ await consumer.run({                                │     │
│  │   eachMessage: async ({topic, partition, message}) => {
│  │     // MESSAGE RECEIVED! 🎉                         │     │
│  │     const event = JSON.parse(message.value);       │     │
│  │                                                     │     │
│  │     await handleMessage(event);                     │     │
│  │   }                                                 │     │
│  │ });                                                 │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Message Received:                                            │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ {                                                   │     │
│  │   topic: 'postgres-cdc',                            │     │
│  │   partition: 0,                                     │     │
│  │   offset: 1233,                                     │     │
│  │   timestamp: 1734779844000,                         │     │
│  │   key: 'users-1734779843959',                       │     │
│  │   value: '{"type":"INSERT", "table":"public", ...}',
│  │   headers: {...},                                   │     │
│  │   size: 450                                         │     │
│  │ }                                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   1️⃣3️⃣ CONSUMER PARSES MESSAGE & INDEXES TO ES               │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  handleMessage Function:                                      │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ async function handleMessage(message) {             │     │
│  │   try {                                             │     │
│  │     const event = JSON.parse(message.value);       │     │
│  │                                                     │     │
│  │     // Log it                                       │     │
│  │     logger.debug({event}, 'Processing event');     │     │
│  │                                                     │     │
│  │     // Index to Elasticsearch                       │     │
│  │     await indexToElasticsearch(event);              │     │
│  │   } catch (error) {                                 │     │
│  │     logger.error({error, message}, 'Error');       │     │
│  │     // ⚠️ Don't rethrow - continue processing       │     │
│  │   }                                                 │     │
│  │ }                                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  indexToElasticsearch Function:                               │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ async function indexToElasticsearch(event) {        │     │
│  │   const indexName = `postgres-cdc-` +              │     │
│  │     `${event.table.toLowerCase()}-` +              │     │
│  │     `${new Date().toISOString().split('T')[0]}`;   │     │
│  │                                                     │     │
│  │   // indexName = "postgres-cdc-public-2026-12-20" │     │
│  │                                                     │     │
│  │   // Ensure index exists                            │     │
│  │   await ensureIndexExists(indexName);               │     │
│  │                                                     │     │
│  │   const document = {                                │     │
│  │     ...event,                                       │     │
│  │     '@timestamp': new Date().toISOString()         │     │
│  │   };                                                │     │
│  │                                                     │     │
│  │   const response = await esClient.index({          │     │
│  │     index: indexName,                               │     │
│  │     body: document                                  │     │
│  │   });                                               │     │
│  │                                                     │     │
│  │   logger.info({...}, 'Indexed document');          │     │
│  │                                                     │     │
│  │   return response;  // {_id: "...", ...}           │     │
│  │ }                                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Time so far: ~180ms ⏱️                                       │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   1️⃣4️⃣ ELASTICSEARCH INDEXES DOCUMENT                        │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  ES Indexing Process:                                         │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ PUT /postgres-cdc-public-2026-12-20/_doc/<id>      │     │
│  │                                                     │     │
│  │ {                                                   │     │
│  │   "type": "INSERT",                                 │     │
│  │   "table": "public",                                │     │
│  │   "data": "table public.users: INSERT: "            │     │
│  │            "id[integer]:5 "                         │     │
│  │            "name[text]:'Alice' "                    │     │
│  │            "email[text]:'alice@...' ...",           │     │
│  │   "timestamp": "2026-12-20T14:17:43.959Z",         │     │
│  │   "@timestamp": "2026-12-20T14:17:44.085Z"         │     │
│  │ }                                                   │     │
│  │                                                     │     │
│  │ 1. Find/create index: postgres-cdc-public-2026-12-20
│  │ 2. Generate ID: "pq7Qk6IByO6FTbgyy-Wd"             │     │
│  │ 3. Index document                                   │     │
│  │ 4. Add to inverted indices                          │     │
│  │ 5. Refresh shard                                    │     │
│  │ 6. Return success                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Elasticsearch Response:                                      │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ {                                                   │     │
│  │   "_index": "postgres-cdc-public-2026-12-20",      │     │
│  │   "_id": "pq7Qk6IByO6FTbgyy-Wd",                   │     │
│  │   "_version": 1,                                    │     │
│  │   "result": "created",                              │     │
│  │   "_shards": {                                      │     │
│  │     "total": 2,                                     │     │
│  │     "successful": 1,                                │     │
│  │     "failed": 0                                     │     │
│  │   },                                                │     │
│  │   "_seq_no": 1234,                                  │     │
│  │   "_primary_term": 1,                               │     │
│  │   "status": 201                                     │     │
│  │ }                                                   │     │
│  │                                                     │     │
│  │ ✓ Document indexed successfully!                    │     │
│  │ ✓ Now searchable via API or Kibana                  │     │
│  │ ✓ Searchable within milliseconds                    │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   1️⃣5️⃣ CONSUMER COMMITS OFFSET (Message processed)           │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  Auto-commit Offset:                                          │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ Consumer group: cdc-consumer-group                  │     │
│  │                                                     │     │
│  │ __consumer_offsets topic (Kafka internal):          │     │
│  │ [                                                   │     │
│  │   {                                                 │     │
│  │     "group": "cdc-consumer-group",                  │     │
│  │     "topic": "postgres-cdc",                        │     │
│  │     "partition": 0,                                 │     │
│  │     "offset": 1233,          👈 Processed up to here
│  │     "timestamp": 1734779844000                      │     │
│  │   }                                                 │     │
│  │ ]                                                   │     │
│  │                                                     │     │
│  │ What this means:                                    │     │
│  │ - "I've processed offset 1233"                      │     │
│  │ - "Next time, start from 1234"                      │     │
│  │ - "Don't reprocess this message"                    │     │
│  │ - "If I crash, resume from here"                    │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  Time so far: ~200ms ⏱️                                       │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   1️⃣6️⃣ DASHBOARD AUTO-REFRESHES (Every 2 seconds)            │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  Dashboard Auto-refresh Loop:                                 │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ setInterval(loadData, 2000);  // Every 2 seconds    │     │
│  │                                                     │     │
│  │ async function loadData() {                         │     │
│  │   const [                                           │     │
│  │     usersRes,     // GET /api/users                 │     │
│  │     ordersRes,    // GET /api/orders                │     │
│  │     eventsRes,    // GET /api/events                │     │
│  │     statsRes      // GET /api/stats                 │     │
│  │   ] = await Promise.all([...]);                     │     │
│  │                                                     │     │
│  │   // Update state with fresh data                   │     │
│  │   users = usersRes.data;                            │     │
│  │   events = eventsRes.data;                          │     │
│  │   stats = statsRes.data;                            │     │
│  │                                                     │     │
│  │   // Trigger re-render                              │     │
│  │   updateUI();                                       │     │
│  │ }                                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  API Responses Include New Data:                              │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ GET /api/users:                                     │     │
│  │ [                                                   │     │
│  │   {...existing users...},                           │     │
│  │   {                                      👈 NEW!
│  │     id: 5,                                          │     │
│  │     name: "Alice",                                  │     │
│  │     email: "alice@example.com",                     │     │
│  │     created_at: "2026-12-20T14:17:43.882884",      │     │
│  │     updated_at: "2026-12-20T14:17:43.882884"       │     │
│  │   }                                                 │     │
│  │ ]                                                   │     │
│  │                                                     │     │
│  │ GET /api/events:                                    │     │
│  │ [                                                   │     │
│  │   {                                                 │     │
│  │     id: "1734779843959",           👈 NEW EVENT!
│  │     operation: "INSERT",                            │     │
│  │     table: "users",                                 │     │
│  │     data: {...},                                    │     │
│  │     status: "pending",                              │     │
│  │     createdAt: "2026-12-20T14:17:43.959Z"          │     │
│  │   },                                                │     │
│  │   {...other events...}                              │     │
│  │ ]                                                   │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                            ↓

┌────────────────────────────────────────────────────────────────┐
│   1️⃣7️⃣ UI UPDATES DYNAMICALLY                                │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  updateUI() Function Updates:                                 │
│  ┌─────────────────────────────────────────────────────┐     │
│  │ 1. Update metrics:                                  │     │
│  │    - Users Count: 4 → 5 (animated)                 │     │
│  │    - Events Count: 42 → 43 (animated)              │     │
│  │                                                     │     │
│  │ 2. Update Users Table:                              │     │
│  │    - Insert new row at top                          │     │
│  │    - Highlight animation (fade-in)                  │     │
│  │    - Re-populate dropdown in Orders form            │     │
│  │                                                     │     │
│  │ 3. Update Event Timeline:                           │     │
│  │    - Prepend new event at top                       │     │
│  │    - Show: "INSERT into users"                      │     │
│  │    - Display stages: DB ✓ → Kafka ⏳ → ES ⏳       │     │
│  │                                                     │     │
│  │ 4. Update Charts:                                   │     │
│  │    - Recalculate event breakdown                    │     │
│  │    - Re-render doughnut chart                       │     │
│  │    - INSERT count increases                         │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  User Sees on Dashboard:                                      │
│  ┌─────────────────────────────────────────────────────┐     │
│  │                                                     │     │
│  │  DASHBOARD OVERVIEW:                                │     │
│  │  ┌────────┬────────┬────────┬─────────┐            │     │
│  │  │ Users  │ Orders │ Events │ Indexed │            │     │
│  │  │   5    │   12   │  43    │   65    │            │     │
│  │  └────────┴────────┴────────┴─────────┘            │     │
│  │                                                     │     │
│  │  USERS TABLE:                                       │     │
│  │  ┌────┬────────┬──────────────────┐               │     │
│  │  │ ID │ Name   │ Email            │               │     │
│  │  ├────┼────────┼──────────────────┤               │     │
│  │  │ 5  │ Alice  │ alice@example... │ ✨ NEW!       │     │
│  │  │ 4  │ Bob    │ bob@example...   │               │     │
│  │  │ 3  │ Charlie│ charlie@...      │               │     │
│  │  └────┴────────┴──────────────────┘               │     │
│  │                                                     │     │
│  │  EVENT LOG:                                         │     │
│  │  ┌────────────────────────────────────┐            │     │
│  │  │ 🟢 INSERT users                   │  ✨ NEW!   │     │
│  │  │ 2026-12-20 14:17:43               │            │     │
│  │  │ DB ✓ → Kafka ⏳ → ES ⏳           │            │     │
│  │  └────────────────────────────────────┘            │     │
│  │  {...other events...}                              │     │
│  │                                                     │     │
│  │  ANALYTICS CHART:                                   │     │
│  │  ┌───────────┐                                      │     │
│  │  │  INSERT 20│ ↑                                    │     │
│  │  │  UPDATE 15│                                     │     │
│  │  │  DELETE 8 │                                     │     │
│  │  └───────────┘                                      │     │
│  │                                                     │     │
│  └─────────────────────────────────────────────────────┘     │
│                                                                │
│  All changes visible within 2 seconds of INSERT! ⚡           │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

---

## 📊 **Complete Timeline: PostgreSQL INSERT → Elasticsearch Indexing**

```
Time (ms)    Event                                   Component
─────────────────────────────────────────────────────────────────
0            User clicks "Create User"               Dashboard
5            API receives POST request                Express API
15           SQL INSERT query sent                    API → PG
30           PostgreSQL inserts row                   PostgreSQL
31           WAL entry created (binary)               PostgreSQL
32           Transaction commits                      PostgreSQL
35           API records event in-memory              API
40           HTTP response sent to UI                 Express API
50           Dashboard receives response              Dashboard
60           UI shows toast notification              Dashboard
65           Dashboard re-renders table               Dashboard
100          User sees new row in table               Dashboard

200-5000     Producer polls WAL (next 5s cycle)       Producer
5050         Producer gets WAL changes                PostgreSQL
5070         Producer parses data                     Producer
5090         Producer sends to Kafka                  Kafka
5110         Kafka stores message                     Kafka
5120         Consumer receives message                Consumer
5140         Consumer parses message                  Consumer
5160         Consumer sends to ES                     Elasticsearch
5180         ES indexes document                      Elasticsearch
5200         Consumer commits offset                  Kafka
5210         ES document searchable                   Elasticsearch

10000        Dashboard refresh cycle                  Dashboard
10010        Dashboard fetches events                 API
10020        Dashboard receives updated events       Dashboard
10030        Dashboard shows new event in timeline    Dashboard

─────────────────────────────────────────────────────────────────
Total End-to-End: ~10 seconds (from INSERT to ES searchable)
(Includes waiting for next 5-second producer poll)

If producer polled immediately: ~200ms
```

---

## ✨ **What You're Actually Seeing**

When you create a user and see it immediately in the dashboard:

```
1. ✓ Instant: Row appears in PostgreSQL ✓
2. ✓ Instant: Row appears in Dashboard (via API) ✓
3. ⏳ Background: Row being captured by CDC pipeline
   - Producer finds it in WAL
   - Kafka receives message
   - Consumer indexes to Elasticsearch
4. ✓ Next refresh: Event appears in timeline
5. ✓ Searchable: Document ready in Elasticsearch
```

**The magic:** You see the data immediately because the API directly queries PostgreSQL, while the CDC pipeline works silently in the background! 🪄

