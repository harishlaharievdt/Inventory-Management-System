# Inventory Management System – Real-Time Ingestion & Live Dashboard

A production-oriented, event-driven **Inventory Management System** implementing strict **FIFO (First In, First Out)** inventory costing. PostgreSQL acts as the ACID single source of truth, **Redpanda** (Kafka-compatible) handles ordered event ingestion and Dead-Letter Queue (DLQ) routing, an **Express + TypeScript** backend processes purchases, sales, and SSE live streams, and a **React + Vite + TypeScript** dashboard visualizes stock valuation and batch allocations in real time.

---

## Table of Contents

1. [Project Introduction](#1-project-introduction)
2. [Project Features](#2-project-features)
3. [Technology Stack](#3-technology-stack)
4. [System Architecture](#4-system-architecture)
5. [Folder Structure](#5-folder-structure)
6. [Database Schema](#6-database-schema)
7. [FIFO Algorithm Explanation](#7-fifo-algorithm-explanation)
8. [Kafka / Redpanda Architecture](#8-kafka--redpanda-architecture)
9. [Purchase Event Example](#9-purchase-event-example)
10. [Sale Event Example](#10-sale-event-example)
11. [Local Installation Instructions](#11-local-installation-instructions)
12. [Docker Setup](#12-docker-setup)
13. [PostgreSQL Migration Instructions](#13-postgresql-migration-instructions)
14. [Redpanda Cloud Configuration](#14-redpanda-cloud-configuration)
15. [Producer Simulator Instructions](#15-producer-simulator-instructions)
16. [Kafka Consumer Instructions](#16-kafka-consumer-instructions)
17. [Frontend Setup](#17-frontend-setup)
18. [Backend API Setup](#18-backend-api-setup)
19. [Environment Variables](#19-environment-variables)
20. [API Endpoints](#20-api-endpoints)
21. [Testing Instructions](#21-testing-instructions)
22. [Deployment Architecture](#22-deployment-architecture)
23. [Live Frontend URL](#23-live-frontend-url)
24. [Live Backend API URL](#24-live-backend-api-url)
25. [Demo Login Instructions](#25-demo-login-instructions)

---

## 1. Project Introduction

Accurate inventory valuation requires tracking the exact cost of each incoming stock batch and consuming the oldest stock first on every sale. This project solves that problem with:

- **ACID-compliant FIFO Costing Engine:** Every purchase creates an immutable inventory batch; every sale locks the product row, consumes available batches in chronological order (`purchased_at ASC, created_at ASC, id ASC`), and records per-batch cost allocations.
- **Exact Financial Precision:** Uses PostgreSQL `NUMERIC(18, 4)` columns and `decimal.js` on the backend—never JavaScript floating-point numbers or client-side financial calculations.
- **Event-Driven Real-Time Ingestion:** Inventory events flow through Redpanda (`inventory-events`), are deduplicated via `processed_events`, and trigger live dashboard updates over **Server-Sent Events (SSE)**.

---

## 2. Project Features

- **JWT Authentication & Security Hardening:** `bcrypt` password hashing, `HS256` JWT verification, login rate limiting (`express-rate-limit`), Helmet headers, strict CORS allowlist, and sensitive log redaction via Pino.
- **Product Management:** Create, list, search, paginate, update, and safely soft-deactivate products (`is_active = false`) when transaction history exists.
- **Batch-Level FIFO Inventory Engine:** Atomic purchase intake, concurrent-safe sale allocation (`SELECT ... FOR UPDATE`), insufficient stock protection, and zero negative balances enforced by SQL `CHECK` constraints.
- **Complete Audit & Allocation Ledger:** Filterable chronological ledger of purchases and sales with drill-down into exact `sale_batch_allocations`.
- **Live SaaS Dashboard:** KPI summary cards, inventory valuation charts (Recharts), recent transactions, low-stock indicators, and automatic SSE-powered live refresh.
- **Built-In Kafka Event Simulator:** CLI script and authenticated dashboard **"Run Demo Simulation"** trigger publishing realistic multi-product purchase/sale events through Kafka.
- **Production Split Runtime:** Independent HTTP API (`src/server.ts`) and Kafka Consumer Worker (`src/worker.ts`) synchronized over PostgreSQL `LISTEN/NOTIFY`.

---

## 3. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, TypeScript, Tailwind CSS v4, React Router v7, TanStack Query v5, Axios, React Hook Form, Zod v4, Recharts, Lucide React, date-fns |
| **Backend** | Node.js 24, Express 5, TypeScript, `node-postgres` (`pg`), KafkaJS, `decimal.js`, Zod v4, JWT (`jsonwebtoken`), `bcrypt`, Helmet, CORS, `express-rate-limit`, Pino |
| **Database** | PostgreSQL 16+ (raw SQL migrations, parameterized queries, ACID transactions, `LISTEN/NOTIFY`) |
| **Streaming** | Redpanda (Kafka-compatible broker) + Redpanda Console (local) / Redpanda Cloud (production) |
| **Testing & Quality** | Vitest, ESLint, Prettier, strict `tsc` |
| **Containers & Cloud** | Multi-stage non-root Dockerfiles, Docker Compose, Vercel, Render, Neon / Render PostgreSQL |

---

## 4. System Architecture

```text
  [React SPA (Browser)]
     │   ├── HTTPS REST API (JWT Bearer)
     │   └── SSE Live Stream (/api/events/stream via single-use ticket)
     ▼
  [Backend HTTP API — src/server.ts]
     │   ├── Routes -> Controllers -> Services -> Repositories
     │   ├── Publishes simulator/manual events ─────────► [Redpanda: inventory-events]
     │   ├── Listens: PG LISTEN inventory_sse_channel         │
     │   │                                                    │ Key: product_id
     ▼   ▲                                                    ▼
  [PostgreSQL (Single Source of Truth)] ◄──── ACID + FIFO ─── [Kafka Worker — src/worker.ts]
     ▲                                                        │
     └── pg_notify on successful commit ──────────────────────┘
                                                              └── Invalid/Poison -> [inventory-events-dlq]
```

**Core Architectural Principles:**
1. PostgreSQL is the single source of truth; Kafka is used strictly for ordered event ingestion.
2. Financial calculations happen exclusively on the backend using `decimal.js`.
3. SSE notifications are emitted only **after** PostgreSQL transactions commit successfully.
4. Kafka consumer offsets are committed only **after** database processing succeeds.

---

## 5. Folder Structure

```text
inventory-management-system/
├── .env.example                     # Root Docker Compose database template
├── .gitignore                       # Excludes .env, node_modules, dist, logs, certs
├── docker-compose.yml               # Local PostgreSQL (5432), Redpanda (9092), Console (8080)
├── docker-compose.prod.yml          # Production multi-container stack (API, Worker, Frontend)
├── render.yaml                      # Render Blueprint (Web Service + Background Worker)
├── DEPLOYMENT.md                    # Detailed cloud & Docker deployment guide
├── TEST_REPORT.md                   # Automated test & security verification summary
├── README.md
├── backend/
│   ├── .dockerignore
│   ├── .env.example                 # Backend environment template
│   ├── Dockerfile                   # Multi-stage non-root HTTP API image
│   ├── Dockerfile.worker            # Multi-stage non-root Kafka consumer worker image
│   ├── package.json
│   ├── tsconfig.json
│   ├── scripts/
│   │   ├── simulate-events.ts       # Multi-product FIFO Kafka event simulator
│   │   ├── test-kafka-producer.ts   # Standalone producer verification script
│   │   └── test-kafka-consumer.ts   # Standalone consumer verification script
│   └── src/
│       ├── app.ts                   # Express app factory & middleware pipeline
│       ├── server.ts                # HTTP API + SSE entry point
│       ├── worker.ts                # Dedicated Kafka consumer worker entry point
│       ├── config/                  # Zod env validation, KafkaJS config, Pino logger
│       ├── database/                # pg pool (with SSL), migrate/seed/verify & SQL migrations
│       ├── kafka/                   # Producer, Consumer, Admin topics, Zod event contracts
│       ├── middlewares/             # Auth, Zod validator, rate limiters, logger, error handlers
│       ├── modules/
│       │   ├── auth/                # Login & current user
│       │   ├── products/            # Product CRUD & soft deactivation
│       │   ├── inventory/           # Core FIFO engine, batches, inventory valuation
│       │   ├── transactions/        # Transaction ledger & batch allocation queries
│       │   ├── dashboard/           # Aggregated KPIs, valuation & stock overview
│       │   ├── events/              # SSE Hub, short-lived tickets, PG LISTEN/NOTIFY bridge
│       │   ├── simulator/           # Authenticated non-blocking simulation trigger
│       │   └── health/              # Liveness & PostgreSQL connectivity checks
│       ├── types/
│       └── utils/                   # ApiError, ApiResponse, asyncHandler
└── frontend/
    ├── .dockerignore
    ├── .env.example                 # Frontend Vite env template
    ├── Dockerfile                   # Multi-stage Vite builder + nginx-unprivileged runner
    ├── nginx.conf                   # SPA try_files + gzip + static cache rules
    ├── vercel.json                  # Vercel SPA rewrites & security headers
    ├── package.json
    └── src/
        ├── app/                     # TanStack Query client config
        ├── features/
        │   ├── auth/                # Login page, AuthContext, token storage
        │   ├── dashboard/           # KPI cards, Recharts valuation chart, recent activity
        │   ├── inventory/           # Stock table, batch inspector, purchase/sale modals
        │   ├── products/            # Product table, search, create/edit/deactivate modals
        │   ├── transactions/        # Ledger filters & FIFO batch allocation modal
        │   └── realtime/            # EventSource hook, SSE provider, simulator controls
        └── shared/                  # Axios interceptors, AppLayout, ProtectedRoute, UI primitives
```

---

## 6. Database Schema

Schema migrations live in [`backend/src/database/migrations/`](./backend/src/database/migrations/):

| Table | Purpose | Key Columns & Constraints |
| :--- | :--- | :--- |
| `users` | Authenticated operators | `id` (UUID PK), `username` (UNIQUE), `password_hash`, `created_at` |
| `products` | Product catalog | `id` (UUID PK), `product_id` (UNIQUE e.g. `PRD001`), `name`, `sku` (UNIQUE), `unit`, `is_active`, `created_at`, `updated_at` (UTC trigger) |
| `transactions` | Immutable ledger | `id` (UUID PK), `event_id` (UNIQUE), `product_id` (FK), `transaction_type` (`'purchase'` \| `'sale'`), `quantity` (`> 0`), `total_cost` (`NUMERIC(18,4) >= 0`), `occurred_at`, `processed_at` |
| `inventory_batches` | FIFO cost layers | `id` (UUID PK), `product_id` (FK), `purchase_transaction_id` (UNIQUE FK), `purchased_quantity` (`> 0`), `remaining_quantity` (`>= 0 AND <= purchased_quantity`), `unit_cost` (`NUMERIC(18,4)`), `purchased_at` |
| `sale_batch_allocations` | Sale-to-batch mapping | `id` (UUID PK), `sale_transaction_id` (FK), `inventory_batch_id` (FK), `quantity_consumed` (`> 0`), `unit_cost` (`NUMERIC(18,4)`), `total_cost` (`NUMERIC(18,4)`), `UNIQUE (sale_transaction_id, inventory_batch_id)` |
| `processed_events` | Kafka idempotency log | `event_id` (PK), `event_type`, `status` (`PROCESSING` \| `PROCESSED` \| `FAILED` \| `DLQ`), `processed_at`, `error_message` |

**Key Indexes (`002_indexes_and_triggers.sql`):**
- Partial FIFO index: `idx_inventory_batches_fifo_available` on `(product_id, purchased_at ASC, created_at ASC, id ASC) WHERE remaining_quantity > 0`.
- Ledger indexes on `(product_id)`, `(occurred_at DESC)`, and `(product_id, occurred_at DESC)`.

---

## 7. FIFO Algorithm Explanation

Every purchase and sale executes inside an ACID PostgreSQL transaction (`withTransaction` in `backend/src/database/pool.ts`):

1. **Idempotency Claim:** Insert `event_id` into `processed_events` (`ON CONFLICT DO NOTHING`) when driven by an event; duplicate deliveries short-circuit safely without double-counting stock.
2. **Product Row Lock:** On a sale, `SELECT * FROM products WHERE product_id = $1 FOR UPDATE` serializes concurrent sales for the same product, preventing race conditions.
3. **Deterministic Batch Fetch:** Fetch available batches (`remaining_quantity > 0`) using `FOR UPDATE` ordered by `purchased_at ASC, created_at ASC, id ASC`.
4. **Stock Check:** Sum available quantities using integer/`BigInt`-safe validation; if `available < requested`, reject and roll back immediately (`InsufficientStockError`).
5. **Sequential Consumption & Exact Costing:** Consume from oldest batch first using `decimal.js`, insert `transactions`, insert rows in `sale_batch_allocations`, and decrement `remaining_quantity`.

### Worked Example

Suppose three purchases exist for `PRD001`:
- **Batch 1:** `50` units @ ₹`100.00`
- **Batch 2:** `30` units @ ₹`120.00`
- **Batch 3:** `20` units @ ₹`150.00`

Now a **Sale of `60` units** arrives:
- Consumes all `50` units from Batch 1 → `50 × 100 = ₹5,000.00` (`remaining = 0`)
- Consumes `10` units from Batch 2 → `10 × 120 = ₹1,200.00` (`remaining = 20`)
- **Total FIFO Sale Cost:** `₹6,200.00`
- **Remaining Stock:** `20` (Batch 2 @ ₹120) + `20` (Batch 3 @ ₹150) = `40` units
- **Remaining Inventory Value:** `20 × 120 + 20 × 150 = ₹5,400.00` (Average cost = `₹135.00`)
  *(Note: if Batch 3 wasn't included, 40 remaining @ ₹105 avg would equal ₹4,200 — valuation is always computed directly from active `inventory_batches` rows).*

---

## 8. Kafka / Redpanda Architecture

- **Primary Topic:** `inventory-events` (3 partitions by default)
- **Dead-Letter Topic:** `inventory-events-dlq` (1 partition by default)
- **Partition Key:** `product_id` (guarantees strict per-product ordering within a partition)
- **Consumer Group:** `inventory-fifo-consumer-group` (`autoCommit: false`)
- **Delivery Semantics:**
  1. Producer publishes with `acks: -1` (all ISRs) and key = `event.product_id`.
  2. Consumer validates JSON payload against Zod schemas (`backend/src/kafka/event.validation.ts`).
  3. Schema/validation errors or permanent domain failures (e.g. non-existent product, insufficient stock after exhausted retries) are routed to `inventory-events-dlq` with error metadata headers and recorded in `processed_events` as `DLQ`.
  4. Transient errors retry with exponential backoff.
  5. Offsets (`resolveOffset` + `commitOffsetsIfNecessary`) are committed **only after** the PostgreSQL transaction commits.

---

## 9. Purchase Event Example

```json
{
  "event_id": "550e8400-e29b-41d4-a716-446655440001",
  "event_version": 1,
  "product_id": "PRD001",
  "event_type": "purchase",
  "quantity": 50,
  "unit_price": "100.00",
  "timestamp": "2026-12-28T10:00:00.000Z"
}
```

### Optional Envelope Fields (`event_id`, `event_version`)

If `event_id` or `event_version` are omitted (for example when testing minimal payloads directly in Redpanda Console):
- `event_version` defaults to `1`.
- `event_id` is deterministically derived from `(topic, partition, offset)` so Kafka replay idempotency remains preserved.

---

## 10. Sale Event Example

```json
{
  "event_id": "550e8400-e29b-41d4-a716-446655440002",
  "event_version": 1,
  "product_id": "PRD001",
  "event_type": "sale",
  "quantity": 20,
  "timestamp": "2026-12-28T11:00:00.000Z"
}
```

---

## 11. Local Installation Instructions

### Prerequisites
- **Node.js** 22+ or 24+ (`npm` 10+)
- **Docker Desktop** (for Redpanda, Redpanda Console, and optional PostgreSQL)
- **PostgreSQL 16+** (via Docker or local installation)

```bash
# 1. Clone the repository
git clone <your-github-repo-url>
cd "Inventory Management System"

# 2. Install backend dependencies & create env file
cd backend
cp .env.example .env
npm install

# 3. Install frontend dependencies & create env file
cd ../frontend
cp .env.example .env
npm install
```

Edit `backend/.env` with your local `DATABASE_URL`, a secure 32+ char `JWT_SECRET`, and `SEED_DEMO_USERNAME` / `SEED_DEMO_PASSWORD` before seeding.

---

## 12. Docker Setup

### Option A: Local Infrastructure Only (PostgreSQL + Redpanda + Console)
```bash
# Starts PostgreSQL (5432), Redpanda Broker (9092), and Redpanda Console (8080)
docker compose up -d
```
- PostgreSQL: `localhost:5432`
- Redpanda Kafka: `localhost:9092`
- Redpanda Console UI: `http://localhost:8080`

> If you already run PostgreSQL locally on port `5432`, start only Redpanda and Console:
> ```bash
> docker compose up -d redpanda redpanda-console
> ```

### Option B: Production Multi-Stage Containers (`docker-compose.prod.yml`)
Runs non-root production containers for **Backend API** (`4000`), **Backend Worker**, and **Frontend Nginx SPA** (`8088` -> `8080`) using runtime environment variables (no `.env` files baked into images):

```bash
docker compose -f docker-compose.prod.yml up --build -d
```

---

## 13. PostgreSQL Migration Instructions

From `backend/`:

```bash
# Development (tsx)
npm run db:migrate
npm run db:seed
npm run db:verify

# Production (after npm run build)
npm run migrate
npm run seed
```

- `db:migrate` / `migrate` applies `001_create_tables.sql` and `002_indexes_and_triggers.sql` idempotently.
- `db:seed` / `seed` creates the demo operator user from `SEED_DEMO_USERNAME` + `SEED_DEMO_PASSWORD` (hashed with `bcrypt`) and seeds 5 sample products (`PRD001`–`PRD005`).

---

## 14. Redpanda Cloud Configuration

For production, configure TLS and SASL (`SCRAM-SHA-256`) in `backend/.env` or cloud platform secrets:

```env
KAFKA_BROKERS=<your-cluster-seed>.cloud.redpanda.com:9092
KAFKA_SSL=true
KAFKA_SASL_ENABLED=true
KAFKA_SASL_MECHANISM=scram-sha-256
KAFKA_SASL_USERNAME=<your-sasl-username>
KAFKA_SASL_PASSWORD=<your-sasl-password>
KAFKA_TOPIC_EVENTS=inventory-events
KAFKA_TOPIC_DLQ=inventory-events-dlq
KAFKA_TOPIC_PARTITIONS=3
KAFKA_REPLICATION_FACTOR=3
```

Create topics in Redpanda Cloud Console or run:
```bash
cd backend
npm run kafka:topics
```

---

## 15. Producer Simulator Instructions

The simulator publishes 8 realistic sequential purchase and sale events across seeded products through the Kafka producer (`backend/scripts/simulate-events.ts`):

- **CLI Simulator:**
  ```bash
  cd backend
  npm run kafka:simulate
  ```
- **Single Producer Verification Script:**
  ```bash
  cd backend
  npm run kafka:test:producer
  ```
- **From Dashboard UI:** Click **"Run Demo Simulation"** on the Dashboard page (`POST /api/simulator/run`), which triggers event publishing asynchronously (`202 Accepted`) while the worker processes events and pushes live updates over SSE.

---

## 16. Kafka Consumer Instructions

Run the Kafka consumer worker separately from the HTTP API (recommended for production and local testing with `KAFKA_CONSUMER_ENABLED=false`):

```bash
cd backend

# Development watch mode
npm run worker:dev

# Production compiled mode (requires npm run build)
npm run worker

# Standalone consumer test harness
npm run kafka:test:consumer
```

*(If you want the HTTP API server process itself to also run the consumer during quick single-process local dev, set `KAFKA_CONSUMER_ENABLED=true` in `backend/.env`.)*

---

## 17. Frontend Setup

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

- Development server: `http://localhost:5173`
- Production build: `npm run build` (outputs to `frontend/dist/`)
- Production preview: `npm run preview`

---

## 18. Backend API Setup

```bash
cd backend
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
npm run kafka:topics

# Terminal 1: HTTP API + SSE server (http://localhost:4000)
npm run dev

# Terminal 2: Dedicated Kafka Consumer Worker
npm run worker:dev
```

---

## 19. Environment Variables

### Backend (`backend/.env.example`)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | No | `development` | `development` \| `test` \| `production` |
| `PORT` | No | `4000` | HTTP server port |
| `CORS_ORIGIN` | No | `http://localhost:5173` | Allowed frontend origin(s), comma-separated |
| `LOG_LEVEL` | No | `info` | Pino log level |
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection URI (`postgresql://<user>:<pass>@<host>:5432/<db>`) |
| `DATABASE_SSL` | No | `false` | Set `true` for Neon / Render managed PostgreSQL |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | No | `false` | Enforce CA cert verification (`true` if custom CA provided) |
| `JWT_SECRET` | **Yes** | — | Signing secret (minimum 32 characters) |
| `JWT_EXPIRES_IN` | No | `1d` | JWT expiry duration |
| `LOGIN_RATE_LIMIT_WINDOW_MS` | No | `900000` | Login rate-limit window (ms) |
| `LOGIN_RATE_LIMIT_MAX` | No | `10` | Max login attempts per window |
| `KAFKA_BROKERS` | **Yes** | — | Comma-separated Kafka/Redpanda broker endpoints |
| `KAFKA_CLIENT_ID` | No | `inventory-management-backend` | Kafka client identifier |
| `KAFKA_GROUP_ID` | No | `inventory-fifo-consumer-group` | Consumer group ID |
| `KAFKA_TOPIC_EVENTS` | No | `inventory-events` | Primary event topic |
| `KAFKA_TOPIC_DLQ` | No | `inventory-events-dlq` | Dead-letter topic |
| `KAFKA_TOPIC_PARTITIONS` | No | `3` | Topic partitions for `npm run kafka:topics` |
| `KAFKA_REPLICATION_FACTOR` | No | `1` | Replication factor (`1` local, `3` Redpanda Cloud) |
| `KAFKA_CONSUMER_ENABLED` | No | `false` | Enable embedded consumer in `server.ts` (`false` when using `worker.ts`) |
| `KAFKA_SSL` | No | `false` | Enable TLS (`true` for Redpanda Cloud) |
| `KAFKA_SASL_ENABLED` | No | `false` | Enable SASL authentication |
| `KAFKA_SASL_MECHANISM` | No | `scram-sha-256` | `plain` \| `scram-sha-256` \| `scram-sha-512` |
| `KAFKA_SASL_USERNAME` | If SASL | `""` | Redpanda Cloud SASL username |
| `KAFKA_SASL_PASSWORD` | If SASL | `""` | Redpanda Cloud SASL password |
| `SEED_DEMO_USERNAME` | Seed only | `""` | Username created by `db:seed` |
| `SEED_DEMO_PASSWORD` | Seed only | `""` | Password (min 8 chars) created by `db:seed` |

### Frontend (`frontend/.env.example`)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | No | `http://localhost:4000/api` | Backend REST/SSE API base URL |
| `VITE_APP_NAME` | No | `Inventory Management System` | Application title shown in UI |

---

## 20. API Endpoints

All protected endpoints require `Authorization: Bearer <jwt_token>`. Standardized envelope: `{ success, message, data }` (or `{ success: false, message, errors }`).

### Health & Auth
| Method | Endpoint | Auth | Description |
| :--- | :--- | :---: | :--- |
| `GET` | `/api/health` | Public | API process health status |
| `GET` | `/api/health/database` | Public | PostgreSQL connection pool health (`503` if down) |
| `POST` | `/api/auth/login` | Public (Rate-limited) | Authenticate username/password & return JWT |
| `GET` | `/api/auth/me` | Protected | Get currently authenticated user |

### Products
| Method | Endpoint | Auth | Description |
| :--- | :--- | :---: | :--- |
| `POST` | `/api/products` | Protected | Create product (`product_id`, `name`, `sku`, `unit`, `description`) |
| `GET` | `/api/products` | Protected | List products with search, `isActive` filter & pagination |
| `GET` | `/api/products/:id` | Protected | Get product by UUID |
| `PATCH` | `/api/products/:id` | Protected | Update product details or status |
| `DELETE` | `/api/products/:id` | Protected | Delete unused product or soft-deactivate (`is_active=false`) if history exists |

### Inventory & FIFO Operations
| Method | Endpoint | Auth | Description |
| :--- | :--- | :---: | :--- |
| `POST` | `/api/inventory/purchases` | Protected | Record purchase & create FIFO batch |
| `POST` | `/api/inventory/sales` | Protected | Process atomic FIFO sale & allocations |
| `GET` | `/api/inventory` | Protected | Paginated inventory valuation per product (search, sort) |
| `GET` | `/api/inventory/summary` | Protected | Aggregate stock quantity & valuation summary |
| `GET` | `/api/inventory/:productId` | Protected | Inventory summary for one product (`UUID` or business `product_id`) |
| `GET` | `/api/inventory/:productId/batches` | Protected | List active/exhausted FIFO batches for a product |
| `GET` | `/api/inventory/products/:productId/summary` | Protected | Product stock valuation snapshot |

### Transactions & Dashboard
| Method | Endpoint | Auth | Description |
| :--- | :--- | :---: | :--- |
| `GET` | `/api/transactions` | Protected | Chronological ledger (`search`, `productId`, `type`, `startDate`, `endDate`, `sort`, pagination) |
| `GET` | `/api/transactions/:id` | Protected | Single transaction detail |
| `GET` | `/api/transactions/:id/allocations` | Protected | FIFO batch allocations for a sale transaction |
| `GET` | `/api/dashboard/summary` | Protected | KPI totals (products, stock units, inventory value, sales, average cost) |
| `GET` | `/api/dashboard/stock-overview` | Protected | Stock distribution overview |
| `GET` | `/api/dashboard/recent-transactions` | Protected | Recent ledger entries |
| `GET` | `/api/dashboard/inventory-valuation` | Protected | Top product valuations for Recharts visualization |

### Real-Time SSE & Simulator
| Method | Endpoint | Auth | Description |
| :--- | :--- | :---: | :--- |
| `POST` | `/api/events/sse-token` | Protected | Issue short-lived single-use SSE connection ticket |
| `GET` | `/api/events/stream?ticket=...` | Ticket Auth | Authenticated SSE stream (`connected`, `inventory.updated`, `transaction.created`, `dashboard.updated`, heartbeat) |
| `POST` | `/api/simulator/run` | Protected | Non-blocking trigger (`202`) publishing 5–10 demo Kafka events |
| `GET` | `/api/simulator/status` | Protected | Published/processed/failed counts and consumer state |

---

## 21. Testing Instructions

```bash
# Backend checks & Vitest suite (46 tests across 8 files)
cd backend
npm run typecheck
npm run lint
npm run format:check
npm run build
npm test

# Frontend checks & production bundle
cd ../frontend
npm run typecheck
npm run lint
npm run format:check
npm run build
```

See [`TEST_REPORT.md`](./TEST_REPORT.md) for the complete breakdown of covered unit, integration, concurrency, rollback, Kafka, and security test cases.

---

## 22. Deployment Architecture

Full cloud setup instructions live in [`DEPLOYMENT.md`](./DEPLOYMENT.md) and [`render.yaml`](./render.yaml):

- **Frontend → Vercel:** Root directory `frontend`, build command `npm run build`, output `dist`, env `VITE_API_BASE_URL`.
- **Backend API → Render Web Service:** Root directory `backend`, build `npm ci && npm run build`, start `npm run migrate && npm run start`, health check `/api/health`, `KAFKA_CONSUMER_ENABLED=false`.
- **Kafka Consumer → Render Background Worker:** Root directory `backend`, build `npm ci && npm run build`, start `npm run worker`.
- **PostgreSQL → Neon or Render PostgreSQL:** Managed Postgres with `DATABASE_SSL=true`.
- **Kafka Broker → Redpanda Cloud:** Serverless/Dedicated cluster with `KAFKA_SSL=true` and `SCRAM-SHA-256` SASL auth.

---

## 23. Live Frontend URL

- **Production Frontend (Vercel):** `https://<your-vercel-app-domain>.vercel.app` *(placeholder — replace after deploying)*
- **Local Development URL:** `http://localhost:5173`

---

## 24. Live Backend API URL

- **Production Backend API (Render):** `https://<your-render-api-domain>.onrender.com/api` *(placeholder — replace after deploying)*
- **Health Check Endpoint:** `https://<your-render-api-domain>.onrender.com/api/health`
- **Local Development API:** `http://localhost:4000/api`

---

## 25. Demo Login Instructions

This project does **not** hardcode or prefill credentials in frontend source code or Git history.

1. Set `SEED_DEMO_USERNAME` and `SEED_DEMO_PASSWORD` (minimum 8 characters) in `backend/.env` (or your cloud environment variables).
2. Run the seed script once:
   ```bash
   cd backend
   npm run db:seed
   ```
3. Open the Login page (`http://localhost:5173/login` or your live Vercel URL) and sign in with the exact `SEED_DEMO_USERNAME` and `SEED_DEMO_PASSWORD` you configured.
