-- Migration 002: Performance indexes, FIFO partial index, and UTC updated_at trigger

CREATE INDEX IF NOT EXISTS idx_products_is_active
  ON products (is_active);

CREATE INDEX IF NOT EXISTS idx_transactions_product_id
  ON transactions (product_id);

CREATE INDEX IF NOT EXISTS idx_transactions_occurred_at
  ON transactions (occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_product_occurred_at
  ON transactions (product_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_batches_product_id
  ON inventory_batches (product_id);

CREATE INDEX IF NOT EXISTS idx_inventory_batches_purchased_at
  ON inventory_batches (purchased_at ASC);

-- Partial composite index optimized for atomic FIFO consumption
CREATE INDEX IF NOT EXISTS idx_inventory_batches_fifo_available
  ON inventory_batches (product_id, purchased_at ASC, created_at ASC, id ASC)
  WHERE remaining_quantity > 0;

CREATE INDEX IF NOT EXISTS idx_sale_allocations_sale_tx
  ON sale_batch_allocations (sale_transaction_id);

CREATE INDEX IF NOT EXISTS idx_sale_allocations_batch
  ON sale_batch_allocations (inventory_batch_id);

CREATE INDEX IF NOT EXISTS idx_processed_events_status_time
  ON processed_events (status, processed_at DESC);

CREATE OR REPLACE FUNCTION set_updated_at_utc()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = timezone('UTC', CURRENT_TIMESTAMP);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_products_set_updated_at ON products;
CREATE TRIGGER trg_products_set_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_utc();
