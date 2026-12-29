-- Migration 001: Core tables for Inventory Management System (FIFO Costing)

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  sku VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  unit VARCHAR(32) NOT NULL DEFAULT 'pcs',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id VARCHAR(128) NOT NULL UNIQUE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  transaction_type VARCHAR(16) NOT NULL CHECK (transaction_type IN ('purchase', 'sale')),
  quantity BIGINT NOT NULL CHECK (quantity > 0),
  total_cost NUMERIC(18, 4) NOT NULL CHECK (total_cost >= 0),
  occurred_at TIMESTAMPTZ NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inventory_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  purchase_transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
  purchased_quantity BIGINT NOT NULL CHECK (purchased_quantity > 0),
  remaining_quantity BIGINT NOT NULL CHECK (
    remaining_quantity >= 0 AND remaining_quantity <= purchased_quantity
  ),
  unit_cost NUMERIC(18, 4) NOT NULL CHECK (unit_cost >= 0),
  purchased_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sale_batch_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  inventory_batch_id UUID NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
  quantity_consumed BIGINT NOT NULL CHECK (quantity_consumed > 0),
  unit_cost NUMERIC(18, 4) NOT NULL CHECK (unit_cost >= 0),
  total_cost NUMERIC(18, 4) NOT NULL CHECK (total_cost >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_sale_batch_allocation UNIQUE (sale_transaction_id, inventory_batch_id)
);

CREATE TABLE IF NOT EXISTS processed_events (
  event_id VARCHAR(128) PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status IN ('PROCESSING', 'PROCESSED', 'FAILED', 'DLQ')),
  processed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  error_message TEXT
);
