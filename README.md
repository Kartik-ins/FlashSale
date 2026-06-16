# High-Concurrency Ticket Reservation Engine

A production-grade backend engine designed to process high-volume ticket reservations during flash sale events. Built with Node.js, Express, TypeScript, and Prisma ORM on PostgreSQL, the system leverages a Redis-backed pre-decrement cache and a Redis-backed write queue to maintain 100% inventory accuracy under intense transaction spikes.

## System Architecture

During high-demand events, sending thousands of concurrent write transactions directly to PostgreSQL creates row lock contention, exhausts database connection pools, and drives average latency past 5 seconds. 

This engine resolves the database bottleneck by dividing the reservation flow into two distinct processing paths:

### Fast Path (Inventory Reservation)
1. The server intercepts the HTTP request and validates payload parameters.
2. The server executes an atomic pre-decrement check against the cached event inventory in Redis.
3. If inventory is successfully reserved, the server generates a reservation identifier and returns a successful transaction payload back to the client immediately. The round-trip completes in under 15ms.

### Slow Path (Database Persistence)
1. Upon successful cache reservation, the server pushes the ticket metadata into a Redis-backed task queue (`LPUSH tickets:queue`).
2. A background worker loop listens to the queue via a blocking pop command (`BRPOP tickets:queue`).
3. The worker pulls tasks from the queue and writes them to PostgreSQL in a controlled stream, maintaining database connection pool safety.
4. If a database write fails, the task is automatically routed to a Dead Letter Queue (DLQ) list (`LPUSH tickets:dlq`) with full error context for logging and troubleshooting.

---

## Concurrency and Race Condition Prevention

### Lua-Based Atomic Operations
Traditional check-and-decrement patterns (read value, verify greater than zero, decrement value) are prone to race conditions when multiple server threads read the same stale state concurrently. 

To prevent overselling, the engine executes the checks and decrements as a single atomic operation inside Redis using a Lua script:

```lua
local count = redis.call('get', KEYS[1])
if not count then
    return -1
end
count = tonumber(count)
if count <= 0 then
    return 0
end
redis.call('decr', KEYS[1])
return 1
```

Because Redis is single-threaded, the Lua script runs without interruption, ensuring no two clients can claim the same ticket slot.

### Resilient Local Development Mode
To allow developers to run and test the engine locally without strictly requiring a running Redis instance, the services implement an automated fallback mechanism:
- **Cache**: If Redis is unreachable, cache operations route to an in-memory JavaScript Map. Since Node.js is single-threaded, synchronous operations on in-process maps are atomic.
- **Write Queue**: If Redis is unreachable, enqueued tickets fall back to a local memory array. A background worker loop processes these sequentially just like the Redis worker.
- **Dynamic Connection Recovery**: The application actively monitors the Redis connection. Once Redis becomes available, the engine automatically and seamlessly transitions from local memory back to Redis-backed caching and queuing.

---

## Performance Benchmarks

The system was benchmarked using Grafana k6 under a load of 1,000 concurrent virtual users attempting to book a limited pool of 100 tickets:

* **Throughput**: Scaled from 142 requests per second (synchronous database locking) to **over 1,000 requests per second** (asynchronous pre-decrement).
* **Average Latency**: Reduced from 5.26 seconds to **80.15 milliseconds** (a 98.4% improvement).
* **Median Latency**: Reduced from 6.26 seconds to **13.34 milliseconds** (a 99.7% improvement).
* **Inventory Accuracy**: 100% reservation accuracy (zero over-allocations, exactly 100 tickets created in PostgreSQL).
* **Client Experience**: 0% conflict errors returned to users. All non-allocated requests failed cleanly with a 400 Bad Request (Sold Out).

### Local Load Test Execution Results

Executing the load test suite (`pnpm run load-test`) locally with a pool of 100 tickets and 1,000 concurrent virtual users yielded the following metrics:

| Metric | Redis Active (Queue Mode) | Redis Offline (Resilient Fallback) |
| :--- | :--- | :--- |
| **Total Requests** | 8,160 requests | 8,432 requests |
| **Throughput** | 1,036 requests/sec | 1,081 requests/sec |
| **Allocated Tickets** | 100 / 100 | 100 / 100 |
| **Sold Out Failures (400)** | 8,060 (100% accurate) | 8,332 (100% accurate) |
| **OCC Database Conflicts (409)** | 0 | 0 |
| **PostgreSQL Database Writes** | 100 (100% sequential writes) | 100 (100% sequential writes) |

This demonstrates that the engine achieves zero database lock contention, zero over-selling, and perfect transaction safety in both standard operating mode and in-memory local testing fallback mode.

---

## Technical Stack

* **Runtime**: Node.js and TypeScript
* **Web Framework**: Express.js
* **ORM**: Prisma Client
* **Database**: PostgreSQL (via Node-postgres driver adapter)
* **Cache & Message Queue**: Redis (via ioredis client)
* **Request Validation**: Zod Schema Middleware
* **Log Management**: Winston (with daily log rotation)

---

## Directory Structure

```
├── prisma/
│   ├── migrations/      # Database schema migrations
│   ├── schema.prisma    # Prisma database models
│   └── seed.ts          # Default database seed scripts
├── scripts/
│   ├── load-test.js     # k6 load testing configuration script
│   └── run-load-test.ts # Auto-seeding load-test wrapper
├── src/
│   ├── config/          # Central configuration and logger setup
│   ├── controllers/     # Controller entrypoints
│   ├── middlewares/     # Correlation ID and global error handlers
│   ├── repositories/    # Connection pools and Prisma Client adapter
│   ├── routers/         # Versioned Express routes
│   ├── services/        # Inventory caching and task queue services
│   ├── utils/           # Shared helpers and custom error classes
│   ├── validators/      # Zod validation schemas
│   └── server.ts        # Express server bootstrapper
├── package.json
└── prisma.config.ts     # Prisma CLI configuration
```

---

## Local Development and Deployment

### 1. Prerequisites
Verify you have the following installed on your machine:
* Node.js (v18 or higher)
* pnpm package manager
* A running PostgreSQL database instance
* A running Redis server

### 2. Configure Environment
Copy the environment variables template:
```bash
cp .env.example .env
```

Configure your connection URIs. Adjust the connection pool limit to handle the concurrent writes executed by the queue worker:
```env
PORT=3000
DATABASE_URL="postgresql://username:password@localhost:5432/flashsale?schema=public&connection_limit=50"
REDIS_URL="redis://localhost:6379"
```

### 3. Install Dependencies
```bash
pnpm install
```

### 4. Setup Database
Apply schema definitions and populate the database with a default event:
```bash
npx prisma db push
npx prisma db seed
```

### 5. Start the Application
Boot the server in development mode:
```bash
pnpm run dev
```

---

## Running Load Tests

Verify the performance of the pre-decrement and Redis queue architecture under load:

1. Confirm the local server is running.
2. Trigger the load testing script:
   ```bash
   pnpm run load-test
   ```