# Production Deployment Guide

This guide covers production deployment of **Inventory Management System – Real-Time Ingestion & Live Dashboard** using managed cloud services or non-root multi-stage Docker containers.

---

## 1. Production Architecture

```text
  [User Browser]
        │
        ├── Static SPA (HTTPS) ───────────────► Vercel (frontend/)
        │
        └── REST API + SSE (/api/events/stream)
                                               ▼
                                    Render Web Service
                                 (backend/dist/server.js)
                                    ▲              │
             PG LISTEN / NOTIFY     │              │ ACID Transactions + FIFO
             (inventory_sse_channel)│              ▼
                                    │     Neon / Render PostgreSQL
                                    │       (Single Source of Truth)
                                    │              ▲
                                    │              │ ACID Transactions + Idempotency
                                    ▼              │
                              Render Background Worker
                               (backend/dist/worker.js)
                                         ▲
                                         │ TLS + SASL (SCRAM-SHA-256)
                                         ▼
                                  Redpanda Cloud
                    (inventory-events & inventory-events-dlq)
```

### Separate Backend Entry Points
- **HTTP API (`src/server.ts` → `npm run start`):** Serves REST endpoints, JWT auth, SSE `/api/events/stream`, and listens on PostgreSQL `LISTEN inventory_sse_channel` so updates committed by the worker push to connected dashboards in real time. Set `KAFKA_CONSUMER_ENABLED=false` on the Web Service when running the dedicated Worker.
- **Kafka Consumer Worker (`src/worker.ts` → `npm run worker`):** Subscribes to `inventory-events`, executes transactional FIFO processing in PostgreSQL, routes poison-pills to `inventory-events-dlq`, commits offsets only after DB commit, and emits `pg_notify` to update SSE clients.

---

## 2. Step-by-Step Cloud Deployment (Do Not Hardcode Secrets)

### Step A: PostgreSQL (Neon or Render PostgreSQL)
1. Provision a PostgreSQL 16+ database on **Neon** or **Render**.
2. Copy the connection string (`DATABASE_URL`). Ensure `DATABASE_SSL=true`.
3. Run schema migrations and optional initial demo seed from `backend/`:
   ```bash
   cd backend
   npm ci
   npm run build
   npm run migrate
   npm run seed
   ```

### Step B: Redpanda Cloud
1. Create a Serverless or Dedicated cluster in **Redpanda Cloud**.
2. Create two topics:
   - `inventory-events` (`3` partitions, replication factor `3`)
   - `inventory-events-dlq` (`1` partition, replication factor `3`)
3. Create a SASL user (`SCRAM-SHA-256`) with `READ`, `WRITE`, and `DESCRIBE` permissions on both topics and consumer group `inventory-fifo-consumer-group`.

### Step C: Render Web Service (Backend API)
You can import [`render.yaml`](./render.yaml) as a Render Blueprint or configure manually:
- **Root Directory:** `backend`
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm run migrate && npm run start`
- **Health Check Path:** `/api/health`
- **Key Environment Variables:**
  - `NODE_ENV=production`
  - `PORT=4000`
  - `CORS_ORIGIN=https://<your-vercel-domain>.vercel.app`
  - `DATABASE_URL=<neon-or-render-postgres-url>`
  - `DATABASE_SSL=true`
  - `JWT_SECRET=<random-64-char-secret>`
  - `JWT_EXPIRES_IN=1d`
  - `LOGIN_RATE_LIMIT_WINDOW_MS=900000`
  - `LOGIN_RATE_LIMIT_MAX=10`
  - `KAFKA_CONSUMER_ENABLED=false`
  - `KAFKA_BROKERS=<redpanda-cloud-seed>:9092`
  - `KAFKA_SSL=true`
  - `KAFKA_SASL_ENABLED=true`
  - `KAFKA_SASL_MECHANISM=scram-sha-256`
  - `KAFKA_SASL_USERNAME=<username>`
  - `KAFKA_SASL_PASSWORD=<password>`

### Step D: Render Background Worker (Kafka Consumer)
- **Root Directory:** `backend`
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm run worker`
- **Environment Variables:** Same `DATABASE_*`, `JWT_SECRET`, and `KAFKA_*` variables as the Web Service (`KAFKA_CLIENT_ID=inventory-management-worker`).

### Step E: Vercel (Frontend)
1. Import repository in **Vercel** with **Root Directory** set to `frontend` (`frontend/vercel.json` handles SPA rewrites and security headers).
2. **Build Command:** `npm run build`
3. **Output Directory:** `dist`
4. **Environment Variables:**
   - `VITE_API_BASE_URL=https://<your-render-api-domain>.onrender.com/api`
   - `VITE_APP_NAME=Inventory Management System`

---

## 3. Production Docker Images (Multi-Stage, Non-Root)

All Dockerfiles use multi-stage builds, install `--omit=dev` dependencies only, exclude `.env` files via `.dockerignore`, and run as **non-root** users (`node` for backend/worker, UID `101` `nginx-unprivileged` for frontend).

```bash
# Build Backend API image
docker build -t ims-backend-api:prod -f backend/Dockerfile backend

# Build Backend Kafka Worker image
docker build -t ims-backend-worker:prod -f backend/Dockerfile.worker backend

# Build Frontend SPA image (pass API URL at build time for Vite)
docker build -t ims-frontend:prod \
  --build-arg VITE_API_BASE_URL=https://api.example.com/api \
  -f frontend/Dockerfile frontend
```

Or run the full production container stack with runtime env vars:
```bash
docker compose -f docker-compose.prod.yml up --build -d
```
